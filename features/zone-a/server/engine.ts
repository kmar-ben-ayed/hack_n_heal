import type { AgeBand, DiseaseProfile, Locale, Sex } from "@hk/contracts";
import {
  MAX_AI_QUESTIONS,
  NemotronInput,
  NemotronOutput,
  type DoctorQuestion,
  type NextQuestionResponse,
  type Question,
  type QuestionnaireTemplate,
  type ResponseItem,
} from "../contracts.js";
import { examplesFor, passagesFor, type ClinicalContent } from "./content.js";
import { localizeQuestion, type Translator } from "./translate.js";
import { findBannedPhrases } from "./wording.js";

/**
 * Zone A questionnaire engine. Stateless: the phone sends the answers so far, the engine returns
 * the next question. Order: static backbone -> doctor's questions -> AI questions -> closing questions.
 * Every AI question passes the guardrails below; if one fails (or the model is slow or down),
 * the AI phase ends and the questionnaire continues with the closing questions.
 */

/** Anything that turns a NemotronInput into raw model output (the Nemotron client, or a fake in tests). */
export interface QuestionGenerator {
  readonly model: string;
  generate(input: NemotronInput): Promise<unknown>;
}

/** What the engine knows about the patient. Nothing identifying: no name, id or contact. */
export interface EnginePatient {
  profiles: DiseaseProfile[];
  ageBand: AgeBand;
  sex?: Sex;
  locale: Locale;
}

export interface EngineDeps {
  content: ClinicalContent;
  banned: readonly string[];
  /** Absent = no AI questions (static and doctor questions only). */
  generator?: QuestionGenerator;
  /** Absent = questions stay in French. */
  translator?: Translator;
  timeoutMs?: number;
  newId?: () => string;
}

export interface EngineRequest {
  patient: EnginePatient;
  template: QuestionnaireTemplate;
  /** This patient's doctor questions (any target, any state); the engine keeps the relevant ones. */
  doctorQuestions: readonly DoctorQuestion[];
  items: readonly ResponseItem[];
}

export interface EngineResult {
  response: NextQuestionResponse;
  /** Set when the model's output was refused or the call failed: why the AI phase ended. For logs. */
  aiRejected?: string;
}

export const DEFAULT_AI_TIMEOUT_MS = 8000;

/**
 * Wording that suggests a cause, a disease or a prediction. A question may only ask for detail.
 * Heuristic, to be extended with the med student.
 */
const SUGGESTIVE = [
  /\bpeut[- ]être\b/i,
  /\bpourrai(?:t|ent)\s+(?:être|indiquer|signifier)\b/i,
  /\bprobablement\b/i,
  /\b(?:signe|symptôme)s?\s+(?:d'|de |du |des )/i,
  /\bà cause d/i,
  /\bd[uû]e?s?\s+à\b/i,
  /\bvous souffrez\b/i,
  /\b(?:crise|poussée)\s+(?:de|d')/i,
  /\bc'est\s+(?:un|une|le|la)\b/i,
];

const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms} ms`)), ms);
    p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    );
  });
}

/** What Nemotron is given for this patient and session. */
export function buildNemotronInput(content: ClinicalContent, req: EngineRequest): NemotronInput {
  const { patient, template, items } = req;
  return NemotronInput.parse({
    profiles: patient.profiles,
    ageBand: patient.ageBand,
    sex: patient.sex,
    locale: patient.locale,
    templateId: template.id,
    history: items.map((i) => ({ topic: i.question.topic, text_fr: i.question.text.fr, value: i.value })),
    examples: examplesFor(content, patient.profiles),
    passages: passagesFor(content, patient.profiles),
  });
}

/**
 * Checks raw model output. Returns the question to show, or the reason it was refused.
 * Exported for tests and for logging which rule fired.
 */
export function checkAiOutput(
  raw: unknown,
  input: NemotronInput,
  items: readonly ResponseItem[],
  banned: readonly string[],
  model: string,
  newId: () => string,
): { ok: true; question: Question } | { ok: true; done: true } | { ok: false; reason: string } {
  const parsed = NemotronOutput.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: `invalid format: ${parsed.error.issues[0]?.message ?? "unknown"}` };
  if (parsed.data.done) return { ok: true, done: true };

  const q = parsed.data.question;
  if (!input.passages.some((p) => p.id === q.passageId)) return { ok: false, reason: `unknown passage ${q.passageId}` };
  if (q.exampleId && !input.examples.some((e) => e.id === q.exampleId)) return { ok: false, reason: `unknown example ${q.exampleId}` };
  if (!q.text_fr.trim().endsWith("?")) return { ok: false, reason: "not a question" };

  const labels = q.answer.type === "single" || q.answer.type === "multi" ? q.answer.options.map((o) => o.label.fr) : [];
  const hits = [q.text_fr, ...labels].flatMap((s) => findBannedPhrases(s, banned));
  if (hits.length) return { ok: false, reason: `banned phrase: ${hits[0]}` };
  const suggestive = SUGGESTIVE.find((re) => re.test(q.text_fr));
  if (suggestive) return { ok: false, reason: `suggests a cause: ${suggestive}` };

  const text = normalize(q.text_fr);
  if (items.some((i) => normalize(i.question.text.fr) === text)) return { ok: false, reason: "already asked" };

  return {
    ok: true,
    question: {
      id: newId(),
      origin: "ai",
      topic: q.topic,
      text: { fr: q.text_fr },
      machineTranslated: false,
      answer: q.answer,
      ai: { model, exampleIds: q.exampleId ? [q.exampleId] : [], passageIds: [q.passageId], reason: q.reason },
    },
  };
}

export async function nextQuestion(deps: EngineDeps, req: EngineRequest): Promise<EngineResult> {
  const { template, items } = req;
  const newId = deps.newId ?? (() => globalThis.crypto.randomUUID());
  const askedIds = new Set(items.map((i) => i.question.id));
  const askedDoctor = new Set(items.flatMap((i) => (i.question.origin === "doctor" ? [i.question.doctorQuestionId] : [])));
  const aiCount = items.filter((i) => i.question.origin === "ai").length;
  const closingStarted = template.closingQuestions.some((q) => askedIds.has(q.id));

  // 1. Static backbone, in order.
  const nextStatic = template.staticQuestions.find((q) => !askedIds.has(q.id));
  if (nextStatic) return ask({ ...nextStatic, origin: "static" });

  // 2. The doctor's questions for this questionnaire.
  if (template.includeDoctorQuestions && !closingStarted) {
    const dq = req.doctorQuestions.find((d) => d.active && d.target === template.id && !askedDoctor.has(d.id));
    if (dq) return ask({ ...dq.question, id: newId(), origin: "doctor", doctorQuestionId: dq.id });
  }

  // 3. AI questions, until the model says done, a check fails, or the limit is reached.
  let aiRejected: string | undefined;
  const limit = Math.min(template.maxAiQuestions, MAX_AI_QUESTIONS);
  if (deps.generator && !closingStarted && aiCount < limit) {
    const input = buildNemotronInput(deps.content, req);
    try {
      const raw = await withTimeout(deps.generator.generate(input), deps.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS);
      const checked = checkAiOutput(raw, input, items, deps.banned, deps.generator.model, newId);
      if (checked.ok && "question" in checked) return ask(checked.question);
      if (!checked.ok) aiRejected = checked.reason;
    } catch (e) {
      aiRejected = `generator failed: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  // 4. Closing questions, then done.
  const nextClosing = template.closingQuestions.find((q) => !askedIds.has(q.id));
  if (nextClosing) return ask({ ...nextClosing, origin: "static" }, aiRejected);
  return { response: { done: true }, aiRejected };

  /** Shows the question in the patient's language (machine-translated when needed). */
  async function ask(question: Question, rejected?: string): Promise<EngineResult> {
    const localized = await localizeQuestion(question, req.patient.locale, deps.translator, deps.banned);
    return { response: { done: false, question: localized }, ...(rejected ? { aiRejected: rejected } : {}) };
  }
}
