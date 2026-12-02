import { describe, expect, it } from "vitest";
import type { DoctorQuestion, NemotronInput, Question, QuestionnaireTemplate, ResponseItem } from "../contracts.js";
import { loadClinicalContent } from "../server/content.js";
import { nextQuestion, type EngineDeps, type EnginePatient, type QuestionGenerator } from "../server/engine.js";
import { TEMPLATES } from "../server/templates.js";
import { loadBannedPhrases } from "../server/wording.js";

const content = loadClinicalContent();
const banned = loadBannedPhrases();
const patient: EnginePatient = { profiles: ["lupus", "corticotherapy"], ageBand: "adult", sex: "female", locale: "fr" };
const t = "2026-12-01T09:00:00.000Z";
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

/** A small template so tests stay short: one static, doctor questions, 2 AI max, one closing. */
const template: QuestionnaireTemplate = {
  ...TEMPLATES["symptom-report"],
  staticQuestions: [TEMPLATES["symptom-report"].staticQuestions[1]!], // intensity /10
  maxAiQuestions: 2,
};

const answer = (q: Question): ResponseItem => {
  const value =
    q.answer.type === "scale" ? 5 : q.answer.type === "yes-no" ? true : q.answer.type === "text" ? "rien" : null;
  return { question: q, value, answeredAt: t };
};

const aiOutput = (over: Record<string, unknown> = {}) => ({
  done: false,
  question: {
    text_fr: "La douleur vous réveille-t-elle la nuit ?",
    topic: "douleur-siege",
    answer: { type: "yes-no" },
    passageId: "lupus-symptomes",
    exampleId: "lupus-articulations-gonflees",
    reason: "précise le rythme de la douleur",
    ...over,
  },
});

const generator = (...outputs: unknown[]): QuestionGenerator & { inputs: NemotronInput[] } => {
  const inputs: NemotronInput[] = [];
  return {
    model: "fake-nemotron",
    inputs,
    async generate(input) {
      inputs.push(input);
      const next = outputs.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  };
};

const doctorQuestion = (over: Partial<DoctorQuestion> = {}): DoctorQuestion => ({
  id: "d0000000-0000-4000-8000-000000000001",
  patientId: "de500000-0000-4000-8000-000000000001" as DoctorQuestion["patientId"],
  doctorId: "d0c70000-0000-4000-8000-000000000001" as DoctorQuestion["doctorId"],
  target: "symptom-report",
  once: false,
  question: { topic: "autres", text: { fr: "Avez-vous pris votre traitement ce matin ?" }, machineTranslated: false, answer: { type: "yes-no" } },
  active: true,
  catalogId: null,
  createdAt: t,
  updatedAt: t,
  ...over,
});

/** Runs the questionnaire to the end, answering everything. Returns the questions in order. */
async function run(deps: Partial<EngineDeps>, doctorQuestions: DoctorQuestion[] = []) {
  const items: ResponseItem[] = [];
  const rejected: string[] = [];
  for (let step = 0; step < 20; step++) {
    const r = await nextQuestion({ content, banned, newId, ...deps }, { patient, template, doctorQuestions, items });
    if (r.aiRejected) rejected.push(r.aiRejected);
    if (r.response.done) return { asked: items.map((i) => i.question), rejected };
    items.push(answer(r.response.question));
  }
  throw new Error("questionnaire never ended");
}

describe("question order", () => {
  it("static -> doctor -> AI -> closing -> done", async () => {
    const gen = generator(aiOutput(), { done: true });
    const { asked } = await run({ generator: gen }, [doctorQuestion()]);
    expect(asked.map((q) => q.origin)).toEqual(["static", "doctor", "ai", "static"]);
    expect(asked.at(-1)!.id).toBe("autres");
  });

  it("without a generator: static, doctor, closing only", async () => {
    const { asked } = await run({}, [doctorQuestion()]);
    expect(asked.map((q) => q.origin)).toEqual(["static", "doctor", "static"]);
  });

  it("skips inactive doctor questions and those for another questionnaire", async () => {
    const { asked } = await run({}, [doctorQuestion({ active: false }), doctorQuestion({ id: "d0000000-0000-4000-8000-000000000002", target: "daily-checkin" })]);
    expect(asked.some((q) => q.origin === "doctor")).toBe(false);
  });

  it("stops AI questions at the template limit", async () => {
    const gen = generator(aiOutput(), aiOutput({ text_fr: "Avez-vous des raideurs le matin ?" }), aiOutput({ text_fr: "Une troisième question ?" }));
    const { asked } = await run({ generator: gen });
    expect(asked.filter((q) => q.origin === "ai")).toHaveLength(2);
    expect(gen.inputs).toHaveLength(2);
  });
});

describe("what Nemotron receives", () => {
  it("disease, age band, sex, language, history, and content for the patient's diseases only", async () => {
    const gen = generator({ done: true });
    await run({ generator: gen });
    const input = gen.inputs[0]!;
    expect(input).toMatchObject({ profiles: ["lupus", "corticotherapy"], ageBand: "adult", sex: "female", locale: "fr", templateId: "symptom-report" });
    expect(input.history).toHaveLength(1);
    expect(new Set(input.passages.map((p) => p.profile))).toEqual(new Set(["lupus", "corticotherapy"]));
    expect(input.examples.every((e) => e.profile === "lupus" || e.profile === "corticotherapy")).toBe(true);
    expect(JSON.stringify(input)).not.toMatch(/displayName|patientId|email/);
  });
});

describe("AI guardrails: a refused question ends the AI phase and the questionnaire continues", () => {
  it.each([
    ["invalid format", { done: false, question: { text_fr: "?" } }, /invalid format/],
    ["passage not in this patient's content", aiOutput({ passageId: "diabetes-t1-symptomes" }), /unknown passage/],
    ["not a question", aiOutput({ text_fr: "Décrivez votre douleur." }), /not a question/],
    ["banned phrase", aiOutput({ text_fr: "Tout va bien depuis hier, n'est-ce pas ?" }), /banned phrase/],
    ["suggests a cause", aiOutput({ text_fr: "Cette douleur pourrait être une poussée de lupus, depuis quand ?" }), /suggests a cause/],
    ["suggests a disease", aiOutput({ text_fr: "Avez-vous des signes d'infection urinaire ?" }), /suggests a cause/],
    ["model error", new Error("503"), /generator failed: 503/],
  ])("%s", async (_name, output, reason) => {
    const { asked, rejected } = await run({ generator: generator(output) });
    expect(asked.map((q) => q.origin)).toEqual(["static", "static"]);
    expect(rejected[0]).toMatch(reason);
  });

  it("retries once, telling the model why it was refused", async () => {
    const gen = generator(aiOutput({ text_fr: "Tout va bien depuis hier ?" }), aiOutput(), { done: true });
    const { asked, rejected } = await run({ generator: gen });
    expect(asked.map((q) => q.origin)).toEqual(["static", "ai", "static"]);
    expect(rejected).toEqual([]);
    expect(gen.inputs[0]!.refused).toEqual([{ text_fr: "Tout va bien depuis hier ?", reason: "banned phrase: tout va bien" }]);
  });

  it("drops a made-up or null example id but keeps the grounded question", async () => {
    for (const exampleId of ["invented", null]) {
      const { asked } = await run({ generator: generator(aiOutput({ exampleId }), { done: true }) });
      expect(asked.find((q) => q.origin === "ai")).toMatchObject({ ai: { exampleIds: [], passageIds: ["lupus-symptomes"] } });
    }
  });

  it("retries after a reply that is not valid JSON", async () => {
    const { InvalidJson } = await import("../server/engine.js");
    const { asked, rejected } = await run({ generator: generator(new InvalidJson("Unexpected token"), aiOutput(), { done: true }) });
    expect(asked.some((q) => q.origin === "ai")).toBe(true);
    expect(rejected).toEqual([]);
  });

  it("rebuilds option ids the model wrote badly from their labels", async () => {
    const answer = { type: "single", options: [{ id: "Oui", label: { fr: "Oui, souvent" } }, { id: "Oui", label: { fr: "Très rarement" } }] };
    const { asked } = await run({ generator: generator(aiOutput({ answer }), { done: true }) });
    const ai = asked.find((q) => q.origin === "ai")!;
    expect(ai.answer.type === "single" && ai.answer.options.map((o) => o.id)).toEqual(["oui-souvent", "tres-rarement"]);
  });

  it("refuses a question that was already asked", async () => {
    const same = aiOutput({ text_fr: "Sur 10, quelle est son intensité ?" });
    const { asked, rejected } = await run({ generator: generator(same) });
    expect(asked.some((q) => q.origin === "ai")).toBe(false);
    expect(rejected[0]).toMatch(/^already asked/);
  });

  it("also refuses a near-duplicate of an earlier question", async () => {
    const first = aiOutput({ text_fr: "Avez-vous du mal à ouvrir des bocaux ou à tourner des clés aujourd'hui ?" });
    const near = aiOutput({ text_fr: "Avez-vous du mal à ouvrir des bocaux ou à tourner des clés le matin ?" });
    const { asked, rejected } = await run({ generator: generator(first, near, near) });
    expect(asked.filter((q) => q.origin === "ai")).toHaveLength(1);
    expect(rejected[0]).toMatch(/very similar/);
  });

  it("gives up on a slow model", async () => {
    const slow: QuestionGenerator = { model: "slow", generate: () => new Promise((r) => setTimeout(() => r(aiOutput()), 200)) };
    const { asked, rejected } = await run({ generator: slow, timeoutMs: 20 });
    expect(asked.some((q) => q.origin === "ai")).toBe(false);
    expect(rejected[0]).toMatch(/timeout/);
  });

  it("an accepted AI question carries its provenance for the doctor", async () => {
    const { asked } = await run({ generator: generator(aiOutput(), { done: true }) });
    const ai = asked.find((q) => q.origin === "ai");
    expect(ai).toMatchObject({
      origin: "ai",
      text: { fr: "La douleur vous réveille-t-elle la nuit ?" },
      ai: { model: "fake-nemotron", passageIds: ["lupus-symptomes"], exampleIds: ["lupus-articulations-gonflees"] },
    });
  });
});
