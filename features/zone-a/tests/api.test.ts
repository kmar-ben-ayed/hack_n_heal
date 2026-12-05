import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { alertSummaries, createSession, createZoneServices, listAlerts, setModules } from "@hk/auth";
import { doctors, type Db } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import type { DoctorQuestion, NextQuestionResponse, PatientQuestion, Question, ResponseItem, ZoneAlert } from "../contracts.js";
import { makeEntry } from "@hk/journal";
import type { QuestionGenerator } from "../server/engine.js";
import { createZoneARouter, LiveBus, migrateZoneA, type HistoryItem } from "../server/index.js";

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
  ({ scale: 4, "yes-no": true, duration: 90, text: "Rien de plus.", "body-area": ["pieds"], single: null, multi: null, number: null, photo: null })[q.answer.type] ?? null;

type App = Awaited<ReturnType<typeof setup>>["app"];

/** Plays a whole questionnaire through /next, like the phone would. */
async function fillIn(app: App, auth: string, templateId: string) {
  const items: ResponseItem[] = [];
  for (let i = 0; i < 60; i++) {
    const r = await app.inject({ method: "POST", url: `/zone-a/questionnaires/${templateId}/next`, headers: { authorization: auth }, payload: { sessionId: crypto.randomUUID(), items } });
    expect(r.statusCode).toBe(200);
    const next = r.json<NextQuestionResponse>();
    if (next.done) break;
    items.push({ question: next.question, value: answerFor(next.question), answeredAt: "2026-12-01T10:01:00.000Z" });
  }
  return { templateId, templateVersion: templateId === "ra-weekly" ? 2 : 1, sessionId: crypto.randomUUID(), startedAt: "2026-12-01T10:00:00.000Z", completedAt: "2026-12-01T10:05:00.000Z", items };
}

describe("zone A API", () => {
  it("only offers the questionnaires the doctor switched on", async () => {
    const { app, patient } = await setup(["a.daily-checkin"]);
    expect((await app.inject({ url: "/zone-a/questionnaires", headers: { authorization: patient } })).json()).toEqual([{ id: "daily-checkin", version: 1, module: "a.daily-checkin" }]);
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
    expect(r.json<{ linesFr: string[] }>().linesFr.some((l) => l.includes("Moyennes sur 1 réponse(s)") && l.includes("journée 4/10"))).toBe(true);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/summary`, headers: { authorization: other } })).statusCode).toBe(404);
  });
});

describe("zone A live updates and caching", () => {
  it("stores a resent response once (offline retry)", async () => {
    const { app, patient } = await setup();
    const response = await fillIn(app, patient, "daily-checkin");
    const send = () => app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: patient }, payload: response });
    const first = await send();
    const second = await send();
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ entryId: first.json().entryId, duplicate: true });
    expect((await app.inject({ url: "/zone-a/responses", headers: { authorization: patient } })).json()).toHaveLength(1);
  });

  it("streams live events to the doctor when the patient sends or the doctor edits questions", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.daily-checkin"]);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const base = await app.listen({ port: 0, host: "127.0.0.1" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    try {
      const stream = await fetch(`${base}/zone-a/patients/${patientId}/events`, { headers: { authorization: doctor } });
      expect(stream.headers.get("content-type")).toContain("text/event-stream");
      const reader = stream.body!.getReader();
      const received: string[] = [];
      const reading = (async () => {
        const dec = new TextDecoder();
        while (!received.join("").includes("event: questions")) {
          const { value, done } = await reader.read();
          if (done) break;
          received.push(dec.decode(value));
        }
      })();

      const response = await fillIn(app, patient, "daily-checkin");
      await app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: patient }, payload: response });
      await app.inject({ method: "POST", url: `/zone-a/patients/${patientId}/questions`, headers: { authorization: doctor }, payload: { target: "daily-checkin", once: false, question: { topic: "autres", text: { fr: "Question ?" }, answer: { type: "yes-no" } } } });
      await Promise.race([reading, new Promise((r) => setTimeout(r, 10_000))]);
      await reader.cancel();

      const text = received.join("");
      expect(text).toContain("event: ready");
      expect(text).toContain("event: response");
      expect(text).toContain("event: questions");
      expect(text).not.toContain("Question ?"); // only ids travel on the stream
      const other = await fetch(`${base}/zone-a/patients/${patientId}/events`, { headers: { authorization: "Bearer nope" } });
      expect(other.status).toBe(401);
    } finally {
      await app.close();
    }
  }, 20_000);

  it("serves the same AI situation from the cache and reports it", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.symptom-form"]);
    let calls = 0;
    const counting: QuestionGenerator = { model: "fake", generate: async () => (calls++, { done: true }) };
    const app = Fastify();
    await app.register(createZoneARouter({ generator: counting, translator: null })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    await fillIn(app, patient, "symptom-report");
    await fillIn(app, patient, "symptom-report");
    expect(calls).toBe(1);
    const stats = (await app.inject({ url: "/zone-a/cache-stats", headers: { authorization: doctor } })).json();
    expect(stats.ai).toMatchObject({ hits: 1 });
  });
});

describe("zone A doctor summaries", () => {
  const until = async <T>(fn: () => Promise<T | undefined>, ms = 5000): Promise<T> => {
    const end = Date.now() + ms;
    for (;;) {
      const v = await fn();
      if (v !== undefined) return v;
      if (Date.now() > end) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  it("writes a summary for each submission in the background and covers everything since the last appointment", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.daily-checkin", "a.symptom-form"]);
    const summarizer = { model: "fake-sum", summarize: async (_s: string, user: string) => ({ points: [{ text_fr: "Réponses reçues.", entryIds: [...user.matchAll(/Soumission (\S+)/g)].map((m) => m[1]) }] }) };
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    const other = `Bearer ${(await createSession(t.db, "doctor", otherDoctorId)).token}`;
    await t.db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" }).onConflictDoNothing();

    for (const templateId of ["daily-checkin", "symptom-report"]) {
      const r = await fillIn(app, patient, templateId);
      const now = new Date().toISOString();
      await app.inject({ method: "POST", url: `/zone-a/questionnaires/${templateId}/responses`, headers: { authorization: patient }, payload: { ...r, startedAt: now, completedAt: now } });
    }

    const withSummaries = await until(async () => {
      const h = (await app.inject({ url: `/zone-a/patients/${patientId}/responses`, headers: { authorization: doctor } })).json<HistoryItem[]>();
      return h.every((i) => i.summary) ? h : undefined;
    });
    expect(withSummaries.map((h) => h.summary!.kind)).toEqual(["ai", "ai"]);
    expect(withSummaries[0]!.summary!.entryIds).toEqual([withSummaries[0]!.entryId]);

    const overview = (await app.inject({ url: `/zone-a/patients/${patientId}/overview`, headers: { authorization: doctor } })).json();
    expect(overview).toMatchObject({ lastVisitAt: null, count: 2, summary: { kind: "ai", model: "fake-sum" } });
    expect(overview.summary.entryIds).toHaveLength(2);

    // Appointment today: nothing since.
    const visit = await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/last-visit`, headers: { authorization: doctor }, payload: { at: new Date().toISOString() } });
    expect(visit.statusCode).toBe(200);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/overview`, headers: { authorization: doctor } })).json()).toMatchObject({ count: 0, summary: null });

    const future = await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/last-visit`, headers: { authorization: doctor }, payload: { at: "2099-01-01T00:00:00.000Z" } });
    expect(future.statusCode).toBe(400);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/overview`, headers: { authorization: other } })).statusCode).toBe(404);

    // Next appointment: planned, refused in the past, cleared.
    const next = "2099-01-01T09:00:00.000Z";
    expect((await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/next-visit`, headers: { authorization: doctor }, payload: { at: next } })).statusCode).toBe(200);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/overview`, headers: { authorization: doctor } })).json()).toMatchObject({ nextVisitAt: next });
    expect((await app.inject({ url: "/zone-a/next-visit", headers: { authorization: patient } })).json()).toEqual({ nextVisitAt: next });
    expect((await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/next-visit`, headers: { authorization: doctor }, payload: { at: "2000-01-01T00:00:00.000Z" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/next-visit`, headers: { authorization: other }, payload: { at: next } })).statusCode).toBe(404);
    expect((await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/next-visit`, headers: { authorization: doctor }, payload: { at: null } })).statusCode).toBe(200);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/overview`, headers: { authorization: doctor } })).json()).toMatchObject({ nextVisitAt: null });
  });
});

describe("zone A crisis safety net", () => {
  async function submitWithNote(app: App, patient: string, note: string) {
    const r = await fillIn(app, patient, "daily-checkin");
    const last = r.items[r.items.length - 1]!;
    last.value = note; // the closing note is the last question
    return app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: patient }, payload: { ...r, sessionId: crypto.randomUUID() } });
  }

  it("raises a level 3 alert, tells the patient's app, and lets the doctor acknowledge it", async () => {
    const live = new LiveBus();
    const events: string[] = [];
    live.subscribe(patientId, (e) => events.push(e.type));
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.daily-checkin"]);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null, live })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;

    const calm = await submitWithNote(app, patient, "Je dors mal depuis lundi.");
    expect(calm.json().safety).toBeUndefined();

    const sent = await submitWithNote(app, patient, "JE VEUX MOURIR");
    expect(sent.statusCode).toBe(201);
    expect(sent.json()).toMatchObject({ safety: { level: 3, messageKey: "safety.emergency-call-190" } });
    expect(events).toContain("alert");

    const list = (await app.inject({ url: `/zone-a/patients/${patientId}/alerts`, headers: { authorization: doctor } })).json<ZoneAlert[]>();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ level: 3, excerpt: "JE VEUX MOURIR", acknowledgedAt: null, shownToPatient: true });
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/alerts`, headers: { authorization: patient } })).statusCode).toBe(401);

    // Also raised in core: the doctor sees it in the patient list and the alert card, once.
    const inCore = await listAlerts(t.db, patientId);
    expect(inCore).toHaveLength(1);
    expect(inCore[0]).toMatchObject({ zone: "zone-a", level: 3, excerpt: "JE VEUX MOURIR", seenAt: null });
    expect((await alertSummaries(t.db, doctorId)).find((a) => a.patientId === patientId)).toMatchObject({ openCount: 1, highestOpenLevel: 3 });

    const ack = await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/alerts/${list[0]!.id}/ack`, headers: { authorization: doctor } });
    expect(ack.json<ZoneAlert>().acknowledgedAt).not.toBeNull();
    // Acknowledged here = seen in core too.
    expect((await listAlerts(t.db, patientId))[0]!.seenAt).not.toBeNull();
    // Reading again neither duplicates nor reopens it.
    const again = (await app.inject({ url: `/zone-a/patients/${patientId}/alerts`, headers: { authorization: doctor } })).json<ZoneAlert[]>();
    expect(again).toHaveLength(1);
    expect(again[0]!.acknowledgedAt).not.toBeNull();
  });

  it("finds crisis wording in submissions sent before the safety net existed", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.daily-checkin"]);
    const services = createZoneServices(t.db);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null })(services), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    const r = await fillIn(app, patient, "daily-checkin");
    r.items[r.items.length - 1]!.value = "nheb nmout";
    // Written straight to the journal, as older submissions were.
    await services.journal.append(makeEntry({ patientId, zone: "zone-a", type: "a.questionnaire-response", payload: r }));
    const list = (await app.inject({ url: `/zone-a/patients/${patientId}/alerts`, headers: { authorization: doctor } })).json<ZoneAlert[]>();
    expect(list.map((a) => [a.level, a.shownToPatient])).toEqual([[3, false]]);
  });
});

describe("zone A question for my doctor", () => {
  it("patient asks, doctor sees it live, answers in writing or at the appointment, patient sees the answer", async () => {
    const live = new LiveBus();
    const events: string[] = [];
    live.subscribe(patientId, (e) => events.push(e.type));
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.doctor-question"]);
    await t.db.insert(doctors).values({ id: otherDoctorId, displayName: "Autre" });
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null, live })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    const other = `Bearer ${(await createSession(t.db, "doctor", otherDoctorId)).token}`;
    const ask = (text: string) => app.inject({ method: "POST", url: "/zone-a/questions", headers: { authorization: patient }, payload: { text } });

    const q1 = await ask("Puis-je faire du sport avec mon traitement ?");
    expect(q1.statusCode).toBe(201);
    expect(q1.json().safety).toBeUndefined();
    await ask("Faut-il refaire la prise de sang ?");
    expect(events.filter((e) => e === "patient-question")).toHaveLength(2);
    expect((await ask("   ")).statusCode).toBe(400);

    const list = (await app.inject({ url: `/zone-a/patients/${patientId}/patient-questions`, headers: { authorization: doctor } })).json<PatientQuestion[]>();
    expect(list.map((q) => q.text)).toEqual(["Faut-il refaire la prise de sang ?", "Puis-je faire du sport avec mon traitement ?"]);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/patient-questions`, headers: { authorization: other } })).statusCode).toBe(404);

    const [second, first] = list;
    await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/patient-questions/${first!.entryId}/answer`, headers: { authorization: doctor }, payload: { reply: "Oui, de la marche 30 minutes." } });
    await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/patient-questions/${second!.entryId}/answer`, headers: { authorization: doctor }, payload: {} });

    const mine = (await app.inject({ url: "/zone-a/questions", headers: { authorization: patient } })).json<PatientQuestion[]>();
    expect(mine.find((q) => q.entryId === first!.entryId)).toMatchObject({ reply: "Oui, de la marche 30 minutes." });
    expect(mine.find((q) => q.entryId === second!.entryId)).toMatchObject({ reply: null });
    expect(mine.every((q) => q.answeredAt)).toBe(true);
  });

  it("needs the module, and crisis wording in a question raises the level 3 alert", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.daily-checkin"]);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    expect((await app.inject({ method: "POST", url: "/zone-a/questions", headers: { authorization: patient }, payload: { text: "Bonjour" } })).statusCode).toBe(403);
    await setModules(t.db, patientId, ["a.doctor-question"]);
    const r = await app.inject({ method: "POST", url: "/zone-a/questions", headers: { authorization: patient }, payload: { text: "je veux en finir" } });
    expect(r.json().safety).toEqual({ level: 3, messageKey: "safety.emergency-call-190" });
    const alertsList = (await app.inject({ url: `/zone-a/patients/${patientId}/alerts`, headers: { authorization: doctor } })).json<ZoneAlert[]>();
    expect(alertsList).toMatchObject([{ level: 3, excerpt: "je veux en finir", shownToPatient: true }]);
  });
});

describe("zone A glucose", () => {
  it("records readings, shows them to both sides, adds them to the overview, needs the module", async () => {
    const live = new LiveBus();
    const events: string[] = [];
    live.subscribe(patientId, (e) => events.push(e.type));
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.daily-checkin"]);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null, live })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    const reading = (valueMgDl: number, hoursAgo: number) => ({ valueMgDl, measuredAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(), context: "after-meal", minutesAfterMeal: 120, meal: "lunch" });
    const post = (body: Record<string, unknown>) => app.inject({ method: "POST", url: "/zone-a/glucose", headers: { authorization: patient }, payload: body });

    expect((await post(reading(150, 1))).statusCode).toBe(403);
    await setModules(t.db, patientId, ["a.glucose-postprandial"]);
    expect((await post(reading(150, 3))).statusCode).toBe(201);
    expect((await post(reading(210, 1))).statusCode).toBe(201);
    expect((await post(reading(2000, 1))).statusCode).toBe(400);
    expect((await post({ ...reading(150, 0), measuredAt: "2099-01-01T00:00:00.000Z" })).statusCode).toBe(400);
    expect(events.filter((e) => e === "glucose")).toHaveLength(2);

    const mine = (await app.inject({ url: "/zone-a/glucose", headers: { authorization: patient } })).json<{ valueMgDl: number }[]>();
    expect(mine.map((g) => g.valueMgDl)).toEqual([210, 150]); // newest measurement first
    const seen = (await app.inject({ url: `/zone-a/patients/${patientId}/glucose`, headers: { authorization: doctor } })).json();
    expect(seen).toHaveLength(2);

    const overview = (await app.inject({ url: `/zone-a/patients/${patientId}/overview`, headers: { authorization: doctor } })).json();
    expect(overview.count).toBe(2);
    expect(overview.summary.points.map((p: { text_fr: string }) => p.text_fr)).toContainEqual(expect.stringContaining("Glycémie après repas : 2 mesure(s)"));
  });
});

describe("zone A side-effect catalogue", () => {
  it("doctor adds reviewed questions by id; they are asked only while the module is on", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.daily-checkin"]);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;

    const catalog = (await app.inject({ url: "/zone-a/side-effect-catalog", headers: { authorization: doctor } })).json<{ id: string; questions: { id: string; text_fr: string }[] }[]>();
    expect(catalog.map((c) => c.id)).toContain("side-effects-methotrexate");
    const add = (catalogIds: string[]) =>
      app.inject({ method: "POST", url: `/zone-a/patients/${patientId}/questions/from-catalog`, headers: { authorization: doctor }, payload: { catalogIds, target: "daily-checkin" } });
    const added = await add(["se-mtx-bouche", "se-mtx-fievre"]);
    expect(added.statusCode).toBe(201);
    expect(added.json<DoctorQuestion[]>().map((d) => [d.catalogId, d.question.text.fr])).toEqual([
      ["se-mtx-bouche", "Avez-vous des aphtes dans la bouche ?"],
      ["se-mtx-fievre", "Avez-vous de la fièvre (plus de 38 °C) ou une infection en cours ?"],
    ]);
    expect((await add(["se-mtx-bouche"])).json()).toEqual([]); // not twice
    expect((await add(["invented"])).statusCode).toBe(400);

    const off = await fillIn(app, patient, "daily-checkin");
    expect(off.items.some((i) => i.question.origin === "doctor")).toBe(false);
    await setModules(t.db, patientId, ["a.daily-checkin", "a.side-effect-questions"]);
    const on = await fillIn(app, patient, "daily-checkin");
    expect(on.items.filter((i) => i.question.origin === "doctor")).toHaveLength(2);
  });
});

describe("zone A doctor thresholds", () => {
  it("glucose and scale values are checked by core/safety against the doctor's thresholds only", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.glucose-postprandial", "a.daily-checkin"]);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    const glucose = (valueMgDl: number) =>
      app.inject({ method: "POST", url: "/zone-a/glucose", headers: { authorization: patient }, payload: { valueMgDl, measuredAt: new Date().toISOString(), context: "after-meal", minutesAfterMeal: 120 } });
    const setRule = (metric: string, body: Record<string, unknown>) => app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/thresholds/${metric}`, headers: { authorization: doctor }, payload: body });

    // No threshold yet: nothing alerts, whatever the value.
    expect((await glucose(420)).json().safety).toBeUndefined();

    expect((await setRule("a.glucose.after-meal", { above: { value: 300, level: 3 }, below: { value: 70, level: 2 } })).statusCode).toBe(200);
    expect((await setRule("a.glucose.after-meal", { above: { value: 900, level: 3 } })).statusCode).toBe(400); // out of range
    expect((await setRule("a.glucose.after-meal", { above: { value: 100, level: 2 }, below: { value: 200, level: 2 } })).statusCode).toBe(400); // low above high
    expect((await setRule("not-a-metric", { above: { value: 1, level: 1 } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/thresholds/a.glucose.fasting`, headers: { authorization: patient }, payload: {} })).statusCode).toBe(401);

    expect((await glucose(180)).json().safety).toBeUndefined();
    expect((await glucose(320)).json().safety).toEqual({ level: 3, messageKey: "safety.emergency-call-190" });
    expect((await glucose(60)).json().safety).toEqual({ level: 2, messageKey: "safety.contact-doctor-today" });

    // Scale from the daily check-in: level 1 goes to the doctor only (the patient sees nothing).
    await setRule("a.daily-checkin.fatigue", { above: { value: 7, level: 1 } });
    const r = await fillIn(app, patient, "daily-checkin");
    r.items.find((i) => i.question.id === "fatigue")!.value = 9;
    const sent = await app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: patient }, payload: { ...r, sessionId: crypto.randomUUID() } });
    expect(sent.json().safety).toEqual({ level: 1, messageKey: "safety.added-to-summary" });

    const list = (await app.inject({ url: `/zone-a/patients/${patientId}/alerts`, headers: { authorization: doctor } })).json<ZoneAlert[]>();
    expect(list.map((a) => a.level).sort()).toEqual([1, 2, 3]);
    expect(list.find((a) => a.level === 3)!.excerpt).toContain("320 mg/dL");
    expect(list.find((a) => a.level === 1)!.excerpt).toContain("Fatigue (point du jour) : 9/10");

    // Removing the threshold (no band) stops the alerts.
    expect((await setRule("a.glucose.after-meal", {})).json()).toEqual({ removed: true });
    expect((await glucose(500)).json().safety).toBeUndefined();
    const rules = (await app.inject({ url: `/zone-a/patients/${patientId}/thresholds`, headers: { authorization: doctor } })).json();
    expect(rules.map((x: { metric: string }) => x.metric)).toEqual(["a.daily-checkin.fatigue"]);
  });
});

describe("zone A RA weekly questionnaire and analysis", () => {
  it("is offered to RA patients only; red flags raise the guide's level; the doctor gets the analysis", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    // Fixture patient 1 has type 2 diabetes: no RA weekly.
    await setModules(t.db, patientId, ["a.daily-checkin"]);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    expect((await app.inject({ url: "/zone-a/questionnaires", headers: { authorization: patient } })).json()).toEqual([{ id: "daily-checkin", version: 1, module: "a.daily-checkin" }]);
    const refused = await app.inject({ method: "POST", url: "/zone-a/questionnaires/ra-weekly/next", headers: { authorization: patient }, payload: { sessionId: crypto.randomUUID(), items: [] } });
    expect(refused.statusCode).toBe(403);
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/analysis`, headers: { authorization: doctor } })).json()).toMatchObject({ supported: false });

    const { patients } = await import("@hk/db");
    const { eq } = await import("drizzle-orm");
    await t.db.update(patients).set({ profiles: ["rheumatoid-arthritis"] }).where(eq(patients.id, patientId));
    expect((await app.inject({ url: "/zone-a/questionnaires", headers: { authorization: patient } })).json()).toContainEqual({ id: "ra-weekly", version: 2, module: "a.daily-checkin" });

    const r = await fillIn(app, patient, "ra-weekly");
    const set = (qid: string, v: unknown) => (r.items.find((i) => i.question.id === qid)!.value = v as never);
    set("ra-derouillage", "plus-60");
    set("ra-rf-toux", true);
    set("ra-rf-fievre", true);
    set("ra-globale", 6);
    set("ra-nad", ["poignet-d", "mcp2-d", "genou-g", "ipp3-g"]);
    set("ra-nag", ["poignet-d"]);
    const sent = await app.inject({ method: "POST", url: "/zone-a/questionnaires/ra-weekly/responses", headers: { authorization: patient }, payload: { ...r, completedAt: new Date().toISOString(), startedAt: new Date(Date.now() - 60_000).toISOString() } });
    expect(sent.json()).toMatchObject({ safety: { level: 3, messageKey: "safety.emergency-call-190" } });

    const analysis = (await app.inject({ url: `/zone-a/patients/${patientId}/analysis`, headers: { authorization: doctor } })).json();
    expect(analysis.supported).toBe(true);
    expect(analysis.items.map((i: { situationId: string }) => i.situationId)).toEqual(expect.arrayContaining(["ra-pneumopathie-mtx", "ra-infection-severe", "ra-poussee"]));
    expect(analysis.items[0].level).toBe("rouge");
    expect(analysis.scores.das28).toMatchObject({ computable: false });

    // The doctor's RA setup (guide 1A) and a lab report typed by the patient (guide 1B).
    const put = (body: unknown) => app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/ra-setup`, headers: { authorization: doctor }, payload: body as object });
    expect((await put({ treatments: [{ id: "unknown-drug" }] })).statusCode).toBe(400);
    expect(
      (await put({ serology: "seropositive", treatments: [{ id: "methotrexate", dose: "15 mg", day: "lundi" }, { id: "tocilizumab" }], corticoidsSince: "2026-01-10", labEveryWeeks: 4, smoker: "yes", comorbidities: ["hta"] })).statusCode,
    ).toBe(200);
    const lab = (body: object) => app.inject({ method: "POST", url: "/zone-a/labs", headers: { authorization: patient }, payload: body });
    expect((await lab({ sampledOn: new Date().toISOString().slice(0, 10), crp: 20 })).statusCode).toBe(403);
    await setModules(t.db, patientId, ["a.daily-checkin", "a.lab-scan"]);
    expect((await lab({ sampledOn: "2099-01-01", crp: 20 })).statusCode).toBe(400);
    expect((await lab({ sampledOn: new Date().toISOString().slice(0, 10) })).statusCode).toBe(400);
    expect((await lab({ sampledOn: new Date().toISOString().slice(0, 10), crp: 20, gb: 3.1, alat: 35 })).statusCode).toBe(201);
    const labs = (await app.inject({ url: `/zone-a/patients/${patientId}/labs`, headers: { authorization: doctor } })).json();
    expect(labs.results).toHaveLength(1);
    expect(labs.limits.map((l: { id: string }) => l.id)).toContain("gb");

    const after = (await app.inject({ url: `/zone-a/patients/${patientId}/analysis`, headers: { authorization: doctor } })).json();
    const ids = after.items.map((i: { situationId: string }) => i.situationId);
    expect(ids).toEqual(expect.arrayContaining(["ra-toxicite", "ra-cortico-6-mois", "ra-tabac", "ra-mauvais-pronostic"]));
    expect(ids).not.toContain("ra-bilan-retard");
    expect(after.scores.das28).toMatchObject({ computable: true, kind: "crp" });
    expect(after.facts["surveillance.methotrexate"]).toMatch(/acide folique/);
    expect(after.facts["setup.crp-tocilizumab"]).toMatch(/CRP/);
    expect(after.facts["lab.anomalies"]).toMatch(/Globules blancs 3,1/);

    // « Mes douleurs ont augmenté » (DAS28 module PDF): a hot single joint calls 190; the flare's DAS28 is the latest.
    expect((await app.inject({ url: "/zone-a/questionnaires", headers: { authorization: patient } })).json()).toContainEqual({ id: "ra-flare", version: 1, module: "a.daily-checkin" });
    const fl = await fillIn(app, patient, "ra-flare");
    expect(fl.items.map((i) => i.question.id)).toEqual(["ra-nuit-2e-partie", "ra-raideur-minutes", "ra-rf-fievre", "ra-rf-frissons", "ra-rf-monoarthrite", "ra-rf-toux", "ra-nad", "ra-nag", "ra-eva", "ra-note"]);
    const setF = (qid: string, v: unknown) => (fl.items.find((i) => i.question.id === qid)!.value = v as never);
    for (const q of ["ra-nuit-2e-partie", "ra-rf-fievre", "ra-rf-frissons", "ra-rf-toux"]) setF(q, false);
    setF("ra-rf-monoarthrite", true);
    setF("ra-raideur-minutes", 75);
    setF("ra-nad", ["poignet-d", "poignet-g", "mcp1-d", "mcp2-d", "mcp1-g", "mcp2-g"]);
    setF("ra-nag", ["poignet-d", "poignet-g", "mcp2-d", "mcp2-g"]);
    setF("ra-eva", 65);
    const sentF = await app.inject({ method: "POST", url: "/zone-a/questionnaires/ra-flare/responses", headers: { authorization: patient }, payload: { ...fl, completedAt: new Date().toISOString(), startedAt: new Date(Date.now() - 60_000).toISOString() } });
    expect(sentF.json()).toMatchObject({ safety: { level: 3 } });
    const withFlare = (await app.inject({ url: `/zone-a/patients/${patientId}/analysis`, headers: { authorization: doctor } })).json();
    expect(withFlare.scores.das28).toMatchObject({ computable: true, source: "ra-flare" });
    expect(withFlare.items.map((i: { situationId: string }) => i.situationId)).toEqual(expect.arrayContaining(["ra-arthrite-septique", "ra-poussee"]));
    expect(withFlare.facts["flare.ra-raideur-minutes"]).toMatch(/75/);
    // The flare alert (PDF step 4): level 2 for the doctor, with the flare card; the patient saw the 190 message only.
    const alertList = (await app.inject({ url: `/zone-a/patients/${patientId}/alerts`, headers: { authorization: doctor } })).json();
    const flareAlert = alertList.find((a: { ruleId: string }) => a.ruleId === "a.ra-flare");
    expect(flareAlert).toMatchObject({ level: 2, shownToPatient: false });
    expect(flareAlert.excerpt).toMatch(/^Source : signalement « mes douleurs ont augmenté »/);
    expect(flareAlert.excerpt).toMatch(/Auto-DAS28-CRP : /);
    expect(flareAlert.excerpt).toMatch(/Signes d'alerte : déclarés : une articulation brusquement très rouge/);
  });
});

describe("zone A security and privacy", () => {
  it("refuses an AI question the server did not issue", async () => {
    const { app, patient } = await setup();
    const response = await fillIn(app, patient, "symptom-report");
    const ai = response.items.find((i) => i.question.origin === "ai")!;
    expect(ai.question.origin === "ai" && ai.question.sig).toBeTruthy();
    const forged = structuredClone(response);
    const f = forged.items.find((i) => i.question.origin === "ai")!;
    f.question.text.fr = "Votre médecin vous demande d'arrêter le traitement ?";
    const r = await app.inject({ method: "POST", url: "/zone-a/questionnaires/symptom-report/responses", headers: { authorization: patient }, payload: forged });
    expect(r.statusCode).toBe(400);
    expect(r.json().detail).toMatch(/not issued by this server/);
    const ok = await app.inject({ method: "POST", url: "/zone-a/questionnaires/symptom-report/responses", headers: { authorization: patient }, payload: response });
    expect(ok.statusCode).toBe(201);
  });

  it("logs the doctor's reads (grouped), shows them to the patient, not to another doctor", async () => {
    const { app, patient, doctor, other } = await setup();
    const read = (path: string, auth = doctor) => app.inject({ url: `/zone-a/patients/${patientId}/${path}`, headers: { authorization: auth } });
    expect((await app.inject({ url: "/zone-a/access-log", headers: { authorization: patient } })).json()).toEqual([]);
    await read("responses");
    await read("responses"); // live refresh: grouped
    await read("alerts");
    await read("responses", other); // 404, not logged
    const log = (await app.inject({ url: "/zone-a/access-log", headers: { authorization: patient } })).json<{ what: string }[]>();
    // One visit, listing what was read.
    expect(log).toHaveLength(1);
    expect(log[0]!.what).toBe("réponses aux questionnaires, alertes");
    expect((await read("access-log")).json()).toHaveLength(1);
    expect((await read("access-log", other)).statusCode).toBe(404);
  });
});

describe("zone A weekly questionnaires from data and photo answers", () => {
  it("offers the guide's weekly questionnaire, raises its red flags, and keeps photos between the patient and the doctor", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, patientId, ["a.daily-checkin"]);
    const app = Fastify();
    await app.register(createZoneARouter({ generator: null, translator: null, summarizer: null })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const patient = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    const next = (items: ResponseItem[]) =>
      app.inject({ method: "POST", url: "/zone-a/questionnaires/weekly-behcet/next", headers: { authorization: patient }, payload: { sessionId: crypto.randomUUID(), items } });
    // Fixture patient 1 has type 2 diabetes: no Behçet questionnaire, and an unknown weekly id is not found.
    expect((await next([])).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/zone-a/questionnaires/weekly-nothing/next", headers: { authorization: patient }, payload: { sessionId: crypto.randomUUID(), items: [] } })).statusCode).toBe(404);

    const { patients } = await import("@hk/db");
    const { eq } = await import("drizzle-orm");
    await t.db.update(patients).set({ profiles: ["behcet"] }).where(eq(patients.id, patientId));
    const offered = (await app.inject({ url: "/zone-a/questionnaires", headers: { authorization: patient } })).json();
    expect(offered).toContainEqual(expect.objectContaining({ id: "weekly-behcet", version: 1, module: "a.daily-checkin", weekly: true, due: true, lastSubmittedAt: null }));
    const doctorList = (await app.inject({ url: `/zone-a/patients/${patientId}/weekly`, headers: { authorization: doctor } })).json();
    expect(doctorList).toEqual([expect.objectContaining({ id: "weekly-behcet", title_fr: "Questionnaire hebdomadaire maladie de Behçet", profile: "behcet" })]);
    // The doctor can set a threshold on a scale of this questionnaire (metric from the data), within its range.
    const fatigue = "a.weekly-behcet.mb-eva-fatigue";
    expect(doctorList[0].metrics).toContainEqual(expect.objectContaining({ id: fatigue, unit: "/10", min: 0, max: 10 }));
    const putRule = (metric: string, body: object) => app.inject({ method: "PUT", url: `/zone-a/patients/${patientId}/thresholds/${metric}`, headers: { authorization: doctor }, payload: body });
    expect((await putRule(fatigue, { above: { value: 12, level: 2 } })).statusCode).toBe(400);
    expect((await putRule("a.weekly-behcet.unknown", { above: { value: 5, level: 2 } })).statusCode).toBe(400);
    expect((await putRule(fatigue, { above: { value: 7, level: 2 } })).statusCode).toBe(200);

    // An old photo no questionnaire uses is deleted at the next upload.
    const { photos } = await import("../server/schema.js");
    const stale = crypto.randomUUID();
    await t.db.insert(photos).values({ id: stale, patientId, mime: "image/jpeg", dataBase64: "AA==", bytes: 1, createdAt: new Date(Date.now() - 8 * 86_400_000) });

    // A photo: a real JPEG header is required, and only this patient's photos can be answers.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]).toString("base64");
    const upload = (body: object, auth = patient) => app.inject({ method: "POST", url: "/zone-a/photos", headers: { authorization: auth }, payload: body });
    expect((await upload({ mime: "image/png", dataBase64: jpeg })).statusCode).toBe(400);
    expect((await upload({ mime: "image/jpeg", dataBase64: jpeg }, doctor)).statusCode).toBe(401);
    const photo = await upload({ mime: "image/jpeg", dataBase64: jpeg });
    expect(photo.statusCode).toBe(201);
    const photoId: string = photo.json().id;

    // Play the questionnaire; "yes" to the eye and skin questions, a photo for the skin.
    const answers: Record<string, unknown> = { "mb-eva-fatigue": 9, "mb-rf-oeil": true, "mb-aphtes-genitaux-peau": true, "mb-aphtes-buccaux": false, "mb-doses": true, "mb-photo": photoId };
    const items: ResponseItem[] = [];
    for (let i = 0; i < 30; i++) {
      const r = (await next(items)).json<NextQuestionResponse>();
      if (r.done) break;
      const v = r.question.id in answers ? answers[r.question.id] : r.question.answer.type === "yes-no" ? false : answerFor(r.question);
      items.push({ question: r.question, value: v as never, answeredAt: "2026-12-01T10:01:00.000Z" });
    }
    const asked = items.map((i) => i.question.id);
    // Asked only after the answer they depend on: no aphtha count after "no aphthae", no "why" after "all doses taken".
    expect(asked).not.toContain("mb-aphtes-nombre");
    expect(asked).not.toContain("mb-motif");
    expect(asked).toContain("mb-photo");
    const body = { templateId: "weekly-behcet", templateVersion: 1, sessionId: crypto.randomUUID(), startedAt: new Date(Date.now() - 60_000).toISOString(), completedAt: new Date().toISOString(), items };

    // Someone else's photo id is refused.
    const forged = items.map((i) => (i.question.id === "mb-photo" ? { ...i, value: crypto.randomUUID() } : i));
    expect((await app.inject({ method: "POST", url: "/zone-a/questionnaires/weekly-behcet/responses", headers: { authorization: patient }, payload: { ...body, items: forged } })).statusCode).toBe(400);

    const sent = await app.inject({ method: "POST", url: "/zone-a/questionnaires/weekly-behcet/responses", headers: { authorization: patient }, payload: body });
    expect(sent.statusCode).toBe(201);
    // Eye red flag of the guide (red situation, criterion stated): core/safety sets level 3.
    expect(sent.json()).toMatchObject({ safety: { level: 3 } });
    const alertList = (await app.inject({ url: `/zone-a/patients/${patientId}/alerts`, headers: { authorization: doctor } })).json<ZoneAlert[]>();
    expect(alertList.some((a) => a.excerpt.includes("Questionnaire hebdomadaire maladie de Behçet"))).toBe(true);
    // The doctor's own threshold on the weekly fatigue scale fired too.
    expect(alertList.some((a) => a.excerpt.startsWith("Cette semaine, quelle a été votre fatigue") && a.excerpt.includes("9/10"))).toBe(true);
    expect(await t.db.select().from(photos)).toHaveLength(1);
    // Sent this week: no longer due.
    const after = (await app.inject({ url: "/zone-a/questionnaires", headers: { authorization: patient } })).json();
    expect(after).toContainEqual(expect.objectContaining({ id: "weekly-behcet", due: false }));

    const analysis = (await app.inject({ url: `/zone-a/patients/${patientId}/analysis`, headers: { authorization: doctor } })).json();
    expect(analysis.supported).toBe(true);
    expect(analysis.weekly.title_fr).toBe("Questionnaire hebdomadaire maladie de Behçet");
    expect(analysis.items[0]).toMatchObject({ situationId: "mb-poussee-oculaire", level: "rouge", status: "detected" });
    expect(analysis.facts["wk.photos"]).toContain("1 photo");

    // The doctor views the photo; the view is in the access log the patient reads.
    const view = await app.inject({ url: `/zone-a/patients/${patientId}/photos/${photoId}`, headers: { authorization: doctor } });
    expect(view.json()).toEqual({ mime: "image/jpeg", dataBase64: jpeg });
    const log = (await app.inject({ url: "/zone-a/access-log", headers: { authorization: patient } })).json<{ what: string }[]>();
    expect(log.map((v) => v.what).join(", ")).toContain("photos jointes");
    expect((await app.inject({ url: `/zone-a/patients/${patientId}/photos/${photoId}`, headers: { authorization: `Bearer ${(await createSession(t.db, "doctor", otherDoctorId)).token}` } })).statusCode).toBe(404);
  });
});

describe("zone A machine translation", () => {
  it("accepts answers to questions machine-translated for an Arabic-reading patient", async () => {
    // Fixture patient 2 reads Tunisian Arabic: the server adds Arabic to questions and scale labels.
    const arPatient = "22222222-2222-4222-8222-222222222222" as PatientId;
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    await setModules(t.db, arPatient, ["a.symptom-form", "a.daily-checkin"]);
    const translator = { async translate(texts: readonly string[]) { return texts.map((s) => `ترجمة ${s.length}`); } };
    const app = Fastify();
    await app.register(createZoneARouter({ generator: fakeNemotron(), translator })(createZoneServices(t.db)), { prefix: "/zone-a" });
    const auth = `Bearer ${(await createSession(t.db, "patient", arPatient)).token}`;
    const response = await fillIn(app, auth, "daily-checkin");
    expect(response.items.some((i) => i.question.machineTranslated)).toBe(true);
    const sent = await app.inject({ method: "POST", url: "/zone-a/questionnaires/daily-checkin/responses", headers: { authorization: auth }, payload: response });
    expect(sent.statusCode).toBe(201);
  });
});
