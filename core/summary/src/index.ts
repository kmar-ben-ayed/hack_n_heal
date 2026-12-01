import type { PatientId, SummaryItem, SummaryPeriod, ZoneManifest } from "@hk/contracts";
/** Builds the one-page pre-consultation summary by asking each enabled zone for its items. */
export async function buildSummary(zones: ZoneManifest[], patientId: PatientId, period: SummaryPeriod): Promise<SummaryItem[]> {
  const parts = await Promise.all(zones.filter((z) => z.enabled && z.getSummaryItems).map((z) => z.getSummaryItems!(patientId, period)));
  return parts.flat().sort((a, b) => b.priority - a.priority);
}
