import { ThresholdRule } from "@hk/contracts";
import type { AnswerValue } from "../contracts.js";
import type { SummaryEntry } from "./aiSummary.js";

/**
 * Rheumatoid arthritis, from the med student's monitoring guide (data/clinical/references/ra-surveillance.yaml).
 * Deterministic: which guide situations the weekly answers point to, the red-flag level the patient sees,
 * and a simplified RAPID3. No AI here; the AI analysis builds on these findings.
 */

export interface RaFinding {
  situationId: string;
  /** "detected": the guide's criterion is met by the answers; "to-check": partly met, the doctor checks. */
  status: "detected" | "to-check";
  /** Facts behind it (ids in the analysis facts). */
  basis: string[];
  entryIds: string[];
  /** For a partial match: which criterion of the guide is not met by the answers. */
  missing_fr?: string;
}

const RA = "ra-weekly";
const weekly = (responses: readonly SummaryEntry[]) =>
  responses.filter((r) => r.response.templateId === RA).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

export function answerOf(entry: SummaryEntry | undefined, questionId: string): AnswerValue | undefined {
  return entry?.response.items.find((i) => i.question.origin === "static" && i.question.id === questionId)?.value;
}

/** The latest weekly questionnaire in the period, and the one before it (any date). */
export function latestWeekly(responses: readonly SummaryEntry[], since: string): { latest?: SummaryEntry; previous?: SummaryEntry } {
  const all = weekly(responses);
  const latest = all.find((r) => r.submittedAt >= since);
  const previous = latest ? all[all.indexOf(latest) + 1] : undefined;
  return { latest, previous };
}

/** Patient-facing level from the red-flag checklist (guide section 5): 3 = call 190 now, 2 = doctor today. */
export function redFlagLevel(entry: SummaryEntry): 0 | 2 | 3 {
  const yes = (id: string) => answerOf(entry, id) === true;
  if (yes("ra-rf-monoarthrite") || yes("ra-rf-nuque") || (yes("ra-rf-toux") && yes("ra-rf-fievre"))) return 3;
  if (yes("ra-rf-fievre") || yes("ra-rf-toux") || yes("ra-rf-oeil")) return 2;
  return 0;
}

export const RED_FLAG_LABELS: Record<string, string> = {
  "ra-rf-fievre": "fièvre > 38 °C ou infection en cours",
  "ra-rf-toux": "toux sèche nouvelle ou essoufflement inhabituel",
  "ra-rf-monoarthrite": "une articulation brusquement très rouge, chaude et bloquée",
  "ra-rf-oeil": "œil rouge et douloureux",
  "ra-rf-nuque": "fourmillements ou faiblesse avec douleur de la nuque",
};
export const redFlagsYes = (entry: SummaryEntry) => Object.keys(RED_FLAG_LABELS).filter((id) => answerOf(entry, id) === true);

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

const FUNCTION_POINTS: Record<string, number> = { sans: 0, quelque: 5, tres: 10 };

/**
 * Simplified RAPID3 (guide section 3): pain /10 + patient global /10 + function /10, total /30.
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
export const rapid3Band = (score: number) => (score <= 3 ? "rémission selon le seuil du cahier (≤ 3)" : score > 12 ? "élevé selon le seuil du cahier (> 12)" : "entre les deux seuils du cahier (3 et 12)");

/** Guide situations pointed to by the latest weekly answers. Fact ids follow analysis.ts ("ra.<question>"). */
export function detectRa(latest: SummaryEntry | undefined, previous: SummaryEntry | undefined): RaFinding[] {
  if (!latest) return [];
  const yes = (id: string) => answerOf(latest, id) === true;
  const ids = [latest.entryId];
  const out: RaFinding[] = [];
  const add = (situationId: string, status: RaFinding["status"], basis: string[], missing_fr?: string) =>
    out.push({ situationId, status, basis, entryIds: ids, ...(missing_fr ? { missing_fr } : {}) });

  if (yes("ra-rf-monoarthrite")) add("ra-arthrite-septique", "detected", ["ra.ra-rf-monoarthrite", "ra.ra-rf-fievre"]);
  if (yes("ra-rf-nuque")) add("ra-compression-cervicale", "detected", ["ra.ra-rf-nuque"]);
  if (yes("ra-rf-toux"))
    add("ra-pneumopathie-mtx", yes("ra-rf-fievre") ? "detected" : "to-check", ["ra.ra-rf-toux", "ra.ra-rf-fievre"], yes("ra-rf-fievre") ? undefined : "pas de fièvre déclarée");
  if (yes("ra-rf-fievre")) add("ra-infection-severe", "to-check", ["ra.ra-rf-fievre"], "température exacte (> 38,5 °C) et traitement immunosuppresseur non renseignés");
  if (yes("ra-rf-oeil")) add("ra-oeil", "detected", ["ra.ra-rf-oeil"]);

  const nights = answerOf(latest, "ra-nuits");
  const nightsBefore = answerOf(previous, "ra-nuits");
  const reappear = typeof nights === "number" && nights > 0 && nightsBefore === 0;
  if (answerOf(latest, "ra-derouillage") === "plus-60" || reappear) add("ra-poussee", "detected", ["ra.ra-derouillage", "ra.ra-nuits"]);
  else if (yes("ra-gonflement")) add("ra-poussee", "to-check", ["ra.ra-gonflement", "ra.ra-articulations"], "dérouillage de 60 minutes ou moins et pas de réapparition des réveils nocturnes");

  const effects = answerOf(latest, "ra-effets");
  const fx = Array.isArray(effects) ? effects : [];
  if (fx.includes("aphtes") || fx.includes("eruption")) add("ra-toxicite", "to-check", ["ra.ra-effets"], "sévérité des aphtes et étendue de l'éruption non connues ; pas de bilan saisi");
  if (answerOf(latest, "ra-observance") === false) add("ra-inobservance", "detected", ["ra.ra-observance", "ra.ra-motif"]);
  if (yes("ra-conso")) add("ra-consommation", "detected", ["ra.ra-conso"]);
  if (!out.length && fx.length === 1 && fx[0] === "nausees") add("ra-suivi-standard", "detected", ["ra.ra-effets"]);
  return out;
}
