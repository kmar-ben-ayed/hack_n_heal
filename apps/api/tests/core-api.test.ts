import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { ensureDemoDoctor } from "@hk/auth";
import type { ActivateResponse, CreatePatientResponse, PatientWithModules } from "@hk/contracts";
import { createTestDb } from "@hk/db/testing";
import { buildApp } from "../src/app.js";

let app: FastifyInstance;
let close: () => Promise<void>;

beforeEach(async () => {
  const t = await createTestDb();
  close = t.close;
  await ensureDemoDoctor(t.db, { email: "demo@hacknheal.test", password: "pw" });
  await ensureDemoDoctor(t.db, { email: "other@hacknheal.test", password: "pw2", displayName: "Dr Autre" });
  app = await buildApp(t.db);
});
afterEach(async () => {
  await app.close();
  await close();
});

const login = async (email = "demo@hacknheal.test", password = "pw") => {
  const r = await app.inject({ method: "POST", url: "/core/doctor/login", payload: { email, password } });
  return r.json().token as string;
};
const auth = (token: string) => ({ authorization: `Bearer ${token}` });
const newPatient = {
  displayName: "Patient fictif",
  ageBand: "adult",
  locale: "ar-TN",
  profiles: ["diabetes-t2"],
};

describe("core API", () => {
  it("refuses a wrong password", async () => {
    const r = await app.inject({ method: "POST", url: "/core/doctor/login", payload: { email: "demo@hacknheal.test", password: "no" } });
    expect(r.statusCode).toBe(401);
  });

  it("full flow: doctor creates patient, patient activates once and sees only enabled modules", async () => {
    const doctor = await login();
    const created = await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: newPatient });
    expect(created.statusCode).toBe(201);
    const body = created.json<CreatePatientResponse>();
    expect(body.activation.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(body.enabledModules).toContain("c.meal-log");
    expect(body.enabledModules).not.toContain("b.injection-sites"); // T2: only if insulin prescribed

    const mods = await app.inject({
      method: "PUT",
      url: `/core/patients/${body.patient.id}/modules`,
      headers: auth(doctor),
      payload: { enabledModules: ["a.daily-checkin", "b.injection-sites"] },
    });
    expect(mods.json<PatientWithModules>().enabledModules).toEqual(["a.daily-checkin", "b.injection-sites"]);

    const act = await app.inject({ method: "POST", url: "/core/activate", payload: { code: body.activation.code.toLowerCase() } });
    expect(act.statusCode).toBe(200);
    const session = act.json<ActivateResponse>();
    expect(session.context.patient.profiles).toEqual(["diabetes-t2"]);

    const me = await app.inject({ method: "GET", url: "/core/me", headers: auth(session.token) });
    expect(me.json<PatientWithModules>().enabledModules).toEqual(["a.daily-checkin", "b.injection-sites"]);

    const again = await app.inject({ method: "POST", url: "/core/activate", payload: { code: body.activation.code } });
    expect(again.statusCode).toBe(400);
    expect(again.json().error).toBe("already-used");
  });

  it("keeps doctors and patients apart", async () => {
    const doctor = await login();
    const other = await login("other@hacknheal.test", "pw2");
    const created = (await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: newPatient })).json<CreatePatientResponse>();

    const peek = await app.inject({ method: "GET", url: `/core/patients/${created.patient.id}`, headers: auth(other) });
    expect(peek.statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/core/patients", headers: auth(other) })).json()).toEqual([]);

    const act = (await app.inject({ method: "POST", url: "/core/activate", payload: { code: created.activation.code } })).json<ActivateResponse>();
    const asDoctor = await app.inject({ method: "GET", url: "/core/patients", headers: auth(act.token) });
    expect(asDoctor.statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/core/me" })).statusCode).toBe(401);
  });

  it("reissuing a code ends the old one", async () => {
    const doctor = await login();
    const created = (await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: newPatient })).json<CreatePatientResponse>();
    const fresh = await app.inject({ method: "POST", url: `/core/patients/${created.patient.id}/activation-code`, headers: auth(doctor) });
    const old = await app.inject({ method: "POST", url: "/core/activate", payload: { code: created.activation.code } });
    expect(old.json().error).toBe("expired");
    expect((await app.inject({ method: "POST", url: "/core/activate", payload: { code: fresh.json().code } })).statusCode).toBe(200);
  });

  it("rejects a patient without a doctor-declared profile", async () => {
    const doctor = await login();
    const r = await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: { ...newPatient, profiles: [] } });
    expect(r.statusCode).toBe(400);
  });
});
