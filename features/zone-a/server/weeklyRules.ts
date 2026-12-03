import type { AnswerValue, ClinicalReference, ReferenceScore, RuleCondition } from "../contracts.js";
import type { GuideScore } from "../analysisTypes.js";
import { LAB_FIELDS, type LabField, type LabResult } from "../ra.js";
import { showAnswer } from "../patient/format.js";
import type { SummaryEntry } from "./aiSummary.js";
import { answerOf, labNear, type RaFinding } from "./raRules.js";
import { ThresholdRule } from "@hk/contracts";

/**
 * Rules and scores of the guides other than RA's, read from data/clinical/references/*.yaml (`weekly_rules`,
 * `scores[].compute`). Nothing clinical is written here: this file only applies what the guide says to the
 * weekly answers. Missing answers never count as "no": a red situation whose questions were skipped is listed
 * "to check", and a score with a missing input is "non calculable".
 */

const fr = (n: number) => String(n).replace(".", ",");
const round = (n: number, decimals: number) => Math.round(n * 10 ** decimals) / 10 ** decimals;

/** The weekly questionnaires of one template, newest first. */
export const weeklyEntries = (responses: readonly SummaryEntry[], templateId: string) =>
  responses.filter((r) => r.response.templateId === templateId).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

/** The latest weekly questionnaire in the period, and the one before it (any date). */
export function latestOf(responses: readonly SummaryEntry[], templateId: string, since: string): { latest?: SummaryEntry; previous?: SummaryEntry } {
  const all = weeklyEntries(responses, templateId);
  const latest = all.find((r) => r.submittedAt >= since);
  return { latest, previous: latest ? all[all.indexOf(latest) + 1] : undefined };
}

const questionText = (entry: SummaryEntry | undefined, id: string) =>
  entry?.response.items.find((i) => i.question.origin === "static" && i.question.id === id)?.question.text.fr;

function numeric(value: AnswerValue | undefined, values?: Record<string, number>): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "string" && values && value in values) return values[value]!;
  return null;
}

/** Computes one score of the guide on a weekly questionnaire (and the patient's lab results). */
export function computeScore(score: ReferenceScore, entry: SummaryEntry | undefined, labs: readonly LabResult[], previous?: SummaryEntry): GuideScore {
  const base = { id: score.id, name_fr: score.name_fr, thresholds_fr: score.thresholds_fr, date: entry?.submittedAt ?? null, relevantChange: score.compute?.relevant_change ?? null };
  const c = score.compute;
  if (!c) return { ...base, computable: false, value: null, band: null, previous: null, inputs: [], missing: [`données non recueillies par l'application (${score.data_fr})`] };
  const run = (e: SummaryEntry | undefined) => {
    const inputs: GuideScore["inputs"] = [];
    const missing: string[] = [];
    const terms: number[] = [];
    for (const input of c.inputs) {
      let x: number | null = null;
      let shown: string | null = null;
      if (input.question) {
        x = numeric(answerOf(e, input.question), input.values);
        shown = x === null ? null : fr(x);
        if (x === null) missing.push(`${input.label_fr} : ${e ? "sans réponse" : "pas de questionnaire hebdomadaire"}`);
      } else if (input.lab) {
        const hit = e ? labNear(labs, input.lab as LabField, e.submittedAt, c.lab_recent_days) : null;
        x = hit?.value ?? null;
        shown = hit ? `${fr(hit.value)} (prélevée le ${hit.sampledOn})` : null;
        if (!hit) missing.push(`${input.label_fr} : pas de valeur saisie dans les ${c.lab_recent_days} jours précédant le questionnaire`);
      } else missing.push(input.label_fr);
      inputs.push({ label_fr: input.label_fr, value: shown });
      if (x !== null) terms.push(input.weight * (input.transform === "ln1p" ? Math.log(x + 1) : x));
    }
    if (missing.length) return { inputs, missing, value: null };
    const sum = terms.reduce((a, b) => a + b, 0);
    return { inputs, missing, value: round(c.constant + (c.method === "mean" ? sum / terms.length : sum), c.decimals) };
  };
  const cur = run(entry);
  const before = previous ? run(previous).value : null;
  const band = cur.value === null ? null : (c.bands.find((b) => b.below === undefined || cur.value! < b.below)?.label_fr ?? null);
  return { ...base, computable: cur.value !== null, value: cur.value, band, previous: before, inputs: cur.inputs, missing: cur.missing };
}

/** Lab value of the period for a rule (newest sample). */
function latestLabValue(labs: readonly LabResult[], field: LabField, since: string) {
  return [...labs].filter((l) => l[field] !== undefined && l.sampledOn >= since.slice(0, 10)).sort((a, b) => b.sampledOn.localeCompare(a.sampledOn))[0];
}

type Outcome = { met: boolean; known: boolean; fact?: string };
function evaluate(c: RuleCondition, entry: SummaryEntry | undefined, scores: readonly GuideScore[], labs: readonly LabResult[], since: string): Outcome {
  let v: AnswerValue | undefined;
  let fact: string | undefined;
  if (c.question) {
    v = answerOf(entry, c.question);
    fact = `wk.${c.question}`;
  } else if (c.score) {
    v = scores.find((s) => s.id === c.score)?.value ?? null;
    fact = `score.${c.score}`;
  } else {
    const lab = latestLabValue(labs, c.lab as LabField, since);
    v = lab ? lab[c.lab as LabField]! : null;
    fact = `lab.${c.lab}`;
  }
  if (v === undefined || v === null) return { met: false, known: false };
  const met = c.equals !== undefined ? v === c.equals : c.at_least !== undefined ? typeof v === "number" && v >= c.at_least : typeof v === "number" && v < c.below!;
  return { met, known: true, fact };
}

/**
 * The guide's situations the weekly answers point to. A rule is met when any of its conditions is. When none is
 * known (questions skipped, no lab) for a red situation, the situation is listed "to check": missing data escalates.
 */
export function detectWeekly(ref: ClinicalReference, entry: SummaryEntry | undefined, scores: readonly GuideScore[], labs: readonly LabResult[], since: string): RaFinding[] {
  if (!entry) return [];
  const level = new Map(ref.situations.map((s) => [s.id, s.level]));
  const found: RaFinding[] = [];
  for (const rule of ref.weekly_rules) {
    const outcomes = rule.any.map((c) => ({ c, ...evaluate(c, entry, scores, labs, since) }));
    const met = outcomes.filter((o) => o.met);
    if (met.length) {
      found.push({ situationId: rule.situation, status: rule.status, basis: [...new Set(met.map((o) => o.fact!))], entryIds: [entry.entryId] });
    } else if (level.get(rule.situation) === "rouge" && outcomes.every((o) => !o.known)) {
      const unanswered = outcomes.map((o) => (o.c.question ? (questionText(entry, o.c.question) ?? o.c.question) : o.c.score ? `score ${o.c.score} non calculable` : `${LAB_FIELDS[o.c.lab as LabField]?.label ?? o.c.lab} non saisi`));
      found.push({ situationId: rule.situation, status: "to-check", basis: ["wk.semaine"], entryIds: [entry.entryId], missing_fr: `réponse manquante : ${unanswered.join(" ; ")}` });
    }
  }
  return found;
}

/**
 * core/safety rule for the weekly questionnaires built from data: the value is 3 for a red situation detected,
 * 2 for a red one to check or an orange one detected, so that core/safety sets the level. Situations listed only
 * because answers are missing raise nothing here: they are shown to the doctor in the analysis.
 */
export const WEEKLY_RED_FLAG_RULE = ThresholdRule.parse({
  id: "a.weekly-red-flags",
  metric: "a.weekly-red-flags",
  bands: [
    { above: 2.5, level: 3 },
    { above: 1.5, level: 2 },
  ],
  levelIfMissing: 1,
  setBy: "reviewed-default",
});

export function weeklyRedFlagValue(ref: ClinicalReference, findings: readonly RaFinding[]): { value: number; situations: string[] } {
  const level = new Map(ref.situations.map((s) => [s.id, s]));
  let value = 0;
  const situations: string[] = [];
  for (const f of findings) {
    if (f.missing_fr) continue;
    const s = level.get(f.situationId);
    const v = s?.level === "rouge" ? (f.status === "detected" ? 3 : 2) : s?.level === "orange" && f.status === "detected" ? 2 : 0;
    if (v > 0) situations.push(s!.hypothesis_fr);
    value = Math.max(value, v);
  }
  return { value, situations };
}

/** Facts of the analysis from the weekly questionnaire: one per answer (no free text, no photo), and the scores. */
export function weeklyFacts(facts: Map<string, string>, title: string, latest: SummaryEntry | undefined, previous: SummaryEntry | undefined, scores: readonly GuideScore[]) {
  const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Tunis" });
  if (latest) {
    facts.set("wk.semaine", `Dernier ${title.charAt(0).toLowerCase()}${title.slice(1)} : ${day(latest.submittedAt)}${previous ? ` (précédent : ${day(previous.submittedAt)})` : ""}`);
    for (const i of latest.response.items) {
      if (i.question.origin !== "static" || i.question.answer.type === "text" || i.question.answer.type === "photo") continue;
      const before = previous?.response.items.find((p) => p.question.origin === "static" && p.question.id === i.question.id);
      facts.set(`wk.${i.question.id}`, `${i.question.text.fr} -> ${showAnswer(i.question, i.value, "fr")}${before ? ` (semaine précédente : ${showAnswer(before.question, before.value, "fr")})` : ""}`);
    }
    const photos = latest.response.items.filter((i) => i.question.answer.type === "photo" && i.value !== null).length;
    if (photos) facts.set("wk.photos", `${photos} photo(s) jointe(s) par le patient, à regarder par le médecin (non lues par l'application)`);
  } else facts.set("wk.semaine", `${title} : pas de questionnaire rempli sur la période`);
  for (const s of scores) {
    facts.set(
      `score.${s.id}`,
      s.computable
        ? `${s.name_fr} : ${fr(s.value!)}, ${s.band}${s.previous !== null ? ` ; questionnaire précédent : ${fr(s.previous)}` : ""} (calculé par l'application : ${s.inputs.map((x) => `${x.label_fr} ${x.value}`).join(", ")})`
        : `${s.name_fr} : non calculable (${s.missing.join(" ; ")})`,
    );
  }
}
