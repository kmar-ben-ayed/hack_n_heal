import { EntryId, SummaryItem, type AlertCandidate, type PatientId, type SummaryPeriod, type ThresholdRule } from "@hk/contracts";
import type { QuestionnaireResponse } from "../contracts.js";
import { isShortNote } from "./aiSummary.js";
import { findCrisisPhrase } from "../safety/crisis.js";

/**
 * Zone A's lines in the one-page pre-consultation summary. Each line states what the patient
 * reported, with the entries behind it. No interpretation, no thresholds of our own, no prediction.
 */

export interface StoredResponse {
  entryId: string;
  submittedAt: string;
  response: QuestionnaireResponse;
}

const inPeriod = (r: StoredResponse, p: SummaryPeriod) => r.submittedAt >= p.from && r.submittedAt <= p.to;
const ids = (rs: StoredResponse[]) => rs.map((r) => EntryId.parse(r.entryId));
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Short names for the fixed scale questions, so all of them fit on one line. */
export const SCALE_SHORT: Record<string, string> = {
  journee: "journée",
  fatigue: "fatigue",
  douleur: "douleur",
  intensite: "intensité des symptômes",
  "ra-douleur": "douleur articulaire",
  "ra-globale": "évaluation globale",
  "ra-fatigue": "fatigue (hebdo)",
  "ra-eva": "évaluation globale sur 100 (douleurs augmentées)",
};

/** Notes shown one by one; the others are counted in one line (crisis wording is always shown). */
export const MAX_NOTES_SHOWN = 2;

const fmt = (n: number) => String(n).replace(".", ",");

/**
 * Zone A's factual summary, kept short on purpose (a doctor reads it in seconds):
 * 1. one line with every scale (average and highest), 2. symptom reports, 3. the latest notes
 * (and every crisis note) verbatim, 4. one line counting the other notes. Details stay in the answers.
 */
export function summarize(all: readonly StoredResponse[], period: SummaryPeriod): SummaryItem[] {
  const rs = all.filter((r) => inPeriod(r, period));
  const items: SummaryItem[] = [];

  // 1. Every fixed scale on one line.
  const scales = new Map<string, { label: string; max: number; values: number[]; sources: StoredResponse[] }>();
  for (const r of rs)
    for (const i of r.response.items) {
      if (i.question.origin !== "static" || i.question.answer.type !== "scale" || typeof i.value !== "number") continue;
      const s = scales.get(i.question.id) ?? { label: SCALE_SHORT[i.question.id] ?? i.question.text.fr, max: i.question.answer.max, values: [], sources: [] };
      s.values.push(i.value);
      if (!s.sources.includes(r)) s.sources.push(r);
      scales.set(i.question.id, s);
    }
  if (scales.size) {
    const parts = [...scales.values()].map((s) => `${s.label} ${fmt(round1(s.values.reduce((a, b) => a + b, 0) / s.values.length))}/${s.max} (max ${s.max === 10 ? Math.max(...s.values) : Math.max(...s.values) + "/" + s.max})`);
    const n = Math.max(...[...scales.values()].map((s) => s.values.length));
    items.push(
      SummaryItem.parse({
        zone: "zone-a",
        kind: "trend",
        messageKey: "a.summary.scales",
        params: { count: n, text: parts.join(" · ") },
        sourceEntryIds: ids([...new Set([...scales.values()].flatMap((s) => s.sources))]),
        priority: 1,
      }),
    );
  }

  // 2. Symptom reports sent by the patient ("I feel something").
  const reports = rs.filter((r) => r.response.templateId === "symptom-report");
  if (reports.length)
    items.push(
      SummaryItem.parse({ zone: "zone-a", kind: "highlight", messageKey: "a.summary.symptom-reports", params: { count: reports.length }, sourceEntryIds: ids(reports), priority: 1 }),
    );

  // 3-4. Notes: crisis notes and the latest meaningful ones verbatim, the rest counted.
  // The same note sent again counts once (latest date), citing every submission.
  const byText = new Map<string, { text: string; at: string; entryIds: string[]; crisis: boolean; short: boolean }>();
  for (const r of [...rs].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)))
    for (const i of r.response.items) {
      if (i.question.answer.type !== "text" || typeof i.value !== "string" || !i.value.trim()) continue;
      const key = i.value.trim().toLowerCase();
      const same = byText.get(key);
      if (same) (same.at = r.submittedAt), same.entryIds.includes(r.entryId) || same.entryIds.push(r.entryId);
      else byText.set(key, { text: i.value.trim(), at: r.submittedAt, entryIds: [r.entryId], crisis: !!findCrisisPhrase(i.value), short: isShortNote(i.value) });
    }
  const notes = [...byText.values()];
  const newestFirst = [...notes].sort((a, b) => b.at.localeCompare(a.at));
  const shown = [...newestFirst.filter((x) => x.crisis), ...newestFirst.filter((x) => !x.crisis && !x.short).slice(0, MAX_NOTES_SHOWN)];
  for (const x of shown.sort((a, b) => a.at.localeCompare(b.at)))
    items.push(
      SummaryItem.parse({
        zone: "zone-a",
        kind: "patient-question",
        messageKey: "a.summary.patient-note",
        params: { text: x.text, date: x.at },
        sourceEntryIds: x.entryIds.map((e) => EntryId.parse(e)),
        priority: x.crisis ? 3 : 2,
      }),
    );
  const others = notes.filter((x) => !shown.includes(x));
  if (others.length)
    items.push(
      SummaryItem.parse({
        zone: "zone-a",
        kind: "patient-question",
        messageKey: "a.summary.more-notes",
        params: { count: others.length, short: others.filter((x) => x.short).length },
        sourceEntryIds: [...new Set(others.flatMap((x) => x.entryIds))].map((e) => EntryId.parse(e)),
        priority: 0,
      }),
    );

  return items.sort((a, b) => b.priority - a.priority);
}

/** French wording of zone A's summary lines, for the clinic. */
export function summaryTextFr(item: SummaryItem): string {
  const p = item.params;
  switch (item.messageKey) {
    case "a.summary.scales":
      return `Moyennes sur ${p.count} réponse(s) : ${p.text}.`;
    case "a.summary.scale":
      return `${p.label} : ${p.count} réponse(s), moyenne ${p.average}/${p.max}, maximum ${p.highest}/${p.max}.`;
    case "a.summary.symptom-reports":
      return `${p.count} signalement(s) de symptômes.`;
    case "a.summary.patient-note":
      return `Note (${new Date(String(p.date)).toLocaleDateString("fr-TN", { day: "2-digit", month: "2-digit" })}) : « ${p.text} »`;
    case "a.summary.more-notes":
      return `+ ${p.count} autre(s) note(s)${Number(p.short) ? `, dont ${p.short} très courte(s)` : ""} : dans le détail des réponses.`;
    case "a.summary.short-notes":
      return `Notes très courtes (${p.count}) : dans le détail des réponses.`;
    default:
      return item.messageKey;
  }
}

/**
 * Observations for core/safety, one per numeric fixed question that a doctor rule covers.
 * Metric = "a.<questionnaire>.<question>", e.g. "a.daily-checkin.douleur". A skipped answer is sent as
 * null (missing), which core/safety escalates. Zone A never decides the level itself.
 */
export function alertCandidates(patientId: PatientId, stored: StoredResponse, rules: readonly ThresholdRule[]): AlertCandidate[] {
  return stored.response.items.flatMap((i) => {
    if (i.question.origin !== "static" || !["scale", "number", "duration"].includes(i.question.answer.type)) return [];
    const metric = `a.${stored.response.templateId}.${i.question.id}`;
    return rules
      .filter((r) => r.metric === metric && (!r.patientId || r.patientId === patientId))
      .map((rule) => ({
        zone: "zone-a" as const,
        patientId,
        ruleId: rule.id,
        observation: { metric, value: typeof i.value === "number" ? i.value : null },
        sourceEntryIds: [EntryId.parse(stored.entryId)],
      }));
  });
}
