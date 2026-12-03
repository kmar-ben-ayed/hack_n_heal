import { ThresholdRule } from "@hk/contracts";
import type { AnswerValue, ClinicalReference } from "../contracts.js";
import { JOINTS_28, LAB_FIELDS, type LabField, type LabResult, type RaSetup } from "../ra.js";
import type { SummaryEntry } from "./aiSummary.js";
import { raGuide } from "./content.js";

/** The guide's numbers, from the med student's file (data/clinical/references/ra-surveillance.yaml). */
const T = () => raGuide().thresholds;
const frNum = (n: number) => String(n).replace(".", ",");

/**
 * Rheumatoid arthritis, from the med student's monitoring guide (data/clinical/references/ra-surveillance.yaml).
 * Deterministic: which guide situations the answers, the lab results and the doctor's setup point to, the
 * red-flag level the patient sees, and the guide's scores (RAPID3, DAS28, HAQ, all marked as approximations
 * where they are). No AI here; the AI analysis builds on these findings.
 */

export interface RaFinding {
  situationId: string;
  /** "detected": the guide's criterion is met by the data; "to-check": partly met, the doctor checks. */
  status: "detected" | "to-check";
  /** Facts behind it (ids in the analysis facts). */
  basis: string[];
  entryIds: string[];
  /** For a partial match: which criterion of the guide is not met by the data. */
  missing_fr?: string;
}

/** What the rules know besides the questionnaires: the doctor's setup, lab results and the guide's limits. */
export interface RaContext {
  setup: RaSetup | null;
  labs: readonly LabResult[];
  limits: ClinicalReference["lab_limits"];
  /** End of the period (ISO). */
  now: string;
}

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / DAY;

const byTemplate = (responses: readonly SummaryEntry[], id: string) =>
  responses.filter((r) => r.response.templateId === id).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

export function answerOf(entry: SummaryEntry | undefined, questionId: string): AnswerValue | undefined {
  return entry?.response.items.find((i) => i.question.origin === "static" && i.question.id === questionId)?.value;
}

/** Questionnaires with the joint counts and the global assessment (DAS28): weekly and "mes douleurs ont augmenté". */
export const JOINT_TEMPLATES = ["ra-weekly", "ra-flare"] as const;

/** The latest weekly questionnaire in the period, and the one before it (any date). */
export function latestWeekly(responses: readonly SummaryEntry[], since: string): { latest?: SummaryEntry; previous?: SummaryEntry } {
  const all = byTemplate(responses, "ra-weekly");
  const latest = all.find((r) => r.submittedAt >= since);
  const previous = latest ? all[all.indexOf(latest) + 1] : undefined;
  return { latest, previous };
}

/** The latest "mes douleurs ont augmenté" report in the period, and the joint assessment (weekly or flare) before it. */
export function latestFlare(responses: readonly SummaryEntry[], since: string): { flare?: SummaryEntry; before?: SummaryEntry } {
  const flare = byTemplate(responses, "ra-flare").find((r) => r.submittedAt >= since);
  if (!flare) return {};
  const all = jointEntries(responses);
  return { flare, before: all[all.indexOf(flare) + 1] };
}

/** Weekly and flare questionnaires, newest first. */
export const jointEntries = (responses: readonly SummaryEntry[]) =>
  responses.filter((r) => (JOINT_TEMPLATES as readonly string[]).includes(r.response.templateId)).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

// ------------------------------------------------------------------ red flags (guide section 5)

const temperature = (entry: SummaryEntry) => {
  const t = answerOf(entry, "ra-temperature");
  return typeof t === "number" ? t : null;
};

/**
 * Patient-facing level from the red-flag checklist (guide section 5): 3 = call 190 now (rouge),
 * 2 = contact the doctor today (orange). Draft mapping, to be confirmed by the med student.
 */
export function redFlagLevel(entry: SummaryEntry): 0 | 2 | 3 {
  const yes = (id: string) => answerOf(entry, id) === true;
  const t = temperature(entry);
  const fever = yes("ra-rf-fievre") || (t !== null && t > T().fever_c);
  if (
    yes("ra-rf-monoarthrite") ||
    yes("ra-rf-nuque") ||
    (yes("ra-rf-toux") && fever) ||
    (t !== null && t > T().high_fever_c) ||
    (fever && yes("ra-rf-frissons")) ||
    (yes("ra-rf-toux-longue") && yes("ra-rf-frissons")) ||
    (yes("ra-infiltration") && fever)
  )
    return 3;
  if (fever || ["ra-rf-toux", "ra-rf-oeil", "ra-rf-doigt", "ra-rf-ulcere", "ra-rf-fourmillements", "ra-rf-frissons", "ra-rf-toux-longue"].some(yes)) return 2;
  return 0;
}

export const RED_FLAG_LABELS: Record<string, string> = {
  "ra-rf-fievre": `fièvre > ${frNum(T().fever_c)} °C ou infection en cours`,
  "ra-temperature": `température mesurée au-dessus de ${frNum(T().fever_c)} °C`,
  "ra-rf-frissons": "frissons, sueurs nocturnes ou perte de poids",
  "ra-rf-toux": "toux sèche nouvelle ou essoufflement inhabituel",
  "ra-rf-toux-longue": "toux depuis plusieurs semaines",
  "ra-rf-monoarthrite": "une articulation brusquement très rouge, chaude et bloquée",
  "ra-rf-oeil": "œil rouge et douloureux",
  "ra-rf-nuque": "fourmillements ou faiblesse avec douleur de la nuque",
  "ra-rf-doigt": "perte soudaine de l'extension d'un doigt",
  "ra-rf-ulcere": "plaie de jambe ou taches violacées",
  "ra-rf-fourmillements": "fourmillements ou perte de force des mains ou des pieds",
};
export const redFlagsYes = (entry: SummaryEntry) =>
  Object.keys(RED_FLAG_LABELS).filter((id) => (id === "ra-temperature" ? (temperature(entry) ?? 0) > T().fever_c : answerOf(entry, id) === true));

/** core/safety rule for the checklist (draft defaults from the guide, to be confirmed by the med student). */
export const RA_RED_FLAG_RULE = ThresholdRule.parse({
  id: "a.ra-red-flags",
  metric: "a.ra-red-flags",
  bands: [
    { above: 2.5, level: 3 },
    { above: 1.5, level: 2 },
  ],
  levelIfMissing: 1,
  setBy: "reviewed-default",
});

// ------------------------------------------------------------------ scores (guide section 3)

const FUNCTION_POINTS: Record<string, number> = { sans: 0, quelque: 5, tres: 10 };

/**
 * Simplified RAPID3: pain /10 + patient global /10 + function /10, total /30.
 * APPROXIMATION: the real RAPID3 function score comes from 10 MDHAQ items; here a single 3-level item
 * (0 / 5 / 10). Thresholds from the guide: <= 3 remission, > 12 high.
 */
export function rapid3Simplified(entry: SummaryEntry | undefined): { score: number; pain: number; global: number; fn: number } | null {
  const pain = answerOf(entry, "ra-douleur");
  const global = answerOf(entry, "ra-globale");
  const fn = answerOf(entry, "ra-fonction");
  if (typeof pain !== "number" || typeof global !== "number" || typeof fn !== "string" || !(fn in FUNCTION_POINTS)) return null;
  return { score: pain + global + FUNCTION_POINTS[fn]!, pain, global, fn: FUNCTION_POINTS[fn]! };
}
export const rapid3Band = (score: number) => {
  const { remission_max: lo, high_above: hi } = T().rapid3;
  return score <= lo ? `rémission selon le seuil du cahier (≤ ${frNum(lo)})` : score > hi ? `élevé selon le seuil du cahier (> ${frNum(hi)})` : `entre les deux seuils du cahier (${frNum(lo)} et ${frNum(hi)})`;
};

/**
 * Patient global assessment on 0-100 (EVA): asked on 0-100 in the flare questionnaire ("ra-eva"), on 0-10
 * in the weekly one ("ra-globale", x 10, so by steps of 10).
 */
export function evaOf(entry: SummaryEntry | undefined): number | null {
  const eva = answerOf(entry, "ra-eva");
  if (typeof eva === "number") return eva;
  const global = answerOf(entry, "ra-globale");
  return typeof global === "number" ? global * 10 : null;
}

/** Number of joints ticked among the 28 (null when the question was not asked or skipped). */
export function jointCount(entry: SummaryEntry | undefined, questionId: "ra-nad" | "ra-nag"): number | null {
  const v = answerOf(entry, questionId);
  return Array.isArray(v) ? v.filter((j) => j !== "aucune").length : null;
}

/** The latest lab value of a field sampled at most `days` before `at` (and not after it). */
export function labNear(labs: readonly LabResult[], field: LabField, at: string, days = T().lab_recent_days): { value: number; sampledOn: string; entryId: string } | null {
  const hit = [...labs]
    .filter((l) => l[field] !== undefined && l.sampledOn <= at.slice(0, 10) && daysBetween(l.sampledOn, at) <= days)
    .sort((a, b) => b.sampledOn.localeCompare(a.sampledOn))[0];
  return hit ? { value: hit[field]!, sampledOn: hit.sampledOn, entryId: hit.entryId } : null;
}

export interface Das28 {
  value: number;
  kind: "crp" | "vs";
  nad: number;
  nag: number;
  eva: number;
  marker: number;
  sampledOn: string;
}

/**
 * DAS28 (guide section 3, and the DAS28 module PDF) from the joint counts of a weekly or flare questionnaire,
 * the patient's global assessment (EVA 0-100, see evaOf) and a CRP (or VS) of the 30 days before. CRP first, VS otherwise.
 * DAS28-CRP = 0.56 sqrt(NAD) + 0.28 sqrt(NAG) + 0.36 ln(CRP + 1) + 0.014 EVA + 0.96 (formula of the guide)
 * DAS28-VS  = 0.56 sqrt(NAD) + 0.28 sqrt(NAG) + 0.70 ln(VS) + 0.014 EVA (standard formula, not in the guide)
 * APPROXIMATION: joints are counted by the patient, not examined by the doctor ("auto-DAS28").
 */
export function das28(entry: SummaryEntry | undefined, labs: readonly LabResult[]): Das28 | null {
  const nad = jointCount(entry, "ra-nad");
  const nag = jointCount(entry, "ra-nag");
  const eva = evaOf(entry);
  if (!entry || nad === null || nag === null || eva === null) return null;
  const base = 0.56 * Math.sqrt(nad) + 0.28 * Math.sqrt(nag) + 0.014 * eva;
  const crp = labNear(labs, "crp", entry.submittedAt);
  const round = (x: number) => Math.round(x * 100) / 100;
  if (crp) return { value: round(base + 0.36 * Math.log(crp.value + 1) + 0.96), kind: "crp", nad, nag, eva, marker: crp.value, sampledOn: crp.sampledOn };
  const vs = labNear(labs, "vs", entry.submittedAt);
  if (vs && vs.value > 0) return { value: round(base + 0.7 * Math.log(vs.value)), kind: "vs", nad, nag, eva, marker: vs.value, sampledOn: vs.sampledOn };
  return null;
}
/**
 * The guide's flare criterion on the DAS28: a rise of more than `flare_rise_above`, or crossing above `low_max`.
 * Checked against the previous questionnaire AND the doctor's reference: either one is enough (the DAS28
 * module PDF compares with the doctor's reference; which one the alert should use is for the med student).
 */
export function das28Crossing(value: number, against: number | null): boolean {
  const { flare_rise_above: rise, low_max: low } = T().das28;
  return against !== null && (value - against > rise || (value > low && against <= low));
}
export const das28Band = (v: number) => {
  const { remission_below: r, low_max: l, moderate_max: m } = T().das28;
  return v < r ? `rémission selon le cahier (< ${frNum(r)})` : v <= l ? `activité faible selon le cahier (${frNum(r)} à ${frNum(l)})` : v <= m ? `activité modérée selon le cahier (${frNum(l)} à ${frNum(m)})` : `activité forte selon le cahier (> ${frNum(m)})`;
};

/**
 * Simplified HAQ (guide section 3): mean of the 8 domains scored 0 to 3, when at least 6 are answered.
 * APPROXIMATION: one question per domain, no aids or devices.
 */
export function haqSimplified(entry: SummaryEntry | undefined): { score: number; answered: number } | null {
  if (!entry) return null;
  const values = entry.response.items
    .filter((i) => i.question.origin === "static" && i.question.id.startsWith("haq-") && typeof i.value === "string" && /^[0-3]$/.test(i.value))
    .map((i) => Number(i.value));
  if (values.length < 6) return null;
  return { score: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100, answered: values.length };
}
export const latestHaq = (responses: readonly SummaryEntry[]) => byTemplate(responses, "ra-haq");
/** The guide asks for the HAQ every 3 months. */
/** The HAQ is due again after this many days (guide). */
export const haqEveryDays = () => T().haq_every_days;

// ------------------------------------------------------------------ labs (guide section 1B)

export interface LabAnomaly {
  field: LabField;
  value: number;
  unit: string;
  limit: number;
  direction: "low" | "high";
}

/** Values outside the reference's limits (draft adult values, to be confirmed). */
export function labAnomalies(lab: LabResult | undefined, limits: ClinicalReference["lab_limits"]): LabAnomaly[] {
  if (!lab) return [];
  return limits.flatMap((l): LabAnomaly[] => {
    const field = l.id as LabField;
    const v = field in LAB_FIELDS ? lab[field] : undefined;
    if (v === undefined) return [];
    if (l.low !== undefined && v < l.low) return [{ field, value: v, unit: l.unit, limit: l.low, direction: "low" }];
    if (l.high !== undefined && v > l.high) return [{ field, value: v, unit: l.unit, limit: l.high, direction: "high" }];
    return [];
  });
}
export const latestLab = (labs: readonly LabResult[]) => [...labs].sort((a, b) => b.sampledOn.localeCompare(a.sampledOn))[0];

// ------------------------------------------------------------------ setup (guide sections 1A, 2, 4)

const IMMUNOSUPPRESSIVE = new Set(["methotrexate", "leflunomide", "sulfasalazine", "anti-tnf-sc", "anti-tnf-iv-rituximab", "tocilizumab", "jak", "corticoides"]);
export const onTreatment = (setup: RaSetup | null, id: string) => !!setup?.treatments.some((t) => t.id === id);
export const immunosuppressed = (setup: RaSetup | null) => !!setup && (setup.treatments.some((t) => IMMUNOSUPPRESSIVE.has(t.id)) || !!setup.corticoidsSince);

/** The last infiltration, from the doctor's setup or the patient's weekly answer, within 14 days. */
function recentInfiltration(latest: SummaryEntry | undefined, setup: RaSetup | null, now: string): boolean {
  if (answerOf(latest, "ra-infiltration") === true) return true;
  const d = setup?.lastInfiltration?.date;
  return !!d && daysBetween(d, now) >= 0 && daysBetween(d, now) <= 14;
}

/** Guide situations pointed to by the data. Fact ids follow analysis.ts ("ra.<question>", "setup.*", "lab.*", "score.*"). */
export function detectRa(latest: SummaryEntry | undefined, previous: SummaryEntry | undefined, ctx?: RaContext): RaFinding[] {
  const out: RaFinding[] = [];
  const setup = ctx?.setup ?? null;
  const labs = ctx?.labs ?? [];
  const now = ctx?.now ?? latest?.submittedAt ?? new Date().toISOString();
  const ids = latest ? [latest.entryId] : [];
  const add = (situationId: string, status: RaFinding["status"], basis: string[], missing_fr?: string, entryIds = ids) =>
    out.push({ situationId, status, basis, entryIds, ...(missing_fr ? { missing_fr } : {}) });
  const yes = (id: string) => answerOf(latest, id) === true;
  const treatmentBasis = setup?.treatments.length ? ["setup.traitements"] : [];
  // Facts of a flare report are "flare.<question>", of a weekly questionnaire "ra.<question>".
  const isFlare = latest?.response.templateId === "ra-flare";
  const f = (q: string) => `${isFlare ? "flare" : "ra"}.${q}`;

  if (latest) {
    const t = answerOf(latest, "ra-temperature");
    const temp = typeof t === "number" ? t : null;
    const fever = yes("ra-rf-fievre") || (temp !== null && temp > T().fever_c);
    const infiltration = recentInfiltration(latest, setup, now);

    // Rouge
    if (yes("ra-rf-monoarthrite")) add("ra-arthrite-septique", "detected", [f("ra-rf-monoarthrite"), f("ra-rf-fievre"), ...(infiltration ? [f("ra-infiltration"), "setup.infiltration"] : [])]);
    if (yes("ra-rf-nuque")) add("ra-compression-cervicale", "detected", [f("ra-rf-nuque")]);
    if (yes("ra-rf-toux"))
      add("ra-pneumopathie-mtx", fever ? "detected" : "to-check", [f("ra-rf-toux"), f("ra-rf-fievre"), f("ra-temperature"), ...treatmentBasis], fever ? undefined : "pas de fièvre déclarée");
    const severe = (temp !== null && temp > T().high_fever_c) || (fever && yes("ra-rf-frissons")) || (yes("ra-rf-toux-longue") && yes("ra-rf-frissons"));
    if (severe) add("ra-infection-severe", "detected", [f("ra-rf-fievre"), f("ra-temperature"), f("ra-rf-frissons"), f("ra-rf-toux-longue"), ...treatmentBasis]);
    else if (fever || yes("ra-rf-frissons") || yes("ra-rf-toux-longue"))
      add(
        "ra-infection-severe",
        "to-check",
        [f("ra-rf-fievre"), f("ra-temperature"), f("ra-rf-frissons"), f("ra-rf-toux-longue"), ...treatmentBasis],
        temp === null ? `température exacte non renseignée (> ${frNum(T().high_fever_c)} °C dans le cahier)` : `température déclarée ${frNum(temp)} °C, pas au-dessus de ${frNum(T().high_fever_c)} °C ; frissons ou altération de l'état général non associés`,
      );
    if (infiltration) {
      const signs = yes("ra-rf-monoarthrite") || fever;
      add("ra-post-infiltration", signs ? "detected" : "to-check", [f("ra-infiltration"), "setup.infiltration", f("ra-rf-monoarthrite"), f("ra-rf-fievre")], signs ? undefined : "fenêtre de surveillance en cours, aucune douleur aiguë localisée ni fièvre déclarée");
    }

    // Orange
    if (yes("ra-rf-oeil")) add("ra-oeil", "detected", [f("ra-rf-oeil")]);
    if (yes("ra-rf-doigt")) add("ra-rupture-tendineuse", "detected", [f("ra-rf-doigt")]);
    if (yes("ra-rf-ulcere") || yes("ra-rf-fourmillements")) add("ra-vascularite", "detected", [f("ra-rf-ulcere"), f("ra-rf-fourmillements")]);
    if (yes("ra-peau")) add("ra-cutane", "detected", [f("ra-peau"), ...(onTreatment(setup, "jak") ? ["setup.traitements"] : [])]);

    // Night waking: a number of nights (weekly) or "in the second half of the night" (flare report).
    const wakes = (e: SummaryEntry | undefined): boolean | null => {
      const n = answerOf(e, "ra-nuits");
      if (typeof n === "number") return n > 0;
      const late = answerOf(e, "ra-nuit-2e-partie");
      return typeof late === "boolean" ? late : null;
    };
    const reappear = wakes(latest) === true && wakes(previous) === false;
    const minutes = answerOf(latest, "ra-raideur-minutes");
    const longStiffness = answerOf(latest, "ra-derouillage") === "plus-60" || (typeof minutes === "number" && minutes > T().morning_stiffness_min);
    const d = das28(latest, labs);
    const dPrev = das28(previous, labs)?.value ?? null;
    const dRef = setup?.das28Reference ?? null;
    const dasFlare = !!d && (das28Crossing(d.value, dPrev) || das28Crossing(d.value, dRef));
    const swollen = (jointCount(latest, "ra-nag") ?? 0) > 0 || yes("ra-gonflement");
    const flareBasis = [f("ra-derouillage"), f("ra-raideur-minutes"), f("ra-nuits"), f("ra-nuit-2e-partie"), ...(d ? ["score.das28"] : [])];
    if (longStiffness || reappear || dasFlare) add("ra-poussee", "detected", flareBasis);
    else if (swollen)
      add("ra-poussee", "to-check", [f("ra-nag"), f("ra-gonflement"), f("ra-articulations"), ...flareBasis], d ? `DAS28 sans hausse de plus de ${frNum(T().das28.flare_rise_above)} ni passage au-dessus de ${frNum(T().das28.low_max)} (par rapport au questionnaire précédent et à la référence du médecin) ; dérouillage de ${T().morning_stiffness_min} minutes ou moins ; pas de réapparition des réveils nocturnes` : `dérouillage de ${T().morning_stiffness_min} minutes ou moins et pas de réapparition des réveils nocturnes ; DAS28 non calculable sans CRP ou VS récente`);

    // Facteurs
    // Guide 4B: an ongoing infection (the fever question also asks "ou une infection en cours").
    if (yes("ra-rf-fievre")) add("ra-infection-intercurrente", "detected", [f("ra-rf-fievre"), ...treatmentBasis]);
    if (yes("ra-secheresse")) add("ra-sjogren", "detected", [f("ra-secheresse")]);
    if (answerOf(latest, "ra-observance") === false) add("ra-inobservance", "detected", [f("ra-observance"), f("ra-motif")]);
    const days = answerOf(latest, "ra-antalgiques-jours");
    const daysBefore = answerOf(previous, "ra-antalgiques-jours");
    if (yes("ra-conso")) add("ra-consommation", "detected", [f("ra-conso"), f("ra-antalgiques-jours")]);
    else if (typeof days === "number" && typeof daysBefore === "number" && days > daysBefore)
      add("ra-consommation", "to-check", [f("ra-antalgiques-jours")], "le patient ne déclare pas avoir eu besoin de davantage de traitements symptomatiques");
  }

  // Labs (section 1B): anomalies of the latest result -> drug toxicity; mouth ulcers or rash -> to check.
  const lab = latestLab(labs);
  const anomalies = lab && daysBetween(lab.sampledOn, now) <= T().lab_anomaly_days ? labAnomalies(lab, ctx?.limits ?? []) : [];
  const fx = Array.isArray(answerOf(latest, "ra-effets")) ? (answerOf(latest, "ra-effets") as string[]) : [];
  if (anomalies.length) add("ra-toxicite", "detected", ["lab.anomalies", ...treatmentBasis, ...(fx.length ? [f("ra-effets")] : [])], undefined, [...ids, lab!.entryId]);
  else if (fx.includes("aphtes") || fx.includes("eruption"))
    add("ra-toxicite", "to-check", [f("ra-effets"), ...treatmentBasis, ...(lab ? ["lab.dernier"] : [])], lab ? "sévérité des aphtes et étendue de l'éruption non connues ; dernier bilan saisi sans valeur hors des limites du référentiel" : "sévérité des aphtes et étendue de l'éruption non connues ; pas de bilan saisi");

  // Setup (sections 1A, 2 and 4): factors the doctor declared.
  if (setup) {
    if (setup.corticoidsSince && daysBetween(setup.corticoidsSince, now) > T().corticoids_long_days) add("ra-cortico-6-mois", "detected", ["setup.cortico"], undefined, []);
    if (setup.smoker === "yes") add("ra-tabac", "detected", ["setup.tabac"], undefined, []);
    if (setup.pregnancy === "postpartum") add("ra-post-partum", "detected", ["setup.grossesse"], undefined, []);
    if (setup.highTitres || setup.erosive || setup.dmardFailure || setup.comorbidities.length) add("ra-mauvais-pronostic", "detected", ["setup.pronostic"], undefined, []);
    if (setup.labEveryWeeks) {
      const last = latestLab(labs);
      if (!last || daysBetween(last.sampledOn, now) > setup.labEveryWeeks * 7) add("ra-bilan-retard", "detected", ["setup.bilan", ...(last ? ["lab.dernier"] : [])], undefined, []);
    }
  }

  if (latest && !out.length && fx.length === 1 && fx[0] === "nausees") add("ra-suivi-standard", "detected", [f("ra-effets")]);
  return out;
}

/** Findings of several questionnaires (weekly and flare report) as one list: "detected" wins, facts are joined. */
export function mergeFindings(...lists: RaFinding[][]): RaFinding[] {
  const out = new Map<string, RaFinding>();
  for (const f of lists.flat()) {
    const cur = out.get(f.situationId);
    if (!cur) {
      out.set(f.situationId, { ...f, basis: [...f.basis], entryIds: [...f.entryIds] });
      continue;
    }
    const winner = cur.status === "detected" || f.status !== "detected" ? cur : f;
    out.set(f.situationId, {
      ...winner,
      basis: [...new Set([...cur.basis, ...f.basis])],
      entryIds: [...new Set([...cur.entryIds, ...f.entryIds])],
      ...(winner.status === "detected" ? { missing_fr: undefined } : {}),
    });
  }
  return [...out.values()].map((f) => (f.missing_fr === undefined ? (({ missing_fr: _, ...rest }) => rest)(f) : f));
}

// ------------------------------------------------------------------ flare alert (DAS28 module PDF, step 4)

/**
 * core/safety rule for a flare the guide's criteria detect ("ra-poussee", orange: consultation within
 * 48 to 72 h). Level 2 for the doctor; the patient is not shown a message for it (the doctor calls).
 */
export const RA_FLARE_RULE = ThresholdRule.parse({
  id: "a.ra-flare",
  metric: "a.ra-flare",
  bands: [{ above: 0.5, level: 2 }],
  levelIfMissing: 2,
  setBy: "reviewed-default",
});

const fmt = (n: number) => String(n).replace(".", ",");
const dayFr = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Tunis" });
const change = (now: number, before: number) => {
  const d = Math.round((now - before) * 100) / 100;
  return d === 0 ? "=" : `${d > 0 ? "↑ +" : "↓ −"}${fmt(Math.abs(d))}`;
};
const JOINT_LABEL = new Map(JOINTS_28.map((j) => [j.id, j.label]));
const joints = (entry: SummaryEntry, q: "ra-nad" | "ra-nag") => {
  const v = answerOf(entry, q);
  if (!Array.isArray(v)) return "non renseigné";
  const ids = v.filter((j) => j !== "aucune");
  return ids.length ? `${ids.length} (${ids.map((j) => JOINT_LABEL.get(j) ?? j).join(", ")})` : "0";
};
const DEROUILLAGE: Record<string, string> = { aucun: "aucun", "moins-30": "moins de 30 minutes", "30-60": "30 à 60 minutes", "plus-60": "plus de 60 minutes" };
const MOTIF: Record<string, string> = { oubli: "oubli", rupture: "rupture de stock", "effet-secondaire": "effet secondaire", infection: "infection" };

/** One line of the flare card: a label and the facts, as the patient entered them. */
export interface FlareLine {
  label: string;
  text: string;
}

/**
 * The flare card of the DAS28 module PDF (step 4) when the guide's flare criteria are met by `entry` (a weekly
 * or "mes douleurs ont augmenté" report): auto-DAS28 and its changes, the pain pattern, the score details,
 * the warning signs answered, the latest lab, adherence and side effects from the latest weekly report, and
 * the guide's suggestions. Facts only, as entered; null when the criteria are not met.
 */
export function flareCard(entry: SummaryEntry, before: SummaryEntry | undefined, responses: readonly SummaryEntry[], ctx: RaContext, reference: ClinicalReference | null): FlareLine[] | null {
  const found = detectRa(entry, before, ctx).find((f) => f.situationId === "ra-poussee");
  if (found?.status !== "detected") return null;
  const lines: FlareLine[] = [];
  const isFlare = entry.response.templateId === "ra-flare";
  lines.push({ label: "Source", text: `${isFlare ? "signalement « mes douleurs ont augmenté »" : "questionnaire hebdomadaire"} du ${dayFr(entry.submittedAt)}, auto-évalué : articulations comptées par le patient, à confirmer à l'examen` });

  const d = das28(entry, ctx.labs);
  const prev = before ? das28(before, ctx.labs) : null;
  const ref = ctx.setup?.das28Reference;
  lines.push({
    label: `Auto-DAS28${d ? `-${d.kind.toUpperCase()}` : ""}`,
    text: d
      ? [`${fmt(d.value)}, ${das28Band(d.value)}`, ref !== undefined ? `référence du médecin ${fmt(ref)} (${change(d.value, ref)})` : "pas de DAS28 de référence saisi", prev ? `précédent ${fmt(prev.value)} (${change(d.value, prev.value)})` : null].filter(Boolean).join(" ; ")
      : "non calculable : pas de CRP ni de VS saisie dans les 30 jours précédant le questionnaire",
  });

  const sem: string[] = [];
  const late = answerOf(entry, "ra-nuit-2e-partie");
  if (typeof late === "boolean") sem.push(`réveil par la douleur en deuxième partie de nuit : ${late ? "oui" : "non"}`);
  const nights = answerOf(entry, "ra-nuits");
  if (typeof nights === "number") sem.push(`${nights} nuit(s) avec réveil par la douleur cette semaine`);
  const minutes = answerOf(entry, "ra-raideur-minutes");
  if (typeof minutes === "number") sem.push(`raideur des mains au réveil : ${minutes} min`);
  const der = answerOf(entry, "ra-derouillage");
  if (typeof der === "string") sem.push(`dérouillage matinal : ${DEROUILLAGE[der] ?? der}`);
  lines.push({ label: "Sémiologie", text: sem.length ? sem.join(" ; ") : "non renseignée" });

  const eva = evaOf(entry);
  lines.push({
    label: "Détail du score",
    text: [`NAD ${joints(entry, "ra-nad")}`, `NAG ${joints(entry, "ra-nag")}`, eva !== null ? `EVA ${eva}/100${isFlare ? "" : " (évaluation sur 10 × 10)"}` : "EVA non renseignée", d ? `${d.kind === "crp" ? "CRP" : "VS"} ${fmt(d.marker)} ${d.kind === "crp" ? "mg/L" : "mm/h"} (prélevée le ${dayFr(d.sampledOn)})` : null]
      .filter(Boolean)
      .join(" ; "),
  });

  const asked = Object.keys(RED_FLAG_LABELS).filter((id) => answerOf(entry, id) !== undefined && answerOf(entry, id) !== null);
  const yesFlags = redFlagsYes(entry);
  const lab = latestLab(ctx.labs);
  const anomalies = lab ? labAnomalies(lab, ctx.limits) : [];
  lines.push({
    label: "Signes d'alerte",
    text: [
      yesFlags.length ? `déclarés : ${yesFlags.map((id) => RED_FLAG_LABELS[id]).join(", ")}` : asked.length ? `aucun déclaré parmi les ${asked.length} questions posées (${asked.map((id) => RED_FLAG_LABELS[id]).join(", ")})` : "non demandés dans ce questionnaire",
      lab
        ? `dernier bilan du ${dayFr(lab.sampledOn)} : ${anomalies.length ? `hors des limites du référentiel : ${anomalies.map((a) => `${LAB_FIELDS[a.field].label} ${fmt(a.value)} ${a.unit}`).join(", ")}` : "aucune valeur hors des limites du référentiel"}`
        : "pas de bilan saisi",
    ].join(" ; "),
  });

  const weekly = byTemplate(responses, "ra-weekly").find((r) => r.submittedAt <= entry.submittedAt);
  const obs = answerOf(weekly, "ra-observance");
  const motif = answerOf(weekly, "ra-motif");
  const fx = answerOf(weekly, "ra-effets");
  const fxList = Array.isArray(fx) ? fx.filter((x) => x !== "aucun") : [];
  lines.push({
    label: "Observance",
    text: weekly
      ? [
          obs === true ? "toutes les doses de traitement de fond prises" : obs === false ? `doses manquées${typeof motif === "string" ? ` (motif : ${MOTIF[motif] ?? motif})` : ""}` : "non renseignée",
          Array.isArray(fx) ? (fxList.length ? `effets ressentis : ${fxList.join(", ")}` : "aucun effet ressenti déclaré") : null,
        ]
          .filter(Boolean)
          .join(" ; ") + ` (questionnaire hebdomadaire du ${dayFr(weekly.submittedAt)})`
      : "pas de questionnaire hebdomadaire rempli",
  });

  const situation = reference?.situations.find((x) => x.id === "ra-poussee");
  if (situation) lines.push({ label: "Suggestions du cahier", text: situation.suggestions.map((x) => x.text_fr.replace(/\.$/, "")).join(" ; ") });
  return lines;
}

export const flareExcerpt = (lines: readonly FlareLine[]) => lines.map((l) => `${l.label} : ${l.text}`).join("\n");
