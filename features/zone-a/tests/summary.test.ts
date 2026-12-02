import { describe, expect, it } from "vitest";
import { ThresholdRule, type PatientId } from "@hk/contracts";
import { evaluate } from "@hk/safety";
import type { Question, QuestionnaireResponse } from "../contracts.js";
import { alertCandidates, summarize, summaryTextFr, type StoredResponse } from "../server/summary.js";
import { TEMPLATES } from "../server/templates.js";

const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const daily = TEMPLATES["daily-checkin"];
const fatigue: Question = { ...daily.staticQuestions.find((q) => q.id === "fatigue")!, origin: "static" };
const douleur: Question = { ...daily.staticQuestions.find((q) => q.id === "douleur")!, origin: "static" };
const note: Question = { ...daily.closingQuestions[0]!, origin: "static" };

let n = 0;
function stored(day: number, values: { fatigue?: number | null; douleur?: number | null; note?: string }, templateId: QuestionnaireResponse["templateId"] = "daily-checkin"): StoredResponse {
  const at = `2026-11-${String(day).padStart(2, "0")}T20:00:00.000Z`;
  const items = [
    ...("fatigue" in values ? [{ question: fatigue, value: values.fatigue ?? null, answeredAt: at }] : []),
    ...("douleur" in values ? [{ question: douleur, value: values.douleur ?? null, answeredAt: at }] : []),
    ...(values.note ? [{ question: note, value: values.note, answeredAt: at }] : []),
  ];
  return { entryId: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, submittedAt: at, response: { templateId, templateVersion: 1, sessionId: "00000000-0000-4000-8000-000000000999", startedAt: at, completedAt: at, items } };
}
const period = { from: "2026-11-01T00:00:00.000Z", to: "2026-11-30T23:59:59.000Z" };

describe("summary for the doctor", () => {
  it("reports count, average and highest for each scale, citing the entries", () => {
    const rs = [stored(1, { fatigue: 4 }), stored(2, { fatigue: 8 }), stored(3, { fatigue: 6 })];
    const line = summarize(rs, period).find((i) => i.params.question === "daily-checkin.fatigue")!;
    expect(line.params).toMatchObject({ count: 3, average: 6, highest: 8, max: 10 });
    expect(line.sourceEntryIds).toEqual(rs.map((r) => r.entryId));
    expect(summaryTextFr(line)).toContain("3 réponse(s), moyenne 6/10, maximum 8/10");
  });

  it("keeps the patient's notes verbatim and ignores entries outside the period", () => {
    const items = summarize([stored(5, { note: "Je dors mal depuis lundi." }), { ...stored(6, { note: "Hors période" }), submittedAt: "2026-10-01T00:00:00.000Z" }], period);
    const notes = items.filter((i) => i.kind === "patient-question");
    expect(notes).toHaveLength(1);
    expect(notes[0]!.params.text).toBe("Je dors mal depuis lundi.");
  });

  it("never words a line as a diagnosis or reassurance", () => {
    const text = summarize([stored(1, { fatigue: 9, douleur: 9, note: "fatigue" }), stored(2, {}, "symptom-report")], period).map(summaryTextFr).join(" ").toLowerCase();
    for (const banned of ["diagnostic", "poussée", "tout va bien", "normal", "risque"]) expect(text).not.toContain(banned);
  });
});

describe("alerts", () => {
  const rule = ThresholdRule.parse({ id: "r-douleur", patientId, metric: "a.daily-checkin.douleur", bands: [{ above: 7, level: 1 }], levelIfMissing: 1, setBy: "doctor" });

  it("sends an observation only for metrics a doctor rule covers; core/safety decides the level", () => {
    const s = stored(1, { fatigue: 9, douleur: 8 });
    const candidates = alertCandidates(patientId, s, [rule]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ ruleId: "r-douleur", observation: { metric: "a.daily-checkin.douleur", value: 8 }, sourceEntryIds: [s.entryId] });
    expect(evaluate(candidates[0]!, rule).level).toBe(1);
  });

  it("a skipped answer is reported as missing, which escalates", () => {
    const c = alertCandidates(patientId, stored(1, { douleur: null }), [rule]);
    expect(c[0]!.observation.value).toBeNull();
    expect(evaluate(c[0]!, rule).level).toBe(1);
  });

  it("no rule, no alert", () => {
    expect(alertCandidates(patientId, stored(1, { douleur: 10 }), [])).toEqual([]);
  });
});
