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

/** Weekly RA questionnaire, from the med student's monitoring guide (section 6). Patients with the RA profile only. */
const yesNo = (id: string, topic: string, fr: string) => ({ id, topic, text: { fr }, answer: { type: "yes-no" } });
const raWeekly = QuestionnaireTemplate.parse({
  id: "ra-weekly",
  version: 1,
  includeDoctorQuestions: true,
  maxAiQuestions: 2,
  staticQuestions: [
    { id: "ra-douleur", topic: "intensite", text: { fr: "Cette semaine, sur 10, quelle a été votre douleur articulaire ?" }, answer: { type: "scale", min: 0, max: 10, minLabel: { fr: "Aucune" }, maxLabel: { fr: "La pire imaginable" } } },
    { id: "ra-globale", topic: "autres", text: { fr: "Cette semaine, sur 10, comment évaluez-vous votre maladie dans l'ensemble ?" }, answer: { type: "scale", min: 0, max: 10, minLabel: { fr: "Très bien" }, maxLabel: { fr: "Très mal" } } },
    {
      id: "ra-derouillage",
      topic: "duree",
      text: { fr: "Le matin, combien de temps vous faut-il pour vous dérouiller ?" },
      answer: { type: "single", options: [
        { id: "aucun", label: { fr: "Aucun" } },
        { id: "moins-30", label: { fr: "Moins de 30 minutes" } },
        { id: "30-60", label: { fr: "30 à 60 minutes" } },
        { id: "plus-60", label: { fr: "Plus de 60 minutes" } },
      ] },
    },
    { id: "ra-nuits", topic: "evolution", text: { fr: "Combien de nuits la douleur vous a-t-elle réveillé cette semaine ?" }, answer: { type: "number", unit: "nuits", min: 0, max: 7 } },
    yesNo("ra-gonflement", "douleur-siege", "Avez-vous remarqué une ou plusieurs articulations gonflées cette semaine ?"),
    { id: "ra-articulations", topic: "douleur-siege", text: { fr: "Si oui, lesquelles ? (sinon, passez)" }, answer: { type: "body-area" } },
    { id: "ra-fatigue", topic: "intensite", text: { fr: "Cette semaine, sur 10, quelle a été votre fatigue ?" }, answer: { type: "scale", min: 0, max: 10, minLabel: { fr: "Aucune" }, maxLabel: { fr: "Épuisé" } } },
    {
      id: "ra-fonction",
      topic: "autres",
      text: { fr: "Pour vous habiller, ouvrir un bocal ou marcher, comment cela s'est-il passé ?" },
      answer: { type: "single", options: [
        { id: "sans", label: { fr: "Sans difficulté" } },
        { id: "quelque", label: { fr: "Avec quelque difficulté" } },
        { id: "tres", label: { fr: "Très difficile ou impossible" } },
      ] },
    },
    yesNo("ra-observance", "facteurs-declenchants", "Avez-vous pris toutes vos doses de traitement de fond cette semaine ?"),
    {
      id: "ra-motif",
      topic: "facteurs-declenchants",
      text: { fr: "Si une dose a manqué, pourquoi ? (sinon, passez)" },
      answer: { type: "single", options: [
        { id: "oubli", label: { fr: "Oubli" } },
        { id: "rupture", label: { fr: "Médicament manquant" } },
        { id: "effet-secondaire", label: { fr: "Effet secondaire" } },
        { id: "infection", label: { fr: "Infection" } },
      ] },
    },
    yesNo("ra-conso", "facteurs-declenchants", "Avez-vous eu besoin de prendre davantage d'antalgiques, d'anti-inflammatoires ou de corticoïdes cette semaine ?"),
    {
      id: "ra-effets",
      topic: "signes-associes",
      text: { fr: "Avez-vous ressenti l'un de ces effets ?" },
      answer: { type: "multi", options: [
        { id: "nausees", label: { fr: "Nausées" } },
        { id: "aphtes", label: { fr: "Aphtes" } },
        { id: "rougeur-injection", label: { fr: "Rougeur au point d'injection" } },
        { id: "eruption", label: { fr: "Éruption sur la peau" } },
        { id: "aucun", label: { fr: "Aucun" } },
      ] },
    },
    yesNo("ra-rf-fievre", "signes-associes", "Avez-vous de la fièvre (plus de 38 °C) ou une infection en cours (dentaire, urinaire, cutanée, pulmonaire) ?"),
    yesNo("ra-rf-toux", "signes-associes", "Avez-vous une toux sèche nouvelle ou un essoufflement inhabituel ?"),
    yesNo("ra-rf-monoarthrite", "douleur-siege", "Une seule articulation est-elle brusquement devenue très rouge, chaude et bloquée ?"),
    yesNo("ra-rf-oeil", "signes-associes", "Avez-vous un œil rouge et douloureux ?"),
    yesNo("ra-rf-nuque", "signes-associes", "Avez-vous des fourmillements ou une faiblesse apparus avec une douleur de la nuque ?"),
  ],
  closingQuestions: [{ id: "ra-note", topic: "autres", text: { fr: "Une remarque pour votre médecin ?" }, answer: { type: "text", maxLength: 500 } }],
});

export const TEMPLATES: Record<TemplateId, QuestionnaireTemplate> = {
  "ra-weekly": raWeekly,
  "symptom-report": symptomReport,
  "daily-checkin": dailyCheckin,
};
