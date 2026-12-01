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
  "activation.has-account": "J'ai déjà un compte",
  "login.title": "Connexion",
  "login.email": "Adresse e-mail",
  "login.password": "Mot de passe",
  "login.submit": "Se connecter",
  "login.have-code": "J'ai un code de mon médecin",
  "login.forgot": "Mot de passe oublié ? Demandez un nouveau code à votre médecin.",
  "login.error.wrong-credentials": "E-mail ou mot de passe incorrect.",
  "login.error.too-many-attempts": "Trop d'essais. Réessayez dans 15 minutes.",
  "account.title": "Créez votre accès",
  "account.body": "Choisissez l'e-mail et le mot de passe que vous utiliserez pour vous reconnecter.",
  "account.reset-body": "Choisissez un nouveau mot de passe. Vos autres appareils seront déconnectés.",
  "account.password-hint": "Au moins 8 caractères.",
  "account.confirm": "Confirmez le mot de passe",
  "account.submit": "Enregistrer",
  "account.error.mismatch": "Les deux mots de passe ne sont pas identiques.",
  "account.error.invalid": "Vérifiez l'e-mail et le mot de passe (au moins 8 caractères).",
  "account.error.email-taken": "Cet e-mail est déjà utilisé par un autre compte.",
  "account.error.expired": "Le délai est dépassé. Entrez à nouveau un code de votre médecin.",
  "common.back": "Retour",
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
  "activation.has-account": "لدي حساب",
  "login.title": "تسجيل الدخول",
  "login.email": "البريد الإلكتروني",
  "login.password": "كلمة السر",
  "login.submit": "دخول",
  "login.have-code": "لدي رمز من طبيبي",
  "login.forgot": "نسيت كلمة السر؟ اطلب رمزا جديدا من طبيبك.",
  "login.error.wrong-credentials": "البريد الإلكتروني أو كلمة السر غير صحيحة.",
  "login.error.too-many-attempts": "محاولات كثيرة. حاول بعد 15 دقيقة.",
  "account.title": "أنشئ دخولك",
  "account.body": "اختر البريد الإلكتروني وكلمة السر للدخول لاحقا.",
  "account.reset-body": "اختر كلمة سر جديدة. سيتم إخراج أجهزتك الأخرى.",
  "account.password-hint": "8 أحرف على الأقل.",
  "account.confirm": "أكّد كلمة السر",
  "account.submit": "حفظ",
  "account.error.mismatch": "كلمتا السر غير متطابقتين.",
  "account.error.invalid": "تحقق من البريد الإلكتروني وكلمة السر (8 أحرف على الأقل).",
  "account.error.email-taken": "هذا البريد الإلكتروني مستعمل في حساب آخر.",
  "account.error.expired": "انتهت المهلة. أدخل رمزا من طبيبك من جديد.",
  "common.back": "رجوع",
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
  "activation.has-account": "عندي حساب",
  "login.have-code": "عندي كود من الطبيب متاعي",
  "login.forgot": "نسيت كلمة السر؟ أطلب كود جديد من الطبيب متاعك.",
  "account.title": "اعمل الدخول متاعك",
  "account.body": "اختار الإيميل وكلمة السر باش تدخل بيهم بعد.",
};

export const PATIENT_STRINGS: Record<Locale, Record<PatientStringKey, string>> = { fr, ar, "ar-TN": arTN };

export const t = (locale: Locale, key: PatientStringKey) => PATIENT_STRINGS[locale][key];
