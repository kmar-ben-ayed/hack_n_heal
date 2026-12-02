import type { SummaryPoint } from "../contracts.js";
import { CONTEXT_FR, type GlucoseContext, type GlucoseReading } from "../glucose.js";

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Africa/Tunis" });

/**
 * Factual glucose lines for the doctor's overview, per measurement context: how many readings, lowest,
 * highest and average, over which dates. No judgement, no threshold of our own.
 */
export function glucoseFacts(readings: readonly GlucoseReading[]): SummaryPoint[] {
  const lines = glucoseLines(readings);
  // Compact: every context on one line.
  if (lines.length <= 1) return lines;
  return [{ text_fr: `Glycémies : ${lines.map((l) => l.text_fr.replace(/^Glycémie /, "").replace(/\.$/, "")).join(" · ")}.`, entryIds: lines.flatMap((l) => l.entryIds) }];
}

function glucoseLines(readings: readonly GlucoseReading[]): SummaryPoint[] {
  const byContext = new Map<GlucoseContext, GlucoseReading[]>();
  for (const r of readings) byContext.set(r.context, [...(byContext.get(r.context) ?? []), r]);
  return [...byContext.entries()].map(([context, rs]) => {
    const values = rs.map((r) => r.valueMgDl);
    const sorted = [...rs].sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
    const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    const first = day(sorted[0]!.measuredAt);
    const last = day(sorted.at(-1)!.measuredAt);
    const span = first === last ? first : `${first}–${last}`;
    return {
      text_fr: `Glycémie ${CONTEXT_FR[context]} : ${rs.length} mesure(s), ${Math.min(...values) === Math.max(...values) ? `${avg} mg/dL` : `${Math.min(...values)}–${Math.max(...values)} mg/dL, moy. ${avg}`} (${span}).`,
      entryIds: rs.map((r) => r.entryId),
    };
  });
}
