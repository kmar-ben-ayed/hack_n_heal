import type { AgeBand, DiseaseProfile, Locale, Sex } from "@hk/contracts";

export const PROFILE_LABELS: Record<DiseaseProfile, string> = {
  lupus: "Lupus",
  "rheumatoid-arthritis": "Polyarthrite rhumatoïde",
  behcet: "Maladie de Behçet",
  sjogren: "Syndrome de Sjögren",
  sarcoidosis: "Sarcoïdose",
  spondyloarthritis: "Spondyloarthrite",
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
export const SEX_LABELS: Record<Sex, string> = { female: "Femme", male: "Homme" };
