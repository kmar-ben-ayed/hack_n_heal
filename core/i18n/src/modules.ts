import type { Locale, ModuleId } from "@hk/contracts";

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
  "b.insulin": "Règle d'insuline du médecin",
  "c.doctor-goals": "Objectifs du médecin",
  "c.nutrition-checklist": "Check-list nutritionnelle",
  "c.meal-log": "Suivi des repas",
  "c.calories-needs": "Calories et besoins nutritionnels",
  "c.activity": "Activité physique",
  "c.uv-reminder": "Rappel protection solaire (UV)",
  "c.alarms": "Alarmes et limites",
  "c.meal-tips": "Conseils alimentaires concrets",
  "c.fatigue-tips": "Conseils fatigue (optionnel)",
  "c.weather": "Conseils chaleur",
  "c.hygiene": "Hygiène quotidienne",
};

export const ZONE_LABELS_FR = {
  a: "A · Suivi clinique et symptômes",
  b: "B · Soins et traitement",
  c: "C · Hygiène de vie et alimentation",
} as const;

/**
 * Patient-facing module names, in the patient's language. DRAFT: Arabic and Darija need a native
 * speaker and the med student before the demo. French reuses the doctor labels without
 * "(optionnel)" / "(repli)", which only matter to the doctor.
 */
const MODULE_LABELS_AR: Record<ModuleId, string> = {
  "a.symptom-form": "استمارة الأعراض",
  "a.daily-checkin": "متابعة يومية في دقيقة",
  "a.side-effect-questions": "أسئلة عن الأعراض الجانبية",
  "a.glucose-postprandial": "السكر بعد الأكل",
  "a.lab-scan": "تصوير التحاليل",
  "a.doctor-question": "سؤال لطبيبي",
  "a.nocturnal-hypo": "هبوط السكر في الليل",
  "b.prescription": "خطة العلاج",
  "b.dose-of-day": "دواء اليوم",
  "b.taper-calendar": "رزنامة تخفيض الدواء",
  "b.reminders": "التذكير",
  "b.adherence": "متابعة أخذ الدواء",
  "b.side-effects": "أعراض جانبية للمراقبة",
  "b.injection-sites": "أماكن الحقن",
  "b.dont-stop": "لا توقف الدواء من نفسك",
  "b.emergency-card": "بطاقة الطوارئ للكورتيزون",
  "b.sick-day-plan": "خطة يوم المرض",
  "b.prescription-photo": "صورة الوصفة",
  "b.insulin": "قاعدة الأنسولين من الطبيب",
  "c.doctor-goals": "أهداف طبيبي",
  "c.nutrition-checklist": "قائمة الأكل اليومية",
  "c.meal-log": "وجباتي",
  "c.calories-needs": "السعرات والحاجيات",
  "c.activity": "النشاط البدني",
  "c.uv-reminder": "الحماية من الشمس",
  "c.alarms": "التنبيهات والحدود",
  "c.meal-tips": "نصائح للأكل",
  "c.fatigue-tips": "نصائح للتعب",
  "c.weather": "نصائح عند الحرارة",
  "c.hygiene": "العناية اليومية بالجسم",
};

const MODULE_LABELS_TN: Record<ModuleId, string> = {
  ...MODULE_LABELS_AR,
  "a.doctor-question": "سؤال للطبيب متاعي",
  "b.dose-of-day": "دوا اليوم",
  "b.dont-stop": "ما تحبسش الدوا وحدك",
  "c.doctor-goals": "أهداف الطبيب متاعي",
  "c.meal-log": "الماكلة متاعي",
};

const stripDoctorNote = (s: string) => s.replace(/\s*\((optionnel|repli)\)$/, "");

export const MODULE_LABELS: Record<Locale, Record<ModuleId, string>> = {
  fr: Object.fromEntries(Object.entries(MODULE_LABELS_FR).map(([k, v]) => [k, stripDoctorNote(v)])) as Record<ModuleId, string>,
  ar: MODULE_LABELS_AR,
  "ar-TN": MODULE_LABELS_TN,
};
