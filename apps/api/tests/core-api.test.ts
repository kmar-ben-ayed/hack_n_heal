import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { ensureDemoDoctor } from "@hk/auth";
import type { ActivateResponse, CreatePatientResponse, PatientSessionResponse, PatientWithModules } from "@hk/contracts";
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
const setCredentials = (setupToken: string, email: string, password: string) =>
  app.inject({ method: "PUT", url: "/core/patient/credentials", headers: auth(setupToken), payload: { email, password } });
const patientLogin = (email: string, password: string) =>
  app.inject({ method: "POST", url: "/core/patient/login", payload: { email, password } });
const newPatient = {
  displayName: "Patient fictif",
  ageBand: "adult",
  locale: "ar-TN",
  profiles: ["diabetes-t2"],
};

describe("core API", () => {
  it("tells browsers not to cache, sniff or frame its answers", async () => {
    const r = await app.inject({ url: "/health" });
    expect(r.headers).toMatchObject({ "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY" });
  });

  it("refuses a wrong password", async () => {
    const r = await app.inject({ method: "POST", url: "/core/doctor/login", payload: { email: "demo@hacknheal.test", password: "no" } });
    expect(r.statusCode).toBe(401);
  });

  it("stores the sex the doctor declares, and leaves it absent when not given", async () => {
    const doctor = await login();
    const withSex = await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: { ...newPatient, sex: "female" } });
    expect(withSex.statusCode).toBe(201);
    expect(withSex.json<CreatePatientResponse>().patient.sex).toBe("female");
    const without = await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: newPatient });
    expect(without.json<CreatePatientResponse>().patient.sex).toBeUndefined();
    const bad = await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: { ...newPatient, sex: "x" } });
    expect(bad.statusCode).toBe(400);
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
    const setup = act.json<ActivateResponse>();
    expect(setup.context.patient.profiles).toEqual(["diabetes-t2"]);
    expect(setup.accountEmail).toBeNull();

    // The code only opens account setup: no app access until email and password are set.
    expect((await app.inject({ method: "GET", url: "/core/me", headers: auth(setup.token) })).statusCode).toBe(401);
    const set = await setCredentials(setup.token, "  Patient@Example.TEST ", "un-mot-de-passe");
    expect(set.statusCode).toBe(200);
    const session = set.json<PatientSessionResponse>();
    expect(session.context.hasAccount).toBe(true);

    const me = await app.inject({ method: "GET", url: "/core/me", headers: auth(session.token) });
    expect(me.json<PatientWithModules>().enabledModules).toEqual(["a.daily-checkin", "b.injection-sites"]);
    const activity = await app.inject({ method: "GET", url: "/core/activity", headers: auth(session.token) });
    expect(activity.statusCode).toBe(200);
    expect(activity.json()).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/core/activity" })).statusCode).toBe(401);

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
    const patient = (await setCredentials(act.token, "p@example.test", "un-mot-de-passe")).json<PatientSessionResponse>();
    const asDoctor = await app.inject({ method: "GET", url: "/core/patients", headers: auth(patient.token) });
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

  it("patient logs out and logs back in with their own email and password", async () => {
    const doctor = await login();
    const created = (await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: newPatient })).json<CreatePatientResponse>();
    const setup = (await app.inject({ method: "POST", url: "/core/activate", payload: { code: created.activation.code } })).json<ActivateResponse>();
    expect((await setCredentials(setup.token, "p@example.test", "court")).statusCode).toBe(400); // under 8 characters
    const first = (await setCredentials(setup.token, "p@example.test", "un-mot-de-passe")).json<PatientSessionResponse>();

    // The setup session is single use.
    expect((await setCredentials(setup.token, "p@example.test", "autre-mot-de-passe")).statusCode).toBe(401);

    const out = await app.inject({ method: "POST", url: "/core/patient/logout", headers: auth(first.token) });
    expect(out.statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: "/core/me", headers: auth(first.token) })).statusCode).toBe(401);

    expect((await patientLogin("p@example.test", "faux-mot-de-passe")).statusCode).toBe(401);
    const back = await patientLogin("P@Example.test", "un-mot-de-passe");
    expect(back.statusCode).toBe(200);
    const me = await app.inject({ method: "GET", url: "/core/me", headers: auth(back.json<PatientSessionResponse>().token) });
    expect(me.json<PatientWithModules>().patient.id).toBe(created.patient.id);

    const list = (await app.inject({ method: "GET", url: "/core/patients", headers: auth(doctor) })).json<PatientWithModules[]>();
    expect(list[0]!.hasAccount).toBe(true);
  });

  it("a new code from the doctor resets the password and ends old sessions", async () => {
    const doctor = await login();
    const created = (await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: newPatient })).json<CreatePatientResponse>();
    const setup = (await app.inject({ method: "POST", url: "/core/activate", payload: { code: created.activation.code } })).json<ActivateResponse>();
    const old = (await setCredentials(setup.token, "p@example.test", "ancien-mot-de-passe")).json<PatientSessionResponse>();

    const reset = (await app.inject({ method: "POST", url: `/core/patients/${created.patient.id}/activation-code`, headers: auth(doctor) })).json();
    const again = (await app.inject({ method: "POST", url: "/core/activate", payload: { code: reset.code } })).json<ActivateResponse>();
    expect(again.accountEmail).toBe("p@example.test");
    expect((await setCredentials(again.token, "p@example.test", "nouveau-mot-de-passe")).statusCode).toBe(200);

    expect((await app.inject({ method: "GET", url: "/core/me", headers: auth(old.token) })).statusCode).toBe(401);
    expect((await patientLogin("p@example.test", "ancien-mot-de-passe")).statusCode).toBe(401);
    expect((await patientLogin("p@example.test", "nouveau-mot-de-passe")).statusCode).toBe(200);
  });

  it("refuses an email another patient already uses", async () => {
    const doctor = await login();
    const mk = async () => {
      const c = (await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: newPatient })).json<CreatePatientResponse>();
      return (await app.inject({ method: "POST", url: "/core/activate", payload: { code: c.activation.code } })).json<ActivateResponse>().token;
    };
    expect((await setCredentials(await mk(), "same@example.test", "un-mot-de-passe")).statusCode).toBe(200);
    const clash = await setCredentials(await mk(), "SAME@example.test", "un-mot-de-passe");
    expect(clash.statusCode).toBe(409);
    expect(clash.json().error).toBe("email-taken");
  });

  it("blocks an email after 5 wrong passwords", async () => {
    for (let i = 0; i < 5; i++) expect((await patientLogin("nobody@example.test", "wrong-pass")).statusCode).toBe(401);
    expect((await patientLogin("nobody@example.test", "wrong-pass")).statusCode).toBe(429);
  });

  it("blocks a doctor email after 5 wrong passwords, even with the right one", async () => {
    const doctorLogin = (password: string) => app.inject({ method: "POST", url: "/core/doctor/login", payload: { email: "demo@hacknheal.test", password } });
    for (let i = 0; i < 5; i++) expect((await doctorLogin("wrong")).statusCode).toBe(401);
    expect((await doctorLogin("wrong")).statusCode).toBe(429);
    expect((await doctorLogin("pw")).statusCode).toBe(429);
  });

  it("blocks /activate for an IP after 10 refused codes", async () => {
    const activate = () => app.inject({ method: "POST", url: "/core/activate", payload: { code: "AAAA-BBBB" } });
    for (let i = 0; i < 10; i++) expect((await activate()).json()).toEqual({ error: "unknown" });
    expect((await activate()).statusCode).toBe(429);
  });

  it("a doctor's logout ends the session on the server", async () => {
    const token = await login();
    expect((await app.inject({ method: "GET", url: "/core/patients", headers: auth(token) })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/core/doctor/logout", headers: auth(token) })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: "/core/patients", headers: auth(token) })).statusCode).toBe(401);
  });

  it("zones refuse the patient's data until the current consent is accepted", async () => {
    const doctor = await login();
    const created = (await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: newPatient })).json<CreatePatientResponse>();
    const setup = (await app.inject({ method: "POST", url: "/core/activate", payload: { code: created.activation.code } })).json<ActivateResponse>();
    const session = (await setCredentials(setup.token, "consent@example.test", "un-mot-de-passe")).json<PatientSessionResponse>();
    const glucose = () =>
      app.inject({ method: "GET", url: "/zone-a/glucose", headers: auth(session.token) });
    expect((await glucose()).statusCode).toBe(403);
    expect((await glucose()).json().error).toBe("consent-required");
    const version = (await app.inject({ url: "/core/me/consent", headers: auth(session.token) })).json().version;
    expect((await app.inject({ method: "POST", url: "/core/me/consent", headers: auth(session.token), payload: { version } })).statusCode).toBe(200);
    expect((await glucose()).statusCode).toBe(200);
  });

  it("has no doctor signup unless the demo flag is on", async () => {
    const r = await app.inject({ method: "POST", url: "/core/doctor-signup/sms", payload: { phone: "+216 20 000 000" } });
    expect(r.statusCode).toBe(404);
  });

  it("rejects a patient without a doctor-declared profile", async () => {
    const doctor = await login();
    const r = await app.inject({ method: "POST", url: "/core/patients", headers: auth(doctor), payload: { ...newPatient, profiles: [] } });
    expect(r.statusCode).toBe(400);
  });
});
