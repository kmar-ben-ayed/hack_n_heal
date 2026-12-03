import { z } from "zod";
import type { ClinicalReference, PatientQuestion } from "../contracts.js";
import { showAnswer } from "../patient/format.js";
import type { SummaryEntry, Summarizer, SummaryPatient } from "./aiSummary.js";
import { notePoints } from "./aiSummary.js";
import { InvalidJson, withTimeout } from "./engine.js";
import { computeProgress, renderProgress, type ProgressInput } from "./progress.js";
import { COMORBIDITY_FR, LAB_FIELDS, type LabField, type LabResult, type RaSetup } from "../ra.js";
import {
  das28,
  das28Band,
  answerOf,
  detectRa,
  haqEveryDays,
  haqSimplified,
  labAnomalies,
  latestHaq,
  latestLab,
  jointEntries,
  latestFlare,
  latestWeekly,
  mergeFindings,
  onTreatment,
  rapid3Band,
  rapid3Simplified,
  type RaFinding,
} from "./raRules.js";
import { findBannedPhrases } from "./wording.js";
import type { AnalysisItem, AnalysisReport, GuideScore } from "../analysisTypes.js";
import { computeScore, detectWeekly, latestOf, weeklyFacts } from "./weeklyRules.js";
import { defaultWeekly } from "./weekly.js";

export type { AnalysisItem, AnalysisReport } from "../analysisTypes.js";

/**
 * Decision support for the doctor, never shown to the patient. For a disease with a monitoring guide
 * from the med student (today: rheumatoid arthritis), it lists the guide's situations the patient's data
 * point to, with hypotheses to check and the guide's follow-up suggestions.
 *
 * - The code computes the facts and detects situations from the guide's criteria (raRules.ts).
 * - Nemotron reads the guide, the facts and the detections, and may propose situations "to check" with a
 *   rationale. It may only use the guide's situations and suggestions, must cite the facts it relies on,
 *   use only their numbers, and never propose a treatment change, a dose, a prescription or a certainty.
 * - Situations the code detected are always shown, whatever the model says.
 */

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Tunis" });

const LEVEL_ORDER = { rouge: 0, orange: 1, facteur: 2, vert: 3 } as const;
const fr = (n: number) => String(n).replace(".", ",");
const isoDay = (d: string) => day(`${d}T12:00:00.000Z`);

/** RA data besides the questionnaires: the doctor's setup, the lab results and the guide's tables. */
export interface RaInput {
  setup: RaSetup | null;
  labs: readonly LabResult[];
  reference: ClinicalReference | null;
}
/** The guide whose `weekly_rules` the analysis applies, with its weekly questionnaire (all guides but RA's). */
export interface WeeklyAnalysis {
  reference: ClinicalReference;
  templateId: string;
  title_fr: string;
}
export type AnalysisInput = ProgressInput & { questions: readonly PatientQuestion[]; ra?: RaInput; weekly?: WeeklyAnalysis };

/** RA has its rules in code (raRules.ts); the other guides need `weekly_rules` in their file. */
export const hasRules = (ref: ClinicalReference) => ref.profile === "rheumatoid-arthritis" || ref.weekly_rules.length > 0;

export interface GuideChoice {
  reference: ClinicalReference;
  weekly?: WeeklyAnalysis;
  profile: string;
  title_fr: string;
}

/**
 * Every guide the analysis can use for this patient: RA's (rules in code) when the patient has RA, then each guide
 * of the patient's diseases that has weekly rules and a weekly questionnaire in the data.
 */
export function analysisGuides(profiles: readonly string[], references: readonly ClinicalReference[], weekly: readonly { id: string; profile: string; titleDoctorFr: string }[]): GuideChoice[] {
  const mine = references.filter((r) => profiles.includes(r.profile) && hasRules(r));
  const out: GuideChoice[] = [];
  const ra = mine.find((r) => r.profile === "rheumatoid-arthritis");
  if (ra) out.push({ reference: ra, profile: ra.profile, title_fr: "Polyarthrite rhumatoïde (PR)" });
  for (const reference of mine) {
    const w = weekly.find((x) => x.profile === reference.profile);
    if (w && reference !== ra) out.push({ reference, profile: reference.profile, title_fr: w.titleDoctorFr, weekly: { reference, templateId: w.id, title_fr: w.titleDoctorFr } });
  }
  return out;
}

/** The guide asked for (by profile), or the first one: RA's when the patient has RA. */
export function analysisGuide(profiles: readonly string[], references: readonly ClinicalReference[], weekly: readonly { id: string; profile: string; titleDoctorFr: string }[], prefer?: string): GuideChoice | undefined {
  const all = analysisGuides(profiles, references, weekly);
  return all.find((g) => g.profile === prefer) ?? all[0];
}

const SEROLOGY = { seropositive: "séropositive", seronegative: "séronégative", unknown: "sérologie non renseignée" } as const;
const SMOKER = { yes: "fumeur actif", no: "non-fumeur", former: "ancien fumeur", unknown: "tabac non renseigné" } as const;
const PREGNANCY = { none: "pas de grossesse en cours ni prévue", project: "projet de grossesse", pregnant: "grossesse en cours", postpartum: "période post-partum" } as const;

/** Facts from the doctor's setup and the lab results (no free text from the patient). */
function raFacts(facts: Map<string, string>, ra: RaInput, until: string) {
  const { setup, labs, reference } = ra;
  const monthsSince = (d: string) => Math.floor((new Date(until).getTime() - new Date(d).getTime()) / (30.44 * 86_400_000));
  if (setup) {
    const names = new Map((reference?.treatments ?? []).map((t) => [t.id, t]));
    const protocol = setup.treatments.map((t) => [names.get(t.id)?.name_fr ?? t.id, t.dose, t.route, t.day && `le ${t.day}`, t.since && `depuis le ${isoDay(t.since)}`].filter(Boolean).join(", "));
    facts.set(
      "setup.traitements",
      `Protocole saisi par le médecin : ${protocol.length ? protocol.join(" ; ") : "aucun traitement de fond renseigné"}${setup.symptomaticAllowed.length ? ` ; traitements symptomatiques autorisés : ${setup.symptomaticAllowed.map((id) => names.get(id)?.name_fr ?? id).join(", ")}` : ""}`,
    );
    for (const t of setup.treatments) {
      const ref = names.get(t.id);
      if (ref) facts.set(`surveillance.${t.id}`, `Surveillance du cahier pour ${ref.name_fr} (${ref.class_fr}, ${ref.route_fr}) : ${ref.monitoring_fr}`);
    }
    facts.set(
      "setup.profil",
      `Profil PR saisi par le médecin : ${SEROLOGY[setup.serology]}${setup.rf !== undefined ? `, FR ${setup.rf ? "positif" : "négatif"}` : ""}${setup.antiCcp !== undefined ? `, anti-CCP ${setup.antiCcp ? "positifs" : "négatifs"}` : ""}${setup.erosive !== undefined ? `, ${setup.erosive ? "érosive" : "non érosive"}` : ""}${setup.das28Reference !== undefined ? `, DAS28 de référence ${fr(setup.das28Reference)}` : ""}`,
    );
    if (setup.corticoidsSince) facts.set("setup.cortico", `Corticoïdes depuis le ${isoDay(setup.corticoidsSince)} (${monthsSince(setup.corticoidsSince)} mois)`);
    facts.set("setup.tabac", `Tabac : ${SMOKER[setup.smoker]}`);
    facts.set("setup.grossesse", `Grossesse : ${PREGNANCY[setup.pregnancy]}${setup.deliveryDate ? `, accouchement le ${isoDay(setup.deliveryDate)}` : ""}`);
    const prognosis = [
      setup.highTitres && "taux élevés de FR ou d'anti-CCP",
      setup.erosive && "érosions",
      setup.dmardFailure && "activité élevée persistante ou échec des traitements de fond conventionnels",
      setup.comorbidities.length && `comorbidités : ${setup.comorbidities.map((c) => COMORBIDITY_FR[c]).join(", ")}`,
    ].filter(Boolean);
    if (prognosis.length) facts.set("setup.pronostic", `Facteurs de mauvais pronostic saisis par le médecin : ${prognosis.join(" ; ")}`);
    if (setup.lastInfiltration) facts.set("setup.infiltration", `Dernière infiltration saisie par le médecin : le ${isoDay(setup.lastInfiltration.date)}${setup.lastInfiltration.joint ? ` (${setup.lastInfiltration.joint})` : ""}`);
    if (setup.labEveryWeeks) {
      const last = latestLab(labs);
      facts.set("setup.bilan", `Bilan biologique prévu toutes les ${setup.labEveryWeeks} semaines ; dernier bilan saisi : ${last ? `le ${isoDay(last.sampledOn)}` : "aucun"}`);
    }
    if (onTreatment(setup, "tocilizumab")) facts.set("setup.crp-tocilizumab", "Sous tocilizumab : la CRP est abaissée par le traitement ; une CRP normale n'élimine pas une infection (cahier)");
  }
  const lab = latestLab(labs);
  if (lab) {
    const values = (Object.keys(LAB_FIELDS) as LabField[]).filter((k) => lab[k] !== undefined).map((k) => `${LAB_FIELDS[k].label} ${fr(lab[k]!)} ${LAB_FIELDS[k].unit}`);
    facts.set("lab.dernier", `Dernier bilan saisi par le patient (prélevé le ${isoDay(lab.sampledOn)}) : ${values.join(", ")}`);
    const out = labAnomalies(lab, reference?.lab_limits ?? []);
    if (out.length)
      facts.set(
        "lab.anomalies",
        `Hors des limites du référentiel (valeurs adulte, à confirmer) : ${out.map((a) => `${LAB_FIELDS[a.field].label} ${fr(a.value)} ${a.unit} (${a.direction === "low" ? "<" : ">"} ${fr(a.limit)})`).join(", ")}`,
      );
  }
}

/** Every fact the analysis may cite, by id: the latest weekly answers, scores, evolution, alerts, notes. */
type Built = { facts: Map<string, string>; findings: RaFinding[]; rapid3: AnalysisReport["scores"]["rapid3"]; das28: AnalysisReport["scores"]["das28"]; haq: AnalysisReport["scores"]["haq"]; das28Series: AnalysisReport["scores"]["das28Series"]; joints: AnalysisReport["scores"]["joints"]; guide: GuideScore[]; weeklyDate: string | null };

/** Facts, scores and situations from a guide's data (`weekly_rules`, `scores[].compute`) and its weekly questionnaire. */
function buildWeeklyFacts(input: AnalysisInput, w: WeeklyAnalysis): Built {
  const facts = new Map<string, string>();
  const labs = input.ra?.labs ?? [];
  const { latest, previous } = latestOf(input.responses, w.templateId, input.since);
  const guide = w.reference.scores.map((sc) => computeScore(sc, latest, labs, previous));
  weeklyFacts(facts, w.title_fr, latest, previous, guide);
  const lab = latestLab(labs);
  if (lab && lab.sampledOn >= input.since.slice(0, 10)) {
    for (const k of Object.keys(LAB_FIELDS) as LabField[]) if (lab[k] !== undefined) facts.set(`lab.${k}`, `${LAB_FIELDS[k].label} ${fr(lab[k]!)} ${LAB_FIELDS[k].unit} (saisi par le patient, prélevé le ${isoDay(lab.sampledOn)})`);
  }
  for (const [id, line] of renderProgress(computeProgress(input))) facts.set(`evo.${id}`, line);
  notePoints(input.responses.filter((r) => r.submittedAt >= input.since)).forEach((n, i) => facts.set(`note.${i + 1}`, n.text_fr));
  const findings = detectWeekly(w.reference, latest, guide, labs, input.since);
  return { facts, findings, rapid3: null, das28: { computable: false, reason: "" }, haq: null, das28Series: [], joints: null, guide, weeklyDate: latest?.submittedAt ?? null };
}

export function buildFacts(input: AnalysisInput): Built {
  if (input.weekly) return buildWeeklyFacts(input, input.weekly);
  const facts = new Map<string, string>();
  const { latest, previous } = latestWeekly(input.responses, input.since);
  if (latest) {
    facts.set("ra.semaine", `Dernier questionnaire hebdomadaire PR : ${day(latest.submittedAt)}${previous ? ` (précédent : ${day(previous.submittedAt)})` : ""}`);
    for (const i of latest.response.items) {
      if (i.question.origin !== "static" || i.question.answer.type === "text") continue; // free text stays on our server
      const before = previous?.response.items.find((p) => p.question.origin === "static" && p.question.id === i.question.id);
      facts.set(`ra.${i.question.id}`, `${i.question.text.fr} -> ${showAnswer(i.question, i.value, "fr")}${before ? ` (semaine précédente : ${showAnswer(before.question, before.value, "fr")})` : ""}`);
    }
  }
  // "Mes douleurs ont augmenté" (flare report): its answers are facts "flare.<question>".
  const { flare, before: flareBefore } = latestFlare(input.responses, input.since);
  if (flare) {
    facts.set("flare.date", `Signalement « mes douleurs ont augmenté » : ${day(flare.submittedAt)}`);
    for (const i of flare.response.items) {
      if (i.question.origin !== "static" || i.question.answer.type === "text") continue;
      facts.set(`flare.${i.question.id}`, `${i.question.text.fr} -> ${showAnswer(i.question, i.value, "fr")}`);
    }
  }
  const r3 = rapid3Simplified(latest);
  const r3prev = rapid3Simplified(previous);
  const rapid3 = r3 ? { score: r3.score, previous: r3prev?.score ?? null, band: rapid3Band(r3.score) } : null;
  if (rapid3)
    facts.set(
      "score.rapid3",
      `RAPID3 simplifié (approximation) : ${rapid3.score} sur 30 (douleur ${r3!.pain} + globale ${r3!.global} + fonction ${r3!.fn}), ${rapid3.band}${rapid3.previous !== null ? ` ; semaine précédente : ${rapid3.previous} sur 30` : ""}`,
    );
  const labs = input.ra?.labs ?? [];
  const setup = input.ra?.setup ?? null;
  // DAS28 of the newest questionnaire with joint counts in the period (weekly or flare report), against the one before.
  const joints = jointEntries(input.responses);
  const dasEntry = joints.find((r) => r.submittedAt >= input.since);
  const d = das28(dasEntry, labs);
  const dPrev = dasEntry ? das28(joints[joints.indexOf(dasEntry) + 1], labs) : null;
  const delta = (against: number) => `${d!.value - against >= 0 ? "+" : "−"}${fr(Math.round(Math.abs(d!.value - against) * 100) / 100)}`;
  let das: AnalysisReport["scores"]["das28"];
  if (d) {
    das = { computable: true, reason: "", value: d.value, kind: d.kind, band: das28Band(d.value), previous: dPrev?.value ?? null, reference: setup?.das28Reference ?? null, source: dasEntry!.response.templateId === "ra-flare" ? "ra-flare" : "ra-weekly", date: dasEntry!.submittedAt };
    facts.set(
      "score.das28",
      `Auto-DAS28-${d.kind.toUpperCase()} (auto-évalué : articulations comptées par le patient, approximation) : ${fr(d.value)}, ${das28Band(d.value)} ; ${das.source === "ra-flare" ? "signalement « mes douleurs ont augmenté »" : "questionnaire hebdomadaire"} du ${day(dasEntry!.submittedAt)} ; NAD ${d.nad} sur 28, NAG ${d.nag} sur 28, EVA ${d.eva} sur 100${das.source === "ra-weekly" ? " (évaluation sur 10 multipliée par 10)" : ""}, ${d.kind === "crp" ? "CRP" : "VS"} ${fr(d.marker)} (prélevée le ${isoDay(d.sampledOn)})${dPrev ? ` ; questionnaire précédent : ${fr(dPrev.value)} (${delta(dPrev.value)})` : ""}${setup?.das28Reference !== undefined ? ` ; référence du médecin : ${fr(setup.das28Reference)} (${delta(setup.das28Reference)})` : ""}${d.kind === "crp" && onTreatment(setup, "tocilizumab") ? " ; sous tocilizumab, la CRP est abaissée par le traitement" : ""}`,
    );
  } else {
    const reason =
      dasEntry && answerOfIds(dasEntry).has("ra-nad")
        ? "pas de CRP ni de VS saisie dans les 30 jours précédant le questionnaire"
        : "nombre d'articulations douloureuses et gonflées sur 28 non saisi (questionnaire hebdomadaire version 2)";
    das = { computable: false, reason };
    facts.set("score.das28", `DAS28 : non calculable (${reason})`);
  }
  const haqs = latestHaq(input.responses);
  const h = haqSimplified(haqs[0]);
  const haq = h ? { score: h.score, date: haqs[0]!.submittedAt, previous: haqSimplified(haqs[1])?.score ?? null, due: (new Date(input.until).getTime() - new Date(haqs[0]!.submittedAt).getTime()) / 86_400_000 > haqEveryDays() } : null;
  if (haq)
    facts.set(
      "score.haq",
      `HAQ simplifié (approximation, un item par domaine) : ${fr(haq.score)} sur 3 le ${day(haq.date)}${haq.previous !== null ? ` (précédent : ${fr(haq.previous)})` : ""}${haq.due ? " ; plus de 3 mois : à refaire selon le cahier" : ""}`,
    );
  else if (input.ra?.reference) facts.set("score.haq", "HAQ : pas encore de questionnaire trimestriel de fonction rempli");
  if (input.ra) raFacts(facts, input.ra, input.until);
  for (const [id, line] of renderProgress(computeProgress(input))) facts.set(`evo.${id}`, line);
  notePoints(input.responses.filter((r) => r.submittedAt >= input.since)).forEach((n, i) => facts.set(`note.${i + 1}`, n.text_fr));
  const ctx = { setup, labs, limits: input.ra?.reference?.lab_limits ?? [], now: input.until };
  const findings = mergeFindings(detectRa(latest, previous, ctx), flare ? detectRa(flare, flareBefore, ctx) : []);
  const das28Series = joints
    .flatMap((e) => {
      const v = das28(e, labs);
      return v ? [{ date: e.submittedAt, value: v.value, kind: v.kind, source: e.response.templateId === "ra-flare" ? ("ra-flare" as const) : ("ra-weekly" as const) }] : [];
    })
    .reverse();
  const marked = (q: "ra-nad" | "ra-nag") => {
    const v = dasEntry ? answerOf(dasEntry, q) : undefined;
    return Array.isArray(v) ? v.filter((j) => j !== "aucune") : [];
  };
  const jointsMap = dasEntry
    ? { date: dasEntry.submittedAt, source: dasEntry.response.templateId === "ra-flare" ? ("ra-flare" as const) : ("ra-weekly" as const), tender: marked("ra-nad"), swollen: marked("ra-nag") }
    : null;
  return { facts, findings, rapid3, das28: das, haq, das28Series, joints: jointsMap, guide: [], weeklyDate: null };
}

const answerOfIds = (e: SummaryEntry) => new Set(e.response.items.filter((i) => i.value !== null).map((i) => i.question.id));

const Output = z.object({
  items: z
    .array(z.object({ situationId: z.string(), rationale_fr: z.string(), basis: z.array(z.string()), suggestionIds: z.array(z.string()).default([]) }))
    .max(12),
});

/** Treatment decisions belong to the doctor: no dose, no start/stop/change of a treatment, no prescription. */
const TREATMENT = [
  /\b\d+(?:[.,]\d+)?\s?(?:mg|g|ml|ui)\b/i,
  /\b(?:augment|diminu|r[ée]du|arr[eê]t|suspend|interromp|introdu|d[ée]marr|commenc|prescri|remplac|switch|chang)\w*\s+(?:(?:la|le|les|du|de|sa|son|ses)\s+)?(?:dose|posologie|traitement|m[ée]thotrexate|cortico|biot|anti|ains)/i,
];
const CERTAINTY = [/\bdiagnostic\b/i, /\bconfirm[ée]/i, /\bcertain/i, /\bs[uû]rement\b/i, /\bil s'agit d/i];
const nums = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".").replace(/^0+(?=\d)/, ""));

export const analysisSystem = (disease: string) => `Tu assistes un médecin qui suit un patient atteint de ${disease}. Tu n'es pas médecin et tu ne poses pas de diagnostic.
Tu reçois : le référentiel de surveillance rédigé par l'étudiant en médecine de l'équipe (situations avec un identifiant, un niveau, des critères et des suggestions identifiées), des faits calculés sur les réponses du patient (chacun avec un identifiant) et les situations déjà détectées par des règles.

Ta tâche : indiquer au médecin les situations du référentiel que les faits évoquent, comme pistes à vérifier, et pour chacune les suggestions du référentiel utiles.

Règles strictes :
- N'utilise QUE les situations et suggestions du référentiel (par leurs identifiants). N'invente aucune situation, maladie ou suggestion.
- Pour chaque piste, explique en une ou deux phrases quels faits la soutiennent, en reprenant leurs valeurs ; cite leurs identifiants dans basis.
- Formule comme une hypothèse à vérifier (« évoque », « à vérifier »), jamais comme un diagnostic ou une certitude.
- Ne propose jamais de modifier, arrêter, commencer un traitement ni une dose ; pas de posologie.
- Si un fait montre l'absence d'un critère, ne propose pas la situation ; si tu la proposes avec un critère manquant (par exemple pas de fièvre), écris-le explicitement (« critère non rempli : … ») et ne dis pas qu'elle correspond au critère.
- Classe de la plus urgente (rouge) à la moins urgente.

Réponds UNIQUEMENT avec un objet JSON : {"items": [{"situationId": "...", "rationale_fr": "...", "basis": ["id-fait", ...], "suggestionIds": ["id", ...]}]}
JSON strictement valide : pas de guillemets doubles dans les textes (utilise « »).`;
export const ANALYSIS_SYSTEM = analysisSystem("polyarthrite rhumatoïde");

function renderReference(ref: ClinicalReference): string {
  return ref.situations
    .map((s) => `- (${s.id}) [${s.level}] ${s.hypothesis_fr}. Critères : ${s.criteria_fr} Suggestions : ${s.suggestions.map((x) => `(${x.id}) ${x.text_fr}`).join(" ; ")}`)
    .join("\n");
}

/** AI items that pass every check; the reason for each one refused. */
export function checkAnalysis(raw: unknown, ref: ClinicalReference, facts: Map<string, string>, extraNumbers: readonly string[], banned: readonly string[]) {
  if (raw instanceof InvalidJson) return { ok: false as const, reason: `invalid JSON: ${raw.message}` };
  const parsed = Output.safeParse(raw);
  if (!parsed.success) return { ok: false as const, reason: "invalid format" };
  const kept: { situationId: string; rationale_fr: string; basis: string[]; suggestionIds: string[] }[] = [];
  const refused: string[] = [];
  for (const it of parsed.data.items) {
    const situation = ref.situations.find((s) => s.id === it.situationId);
    const basis = [...new Set(it.basis)].filter((id) => facts.has(id));
    // Fact ids pasted in the text ("(ra.ra-rf-toux)", "[evo...]") are dropped: the basis carries them.
    const text = it.rationale_fr
      .replace(/\s*\[[^\]]*\]/g, "")
      .replace(/\s*\((?:ra|wk|flare|evo|score|note|setup|lab|surveillance)\.[^)]*\)/g, "")
      .replace(/\s+/g, " ")
      .replace(/\s+([.,;:])/g, "$1")
      .trim()
      .slice(0, 500);
    const allowed = new Set([...basis.flatMap((id) => nums(facts.get(id)!)), ...extraNumbers.flatMap(nums)]);
    const why = !situation
      ? `unknown situation ${it.situationId}`
      : !basis.length
        ? "no fact cited"
        : text.length < 5
          ? "empty rationale"
          : findBannedPhrases(text, banned)[0]
            ? "banned phrase"
            : TREATMENT.some((re) => re.test(text))
              ? "treatment change or dose"
              : CERTAINTY.some((re) => re.test(text))
                ? "stated as a certainty"
                : nums(text).find((n) => !allowed.has(n))
                  ? "number not in the cited facts"
                  : null;
    if (why) {
      refused.push(why);
      continue;
    }
    const allowedSuggestions = new Set(situation!.suggestions.map((s) => s.id));
    kept.push({ situationId: it.situationId, rationale_fr: text, basis, suggestionIds: [...new Set(it.suggestionIds)].filter((id) => allowedSuggestions.has(id)) });
  }
  return { ok: true as const, kept, refused };
}


export interface AnalysisDeps {
  summarizer?: Summarizer;
  banned: readonly string[];
  timeoutMs?: number;
  onRefused?: (reason: string) => void;
}

export async function analyze(
  deps: AnalysisDeps,
  patient: SummaryPatient,
  references: readonly ClinicalReference[],
  input: AnalysisInput,
): Promise<AnalysisReport> {
  // A guide is offered only with rules behind it: RA's in code (raRules), the others in their file (weekly_rules).
  // Without rules the panel would show "no situation" for answers the app never checked.
  const picked = input.weekly ? { reference: input.weekly.reference, weekly: input.weekly } : analysisGuide(patient.profiles, references, defaultWeekly());
  const ref = picked?.reference;
  const weekly = picked?.weekly;
  const { facts, findings, rapid3, das28: das, haq, das28Series, joints, guide: guideScores, weeklyDate } = buildFacts({
    ...input,
    ra: input.ra ?? { setup: null, labs: [], reference: weekly ? null : (ref ?? null) },
    ...(weekly ? { weekly } : {}),
  });
  const base = {
    supported: !!ref,
    reference: ref ? { id: ref.id, source: ref.source } : null,
    guide: ref?.levels
      ? { das28Bands: ref.thresholds ? { remission_below: ref.thresholds.das28.remission_below, low_max: ref.thresholds.das28.low_max, moderate_max: ref.thresholds.das28.moderate_max } : null, levels: ref.levels }
      : null,
    since: input.since,
    scores: { rapid3, das28: das, haq, das28Series, joints, guide: guideScores },
    weekly: weekly ? { title_fr: weekly.title_fr, date: weeklyDate } : null,
    profile: ref?.profile ?? null,
    guides: analysisGuides(patient.profiles, references, defaultWeekly()).map((g) => ({ profile: g.profile, title_fr: g.title_fr })),
    facts: Object.fromEntries(facts),
  };
  if (!ref) return { ...base, items: [], model: null, dropped: 0 };

  let aiItems: { situationId: string; rationale_fr: string; basis: string[]; suggestionIds: string[] }[] = [];
  let dropped = 0;
  if (deps.summarizer && (findings.length || facts.has("ra.semaine") || facts.has("flare.date") || weeklyDate)) {
    const user = [
      `Patient : ${patient.profiles.join(", ")}, ${patient.ageBand}${patient.sex ? `, ${patient.sex === "female" ? "femme" : "homme"}` : ""}. Période : depuis le ${day(input.since)}.`,
      "",
      "Référentiel (étudiant en médecine) :",
      renderReference(ref),
      "",
      "Faits :",
      // Notes are the patient's own words: shown to the doctor, never sent to the external AI.
      ...[...facts].filter(([id]) => !id.startsWith("note.")).map(([id, line]) => `[${id}] ${line}`),
      "",
      "Situations détectées par les règles :",
      ...(findings.length ? findings.map((f) => `- ${f.situationId} (${f.status === "detected" ? "critère rempli" : "à vérifier"}) ; faits : ${f.basis.join(", ")}`) : ["- aucune"]),
    ].join("\n");
    const dates = [input.since, input.until].map(day);
    let feedback = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const system = weekly ? analysisSystem(`la maladie suivie par le référentiel ci-dessous (${weekly.title_fr.replace(/^questionnaire hebdomadaire\s*/i, "")})`) : ANALYSIS_SYSTEM;
        const raw = await withTimeout(deps.summarizer.summarize(system, user + feedback), deps.timeoutMs ?? 25_000);
        const checked = checkAnalysis(raw, ref, facts, dates, deps.banned);
        if (checked.ok) {
          aiItems = checked.kept;
          dropped = checked.refused.length;
          checked.refused.forEach((r) => deps.onRefused?.(r));
          break;
        }
        deps.onRefused?.(checked.reason);
        feedback = `\n\nRéponse précédente refusée (${checked.reason}). Respecte strictement le format et les règles.`;
      } catch (e) {
        deps.onRefused?.(`analysis failed: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
    }
  }

  // Merge: every rule finding is shown; the AI adds its rationale or proposes situations to check.
  const items: AnalysisItem[] = [];
  const bySituation = new Map(aiItems.map((a) => [a.situationId, a]));
  for (const s of ref.situations) {
    const rule = findings.find((f) => f.situationId === s.id);
    const ai = bySituation.get(s.id);
    if (!rule && !ai) continue;
    const basis = [...new Set([...(rule?.basis ?? []), ...(ai?.basis ?? [])])].filter((id) => facts.has(id));
    const suggestionIds = ai?.suggestionIds.length ? ai.suggestionIds : s.suggestions.map((x) => x.id);
    items.push({
      situationId: s.id,
      level: s.level,
      hypothesis_fr: s.hypothesis_fr,
      criteria_fr: s.criteria_fr,
      status: rule?.status === "detected" ? "detected" : "to-check",
      origin: rule && ai ? "rule+ai" : rule ? "rule" : "ai",
      missing_fr: rule?.missing_fr ?? null,
      rationale_fr: ai?.rationale_fr ?? null,
      basis,
      suggestions: s.suggestions.filter((x) => suggestionIds.includes(x.id)),
    });
  }
  items.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || (a.status === "detected" ? -1 : 1));
  return { ...base, items, model: deps.summarizer && aiItems.length ? deps.summarizer.model : null, dropped };
}
