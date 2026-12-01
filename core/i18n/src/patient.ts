import type { Locale } from "@hk/contracts";

/**
 * Patient app strings. DRAFT: the Arabic and Darija lines must be checked by a native speaker
 * and the med student before the demo. Keys are shared by every locale.
 */
const fr = {
  "activation.title": "Bienvenue",
  "activation.body": "Entrez le code que votre médecin vous a donné.",
  "activation.submit": "Continuer",
  "activation.error.invalid-format": "Le code a 8 caractères, par exemple K7Q4-2M9X.",
  "activation.error.unknown": "Ce code n'existe pas. Vérifiez-le avec votre médecin.",
  "activation.error.already-used": "Ce code a déjà été utilisé. Demandez un nouveau code à votre médecin.",
  "activation.error.expired": "Ce code a expiré. Demandez un nouveau code à votre médecin.",
  "activation.error.network": "Connexion impossible. Réessayez.",
  "home.title": "Mon suivi",
  "home.empty": "Votre médecin n'a pas encore activé de module.",
  "home.soon": "Bientôt disponible",
  "common.simulated": "Démo · données simulées",
  "common.logout": "Se déconnecter",
} as const;

export type PatientStringKey = keyof typeof fr;

const ar: Record<PatientStringKey, string> = {
  "activation.title": "مرحبا",
  "activation.body": "أدخل الرمز الذي أعطاك إياه طبيبك.",
  "activation.submit": "متابعة",
  "activation.error.invalid-format": "يتكون الرمز من 8 أحرف، مثل K7Q4-2M9X.",
  "activation.error.unknown": "هذا الرمز غير موجود. تحقق منه مع طبيبك.",
  "activation.error.already-used": "تم استعمال هذا الرمز. اطلب رمزا جديدا من طبيبك.",
  "activation.error.expired": "انتهت صلاحية هذا الرمز. اطلب رمزا جديدا من طبيبك.",
  "activation.error.network": "تعذر الاتصال. حاول مرة أخرى.",
  "home.title": "متابعتي",
  "home.empty": "لم يفعّل طبيبك أي وحدة بعد.",
  "home.soon": "قريبا",
  "common.simulated": "عرض تجريبي · بيانات محاكاة",
  "common.logout": "تسجيل الخروج",
};

const arTN: Record<PatientStringKey, string> = {
  ...ar,
  "activation.title": "مرحبا بيك",
  "activation.body": "اكتب الكود اللي عطاهولك الطبيب متاعك.",
  "activation.submit": "كمّل",
  "activation.error.unknown": "الكود هذا موش موجود. ثبّت فيه مع الطبيب متاعك.",
  "activation.error.already-used": "الكود هذا تستعمل قبل. أطلب كود جديد من الطبيب متاعك.",
  "activation.error.expired": "الكود هذا وفى وقتو. أطلب كود جديد من الطبيب متاعك.",
  "home.title": "المتابعة متاعي",
  "home.empty": "الطبيب متاعك مازال ما فعّل حتى حاجة.",
};

export const PATIENT_STRINGS: Record<Locale, Record<PatientStringKey, string>> = { fr, ar, "ar-TN": arTN };

export const t = (locale: Locale, key: PatientStringKey) => PATIENT_STRINGS[locale][key];
