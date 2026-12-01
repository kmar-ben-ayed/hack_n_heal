import type { ModuleId } from "@hk/contracts";

/** Doctor-facing module names (French), from the ideation PDF cards. */
export const MODULE_LABELS_FR: Record<ModuleId, string> = {
  "a.symptom-form": "Formulaire de symptômes dynamique",
  "a.daily-checkin": "Bilan quotidien d'une minute",
  "a.side-effect-questions": "Questions sur les effets indésirables",
  "a.glucose-postprandial": "Glycémie après les repas",
  "a.lab-scan": "Scan du bilan biologique",
  "a.doctor-question": "Question pour mon médecin",
  "a.nocturnal-hypo": "Hypoglycémies nocturnes (optionnel)",
  "b.prescription": "Plan de traitement",
  "b.dose-of-day": "Dose du jour",
  "b.taper-calendar": "Calendrier de décroissance",
  "b.reminders": "Rappels",
  "b.adherence": "Suivi de la prise",
  "b.side-effects": "Effets indésirables à surveiller",
  "b.injection-sites": "Sites d'injection",
  "b.dont-stop": "« N'arrêtez pas de vous-même »",
  "b.emergency-card": "Carte d'urgence corticoïdes (optionnel)",
  "b.sick-day-plan": "Plan jour de maladie (optionnel)",
  "b.prescription-photo": "Photo de l'ordonnance (repli)",
  "c.doctor-goals": "Objectifs du médecin",
  "c.nutrition-checklist": "Check-list nutritionnelle",
  "c.meal-log": "Suivi des repas",
  "c.calories-needs": "Calories et besoins nutritionnels",
  "c.activity": "Activité physique",
  "c.uv-reminder": "Rappel protection solaire (UV)",
  "c.alarms": "Alarmes et limites",
  "c.meal-tips": "Conseils alimentaires concrets",
  "c.fatigue-tips": "Conseils fatigue (optionnel)",
};

export const ZONE_LABELS_FR = {
  a: "A · Suivi clinique et symptômes",
  b: "B · Soins et traitement",
  c: "C · Hygiène de vie et alimentation",
} as const;
