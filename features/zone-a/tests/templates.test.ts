import { describe, expect, it } from "vitest";
import { QuestionnaireTemplate, TemplateId } from "../contracts.js";
import { TEMPLATES } from "../server/templates.js";
import { findBannedPhrases, loadBannedPhrases } from "../server/wording.js";

const banned = loadBannedPhrases();
const texts = (t: QuestionnaireTemplate) =>
  [...t.staticQuestions, ...t.closingQuestions].flatMap((q) => [
    q.text.fr,
    ...(q.answer.type === "single" || q.answer.type === "multi" ? q.answer.options.map((o) => o.label.fr) : []),
    ...(q.answer.type === "scale" ? [q.answer.minLabel?.fr ?? "", q.answer.maxLabel?.fr ?? ""] : []),
  ]);

describe("questionnaire templates", () => {
  it("defines every template id", () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual([...TemplateId.options].sort());
  });

  it.each(TemplateId.options)("%s is valid and free of banned phrases", (id) => {
    const t = TEMPLATES[id];
    expect(QuestionnaireTemplate.safeParse(t).success).toBe(true);
    expect(texts(t).flatMap((s) => findBannedPhrases(s, banned))).toEqual([]);
  });

  it("the symptom report covers the history-taking backbone", () => {
    const topics = new Set(TEMPLATES["symptom-report"].staticQuestions.map((q) => q.topic));
    for (const topic of ["douleur-siege", "intensite", "duree", "evolution", "irradiations", "facteurs-declenchants", "antecedents"]) {
      expect(topics).toContain(topic);
    }
  });

  it("refuses a template that reuses a question id", () => {
    const t = TEMPLATES["daily-checkin"];
    expect(QuestionnaireTemplate.safeParse({ ...t, closingQuestions: [t.staticQuestions[0]] }).success).toBe(false);
  });
});

describe("banned phrases", () => {
  it("are loaded from core/safety/rules and matched case-insensitively", () => {
    expect(banned).toContain("tout va bien");
    expect(findBannedPhrases("Rassurez-vous, TOUT VA BIEN.", banned)).toEqual(["tout va bien"]);
  });
});
