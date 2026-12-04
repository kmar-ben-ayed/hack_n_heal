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
import { EXTERNAL_TEXT_PLACEHOLDER } from "./privacy.js";

/**
 * Zone A questionnaire engine. Stateless: the phone sends the answers so far, the engine returns
 * the next question. Order: static backbone -> doctor's questions -> AI questions -> closing questions.
 * Every AI question passes the guardrails below; if one fails (or the model is slow or down),
 * the AI phase ends and the questionnaire continues with the closing questions.
 */

/** A generator returns this when the model replied but not with valid JSON: refused and retried, not a failure. */
export class InvalidJson {
  constructor(public readonly message: string) {}
}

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

export const DEFAULT_AI_TIMEOUT_MS = 10000;
/** Proposals per step: the first, plus one retry told why the first was refused. */
export const AI_ATTEMPTS = 2;

/**
 * Wording that suggests a cause, a disease or a prediction. A question may only ask for detail.
 * Heuristic, to be extended with the med student.
 */
export const SUGGESTIVE = [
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

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms} ms`)), ms);
    p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    );
  });
}

/** Word overlap (Jaccard) above which two questions count as the same. */
const SIMILAR = 0.6;
const STOP = new Set(["avez", "vous", "votre", "vos", "des", "les", "une", "est", "que", "qui", "ces", "aux", "dans", "pour", "avec", "elle", "cela", "quel", "quelle"]);
const wordSet = (s: string) => new Set(normalize(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)));
function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

const slug = (s: string) => normalize(s).replace(/ /g, "-").slice(0, 40) || "option";

/**
 * Models often write option ids like "Oui" or "très souvent". Ids are only internal keys, so they are
 * rebuilt from the label (unique, kebab-case) instead of refusing an otherwise valid question.
 */
function normalizeOptionIds(raw: unknown): unknown {
  const answer = (raw as { question?: { answer?: { options?: unknown } } })?.question?.answer;
  if (!answer || !Array.isArray(answer.options)) return raw;
  const used = new Set<string>();
  const options = answer.options.map((o: { id?: unknown; label?: { fr?: unknown } }, i: number) => {
    let id = slug(String(o?.label?.fr ?? o?.id ?? `option-${i + 1}`));
    while (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    return { ...o, id };
  });
  const r = raw as { question: { answer: object } };
  return { ...r, question: { ...r.question, answer: { ...r.question.answer, options } } };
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
    // Free text may hold names or phone numbers: the external AI only learns that something was written.
    history: items.map((i) => ({ topic: i.question.topic, text_fr: i.question.text.fr, value: i.question.answer.type === "text" && i.value !== null ? EXTERNAL_TEXT_PLACEHOLDER : i.value })),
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
  if (raw instanceof InvalidJson) return { ok: false, reason: `invalid JSON: ${raw.message}` };
  const parsed = NemotronOutput.safeParse(normalizeOptionIds(raw));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, reason: `invalid format: ${[issue?.path.join("."), issue?.message ?? "unknown"].filter(Boolean).join(" ")}` };
  }
  if (parsed.data.done) return { ok: true, done: true };

  const q = parsed.data.question;
  if (!input.passages.some((p) => p.id === q.passageId)) return { ok: false, reason: `unknown passage ${q.passageId}` };
  // The example is optional provenance: an id the model made up is dropped, not trusted.
  const exampleId = q.exampleId && input.examples.some((e) => e.id === q.exampleId) ? q.exampleId : undefined;
  if (!q.text_fr.trim().endsWith("?")) return { ok: false, reason: "not a question" };

  const labels = q.answer.type === "single" || q.answer.type === "multi" ? q.answer.options.map((o) => o.label.fr) : [];
  const hits = [q.text_fr, ...labels].flatMap((s) => findBannedPhrases(s, banned));
  if (hits.length) return { ok: false, reason: `banned phrase: ${hits[0]}` };
  const suggestive = SUGGESTIVE.find((re) => re.test(q.text_fr));
  if (suggestive) return { ok: false, reason: `suggests a cause: ${suggestive}` };

  const words = wordSet(q.text_fr);
  if (items.some((i) => similarity(wordSet(i.question.text.fr), words) >= SIMILAR)) return { ok: false, reason: "already asked (same or very similar question)" };

  return {
    ok: true,
    question: {
      id: newId(),
      origin: "ai",
      topic: q.topic,
      text: { fr: q.text_fr },
      machineTranslated: false,
      answer: q.answer,
      ai: { model, exampleIds: exampleId ? [exampleId] : [], passageIds: [q.passageId], reason: q.reason },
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
  // A question with askIf is asked only after the earlier answer it depends on (e.g. "why?" after "no").
  const answered = new Map(items.map((i) => [i.question.id, i.value]));
  const nextStatic = template.staticQuestions.find((q) => !askedIds.has(q.id) && (!q.askIf || answered.get(q.askIf.questionId) === q.askIf.equals));
  if (nextStatic) {
    const { askIf: _askIf, ...question } = nextStatic;
    return ask({ ...question, origin: "static" });
  }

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
    const refused: string[] = [];
    for (let attempt = 0; attempt < AI_ATTEMPTS; attempt++) {
      try {
        const raw = await withTimeout(deps.generator.generate(input), deps.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS);
        const checked = checkAiOutput(raw, input, items, deps.banned, deps.generator.model, newId);
        if (checked.ok && "question" in checked) return ask(checked.question);
        if (checked.ok) break; // the model says it has enough
        refused.push(checked.reason);
        const text = (raw as { question?: { text_fr?: unknown } })?.question?.text_fr;
        input.refused.push({ text_fr: typeof text === "string" ? text : undefined, reason: checked.reason });
      } catch (e) {
        // A failed or slow call is not retried: the patient should not wait twice.
        refused.push(`generator failed: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
    }
    if (refused.length) aiRejected = refused.join(" | ");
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
