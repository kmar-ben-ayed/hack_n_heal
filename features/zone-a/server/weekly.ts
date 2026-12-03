import type { DiseaseProfile, ModuleId } from "@hk/contracts";
import { QuestionnaireTemplate, WEEKLY_PREFIX, isWeeklyTemplate, type ExampleQuestionSet, type LocalizedText, type TemplateId, type WeeklyTemplateId } from "../contracts.js";
import { loadClinicalContent, type ClinicalContent } from "./content.js";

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
  template: QuestionnaireTemplate;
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
  return { id, profile: set.profile, module: w.module, title: w.title, titleDoctorFr: w.title_doctor_fr, template };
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
