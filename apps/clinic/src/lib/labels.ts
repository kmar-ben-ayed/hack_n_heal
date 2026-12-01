import type { AgeBand, DiseaseProfile, Locale } from "@hk/contracts";

export const PROFILE_LABELS: Record<DiseaseProfile, string> = {
  lupus: "Lupus",
  "rheumatoid-arthritis": "Polyarthrite rhumatoïde",
  "diabetes-t1": "Diabète de type 1",
  "diabetes-t2": "Diabète de type 2",
  corticotherapy: "Corticothérapie (se combine)",
};
export const AGE_LABELS: Record<AgeBand, string> = {
  child: "Enfant",
  teen: "Adolescent",
  adult: "Adulte",
  senior: "Personne âgée",
};
export const LOCALE_LABELS: Record<Locale, string> = { fr: "Français", ar: "العربية", "ar-TN": "Darija" };
