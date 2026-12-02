import { describe, expect, it } from "vitest";
import type { AnswerValue, Question } from "../contracts.js";
import type { SummaryEntry, Summarizer } from "../server/aiSummary.js";
import { analyze, buildFacts, checkAnalysis } from "../server/analysis.js";
import { loadClinicalContent } from "../server/content.js";
import { detectRa, rapid3Simplified, redFlagLevel } from "../server/raRules.js";
import { TEMPLATES } from "../server/templates.js";
import { loadBannedPhrases } from "../server/wording.js";

const banned = loadBannedPhrases();
const ref = loadClinicalContent().references!.find((r) => r.profile === "rheumatoid-arthritis")!;
const tpl = TEMPLATES["ra-weekly"];
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

/** A weekly RA questionnaire with the given answers (others skipped). */
function weekly(day: string, answers: Record<string, AnswerValue>): SummaryEntry {
  const at = `${day}T18:00:00.000Z`;
  const items = [...tpl.staticQuestions, ...tpl.closingQuestions].map((q) => ({ question: { ...q, origin: "static" } as Question, value: answers[q.id] ?? null, answeredAt: at }));
  return { entryId: id(), submittedAt: at, response: { templateId: "ra-weekly", templateVersion: 1, sessionId: id(), startedAt: at, completedAt: at, items } };
}
const calm = { "ra-douleur": 3, "ra-globale": 2, "ra-fonction": "sans", "ra-nuits": 0, "ra-derouillage": "moins-30", "ra-observance": true, "ra-effets": ["aucun"] };

describe("the med student's RA guide is loaded", () => {
  it("has the guide's situations with their levels and suggestions", () => {
    expect(ref.situations.map((s) => s.id)).toContain("ra-pneumopathie-mtx");
    expect(ref.situations.find((s) => s.id === "ra-poussee")!.level).toBe("orange");
  });
});

describe("rules from the guide", () => {
  it("red-flag checklist: 3 for monoarthritis, neck, or cough with fever; 2 for fever, cough or eye alone", () => {
    expect(redFlagLevel(weekly("2026-11-20", { ...calm }))).toBe(0);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-oeil": true }))).toBe(2);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-toux": true }))).toBe(2);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-toux": true, "ra-rf-fievre": true }))).toBe(3);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-monoarthrite": true }))).toBe(3);
  });

  it("detects a flare from morning stiffness over 60 min or nights reappearing, and missed doses", () => {
    const before = weekly("2026-11-13", calm);
    const now = weekly("2026-11-20", { ...calm, "ra-nuits": 3, "ra-observance": false, "ra-motif": "oubli" });
    const found = detectRa(now, before);
    expect(found.find((f) => f.situationId === "ra-poussee")).toMatchObject({ status: "detected" });
    expect(found.find((f) => f.situationId === "ra-inobservance")).toMatchObject({ status: "detected" });
    expect(detectRa(weekly("2026-11-20", { ...calm, "ra-derouillage": "plus-60" }), undefined).map((f) => f.situationId)).toContain("ra-poussee");
    expect(detectRa(weekly("2026-11-20", calm), before)).toEqual([]);
  });

  it("simplified RAPID3 = pain + global + function (0/5/10)", () => {
    expect(rapid3Simplified(weekly("2026-11-20", { ...calm, "ra-douleur": 6, "ra-globale": 5, "ra-fonction": "quelque" }))).toMatchObject({ score: 16 });
    expect(rapid3Simplified(weekly("2026-11-20", { "ra-douleur": 6 }))).toBeNull();
  });
});

describe("AI analysis checks", () => {
  const responses = [weekly("2026-11-13", calm), weekly("2026-11-20", { ...calm, "ra-douleur": 7, "ra-globale": 6, "ra-fonction": "quelque", "ra-derouillage": "plus-60", "ra-nuits": 3, "ra-effets": ["aphtes"] })];
  const input = { since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", responses, glucose: [], questions: [], alerts: [] };
  const { facts } = buildFacts(input);
  const item = (o: Record<string, unknown>) => ({ items: [{ situationId: "ra-poussee", rationale_fr: "Dérouillage de plus de 60 minutes et 3 nuits de réveil : évoque une poussée, à vérifier.", basis: ["ra.ra-derouillage", "ra.ra-nuits"], suggestionIds: ["s-consultation-48-72"], ...o }] });
  const check = (o: Record<string, unknown>) => checkAnalysis(item(o), ref, facts, [], banned);

  it("keeps a lead from the guide that cites the facts and their values", () => {
    expect(check({})).toMatchObject({ ok: true, kept: [{ situationId: "ra-poussee", suggestionIds: ["s-consultation-48-72"] }], refused: [] });
  });

  it.each([
    ["an invented situation", { situationId: "ra-lupus" }],
    ["no fact cited", { basis: [] }],
    ["a dose", { rationale_fr: "Évoque une poussée ; prévoir 20 mg de prednisone." }],
    ["a treatment change", { rationale_fr: "Évoque une poussée : augmenter le méthotrexate." }],
    ["a certainty", { rationale_fr: "Il s'agit d'une poussée confirmée." }],
    ["a number not in the facts", { rationale_fr: "Dérouillage de 90 minutes, à vérifier." }],
  ])("drops %s", (_n, o) => {
    expect(check(o)).toMatchObject({ ok: true, kept: [] });
  });

  it("drops suggestions that are not the situation's own", () => {
    expect(check({ suggestionIds: ["s-consultation-48-72", "s-avis-ophtalmo", "s-invented"] })).toMatchObject({ kept: [{ suggestionIds: ["s-consultation-48-72"] }] });
  });

  it("always shows what the rules detected, even when the model says nothing", async () => {
    const silent: Summarizer = { model: "fake", summarize: async () => ({ items: [] }) };
    const report = await analyze({ summarizer: silent, banned }, { profiles: ["rheumatoid-arthritis"], ageBand: "adult" }, [ref], input);
    expect(report.items.map((i) => [i.situationId, i.status, i.origin])).toEqual([
      ["ra-poussee", "detected", "rule"],
      ["ra-toxicite", "to-check", "rule"],
    ]);
    expect(report.scores.rapid3).toMatchObject({ score: 18, previous: 5 });
  });

  it("is not offered for a disease without a guide", async () => {
    const report = await analyze({ banned }, { profiles: ["lupus"], ageBand: "adult" }, [ref], input);
    expect(report).toMatchObject({ supported: false, items: [] });
  });
});
