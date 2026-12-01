import { describe, expect, it } from "vitest";
import {
  AnswerSpec,
  DiseasePassage,
  EntryTypes,
  ExampleQuestionSet,
  isValidAnswer,
  MAX_AI_QUESTIONS,
  NemotronOutput,
  Question,
  QuestionnaireResponse,
  QuestionnaireTemplate,
  type AnswerValue,
} from "../contracts.js";

const t0 = "2026-12-01T08:00:00.000Z";
const t1 = "2026-12-01T08:03:00.000Z";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const intensity = {
  id: "intensite",
  origin: "static" as const,
  topic: "intensite" as const,
  text: { fr: "Sur 10, quelle est l'intensité de la douleur ?" },
  answer: { type: "scale" as const, min: 0, max: 10 },
};

const aiQuestion = (n: number) => ({
  id: uuid(100 + n),
  origin: "ai" as const,
  topic: "signes-associes" as const,
  text: { fr: `Question générée ${n} ?` },
  answer: { type: "yes-no" as const },
  ai: { model: "nemotron-test", exampleIds: ["lupus-raideur-matinale"], passageIds: ["lupus-symptomes"], reason: "suivi" },
});

const response = (items: { question: unknown; value: AnswerValue }[]) => ({
  templateId: "symptom-report",
  templateVersion: 1,
  sessionId: uuid(1),
  startedAt: t0,
  completedAt: t1,
  items: items.map((i) => ({ ...i, answeredAt: t1 })),
});

describe("AnswerSpec", () => {
  it("rejects an inverted scale and duplicate option ids", () => {
    expect(AnswerSpec.safeParse({ type: "scale", min: 10, max: 0 }).success).toBe(false);
    const dup = { type: "single", options: [{ id: "a", label: { fr: "A" } }, { id: "a", label: { fr: "B" } }] };
    expect(AnswerSpec.safeParse(dup).success).toBe(false);
  });
});

describe("isValidAnswer", () => {
  const single = AnswerSpec.parse({ type: "single", options: [{ id: "oui", label: { fr: "Oui" } }, { id: "non", label: { fr: "Non" } }] });
  it.each<[AnswerSpec, AnswerValue, boolean]>([
    [AnswerSpec.parse({ type: "scale", min: 0, max: 10 }), 7, true],
    [AnswerSpec.parse({ type: "scale", min: 0, max: 10 }), 11, false],
    [AnswerSpec.parse({ type: "scale", min: 0, max: 10 }), 3.5, false],
    [single, "oui", true],
    [single, "peut-etre", false],
    [AnswerSpec.parse({ type: "body-area" }), ["genoux", "mains-doigts"], true],
    [AnswerSpec.parse({ type: "body-area" }), ["aile"], false],
    [AnswerSpec.parse({ type: "duration" }), -5, false],
    [AnswerSpec.parse({ type: "text" }), "   ", false],
    [AnswerSpec.parse({ type: "yes-no" }), null, true], // skipped is always allowed
  ])("%j with %j -> %s", (spec, value, ok) => {
    expect(isValidAnswer(spec, value)).toBe(ok);
  });
});

describe("Question", () => {
  it("requires AI questions to cite at least one disease passage", () => {
    expect(Question.safeParse(aiQuestion(1)).success).toBe(true);
    const ungrounded = { ...aiQuestion(1), ai: { ...aiQuestion(1).ai, passageIds: [] } };
    expect(Question.safeParse(ungrounded).success).toBe(false);
  });
});

describe("QuestionnaireResponse", () => {
  it("accepts a valid completed session and is the a.questionnaire-response entry type", () => {
    const r = response([{ question: intensity, value: 6 }, { question: aiQuestion(1), value: true }]);
    expect(QuestionnaireResponse.safeParse(r).success).toBe(true);
    expect(EntryTypes["a.questionnaire-response"]).toBe(QuestionnaireResponse);
  });

  it("rejects an answer that doesn't fit its question", () => {
    expect(QuestionnaireResponse.safeParse(response([{ question: intensity, value: 42 }])).success).toBe(false);
  });

  it("rejects the same question twice and too many AI questions", () => {
    expect(QuestionnaireResponse.safeParse(response([{ question: intensity, value: 1 }, { question: intensity, value: 2 }])).success).toBe(false);
    const many = Array.from({ length: MAX_AI_QUESTIONS + 1 }, (_, n) => ({ question: aiQuestion(n), value: false }));
    expect(QuestionnaireResponse.safeParse(response(many)).success).toBe(false);
  });
});

describe("QuestionnaireTemplate", () => {
  it("caps AI questions per template", () => {
    const tpl = { id: "symptom-report", version: 1, staticQuestions: [intensity], includeDoctorQuestions: true, maxAiQuestions: 5 };
    expect(QuestionnaireTemplate.safeParse(tpl).success).toBe(true);
    expect(QuestionnaireTemplate.safeParse({ ...tpl, maxAiQuestions: MAX_AI_QUESTIONS + 1 }).success).toBe(false);
  });
});

describe("NemotronOutput", () => {
  it("accepts done, or a grounded question; rejects a question without a passage", () => {
    expect(NemotronOutput.safeParse({ done: true }).success).toBe(true);
    const q = { text_fr: "La douleur réveille-t-elle la nuit ?", topic: "douleur-siege", answer: { type: "yes-no" }, passageId: "lupus-symptomes", reason: "précise la douleur" };
    expect(NemotronOutput.safeParse({ done: false, question: q }).success).toBe(true);
    const { passageId: _drop, ...noPassage } = q;
    expect(NemotronOutput.safeParse({ done: false, question: noPassage }).success).toBe(false);
  });
});

describe("clinical content files", () => {
  const header = { source: "Exemple, à remplacer", status: "draft", reviewed_by: null };
  it("parses a disease passage and an example question set", () => {
    expect(DiseasePassage.safeParse({ ...header, id: "lupus-symptomes", profile: "lupus", topic: "symptomes", text_fr: "Texte d'exemple suffisamment long." }).success).toBe(true);
    const set = { ...header, id: "questions-lupus", profile: "lupus", questions: [{ id: "lupus-raideur-matinale", topic: "duree", text_fr: "Combien de temps durent les raideurs le matin ?", answer: { type: "duration" } }] };
    expect(ExampleQuestionSet.safeParse(set).success).toBe(true);
  });

  it("requires a reviewer once reviewed", () => {
    const p = { ...header, id: "lupus-symptomes", profile: "lupus", topic: "symptomes", text_fr: "Texte d'exemple suffisamment long.", status: "reviewed" };
    expect(DiseasePassage.safeParse(p).success).toBe(false);
    expect(DiseasePassage.safeParse({ ...p, reviewed_by: "med-student" }).success).toBe(true);
  });
});
