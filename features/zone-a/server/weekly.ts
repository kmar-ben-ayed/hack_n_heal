import type { DiseaseProfile, ModuleId } from "@hk/contracts";
import { QuestionnaireTemplate, WEEKLY_PREFIX, isWeeklyTemplate, type ExampleQuestionSet, type LocalizedText, type TemplateId, type WeeklyTemplateId } from "../contracts.js";
import { loadClinicalContent, type ClinicalContent } from "./content.js";
import type { MetricInfo } from "../thresholds.js";

/**
 * Weekly questionnaires built from the med student's files: every data/clinical/scales/questions-<profile>.yaml
 * with a `weekly` block becomes "weekly-<profile>", asked in the file's order to patients with that profile.
 * Adding a disease's weekly questionnaire is a data change only.
 */
export interface WeeklyQuestionnaire {
  id: WeeklyTemplateId;
  profile: DiseaseProfile;
  module: ModuleId;
  title: LocalizedText;
  titleDoctorFr: string;
  everyDays: number;
  template: QuestionnaireTemplate;
  /** Values the doctor can set alert thresholds on: the questionnaire's 0-10 scales and numbers ("a.<id>.<question>"). */
  metrics: MetricInfo[];
}

export const weeklyId = (profile: DiseaseProfile): WeeklyTemplateId => `${WEEKLY_PREFIX}${profile}`;

export function weeklyOf(set: ExampleQuestionSet): WeeklyQuestionnaire {
  const w = set.weekly!;
  const id = weeklyId(set.profile);
  const template = QuestionnaireTemplate.parse({
    id,
    version: w.version,
    includeDoctorQuestions: true,
    maxAiQuestions: w.max_ai_questions,
    staticQuestions: set.questions.map((q) => ({
      id: q.id,
      topic: q.topic,
      text: { fr: q.text_fr },
      answer: q.answer,
      ...(q.ask_if ? { askIf: { questionId: q.ask_if.question, equals: q.ask_if.equals } } : {}),
    })),
    closingQuestions: [],
  });
  const metrics = template.staticQuestions.flatMap((q): MetricInfo[] =>
    q.answer.type === "scale"
      ? [{ id: `a.${id}.${q.id}`, label: q.text.fr, unit: `/${q.answer.max}`, min: q.answer.min, max: q.answer.max }]
      : q.answer.type === "number" && q.answer.min !== undefined && q.answer.max !== undefined
        ? [{ id: `a.${id}.${q.id}`, label: q.text.fr, unit: ` ${q.answer.unit}`, min: q.answer.min, max: q.answer.max }]
        : [],
  );
  return { id, profile: set.profile, module: w.module, title: w.title, titleDoctorFr: w.title_doctor_fr, everyDays: w.every_days, template, metrics };
}

export const weeklyQuestionnaires = (content: ClinicalContent): WeeklyQuestionnaire[] => (content.weekly ?? []).map(weeklyOf);

let cached: WeeklyQuestionnaire[] | undefined;
/** From data/clinical, read once (for code that has no ClinicalContent at hand, e.g. labels). */
export function defaultWeekly(): WeeklyQuestionnaire[] {
  cached ??= weeklyQuestionnaires(loadClinicalContent());
  return cached;
}

/** "questionnaire hebdomadaire lupus (LES)" for a weekly id, or undefined for a code template. */
export function weeklyTitleFr(id: TemplateId, list: readonly WeeklyQuestionnaire[] = defaultWeekly()): string | undefined {
  return isWeeklyTemplate(id) ? (list.find((w) => w.id === id)?.titleDoctorFr ?? id) : undefined;
}
