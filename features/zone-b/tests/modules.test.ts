import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, listAlerts, setModules } from "@hk/auth";
import { createTestDb } from "@hk/db/testing";
import { createPostgresJournal } from "@hk/journal";
import type { EmergencyCardResponse, InjectionSitesResponse, PhotoReading, PlanResponse, Proposal, SickDayReportResponse, SideEffectsResponse } from "../contracts.js";
import { createZoneBRouter, phoneItems, sideEffectSummary } from "../server/index.js";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

// Fixture rows: patient 1 is followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const PRED = "00000000-0000-4000-8000-00000000000c";
const HCQ = "00000000-0000-4000-8000-00000000000d";
const ALL: ModuleId[] = ["b.prescription", "b.dose-of-day", "b.emergency-card", "b.sick-day-plan", "b.side-effects", "b.prescription-photo", "b.injection-sites"];

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(now: Date, modules: ModuleId[] = ALL) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await setModules(t.db, patientId, modules);
  let clock = now;
  const app = Fastify();
  await app.register(createZoneBRouter({ now: () => clock })(createZoneServices(t.db)), { prefix: "/zone-b" });
  const auth = {
    patient: `Bearer ${(await createSession(t.db, "patient", patientId)).token}`,
    doctor: `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`,
  };
  const call = (who: keyof typeof auth, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-b${url}`, headers: { authorization: auth[who] }, payload });
  return { call, alerts: () => listAlerts(t.db, patientId), journal: createPostgresJournal(t.db), setNow: (d: Date) => (clock = d) };
}

describe("corticosteroid emergency card (B6)", () => {
  // The taper test case: the card's dose must match the calendar on every date.
  const tc = parse(readFileSync(new URL("../../../data/test-cases/taper-example.yaml", import.meta.url), "utf8")) as {
    plan: { start_date: string; steps: { dose_mg: number; days: number }[] };
    expected: { date: string; dose_mg: number }[];
  };
  const plan = {
    medications: [
      { id: PRED, name: "Prednisone", dose: "20 mg", schedule: { kind: "daily", times: ["08:00"] }, startDate: tc.plan.start_date, steroidCard: true, taper: { steps: tc.plan.steps.map((s) => ({ dose: `${s.dose_mg} mg`, days: s.days })) } },
      { id: HCQ, name: "Hydroxychloroquine", dose: "200 mg", schedule: { kind: "daily", times: ["20:00"] }, startDate: tc.plan.start_date },
    ],
  };
  it("shows only the drugs the doctor put on the card, with the taper's dose for the day", async () => {
    const { call, setNow } = await setup(new Date(`${tc.plan.start_date}T10:00:00Z`));
    await call("doctor", "PUT", `/patients/${patientId}/plan`, plan);
    for (const e of tc.expected) {
      setNow(new Date(`${e.date}T10:00:00Z`));
      const card = (await call("patient", "GET", "/emergency-card")).json<EmergencyCardResponse>();
      expect(card.lockScreen).toBe(false);
      expect(card.medications).toEqual([expect.objectContaining({ name: "Prednisone", dose: `${e.dose_mg} mg` })]);
    }
    // After the last step: no dose on the card.
    setNow(new Date("2026-03-01T10:00:00Z"));
    expect((await call("patient", "GET", "/emergency-card")).json<EmergencyCardResponse>().medications[0]!.dose).toBeNull();
  });
});

describe("phone reminders and the lock-screen card", () => {
  const plan = {
    medications: [
      { id: PRED, name: "Prednisone", dose: "20 mg", schedule: { kind: "daily", times: ["08:00"] }, startDate: "2026-12-01", steroidCard: true, taper: { steps: [{ dose: "20 mg", days: 3 }, { dose: "15 mg", days: 7 }] } },
      { id: HCQ, name: "Hydroxychloroquine", dose: "200 mg", schedule: { kind: "daily", times: ["20:00"] }, startDate: "2026-11-01" },
    ],
  };
  const patient = (modules: ModuleId[]) => ({ id: patientId, locale: "fr" as const, modules });

  it("rings at the doctor's times with the doctor's dose of that day, never for an intake already answered", async () => {
    const now = new Date("2026-12-03T09:00:00Z"); // 10:00 in Tunis, day 3 of the taper
    const { call, journal } = await setup(now, [...ALL, "b.reminders"]);
    await call("doctor", "PUT", `/patients/${patientId}/plan`, plan);
    expect((await call("patient", "POST", "/doses", { medicationId: HCQ, slot: "2026-12-03T20:00", status: "taken" })).statusCode).toBe(201);
    const items = await phoneItems(journal, patient([...ALL, "b.reminders"]), now, new Date(now.getTime() + 2 * 86_400_000));
    expect(items.reminders.map((r) => [r.at, r.body])).toEqual([
      ["2026-12-04T07:00:00.000Z", "Prednisone · 15 mg"],
      ["2026-12-04T19:00:00.000Z", "Hydroxychloroquine · 200 mg"],
      ["2026-12-05T07:00:00.000Z", "Prednisone · 15 mg"],
    ]);
    expect(items.reminders[0]!.title).toBe("Médicament de 08:00");
    expect(items.pinned).toEqual([]); // the patient has not pinned the card
    expect((await phoneItems(journal, patient(ALL), now, new Date(now.getTime() + 86_400_000))).reminders).toEqual([]); // reminders module off
  });

  it("pins the steroid card in French and Arabic once the patient asks, with the day its dose is for", async () => {
    const now = new Date("2026-12-04T09:00:00Z");
    const { call, journal } = await setup(now);
    await call("doctor", "PUT", `/patients/${patientId}/plan`, plan);
    const on = (await call("patient", "POST", "/emergency-card/lock-screen", { on: true })).json<EmergencyCardResponse>();
    expect(on.lockScreen).toBe(true);
    const [card] = (await phoneItems(journal, patient(ALL), now, new Date(now.getTime() + 86_400_000))).pinned;
    expect(card).toMatchObject({ id: "b.steroid-card", careTeam: true });
    expect(card!.body.split("\n")).toEqual([
      "Ne pas arrêter ce traitement brutalement.",
      "Prednisone : 15 mg le 04/12",
      "لا يجب إيقاف هذا العلاج فجأة.",
      "Prednisone: 15 mg يوم 04/12",
    ]);
    await call("patient", "POST", "/emergency-card/lock-screen", { on: false });
    expect((await phoneItems(journal, patient(ALL), now, new Date(now.getTime() + 86_400_000))).pinned).toEqual([]);
  });
});

describe("sick-day plan (B7)", () => {
  it("shows the doctor's text as written and alerts the doctor; with no plan, the alert still goes out", async () => {
    const { call, alerts } = await setup(new Date("2026-12-02T09:00:00Z"));
    const none = (await call("patient", "POST", "/sick-day", { sign: "fever" })).json<SickDayReportResponse>();
    expect(none).toMatchObject({ plan: null, level: 2, messageKey: "safety.contact-doctor-today" });
    expect((await alerts()).map((a) => [a.ruleId, a.level])).toEqual([["b.sick-day", 2]]);

    const text = "Texte fictif du médecin : appelez le cabinet avant de changer quoi que ce soit.";
    await call("doctor", "PUT", `/patients/${patientId}/sick-day-plan`, { text });
    const r = (await call("patient", "POST", "/sick-day", { sign: "vomiting" })).json<SickDayReportResponse>();
    expect(r.plan?.text).toBe(text);
    expect(r.level).toBe(2);
    expect(await alerts()).toHaveLength(2);
    expect((await call("patient", "POST", "/sick-day", { sign: "headache" })).statusCode).toBe(400);
  });
});

describe("side effects per drug (B4)", () => {
  it("only the doctor's listed effects can be reported; 3 in 7 days give one summary line linked to them", async () => {
    const day0 = new Date("2026-12-01T09:00:00Z");
    const { call, journal, setNow } = await setup(day0);
    await call("doctor", "PUT", `/patients/${patientId}/plan`, {
      medications: [{ id: HCQ, name: "Hydroxychloroquine", dose: "200 mg", schedule: { kind: "daily", times: ["20:00"] }, startDate: "2026-11-01", watchEffects: ["Troubles de la vue", "Nausées"] }],
    });
    const v = (await call("patient", "GET", "/side-effects")).json<SideEffectsResponse>();
    expect(v.medications[0]!.effects.map((e) => e.effect)).toEqual(["Troubles de la vue", "Nausées"]);
    expect((await call("patient", "POST", "/side-effects", { medicationId: HCQ, effect: "Mal de tête" })).statusCode).toBe(400);

    for (const d of [0, 2, 5]) {
      setNow(new Date(day0.getTime() + d * 86_400_000));
      expect((await call("patient", "POST", "/side-effects", { medicationId: HCQ, effect: "Nausées" })).statusCode).toBe(201);
    }
    await call("patient", "POST", "/side-effects", { medicationId: HCQ, effect: "Troubles de la vue" });
    const items = await sideEffectSummary(journal, patientId, { from: "2026-11-25T00:00:00.000Z", to: "2026-12-10T00:00:00.000Z" });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "side-effect", params: { name: "Hydroxychloroquine", effect: "Nausées", count: 3 } });
    expect(items[0]!.sourceEntryIds).toHaveLength(3);
  });
});

describe("prescription photo, simulated (B8)", () => {
  it("flags drugs already in the plan, sends the others to the doctor, and nothing reaches the plan before the doctor adds it", async () => {
    const { call } = await setup(new Date("2026-12-02T09:00:00Z"));
    await call("doctor", "PUT", `/patients/${patientId}/plan`, { medications: [{ id: PRED, name: "Prednisone 5 mg", dose: "5 mg", schedule: { kind: "daily", times: ["08:00"] }, startDate: "2026-11-01" }] });
    const reading = (await call("patient", "POST", "/prescription-photo/read", {})).json<PhotoReading>();
    expect(reading.simulated).toBe(true);
    expect(Object.fromEntries(reading.lines.map((l) => [l.name, l.status]))).toEqual({ Prednisone: "in-plan", Hydroxychloroquine: "new", "Calcium + vitamine D3": "new", "Ésoméprazole": "unclear" });

    const sent = await call("patient", "POST", "/prescription-photo/confirm", { lineIds: ["l1", "l3", "l4"] });
    expect(sent.statusCode).toBe(201);
    const [proposal] = sent.json<Proposal[]>();
    expect(proposal!.lines.map((l) => [l.id, l.decision])).toEqual([["l3", "pending"], ["l4", "pending"]]); // l1 is already in the plan
    const plan = async () => (await call("doctor", "GET", `/patients/${patientId}/plan`)).json<PlanResponse>().medications.map((m) => m.name);
    expect(await plan()).toEqual(["Prednisone 5 mg"]);

    const decide = (lineId: string, decision: string) => call("doctor", "POST", `/patients/${patientId}/proposals/${proposal!.entryId}/lines/${lineId}`, { decision });
    expect((await decide("l4", "added")).statusCode).toBe(400); // dose unreadable: the doctor completes it in the editor
    expect((await decide("l3", "added")).statusCode).toBe(200);
    expect(await plan()).toEqual(["Prednisone 5 mg", "Calcium + vitamine D3"]);
    expect((await decide("l3", "dismissed")).statusCode).toBe(409);
    expect((await decide("l4", "dismissed")).statusCode).toBe(200);
    expect((await call("patient", "GET", "/prescription-photo")).json<Proposal[]>()[0]!.lines.map((l) => l.decision)).toEqual(["added", "dismissed"]);
  });
});

describe("injection sites (B9)", () => {
  it("after 3 injections on the same area, the screen asks for another one", async () => {
    const { call } = await setup(new Date("2026-12-02T09:00:00Z"));
    let r: InjectionSitesResponse | undefined;
    for (const area of ["thigh-left", "abdomen-left", "abdomen-left"]) r = (await call("patient", "POST", "/injection-sites", { area })).json();
    expect(r!.sameAreaStreak).toBeNull();
    r = (await call("patient", "POST", "/injection-sites", { area: "abdomen-left" })).json();
    expect(r!.sameAreaStreak).toBe("abdomen-left");
    expect(r!.otherAreas).not.toContain("abdomen-left");
    expect(r!.recent).toHaveLength(4);
    expect((await call("patient", "POST", "/injection-sites", { area: "neck" })).statusCode).toBe(400);
  });

  it("keeps the avatar the patient makes, and the sex on the record wins over the form", async () => {
    const { call, journal } = await setup(new Date("2026-12-02T09:00:00Z"));
    let r: InjectionSitesResponse = (await call("patient", "GET", "/injection-sites")).json();
    expect(r.avatar).toBeNull();
    const res = await call("patient", "POST", "/avatar", { heightCm: 162, weightKg: 70, sex: "male", skin: "tan" });
    expect(res.statusCode).toBe(201);
    r = res.json();
    expect(r.avatar).toMatchObject({ heightCm: 162, weightKg: 70, skin: "tan" });
    // The form's choice is only used when the record has no sex.
    expect(r.avatar!.sex).toBe(r.recordSex ?? "male");
    const stored = await journal.list({ patientId, types: ["b.avatar"] });
    expect(stored).toHaveLength(1);
    expect(stored[0]!.source).toBe("patient");
    for (const bad of [{ heightCm: 400, weightKg: 70, skin: "tan" }, { heightCm: 160, weightKg: 70, skin: "green" }, { heightCm: 160.5, weightKg: 70, skin: "tan" }])
      expect((await call("patient", "POST", "/avatar", bad)).statusCode).toBe(400);
    // The doctor's view of the injection sites leaves the avatar out.
    const doc: InjectionSitesResponse = (await call("doctor", "GET", `/patients/${patientId}/injection-sites`)).json();
    expect(doc.avatar).toBeNull();
  });

  it("every new screen needs its module", async () => {
    const { call } = await setup(new Date("2026-12-02T09:00:00Z"), ["b.dose-of-day"]);
    for (const url of ["/emergency-card", "/sick-day", "/side-effects", "/prescription-photo", "/injection-sites"]) expect((await call("patient", "GET", url)).statusCode).toBe(403);
    expect((await call("patient", "POST", "/avatar", { heightCm: 160, weightKg: 60, skin: "light" })).statusCode).toBe(403);
  });
});
