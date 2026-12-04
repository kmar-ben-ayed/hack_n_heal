import { z } from "zod";
import { LabResultInput } from "./ra.js";
import { AgeBand, DiseaseProfile, DoctorId, Locale, ModuleId, PatientId, Sex } from "@hk/contracts";

/**
 * Zone A: questionnaire engine.
 * Every questionnaire (daily check-in, "I feel something", doctor's own questions) runs on these
 * shapes. Content is French first; ar and ar-TN are translations. Questions come from three sources:
 * static backbone, doctor-written (per patient), or AI-written (Nemotron, grounded on disease passages
 * and on the med student's example questions). The app never asks the patient their disease: it comes
 * from the profiles the doctor declared.
 */

// ---------------------------------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------------------------------

const Slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "lowercase-kebab-case");

/** French is the reference text. ar / ar-TN are translations, possibly machine-made. */
export const LocalizedText = z.object({
  fr: z.string().trim().min(1).max(300),
  ar: z.string().trim().min(1).max(300).optional(),
  "ar-TN": z.string().trim().min(1).max(300).optional(),
});
export type LocalizedText = z.infer<typeof LocalizedText>;

/** The backbone of a symptom interview (anamnèse). Every question belongs to one. */
export const Topic = z.enum([
  "antecedents", // has this happened before?
  "douleur-siege", // pain and where
  "irradiations",
  "evolution",
  "duree",
  "facteurs-declenchants",
  "intensite",
  "signes-associes",
  "autres",
]);
export type Topic = z.infer<typeof Topic>;

/** Body areas offered by a "body-area" answer. List to be validated by the med student. */
export const BodyArea = z.enum([
  "tete", "cou", "epaules", "bras", "coudes", "poignets", "mains-doigts", "thorax",
  "dos", "abdomen", "hanches", "genoux", "chevilles", "pieds", "peau", "autre",
]);
export type BodyArea = z.infer<typeof BodyArea>;

const Option = z.object({ id: Slug, label: LocalizedText });

/** What kind of answer a question expects. */
export const AnswerSpec = z
  .discriminatedUnion("type", [
    z.object({
      type: z.literal("scale"),
      min: z.number().int(),
      max: z.number().int(),
      minLabel: LocalizedText.optional(),
      maxLabel: LocalizedText.optional(),
    }),
    z.object({ type: z.literal("single"), options: z.array(Option).min(2).max(30) }),
    z.object({ type: z.literal("multi"), options: z.array(Option).min(2).max(30) }),
    z.object({ type: z.literal("yes-no") }),
    /** Answer stored in minutes. */
    z.object({ type: z.literal("duration") }),
    z.object({ type: z.literal("number"), unit: z.string().min(1).max(20), min: z.number().optional(), max: z.number().optional() }),
    z.object({ type: z.literal("body-area") }),
    /** Free text, typed or dictated. */
    z.object({ type: z.literal("text"), maxLength: z.number().int().positive().max(2000).default(500) }),
    /**
     * An optional photo for the doctor (e.g. a skin lesion), stored by zone A; the answer is the photo's id.
     * Never read by the AI: it is only sent to the doctor.
     */
    z.object({ type: z.literal("photo") }),
  ])
  .superRefine((s, ctx) => {
    if (s.type === "scale" && s.min >= s.max) ctx.addIssue({ code: "custom", message: "scale needs min < max" });
    if (s.type === "number" && s.min !== undefined && s.max !== undefined && s.min >= s.max)
      ctx.addIssue({ code: "custom", message: "number needs min < max" });
    if ((s.type === "single" || s.type === "multi") && new Set(s.options.map((o) => o.id)).size !== s.options.length)
      ctx.addIssue({ code: "custom", message: "option ids must be unique" });
  });
export type AnswerSpec = z.infer<typeof AnswerSpec>;

/** What the patient answered. null = skipped. */
export const AnswerValue = z.union([z.number(), z.string(), z.array(z.string()), z.boolean()]).nullable();
export type AnswerValue = z.infer<typeof AnswerValue>;

/** A photo answer holds the id (uuid) of a photo stored by zone A. */
export const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when `value` is a valid answer to `spec` (null, i.e. skipped, is always valid). */
export function isValidAnswer(spec: AnswerSpec, value: AnswerValue): boolean {
  if (value === null) return true;
  switch (spec.type) {
    case "scale":
      return Number.isInteger(value) && (value as number) >= spec.min && (value as number) <= spec.max;
    case "number":
      return (
        typeof value === "number" && Number.isFinite(value) &&
        (spec.min === undefined || value >= spec.min) && (spec.max === undefined || value <= spec.max)
      );
    case "duration":
      return typeof value === "number" && Number.isFinite(value) && value >= 0;
    case "yes-no":
      return typeof value === "boolean";
    case "single":
      return typeof value === "string" && spec.options.some((o) => o.id === value);
    case "multi":
      return (
        Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
        value.every((v) => spec.options.some((o) => o.id === v))
      );
    case "body-area":
      return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length && value.every((v) => BodyArea.safeParse(v).success);
    case "text":
      return typeof value === "string" && value.trim().length > 0 && value.length <= spec.maxLength;
    case "photo":
      return typeof value === "string" && PHOTO_ID.test(value);
  }
}

// ---------------------------------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------------------------------

/** What a question says and expects, without where it came from. */
export const QuestionContent = z.object({
  topic: Topic,
  text: LocalizedText,
  /** True when ar / ar-TN were produced by machine translation; shown as such. */
  machineTranslated: z.boolean().default(false),
  answer: AnswerSpec,
});
export type QuestionContent = z.infer<typeof QuestionContent>;

/** Why the AI asked this question: shown to the doctor next to the answer. */
export const AiProvenance = z.object({
  model: z.string().min(1),
  /** Med student's example questions the model was shown and relied on. */
  exampleIds: z.array(Slug),
  /** Disease passages the question is grounded on. At least one. */
  passageIds: z.array(Slug).min(1),
  reason: z.string().trim().min(1).max(300),
});
export type AiProvenance = z.infer<typeof AiProvenance>;

/** A question as it was shown to the patient, with its origin. */
export const Question = z.discriminatedUnion("origin", [
  QuestionContent.extend({ id: Slug, origin: z.literal("static") }),
  QuestionContent.extend({ id: z.string().uuid(), origin: z.literal("doctor"), doctorQuestionId: z.string().uuid() }),
  // sig: the server's signature (privacy.ts), checked on submit so a forged AI question is refused.
  QuestionContent.extend({ id: z.string().uuid(), origin: z.literal("ai"), ai: AiProvenance, sig: z.string().max(100).optional() }),
]);
export type Question = z.infer<typeof Question>;

// ---------------------------------------------------------------------------------------------------
// Questionnaire templates
// ---------------------------------------------------------------------------------------------------

/** Questionnaires written in code (server/templates.ts). */
export const StaticTemplateId = z.enum(["daily-checkin", "symptom-report", "ra-weekly", "ra-haq", "ra-flare"]);
export type StaticTemplateId = z.infer<typeof StaticTemplateId>;
/**
 * Weekly questionnaires built from the med student's files (data/clinical/scales/questions-<profile>.yaml
 * with a `weekly` block): "weekly-<profile>". Which ones exist is decided by the data, not by code.
 */
export type WeeklyTemplateId = `weekly-${string}`;
export const WEEKLY_PREFIX = "weekly-";
export const WeeklyTemplateId = z.string().regex(/^weekly-[a-z0-9]+(-[a-z0-9]+)*$/) as unknown as z.ZodType<WeeklyTemplateId, z.ZodTypeDef, string>;
export const isWeeklyTemplate = (id: string): id is WeeklyTemplateId => id.startsWith(WEEKLY_PREFIX);
export const TemplateId = z.union([StaticTemplateId, WeeklyTemplateId]);
export type TemplateId = StaticTemplateId | WeeklyTemplateId;

/** Ask a question only when an earlier answer of the same questionnaire has this value (e.g. "why?" after "no"). */
export const AskIf = z.object({ questionId: Slug, equals: z.union([z.boolean(), z.string(), z.number()]) });
export type AskIf = z.infer<typeof AskIf>;
export const TemplateQuestion = QuestionContent.extend({ id: Slug, askIf: AskIf.optional() });
export type TemplateQuestion = z.infer<typeof TemplateQuestion>;

/** Hard cap on AI questions in one session, whatever a template asks for. */
export const MAX_AI_QUESTIONS = 8;

export const QuestionnaireTemplate = z.object({
  id: TemplateId,
  version: z.number().int().positive(),
  /** The fixed backbone, asked to everyone, in this order. */
  staticQuestions: z.array(TemplateQuestion).min(1),
  /** Append this patient's active doctor questions targeting this template. */
  includeDoctorQuestions: z.boolean(),
  maxAiQuestions: z.number().int().min(0).max(MAX_AI_QUESTIONS),
  /** Asked last, after doctor and AI questions (e.g. "anything to add for your doctor?"). */
  closingQuestions: z.array(QuestionContent.extend({ id: Slug })).default([]),
}).superRefine((t, ctx) => {
  const ids = [...t.staticQuestions, ...t.closingQuestions].map((q) => q.id);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "question ids must be unique in a template" });
  t.staticQuestions.forEach((q, i) => {
    if (q.askIf && !t.staticQuestions.slice(0, i).some((p) => p.id === q.askIf!.questionId))
      ctx.addIssue({ code: "custom", message: `${q.id}: askIf must point to an earlier question` });
  });
});
export type QuestionnaireTemplate = z.infer<typeof QuestionnaireTemplate>;

// ---------------------------------------------------------------------------------------------------
// Doctor's own questions (table zone_a.doctor_questions)
// ---------------------------------------------------------------------------------------------------

export const DoctorQuestion = z.object({
  id: z.string().uuid(),
  patientId: PatientId,
  doctorId: DoctorId,
  target: TemplateId,
  /** One-off question: asked once, then deactivated. */
  once: z.boolean(),
  question: QuestionContent,
  active: z.boolean(),
  /** Set when the question comes from the reviewed side-effect catalogue (module a.side-effect-questions). */
  catalogId: z.string().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type DoctorQuestion = z.infer<typeof DoctorQuestion>;

/** Body the clinic sends to create or edit a doctor question. */
export const DoctorQuestionInput = DoctorQuestion.pick({ target: true, once: true, question: true }).extend({
  active: z.boolean().default(true),
});
export type DoctorQuestionInput = z.infer<typeof DoctorQuestionInput>;

// ---------------------------------------------------------------------------------------------------
// Answers: one completed questionnaire = one journal entry "a.questionnaire-response"
// ---------------------------------------------------------------------------------------------------

/** No questionnaire has more questions than this (static + doctor + AI + closing): larger requests are refused. */
export const MAX_ITEMS = 60;

export const ResponseItem = z
  .object({
    /** Full copy of the question as shown, so history stays exact even if a question changes later. */
    question: Question,
    value: AnswerValue,
    answeredAt: z.string().datetime(),
  })
  .refine((i) => isValidAnswer(i.question.answer, i.value), { message: "answer does not match the question", path: ["value"] });
export type ResponseItem = z.infer<typeof ResponseItem>;

export const QuestionnaireResponse = z
  .object({
    templateId: TemplateId,
    templateVersion: z.number().int().positive(),
    sessionId: z.string().uuid(),
    startedAt: z.string().datetime(),
    completedAt: z.string().datetime(),
    items: z.array(ResponseItem).min(1).max(MAX_ITEMS),
  })
  .superRefine((r, ctx) => {
    if (r.completedAt < r.startedAt) ctx.addIssue({ code: "custom", message: "completedAt before startedAt", path: ["completedAt"] });
    const ids = r.items.map((i) => i.question.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "a question appears twice", path: ["items"] });
    const ai = r.items.filter((i) => i.question.origin === "ai").length;
    if (ai > MAX_AI_QUESTIONS) ctx.addIssue({ code: "custom", message: `more than ${MAX_AI_QUESTIONS} AI questions`, path: ["items"] });
  });
export type QuestionnaireResponse = z.infer<typeof QuestionnaireResponse>;

/**
 * Unfinished session cached on the patient's phone so they can resume. Never sent to the doctor:
 * only a completed QuestionnaireResponse becomes a journal entry. Dropped after DRAFT_TTL_HOURS.
 */
export const DRAFT_TTL_HOURS = 24;
export const QuestionnaireDraft = z.object({
  patientId: PatientId,
  templateId: TemplateId,
  templateVersion: z.number().int().positive(),
  sessionId: z.string().uuid(),
  startedAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  items: z.array(ResponseItem).max(MAX_ITEMS),
  /** The question on screen when the patient left, if any. */
  pending: Question.optional(),
});
export type QuestionnaireDraft = z.infer<typeof QuestionnaireDraft>;

// ---------------------------------------------------------------------------------------------------
// Next-question API and the Nemotron call (zone A server only)
// ---------------------------------------------------------------------------------------------------

/** Patient app -> zone A API: "what's next?". The session lives on the phone; the server is stateless. */
export const NextQuestionRequest = z.object({
  templateId: TemplateId,
  sessionId: z.string().uuid(),
  items: z.array(ResponseItem).max(MAX_ITEMS),
});
export type NextQuestionRequest = z.infer<typeof NextQuestionRequest>;

export const NextQuestionResponse = z.discriminatedUnion("done", [
  z.object({ done: z.literal(true) }),
  z.object({ done: z.literal(false), question: Question }),
]);
export type NextQuestionResponse = z.infer<typeof NextQuestionResponse>;

/**
 * What Nemotron receives. Built on the server from the patient's profile: never the name, id,
 * contact details or anything identifying.
 */
export const NemotronInput = z.object({
  profiles: z.array(DiseaseProfile).min(1),
  ageBand: AgeBand,
  sex: Sex.optional(),
  locale: Locale,
  templateId: TemplateId,
  history: z.array(z.object({ topic: Topic, text_fr: z.string(), value: AnswerValue })),
  examples: z.array(z.lazy(() => ExampleQuestion)),
  /** Earlier proposals in this step that the engine refused, and why, so the model can correct itself. */
  refused: z.array(z.object({ text_fr: z.string().optional(), reason: z.string() })).default([]),
  passages: z.array(z.lazy(() => DiseasePassage)),
});
export type NemotronInput = z.infer<typeof NemotronInput>;

/** What Nemotron must return (JSON). Anything else is rejected and the static fallback is used. */
export const NemotronOutput = z.discriminatedUnion("done", [
  z.object({ done: z.literal(true) }),
  z.object({
    done: z.literal(false),
    question: z.object({
      text_fr: z.string().trim().min(5).max(300),
      topic: Topic,
      // The AI never asks for a photo: photos go to the doctor only, and only where the guide plans one.
      answer: AnswerSpec.refine((a) => a.type !== "photo", "the AI may not ask for a photo"),
      // Optional provenance: models sometimes send null or a malformed id; the engine keeps it only if it exists.
      exampleId: z.string().nullish().transform((v) => v ?? undefined),
      passageId: Slug,
      // Shown to the doctor; a long explanation is shortened rather than refused.
      reason: z.string().trim().min(1).transform((r) => (r.length > 300 ? `${r.slice(0, 297)}…` : r)),
    }),
  }),
]);
export type NemotronOutput = z.infer<typeof NemotronOutput>;

// ---------------------------------------------------------------------------------------------------
// Clinical content files (data/clinical, French, from the med student)
// ---------------------------------------------------------------------------------------------------

/** Header required on every file in data/clinical (same as data/schemas/clinical-item.schema.json). */
const ClinicalHeader = z.object({
  id: Slug,
  source: z.string().min(5),
  languages: z.array(Locale).optional(),
});

export const PassageTopic = z.enum(["symptomes", "signes-associes", "facteurs", "evolution", "signes-alerte"]);
export type PassageTopic = z.infer<typeof PassageTopic>;

/** One passage of disease documentation: data/clinical/diseases/<profile>-<topic>.yaml */
export const DiseasePassage = ClinicalHeader.extend({
  profile: DiseaseProfile,
  topic: PassageTopic,
  text_fr: z.string().trim().min(20).max(3000),
});
export type DiseasePassage = z.infer<typeof DiseasePassage>;

/** One example question written by the med student. */
export const ExampleQuestion = z.object({
  id: Slug,
  profile: DiseaseProfile,
  topic: Topic,
  text_fr: z.string().trim().min(5).max(300),
  answer: AnswerSpec,
});
export type ExampleQuestion = z.infer<typeof ExampleQuestion>;

/** The med student's example questions for one disease: data/clinical/scales/questions-<profile>.yaml */
export const ExampleQuestionSet = ClinicalHeader.extend({
  profile: DiseaseProfile,
  /**
   * Present when the patient fills these questions in as a weekly questionnaire ("weekly-<profile>").
   * Without it, the questions are only examples for the question engine.
   */
  weekly: z
    .object({
      version: z.number().int().positive(),
      /** Module the doctor switches on for it (offered only to patients with this profile). */
      module: ModuleId,
      title: LocalizedText,
      /** Doctor's page title. */
      title_doctor_fr: z.string().min(3),
      max_ai_questions: z.number().int().min(0).max(MAX_AI_QUESTIONS).default(0),
      /** The patient is told it is due when the last one is older than this. */
      every_days: z.number().int().positive().default(7),
    })
    .optional(),
  questions: z
    .array(
      ExampleQuestion.omit({ profile: true }).extend({
        /** Weekly questionnaire only: ask when an earlier answer has this value. */
        ask_if: z.object({ question: Slug, equals: z.union([z.boolean(), z.string(), z.number()]) }).optional(),
      }),
    )
    .min(1),
}).superRefine((s, ctx) => {
  s.questions.forEach((q, i) => {
    if (q.ask_if && !s.questions.slice(0, i).some((p) => p.id === q.ask_if!.question))
      ctx.addIssue({ code: "custom", message: `${q.id}: ask_if must point to an earlier question` });
    if (q.answer.type === "photo" && !s.weekly) ctx.addIssue({ code: "custom", message: `${q.id}: a photo question needs a weekly questionnaire` });
  });
});
export type ExampleQuestionSet = z.infer<typeof ExampleQuestionSet>;

/** Side-effect questions for one treatment, reviewed by the med student: data/clinical/scales/side-effects-<treatment>.yaml */
export const SideEffectSet = ClinicalHeader.extend({
  treatment_fr: z.string().min(2),
  questions: z.array(z.object({ id: Slug, topic: Topic, text_fr: z.string().trim().min(5).max(300), answer: AnswerSpec })).min(1),
});
export type SideEffectSet = z.infer<typeof SideEffectSet>;

/**
 * A disease monitoring guide from the med student (data/clinical/references/*.yaml): the situations to
 * watch, their level, the wording of the hypothesis and the follow-up actions the doctor may consider.
 * The AI analysis may only propose situations and suggestions from such a guide.
 */
export const ReferenceSituation = z.object({
  id: Slug,
  level: z.enum(["rouge", "orange", "vert", "facteur"]),
  hypothesis_fr: z.string().min(3),
  criteria_fr: z.string().min(3),
  suggestions: z.array(z.object({ id: Slug, text_fr: z.string().min(3) })).min(1),
});
export type ReferenceSituation = z.infer<typeof ReferenceSituation>;
/** A drug of the guide and what to monitor with it (guide section 2). */
export const ReferenceTreatment = z.object({ id: Slug, class_fr: z.string(), name_fr: z.string(), route_fr: z.string(), monitoring_fr: z.string() });
export type ReferenceTreatment = z.infer<typeof ReferenceTreatment>;
/** A lab value outside these limits is an "anomalie biologique saisie" (guide section 5). */
export const LabLimit = z.object({ id: Slug, label_fr: z.string(), unit: z.string(), low: z.number().optional(), high: z.number().optional() });
export type LabLimit = z.infer<typeof LabLimit>;

/**
 * The RA guide's numbers (sections 3 and 5 of the monitoring guide), kept in the med student's file so he can
 * change them without touching code. The app only compares answers with them; it never sets them.
 */
export const RaThresholds = z
  .object({
    /** Fever: temperature strictly above this (°C). */
    fever_c: z.number().min(37).max(41),
    /** High fever, an emergency sign: strictly above this (°C). */
    high_fever_c: z.number().min(37).max(42),
    /** Long morning stiffness: strictly more than this many minutes. */
    morning_stiffness_min: z.number().int().min(1).max(600),
    das28: z.object({
      remission_below: z.number().positive(),
      low_max: z.number().positive(),
      moderate_max: z.number().positive(),
      /** Flare: a rise of strictly more than this, or crossing above low_max. */
      flare_rise_above: z.number().positive(),
    }),
    rapid3: z.object({ remission_max: z.number().min(0).max(30), high_above: z.number().min(0).max(30) }),
    /** The HAQ is due again after this many days. */
    haq_every_days: z.number().int().positive(),
    /** Long corticoid treatment: strictly more than this many days. */
    corticoids_long_days: z.number().int().positive(),
    /** A CRP or ESR counts for the DAS28 if sampled at most this many days before. */
    lab_recent_days: z.number().int().positive(),
    /** Lab anomalies count for the analysis if the result is at most this many days old. */
    lab_anomaly_days: z.number().int().positive(),
  })
  .refine((t) => t.das28.remission_below <= t.das28.low_max && t.das28.low_max <= t.das28.moderate_max, "DAS28 bands must go up")
  .refine((t) => t.rapid3.remission_max <= t.rapid3.high_above, "RAPID3 bands must go up");
export type RaThresholds = z.infer<typeof RaThresholds>;

/** A paragraph of the guide kept as written: section 1 (doctor setup, patient follow-up) and section 7 (left out). */
export const GuideParagraph = z.object({ id: Slug, title_fr: z.string().min(2), text_fr: z.string().min(3) });
export type GuideParagraph = z.infer<typeof GuideParagraph>;
/** A score retained by the guide (section 3): what it needs, how the guide reads it, its role in the app. */
/**
 * How the app computes a score from the weekly answers and the lab results, when the guide's inputs are all
 * collected. An input without a source (`question` or `lab`) is one the app does not collect yet: the score is
 * then shown as "non calculable" with what is missing, never as a low value.
 */
export const ScoreInput = z.object({
  label_fr: z.string().min(2),
  question: Slug.optional(),
  /** A lab value typed by the patient (zone A lab form), sampled at most `lab_recent_days` before. */
  lab: z.string().min(2).optional(),
  /** Value per option id, for a single-choice question. */
  values: z.record(z.number()).optional(),
  weight: z.number().default(1),
  /** ln1p: natural logarithm of (value + 1), as in the ASDAS-CRP formula. */
  transform: z.enum(["ln1p"]).optional(),
});
export type ScoreInput = z.infer<typeof ScoreInput>;
export const ScoreCompute = z.object({
  method: z.enum(["mean", "sum"]),
  inputs: z.array(ScoreInput).min(1),
  /** Added to the weighted sum (0 by default). */
  constant: z.number().default(0),
  decimals: z.number().int().min(0).max(2).default(1),
  /** Ordered bands: the first whose `below` is above the value; the last one has no `below`. */
  bands: z.array(z.object({ below: z.number().optional(), label_fr: z.string().min(2) })).min(1),
  lab_recent_days: z.number().int().positive().default(30),
  /** Variation the guide calls relevant, shown next to the previous value. */
  relevant_change: z.number().positive().optional(),
});
export type ScoreCompute = z.infer<typeof ScoreCompute>;
export const ReferenceScore = z.object({
  id: Slug,
  name_fr: z.string().min(2),
  data_fr: z.string().min(3),
  thresholds_fr: z.string().min(3),
  role_fr: z.string().min(3),
  compute: ScoreCompute.optional(),
});

/** One condition of a weekly rule, on an answer of the weekly questionnaire, a computed score or a lab value. */
export const RuleCondition = z
  .object({
    question: Slug.optional(),
    score: Slug.optional(),
    lab: z.string().min(2).optional(),
    equals: z.union([z.boolean(), z.string(), z.number()]).optional(),
    at_least: z.number().optional(),
    below: z.number().optional(),
  })
  .refine((c) => [c.question, c.score, c.lab].filter((x) => x !== undefined).length === 1, "one of question, score or lab")
  .refine((c) => [c.equals, c.at_least, c.below].filter((x) => x !== undefined).length === 1, "one of equals, at_least or below");
export type RuleCondition = z.infer<typeof RuleCondition>;
/**
 * Maps the weekly answers to a situation of the guide. "detected": the answer states the guide's criterion;
 * "to-check": the answer is broader than the criterion, a lead for the doctor. Alert levels are not set here:
 * core/safety decides them from the situation's level and this status.
 */
export const WeeklyRule = z.object({
  situation: Slug,
  status: z.enum(["detected", "to-check"]),
  any: z.array(RuleCondition).min(1),
});
export type WeeklyRule = z.infer<typeof WeeklyRule>;
export type ReferenceScore = z.infer<typeof ReferenceScore>;

/** How the guide names each level for the doctor (e.g. the delay for an orange situation). */
export const ReferenceLevels = z.object({ rouge: z.string(), orange: z.string(), facteur: z.string(), vert: z.string() });

export const ClinicalReference = ClinicalHeader.extend({
  profile: DiseaseProfile,
  note: z.string().optional(),
  situations: z.array(ReferenceSituation).min(1),
  treatments: z.array(ReferenceTreatment).default([]),
  lab_limits: z.array(LabLimit).default([]),
  thresholds: RaThresholds.optional(),
  levels: ReferenceLevels.optional(),
  /** Section 1A: what the doctor sets up at the start. */
  setup: z.array(GuideParagraph).default([]),
  /** Section 1B: what the patient follows between visits. */
  follow_up: z.array(GuideParagraph).default([]),
  /** Section 3. */
  scores: z.array(ReferenceScore).default([]),
  /** Section 7: deliberately outside the app. */
  excluded: z.array(GuideParagraph).default([]),
  /** Rules applied to the weekly questionnaire of this disease (analysis for the doctor and alerts). */
  weekly_rules: z.array(WeeklyRule).default([]),
}).superRefine((r, ctx) => {
  const situations = new Set(r.situations.map((x) => x.id));
  const scores = new Set(r.scores.map((x) => x.id));
  for (const rule of r.weekly_rules) {
    if (!situations.has(rule.situation)) ctx.addIssue({ code: "custom", message: `weekly_rules: unknown situation ${rule.situation}` });
    for (const c of rule.any) if (c.score && !scores.has(c.score)) ctx.addIssue({ code: "custom", message: `weekly_rules: unknown score ${c.score}` });
  }
}).refine((r) => r.profile !== "rheumatoid-arthritis" || (r.thresholds && r.levels), "the RA reference needs its thresholds and level names");
export type ClinicalReference = z.infer<typeof ClinicalReference>;

/** The doctor adds catalogue questions by id; their wording always comes from the catalogue. */
export const FromCatalogInput = z.object({
  catalogIds: z.array(Slug).min(1).max(20),
  target: z.lazy(() => TemplateId),
  once: z.boolean().default(false),
});

// ---------------------------------------------------------------------------------------------------
// Summaries for the doctor
// ---------------------------------------------------------------------------------------------------

/** One point of a summary. Always cites the submissions (journal entry ids) it comes from. */
export const SummaryPoint = z.object({
  text_fr: z.string().trim().min(3).max(400),
  entryIds: z.array(z.string().uuid()).min(1),
});
export type SummaryPoint = z.infer<typeof SummaryPoint>;

/**
 * A summary of one submission, or of every submission since the last appointment.
 * `ai`: written by Nemotron and checked point by point. `facts`: the factual fallback (no AI).
 */
export const DoctorSummary = z.object({
  kind: z.enum(["ai", "facts"]),
  model: z.string().optional(),
  points: z.array(SummaryPoint),
  /** Every submission the summary covers. */
  entryIds: z.array(z.string().uuid()),
  generatedAt: z.string().datetime(),
  /** Points the checks removed (count only), so the doctor knows the summary was filtered. */
  dropped: z.number().int().min(0).default(0),
  /** How the summary was built; stored summaries of an older format are rewritten. */
  format: z.number().int().optional(),
});

/** Bump when the way summaries are built changes (5: compact: scales on one line, latest notes, few AI points, no empty points). */
export const SUMMARY_FORMAT = 5;
export type DoctorSummary = z.infer<typeof DoctorSummary>;

/** What Nemotron must return when summarizing. */
export const SummaryOutput = z.object({
  points: z.array(z.object({ text_fr: z.string(), entryIds: z.array(z.string()) })).max(12),
});

/** The overview the doctor sees: everything since the last appointment. */
export const Overview = z.object({
  lastVisitAt: z.string().datetime().nullable(),
  /** The next appointment the doctor planned, if any. */
  nextVisitAt: z.string().datetime().nullable(),
  /** Start of the period covered: the last appointment, or 30 days back when none is set. */
  since: z.string().datetime(),
  count: z.number().int(),
  summary: DoctorSummary.nullable(),
});
export type Overview = z.infer<typeof Overview>;

export const LastVisitInput = z.object({ at: z.string().datetime() });
/** The next appointment; null clears it. */
export const NextVisitInput = z.object({ at: z.string().datetime().nullable() });

/** An alert shown to the doctor (level from core/safety). */
export const ZoneAlert = z.object({
  id: z.string().uuid(),
  entryId: z.string().uuid(),
  ruleId: z.string(),
  level: z.number().int().min(0).max(3),
  messageKey: z.string(),
  excerpt: z.string(),
  createdAt: z.string().datetime(),
  acknowledgedAt: z.string().datetime().nullable(),
  /** The patient's app showed 190 when this was sent (false: found later in an older submission). */
  shownToPatient: z.boolean(),
});
export type ZoneAlert = z.infer<typeof ZoneAlert>;

/** What the patient's app is told after sending: the safety level to show right away. */
export const SubmitSafety = z.object({ level: z.number().int().min(0).max(3), messageKey: z.string() });
export type SubmitSafety = z.infer<typeof SubmitSafety>;

// ---------------------------------------------------------------------------------------------------
// Journal entry types owned by zone A
// ---------------------------------------------------------------------------------------------------

/** "Question pour mon médecin": what the patient sends (journal entry a.doctor-question). */
export const PatientQuestionInput = z.object({ text: z.string().trim().min(1).max(1000) });
export type PatientQuestionInput = z.infer<typeof PatientQuestionInput>;

/** A patient's question as both sides see it. */
export const PatientQuestion = z.object({
  entryId: z.string().uuid(),
  text: z.string(),
  askedAt: z.string().datetime(),
  answeredAt: z.string().datetime().nullable(),
  /** The doctor's written reply; null with answeredAt set = handled at the consultation. */
  reply: z.string().nullable(),
});
export type PatientQuestion = z.infer<typeof PatientQuestion>;

export const AnswerQuestionInput = z.object({ reply: z.string().trim().max(2000).optional() });

export { GlucoseReadingInput } from "./glucose.js";
import { GlucoseReadingInput as GlucoseEntry } from "./glucose.js";

export const EntryTypes = {
  "a.questionnaire-response": QuestionnaireResponse,
  "a.doctor-question": PatientQuestionInput,
  "a.glucose-reading": GlucoseEntry,
  "a.lab-result": LabResultInput,
} satisfies Record<`a.${string}`, z.ZodTypeAny>;
