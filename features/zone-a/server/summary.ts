import { EntryId, SummaryItem, type AlertCandidate, type PatientId, type SummaryPeriod, type ThresholdRule } from "@hk/contracts";
import type { QuestionnaireResponse } from "../contracts.js";
import { isShortNote } from "./aiSummary.js";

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

export function summarize(all: readonly StoredResponse[], period: SummaryPeriod): SummaryItem[] {
  const rs = all.filter((r) => inPeriod(r, period));
  const items: SummaryItem[] = [];

  // 1. Scales from the fixed questions (e.g. fatigue /10): how many answers, average, highest.
  const scales = new Map<string, { label: string; max: number; values: number[]; sources: StoredResponse[] }>();
  for (const r of rs) {
    for (const i of r.response.items) {
      if (i.question.origin !== "static" || i.question.answer.type !== "scale" || typeof i.value !== "number") continue;
      const key = `${r.response.templateId}.${i.question.id}`;
      const s = scales.get(key) ?? { label: i.question.text.fr, max: i.question.answer.max, values: [], sources: [] };
      s.values.push(i.value);
      if (!s.sources.includes(r)) s.sources.push(r);
      scales.set(key, s);
    }
  }
  for (const [key, s] of scales) {
    items.push(
      SummaryItem.parse({
        zone: "zone-a",
        kind: "trend",
        messageKey: "a.summary.scale",
        params: { question: key, label: s.label, count: s.values.length, average: round1(s.values.reduce((a, b) => a + b, 0) / s.values.length), highest: Math.max(...s.values), max: s.max },
        sourceEntryIds: ids(s.sources),
        priority: 0,
      }),
    );
  }

  // 2. Symptom reports sent by the patient ("I feel something").
  const reports = rs.filter((r) => r.response.templateId === "symptom-report");
  if (reports.length) {
    items.push(
      SummaryItem.parse({
        zone: "zone-a",
        kind: "highlight",
        messageKey: "a.summary.symptom-reports",
        params: { count: reports.length },
        sourceEntryIds: ids(reports),
        priority: 1,
      }),
    );
  }

  // 3. Free-text notes the patient wrote for the doctor, verbatim; very short ones grouped (see isShortNote).
  const short: { text: string; entryId: string }[] = [];
  for (const r of rs) {
    for (const i of r.response.items) {
      if (i.question.answer.type !== "text" || typeof i.value !== "string" || !i.value.trim()) continue;
      if (isShortNote(i.value)) {
        short.push({ text: i.value.trim(), entryId: r.entryId });
        continue;
      }
      items.push(
        SummaryItem.parse({
          zone: "zone-a",
          kind: "patient-question",
          messageKey: "a.summary.patient-note",
          params: { text: i.value.trim(), date: r.submittedAt },
          sourceEntryIds: ids([r]),
          priority: 1,
        }),
      );
    }
  }

  if (short.length)
    items.push(
      SummaryItem.parse({
        zone: "zone-a",
        kind: "patient-question",
        messageKey: "a.summary.short-notes",
        params: { count: short.length, texts: short.map((s) => `« ${s.text} »`).join(", ") },
        sourceEntryIds: [...new Set(short.map((s) => EntryId.parse(s.entryId)))],
        priority: 0,
      }),
    );

  // 4. AI questions asked, so the doctor can review them.
  const withAi = rs.filter((r) => r.response.items.some((i) => i.question.origin === "ai"));
  if (withAi.length) {
    const count = withAi.flatMap((r) => r.response.items).filter((i) => i.question.origin === "ai").length;
    items.push(
      SummaryItem.parse({ zone: "zone-a", kind: "highlight", messageKey: "a.summary.ai-questions", params: { count }, sourceEntryIds: ids(withAi), priority: 0 }),
    );
  }

  return items.sort((a, b) => b.priority - a.priority);
}

/** French wording of zone A's summary lines, for the clinic. */
export function summaryTextFr(item: SummaryItem): string {
  const p = item.params;
  switch (item.messageKey) {
    case "a.summary.scale":
      return `${p.label} : ${p.count} réponse(s), moyenne ${p.average}/${p.max}, maximum ${p.highest}/${p.max}.`;
    case "a.summary.symptom-reports":
      return `${p.count} signalement(s) de symptômes envoyé(s) par le patient.`;
    case "a.summary.patient-note":
      return `Note du patient (${new Date(String(p.date)).toLocaleDateString("fr-TN")}) : « ${p.text} »`;
    case "a.summary.short-notes":
      return `Notes très courtes, sans phrase (${p.count}) : ${p.texts} ; à lire dans le détail des réponses.`;
    case "a.summary.ai-questions":
      return `${p.count} question(s) posée(s) par l'assistant IA, à relire dans le détail des réponses.`;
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
