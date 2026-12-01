import { QuestionnaireTemplate, type TemplateId } from "../contracts.js";

/**
 * The fixed backbone of each questionnaire, in French. DRAFT: wording to be validated by the
 * med student; Arabic and Darija come from the translation step. Disease-specific questions
 * (associated signs, morning stiffness, hypoglycaemia signs…) are left to the AI questions,
 * which are grounded on the disease content in data/clinical.
 */

const symptomReport = QuestionnaireTemplate.parse({
  id: "symptom-report",
  version: 1,
  includeDoctorQuestions: true,
  maxAiQuestions: 5,
  staticQuestions: [
    {
      id: "siege",
      topic: "douleur-siege",
      text: { fr: "Où ressentez-vous la gêne ou la douleur ?" },
      answer: { type: "body-area" },
    },
    {
      id: "intensite",
      topic: "intensite",
      text: { fr: "Sur 10, quelle est son intensité ?" },
      answer: { type: "scale", min: 0, max: 10, minLabel: { fr: "Aucune" }, maxLabel: { fr: "La pire imaginable" } },
    },
    {
      id: "duree",
      topic: "duree",
      text: { fr: "Depuis combien de temps cela dure-t-il ?" },
      answer: { type: "duration" },
    },
    {
      id: "evolution",
      topic: "evolution",
      text: { fr: "Depuis le début, comment cela évolue-t-il ?" },
      answer: {
        type: "single",
        options: [
          { id: "s-aggrave", label: { fr: "Cela s'aggrave" } },
          { id: "stable", label: { fr: "Cela reste pareil" } },
          { id: "s-ameliore", label: { fr: "Cela s'améliore" } },
          { id: "va-et-vient", label: { fr: "Cela va et vient" } },
        ],
      },
    },
    {
      id: "irradiations",
      topic: "irradiations",
      text: { fr: "La douleur s'étend-elle vers une autre partie du corps ?" },
      answer: { type: "yes-no" },
    },
    {
      id: "facteurs",
      topic: "facteurs-declenchants",
      text: { fr: "Qu'est-ce qui a pu la déclencher ou l'aggraver ?" },
      answer: {
        type: "multi",
        options: [
          { id: "effort", label: { fr: "Un effort" } },
          { id: "repos", label: { fr: "Le repos" } },
          { id: "repas", label: { fr: "Un repas" } },
          { id: "froid", label: { fr: "Le froid" } },
          { id: "soleil", label: { fr: "Le soleil" } },
          { id: "stress", label: { fr: "Le stress" } },
          { id: "manque-sommeil", label: { fr: "Le manque de sommeil" } },
          { id: "traitement-decale", label: { fr: "Un traitement oublié ou décalé" } },
          { id: "ne-sais-pas", label: { fr: "Je ne sais pas" } },
        ],
      },
    },
    {
      id: "antecedents",
      topic: "antecedents",
      text: { fr: "Est-ce que cela vous est déjà arrivé ?" },
      answer: {
        type: "single",
        options: [
          { id: "jamais", label: { fr: "Jamais" } },
          { id: "rarement", label: { fr: "Rarement" } },
          { id: "souvent", label: { fr: "Souvent" } },
        ],
      },
    },
  ],
  closingQuestions: [
    {
      id: "autres",
      topic: "autres",
      text: { fr: "Voulez-vous ajouter quelque chose pour votre médecin ?" },
      answer: { type: "text", maxLength: 1000 },
    },
  ],
});

const dailyCheckin = QuestionnaireTemplate.parse({
  id: "daily-checkin",
  version: 1,
  includeDoctorQuestions: true,
  // A one-minute check-in: at most two follow-up questions.
  maxAiQuestions: 2,
  staticQuestions: [
    {
      id: "journee",
      topic: "autres",
      text: { fr: "Sur 10, comment s'est passée votre journée dans l'ensemble ?" },
      answer: { type: "scale", min: 0, max: 10, minLabel: { fr: "Très mal" }, maxLabel: { fr: "Très bien" } },
    },
    {
      id: "fatigue",
      topic: "intensite",
      text: { fr: "Sur 10, quel a été votre niveau de fatigue aujourd'hui ?" },
      answer: { type: "scale", min: 0, max: 10, minLabel: { fr: "Aucune fatigue" }, maxLabel: { fr: "Épuisé" } },
    },
    {
      id: "douleur",
      topic: "intensite",
      text: { fr: "Sur 10, quel a été votre niveau de douleur aujourd'hui ?" },
      answer: { type: "scale", min: 0, max: 10, minLabel: { fr: "Aucune douleur" }, maxLabel: { fr: "La pire imaginable" } },
    },
    {
      id: "activites",
      topic: "autres",
      text: { fr: "Ces gênes vous ont-elles empêché de faire vos activités habituelles ?" },
      answer: {
        type: "single",
        options: [
          { id: "pas-du-tout", label: { fr: "Pas du tout" } },
          { id: "un-peu", label: { fr: "Un peu" } },
          { id: "beaucoup", label: { fr: "Beaucoup" } },
        ],
      },
    },
  ],
  closingQuestions: [
    {
      id: "note",
      topic: "autres",
      text: { fr: "Une remarque pour votre médecin ?" },
      answer: { type: "text", maxLength: 500 },
    },
  ],
});

export const TEMPLATES: Record<TemplateId, QuestionnaireTemplate> = {
  "symptom-report": symptomReport,
  "daily-checkin": dailyCheckin,
};
