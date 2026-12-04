import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { DoctorApplicationStatus, DoctorSignupRequest, SmsCodeResponse } from "@hk/contracts";
import { doctorApplications } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import { coreAuthRoutes, doctorSignupRoutes } from "../src/index.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const form = (smsCode: string): DoctorSignupRequest => ({
  identity: { firstNameLatin: "Sami", lastNameLatin: "Fictif", fullNameArabic: "سامي فكتيف", birthDate: "1980-05-01", sex: "male", cin: "01234567", phone: "+216 20 000 000", email: "Sami.Fictif@Example.test" },
  smsCode,
  password: "mot-de-passe-long",
  ordre: { registrationNumber: "12345", crom: "Tunis", specialty: "Médecine interne" },
  practice: { type: "private", address: "12 rue Imaginaire, Tunis", governorate: "Tunis", hours: "Lun-Ven 9h-17h", languages: ["ar", "fr"] },
  documents: [
    { kind: "cin", fileName: "cin.jpg", size: 120_000 },
    { kind: "ordre-card", fileName: "ordre.pdf", size: 220_000 },
    { kind: "md-diploma", fileName: "diplome.pdf", size: 900_000 },
  ],
  inpdpConsent: true,
  swornStatement: true,
});

describe("doctor signup (SMS and verification simulated)", () => {
  it("needs the SMS code and the scans; the account opens only after the (simulated) verification", async () => {
    const t = await createTestDb();
    close = t.close;
    const app = Fastify();
    await app.register(coreAuthRoutes(t.db), { prefix: "/core" });
    await app.register(doctorSignupRoutes(t.db), { prefix: "/core" });
    const post = (url: string, payload: object) => app.inject({ method: "POST", url: `/core${url}`, payload });

    const sms = (await post("/doctor-signup/sms", { phone: "+216 20 000 000" })).json<SmsCodeResponse>();
    expect(sms.simulated).toBe(true);
    expect(sms.demoCode).toMatch(/^\d{6}$/);
    const wrong = sms.demoCode === "000000" ? "111111" : "000000";
    expect((await post("/doctor-signup", form(wrong))).json()).toEqual({ error: "wrong-sms-code" });
    const noDiploma = { ...form(sms.demoCode), documents: form(sms.demoCode).documents.map((d) => (d.kind === "md-diploma" ? { ...d, kind: "specialty-diploma" } : d)) };
    expect((await post("/doctor-signup", noDiploma)).json()).toEqual({ error: "missing-documents" });

    const created = await post("/doctor-signup", form(sms.demoCode));
    expect(created.statusCode).toBe(201);
    const app1 = created.json<DoctorApplicationStatus>();
    expect(app1).toMatchObject({ status: "pending", displayName: "Dr Sami Fictif", simulated: true });
    // Scans are not stored: only their name, type and size.
    const [row] = await t.db.select().from(doctorApplications);
    expect(row!.documents).toEqual(form("").documents);
    expect(JSON.stringify(row!.details)).not.toContain("mot-de-passe-long");

    const login = () => post("/doctor/login", { email: "sami.fictif@example.test", password: "mot-de-passe-long" });
    expect((await login()).json()).toEqual({ error: "pending-verification" });
    // A stranger with the wrong password is not told that this email applied.
    expect((await post("/doctor/login", { email: "sami.fictif@example.test", password: "pas-le-bon-mot" })).json()).toEqual({ error: "wrong-credentials" });
    expect((await post(`/doctor-signup/${app1.id}/simulate-verification`, {})).json<DoctorApplicationStatus>().status).toBe("verified");
    expect((await login()).statusCode).toBe(200);
    // The same email cannot apply again.
    const again = (await post("/doctor-signup/sms", { phone: "+216 20 000 000" })).json<SmsCodeResponse>();
    expect((await post("/doctor-signup", form(again.demoCode))).statusCode).toBe(409);
  });

  it("ends an SMS code after 5 wrong tries", async () => {
    const t = await createTestDb();
    close = t.close;
    const app = Fastify();
    await app.register(doctorSignupRoutes(t.db), { prefix: "/core" });
    const post = (url: string, payload: object) => app.inject({ method: "POST", url: `/core${url}`, payload });
    const sms = (await post("/doctor-signup/sms", { phone: "+216 20 000 000" })).json<SmsCodeResponse>();
    const wrong = sms.demoCode === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await post("/doctor-signup", form(wrong))).json()).toEqual({ error: "wrong-sms-code" });
    // The right code no longer works: a new one must be asked for.
    expect((await post("/doctor-signup", form(sms.demoCode))).json()).toEqual({ error: "wrong-sms-code" });
  });
});
