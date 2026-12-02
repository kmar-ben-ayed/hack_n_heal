import { describe, expect, it } from "vitest";
import type { Question, QuestionnaireResponse } from "../contracts.js";
import type { GlucoseReading } from "../glucose.js";
import type { SummaryEntry } from "../server/aiSummary.js";
import { checkProgress, computeProgress, progressReport, renderProgress } from "../server/progress.js";
import { TEMPLATES } from "../server/templates.js";
import { loadBannedPhrases } from "../server/wording.js";

const banned = loadBannedPhrases();
const fatigue: Question = { ...TEMPLATES["daily-checkin"].staticQuestions.find((q) => q.id === "fatigue")!, origin: "static" };
const sideEffect: Question = {
  id: "00000000-0000-4000-8000-0000000000aa",
  origin: "doctor",
  doctorQuestionId: "00000000-0000-4000-8000-0000000000bb",
  topic: "signes-associes",
  text: { fr: "Avez-vous des aphtes ?" },
  machineTranslated: false,
  answer: { type: "yes-no" },
};
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
function checkin(day: string, f: number, aphtes?: boolean): SummaryEntry {
  const at = `${day}T19:00:00.000Z`;
  const response: QuestionnaireResponse = {
    templateId: "daily-checkin",
    templateVersion: 1,
    sessionId: id(),
    startedAt: at,
    completedAt: at,
    items: [{ question: fatigue, value: f, answeredAt: at }, ...(aphtes === undefined ? [] : [{ question: sideEffect, value: aphtes, answeredAt: at }])],
  };
  return { entryId: id(), submittedAt: at, response };
}
const g = (day: string, v: number): GlucoseReading => ({ entryId: id(), submittedAt: `${day}T12:00:00.000Z`, measuredAt: `${day}T12:00:00.000Z`, valueMgDl: v, context: "after-meal", minutesAfterMeal: 120 });

// Current period: 11 -> 20 Nov ; previous: 1 -> 11 Nov.
const input = {
  since: "2026-11-11T00:00:00.000Z",
  until: "2026-11-21T00:00:00.000Z",
  responses: [checkin("2026-11-02", 4, false), checkin("2026-11-05", 4), checkin("2026-11-12", 7, true), checkin("2026-11-15", 8, true), checkin("2026-11-18", 6, false)],
  glucose: [g("2026-11-03", 160), g("2026-11-13", 165), g("2026-11-16", 158)],
  questions: [{ entryId: id(), text: "Puis-je ?", askedAt: "2026-11-14T10:00:00.000Z", answeredAt: null, reply: null }],
  alerts: [{ level: 2, createdAt: "2026-11-15T19:00:00.000Z", acknowledgedAt: null }],
};

describe("computed progress", () => {
  const p = computeProgress(input);
  const row = (rid: string) => p.rows.find((r) => r.id === rid)!;

  it("compares each measure with the previous period of the same length", () => {
    expect(p.previousSince).toBe("2026-11-01T00:00:00.000Z");
    expect(row("a.daily-checkin.fatigue")).toMatchObject({ current: { n: 3, mean: 7, min: 6, max: 8 }, previous: { n: 2, mean: 4 }, delta: 3, direction: "up" });
    expect(row("a.glucose.after-meal")).toMatchObject({ current: { n: 2, mean: 161.5 }, previous: { n: 1, mean: 160 }, delta: 1.5, direction: "stable" });
    expect(row("a.daily-checkin.fatigue").entryIds).toHaveLength(3);
  });

  it("counts yes answers to the doctor's yes/no questions, and engagement", () => {
    expect(row("dq.00000000-0000-4000-8000-0000000000bb")).toMatchObject({ kind: "yes-no", yes: { current: 2, previous: 0 }, current: { n: 3 }, previous: { n: 1 } });
    expect(p.engagement).toMatchObject({ periodDays: 10, checkinDays: 3, checkinDaysPrevious: 2, questionsAsked: 1, questionsOpen: 1, alerts: { 1: 0, 2: 1, 3: 0 }, alertsOpen: 1 });
  });
});

describe("AI highlights checks", () => {
  const p = computeProgress(input);
  const lines = renderProgress(p);
  const check = (text_fr: string, basis: string[]) => checkProgress({ points: [{ text_fr, basis }] }, lines, p.rows, banned);

  it("keeps a point that restates the computed numbers and direction", () => {
    expect(check("Fatigue en hausse : moyenne 7 contre 4, écart +3.", ["a.daily-checkin.fatigue"])).toMatchObject({ ok: true });
    expect(check("Glycémie après repas stable (moyenne 161,5 contre 160).", ["a.glucose.after-meal"])).toMatchObject({ ok: true });
    expect(check("Une alerte de niveau 2 non traitée.", ["eng.alerts"])).toMatchObject({ ok: true });
  });

  it.each([
    ["a direction against the computed one", "Fatigue en baisse.", ["a.daily-checkin.fatigue"]],
    ["calling a stable value a rise", "Glycémie après repas en hausse.", ["a.glucose.after-meal"]],
    ["a number not computed", "Fatigue moyenne 7,5.", ["a.daily-checkin.fatigue"]],
    ["a judgement", "Amélioration de la glycémie après repas (161,5).", ["a.glucose.after-meal"]],
    ["a judgement (2)", "Fatigue 7 : aggravation.", ["a.daily-checkin.fatigue"]],
    ["no basis", "Fatigue en hausse.", ["invented"]],
  ])("drops %s", (_n, text, basis) => {
    expect(check(text, basis)).toMatchObject({ ok: false });
  });

  it("without AI there is no narrative, only the computed table", async () => {
    const r = await progressReport({ banned }, { profiles: ["lupus"], ageBand: "adult" }, input);
    expect(r.narrative).toEqual({ kind: "none", points: [], dropped: 0 });
    expect(r.rows.length).toBeGreaterThan(0);
  });
});
