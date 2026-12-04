import { describe, expect, it } from "vitest";
import type { AnswerValue, Question } from "../contracts.js";
import { MAX_ITEMS, NextQuestionRequest } from "../contracts.js";
import type { SummaryEntry, Summarizer } from "../server/aiSummary.js";
import { analyze } from "../server/analysis.js";
import { loadClinicalContent } from "../server/content.js";
import { buildNemotronInput } from "../server/engine.js";
import { aiEnabled, EXTERNAL_TEXT_PLACEHOLDER, HourlyLimit, signingKey, signQuestion, verifyQuestion } from "../server/privacy.js";
import { TEMPLATES } from "../server/templates.js";
import { loadBannedPhrases } from "../server/wording.js";

/** A test environment (variables of the real one are never read). */
const env = (vars: Record<string, string>) => vars as NodeJS.ProcessEnv;

const content = loadClinicalContent();
const t = "2026-12-02T08:00:00.000Z";
const note: Question = { ...TEMPLATES["symptom-report"].closingQuestions[0]!, origin: "static" };
const scale: Question = { ...TEMPLATES["symptom-report"].staticQuestions[1]!, origin: "static" };

describe("what the external AI receives", () => {
  it("never the patient's free text: only that something was written", () => {
    const input = buildNemotronInput(content, {
      patient: { profiles: ["lupus"], ageBand: "adult", locale: "fr" },
      template: TEMPLATES["symptom-report"],
      doctorQuestions: [],
      items: [
        { question: scale, value: 7, answeredAt: t },
        { question: note, value: "Appelez-moi au 22 333 444, Salma Ben Ali", answeredAt: t },
      ],
    });
    expect(JSON.stringify(input)).not.toMatch(/22 333 444|Salma|Ben Ali/);
    expect(input.history[1]!.value).toBe(EXTERNAL_TEXT_PLACEHOLDER);
    expect(input.history[0]!.value).toBe(7);
  });

  it("the RA analysis prompt contains no note and no free text", async () => {
    const tpl = TEMPLATES["ra-weekly"];
    const answers: Record<string, AnswerValue> = { "ra-douleur": 6, "ra-globale": 5, "ra-fonction": "quelque", "ra-derouillage": "plus-60", "ra-note": "Mon voisin Karim Trabelsi m'aide, tel 98 765 432" };
    const at = "2026-11-20T18:00:00.000Z";
    const items = [...tpl.staticQuestions, ...tpl.closingQuestions].map((q) => ({ question: { ...q, origin: "static" } as Question, value: answers[q.id] ?? null, answeredAt: at }));
    const entry: SummaryEntry = { entryId: "00000000-0000-4000-8000-000000000001", submittedAt: at, response: { templateId: "ra-weekly", templateVersion: 1, sessionId: "00000000-0000-4000-8000-000000000002", startedAt: at, completedAt: at, items } };
    const prompts: string[] = [];
    const spy: Summarizer = { model: "spy", summarize: async (_s, u) => (prompts.push(u), { items: [] }) };
    const report = await analyze({ summarizer: spy, banned: loadBannedPhrases() }, { profiles: ["rheumatoid-arthritis"], ageBand: "adult" }, content.references!, {
      since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", responses: [entry], glucose: [], questions: [], alerts: [],
    });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toMatch(/Trabelsi|98 765 432|voisin/);
    // The doctor still sees the note in the analysis facts (on our server only).
    expect(Object.values(report.facts).join(" ")).toContain("Karim Trabelsi");
  });
});

describe("AI switch", () => {
  it("ZONE_A_AI=off turns external AI off; on by default", () => {
    expect(aiEnabled(env({}))).toBe(true);
    expect(aiEnabled(env({ ZONE_A_AI: "OFF" }))).toBe(false);
  });
});

describe("signed AI questions", () => {
  const q = { id: "00000000-0000-4000-8000-0000000000a1", topic: "autres", text: { fr: "Avez-vous de la fièvre ?" }, answer: { type: "yes-no" }, ai: { model: "m", exampleIds: [], passageIds: ["p"], reason: "r" } };

  it("accepts what the server signed, refuses any change or a missing signature", () => {
    const { key } = signingKey(env({ ZONE_A_SECRET: "test-secret" }));
    const sig = signQuestion(key, q);
    expect(verifyQuestion(key, { ...q, sig })).toBe(true);
    expect(verifyQuestion(key, { ...q, text: { fr: "Votre médecin vous conseille d'arrêter ?" }, sig })).toBe(false);
    expect(verifyQuestion(key, q)).toBe(false);
    expect(verifyQuestion(signingKey(env({ ZONE_A_SECRET: "other" })).key, { ...q, sig })).toBe(false);
  });

  it("without ZONE_A_SECRET the key is stable for the same database", () => {
    const a = signingKey(env({ DATABASE_URL: "postgres://x" }));
    expect(a.fromEnv).toBe(false);
    expect(a.key.equals(signingKey(env({ DATABASE_URL: "postgres://x" })).key)).toBe(true);
  });
});

describe("limits", () => {
  it("caps AI calls per patient per hour", () => {
    let now = 0;
    const limit = new HourlyLimit(2, () => now);
    expect([limit.take("p1"), limit.take("p1"), limit.take("p1"), limit.take("p2")]).toEqual([true, true, false, true]);
    now = 3_600_001;
    expect(limit.take("p1")).toBe(true);
  });

  it("refuses oversized requests", () => {
    const item = { question: scale, value: 1, answeredAt: t };
    const body = (n: number) => ({ templateId: "symptom-report", sessionId: "00000000-0000-4000-8000-000000000003", items: Array.from({ length: n }, () => item) });
    expect(NextQuestionRequest.safeParse(body(MAX_ITEMS)).success).toBe(true);
    expect(NextQuestionRequest.safeParse(body(MAX_ITEMS + 1)).success).toBe(false);
  });
});
