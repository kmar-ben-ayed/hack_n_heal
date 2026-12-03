import type { DiseaseProfile, ModuleId } from "@hk/contracts";

/**
 * Modules pre-ticked when the doctor picks a profile, from the ideation PDF p.2.
 * The doctor can switch any of them on or off afterwards. The list per disease is marked
 * "to validate with medical teammates" in the PDF, so treat these as editable defaults.
 * Injections (b.injection-sites) are on for type 1 only; for type 2 the doctor enables them
 * if insulin is prescribed.
 */
const COMMON: ModuleId[] = [
  "a.daily-checkin",
  "a.doctor-question",
  "a.side-effect-questions",
  "a.lab-scan",
  "b.prescription",
  "b.dose-of-day",
  "b.reminders",
  "b.adherence",
  "b.side-effects",
  "c.doctor-goals",
];

const BY_PROFILE: Record<DiseaseProfile, ModuleId[]> = {
  lupus: ["a.symptom-form", "c.uv-reminder", "c.fatigue-tips"],
  "rheumatoid-arthritis": ["a.symptom-form"],
  // Behçet and Sjögren: fatigue is a weekly item of both guides (EVA 0-10). Defaults to confirm with the med student.
  behcet: ["a.symptom-form", "c.fatigue-tips"],
  sjogren: ["a.symptom-form", "c.fatigue-tips"],
  // Sarcoidosis (FAS fatigue score) and spondyloarthritis (fatigue in the BASDAI): same defaults, to confirm with the med student.
  sarcoidosis: ["a.symptom-form", "c.fatigue-tips"],
  spondyloarthritis: ["a.symptom-form", "c.fatigue-tips"],
  "diabetes-t1": ["a.glucose-postprandial", "a.nocturnal-hypo", "b.injection-sites", "b.sick-day-plan", "c.meal-log", "c.alarms"],
  "diabetes-t2": ["a.glucose-postprandial", "c.meal-log", "c.calories-needs", "c.activity", "c.nutrition-checklist", "c.alarms"],
  corticotherapy: ["b.taper-calendar", "b.dont-stop", "b.emergency-card", "a.glucose-postprandial", "c.nutrition-checklist"],
};

export function defaultModulesFor(profiles: DiseaseProfile[]): ModuleId[] {
  return [...new Set([...COMMON, ...profiles.flatMap((p) => BY_PROFILE[p])])].sort();
}
