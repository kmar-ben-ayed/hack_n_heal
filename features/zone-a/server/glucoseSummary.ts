import type { SummaryPoint } from "../contracts.js";
import { CONTEXT_FR, type GlucoseContext, type GlucoseReading } from "../glucose.js";

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Africa/Tunis" });

/**
 * Factual glucose lines for the doctor's overview, per measurement context: how many readings, lowest,
 * highest and average, over which dates. No judgement, no threshold of our own.
 */
export function glucoseFacts(readings: readonly GlucoseReading[]): SummaryPoint[] {
  const byContext = new Map<GlucoseContext, GlucoseReading[]>();
  for (const r of readings) byContext.set(r.context, [...(byContext.get(r.context) ?? []), r]);
  return [...byContext.entries()].map(([context, rs]) => {
    const values = rs.map((r) => r.valueMgDl);
    const sorted = [...rs].sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
    const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    const span = sorted.length > 1 ? `du ${day(sorted[0]!.measuredAt)} au ${day(sorted.at(-1)!.measuredAt)}` : `le ${day(sorted[0]!.measuredAt)}`;
    return {
      text_fr: `Glycémie ${CONTEXT_FR[context]} : ${rs.length} mesure(s) ${span}, de ${Math.min(...values)} à ${Math.max(...values)} mg/dL, moyenne ${avg} mg/dL.`,
      entryIds: rs.map((r) => r.entryId),
    };
  });
}
