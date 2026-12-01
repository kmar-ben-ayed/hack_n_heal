import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { doctors, type Db } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import type { DoctorQuestion, NextQuestionResponse, Question, ResponseItem } from "../contracts.js";
import type { QuestionGenerator } from "../server/engine.js";
import { createZoneARouter, migrateZoneA, type HistoryItem } from "../server/index.js";

// Fixture rows from createTestDb({ withFixtures: true }): patient 1 has type 2 diabetes, reads French.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const otherDoctorId = "d0c70000-0000-4000-8000-000000000099";

let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

/** One AI question, then done. */
const fakeNemotron = (): QuestionGenerator => {
  let calls = 0;
  return {
    model: "fake-nemotron",
    async generate() {
      return calls++ === 0
        ? { done: false, question: { text_fr: "Avez-vous remarqué un signe aux pieds ?", topic: "signes-associes", answer: { type: "yes-no" }, passageId: "diabetes-t2-signes-associes", exampleId: "dt2-pieds", reason: "suivi des pieds" } }
        : { done: true };
    },
  };
};

async function setup(modules: ModuleId[] = ["a.symptom-form", "a.daily-checkin"]) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  const db: Db = t.db;
  await db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" });
  await setModules(db, patientId, modules);
  const app = Fastify();
  await app.register(createZoneARouter({ generator: fakeNemotron(), translator: null })(createZoneServices(db)), { prefix: "/zone-a" });
  const token = async (role: "patient" | "doctor", id: string) => `Bearer ${(await createSession(db, role, id)).token}`;
  return { app, db, patient: await token("patient", patientId), doctor: await token("doctor", doctorId), other: await token("doctor", otherDoctorId) };
}

const answerFor = (q: Question): ResponseItem["value"] =>
  ({ scale: 4, "yes-no": true, duration: 90, text: "Rien de plus.", "body-area": ["pieds"], single: null, multi: null, number: null })[q.answer.type] ?? null;

type App = Awaited<ReturnType<typeof setup>>["app"];

/** Plays a whole questionnaire through /next, like the phone would. */
async function fillIn(app: App, auth: string, templateId: string) {
  const items: ResponseItem[] = [];
  for (let i = 0; i < 30; i++) {
    const r = await app.inject({ method: "POST", url: `/zone-a/questionnaires/${templateId}/next`, headers: { authorization: auth }, payload: { sessionId: crypto.randomUUID(), items } });
    expect(r.statusCode).toBe(200);
    const next = r.json<NextQuestionResponse>();
    if (next.done) break;
    items.push({ question: next.question, value: answerFor(next.question), answeredAt: "2026-12-01T10:01:00.000Z" });
  }
  return { templateId, templateVersion: 1, sessionId: crypto.randomUUID(), startedAt: "2026-12-01T10:00:00.000Z", completedAt: "2026-12-01T10:05:00.000Z", items };
}

describe("zone A API", () => {
  it("only offers the questionnaires the doctor switched on", async () => {
    const { app, patient } = await setup(["a.daily-checkin"]);
    expect((await app.inject({ url: "/zone-a/questionnaires", headers: { authorization: patient } })).json()).toEqual([{ id: "daily-checkin", version: 1 }]);
    const r = await app.inject({ method: "POST", url: "/zone-a/questionnaires/symptom-report/next", headers: { authorization: patient }, payload: { sessionId: crypto.randomUUID(), items: [] } });
    expect(r.statusCode).toBe(403);
  });

  it("needs a patient login", async () => {
    const { app, doctor } = await setup();
    expect((await app.inject({ url: "/zone-a/responses" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/zone-a/responses", headers: { authorization: doctor } })).statusCode).toBe(401);
  });

  it("full flow: patient fills in a symptom report, both patient and doctor see it", async () => {
    const { app, patient, doctor, other } = await setup();
    const response = await fillIn(app, patient, "symptom-report");
    expect(response.items.map((i) => i.question.origin)).toEqual([...Array(7).fill("static"), "ai", "static"]);

    const sent = await app.inject({ method: "POST", url: "/zone-a/questionnaires/symptom-report/responses", headers: { authorization: patient }, payload: response });
    expect(sent.statusCode).toBe(201);

    const mine = (await app.inject({ url: "/zone-a/responses", headers: { authorization: patient } })).json<HistoryItem[]>();
    expect(mine).toHaveLength(1);
    const forDoctor = (await app.inject({ url: `/zone-a/patients/${patientId}/responses`, headers: { authorization: doctor } })).json<HistoryItem[]>();
    expect(forDoctor[0]!.response.items.find((i) => i.question.origin === "ai")!.question).toMatchObject({ ai: { model: "fake-nemotron", passageIds: ["diabetes-t2-signes-associes"] } });
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/responses`, headers: { authorization: other } })).statusCode).toBe(404);
  });

  it("refuses a response with a question the server never asked, or an old template", async () => {
    const { app, patient } = await setup();
    const response = await fillIn(app, patient, "daily-checkin");
    const tampered = structuredClone(response);
    tampered.items[0]!.question.text.fr = "Une autre question ?";
    const r1 = await app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: patient }, payload: tampered });
    expect(r1.statusCode).toBe(400);
    const r2 = await app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: patient }, payload: { ...response, templateVersion: 99 } });
    expect(r2.statusCode).toBe(409);
  });

  it("the doctor adds a one-off question: asked once, then switched off", async () => {
    const { app, patient, doctor, other } = await setup();
    const input = { target: "daily-checkin", once: true, question: { topic: "autres", text: { fr: "Avez-vous pu faire votre prise de sang ?" }, answer: { type: "yes-no" } } };
    expect((await app.inject({ method: "POST", url: `/zone-a/patients/${patientId}/questions`, headers: { authorization: other }, payload: input })).statusCode).toBe(404);
    const created = await app.inject({ method: "POST", url: `/zone-a/patients/${patientId}/questions`, headers: { authorization: doctor }, payload: input });
    expect(created.statusCode).toBe(201);
    const dq = created.json<DoctorQuestion>();

    const response = await fillIn(app, patient, "daily-checkin");
    expect(response.items.some((i) => i.question.origin === "doctor" && i.question.doctorQuestionId === dq.id)).toBe(true);
    await app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: patient }, payload: response });

    const after = (await app.inject({ url: `/zone-a/patients/${patientId}/questions`, headers: { authorization: doctor } })).json<DoctorQuestion[]>();
    expect(after[0]!.active).toBe(false);
    const again = await fillIn(app, patient, "daily-checkin");
    expect(again.items.some((i) => i.question.origin === "doctor")).toBe(false);
  });

  it("the doctor edits a question; invalid input is refused", async () => {
    const { app, doctor } = await setup();
    const input = { target: "symptom-report", once: false, question: { topic: "intensite", text: { fr: "Sur 10, la fatigue ?" }, answer: { type: "scale", min: 0, max: 10 } } };
    const dq = (await app.inject({ method: "POST", url: `/zone-a/patients/${patientId}/questions`, headers: { authorization: doctor }, payload: input })).json<DoctorQuestion>();
    const edited = await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/questions/${dq.id}`, headers: { authorization: doctor }, payload: { ...input, active: false } });
    expect(edited.json<DoctorQuestion>().active).toBe(false);
    const bad = await app.inject({ method: "POST", url: `/zone-a/patients/${patientId}/questions`, headers: { authorization: doctor }, payload: { ...input, question: { ...input.question, answer: { type: "scale", min: 5, max: 1 } } } });
    expect(bad.statusCode).toBe(400);
  });

  it("migrations run once", async () => {
    const { db } = await setup();
    expect(await migrateZoneA(db)).toEqual([]);
  });
});

describe("zone A summary route", () => {
  it("gives the doctor factual lines for their own patient only", async () => {
    const { app, patient, doctor, other } = await setup();
    const response = await fillIn(app, patient, "daily-checkin");
    await app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: patient }, payload: { ...response, completedAt: new Date().toISOString(), startedAt: new Date(Date.now() - 60_000).toISOString() } });
    const r = await app.inject({ url: `/zone-a/patients/${patientId}/summary?template=daily-checkin`, headers: { authorization: doctor } });
    expect(r.statusCode).toBe(200);
    expect(r.json<{ linesFr: string[] }>().linesFr.some((l) => l.includes("moyenne 4/10"))).toBe(true);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/summary`, headers: { authorization: other } })).statusCode).toBe(404);
  });
});
