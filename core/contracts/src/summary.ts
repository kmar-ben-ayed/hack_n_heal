import { z } from "zod";
import { EntryId, ZoneId } from "./ids.js";

/**
 * A line in the one-page pre-consultation summary. Describes an observed change,
 * never a diagnosis or a prediction. Must cite the entries that justify it.
 */
export const SummaryItem = z.object({
  zone: ZoneId,
  kind: z.enum(["trend", "highlight", "adherence", "patient-question", "side-effect"]),
  /** i18n key + params, so the summary renders in the doctor's language. */
  messageKey: z.string(),
  params: z.record(z.union([z.string(), z.number()])).default({}),
  sourceEntryIds: z.array(EntryId).min(1, "every summary item must link to the entries behind it"),
  priority: z.number().int().min(0).max(3).default(0),
});
export type SummaryItem = z.infer<typeof SummaryItem>;

export const SummaryPeriod = z.object({ from: z.string().datetime(), to: z.string().datetime() });
export type SummaryPeriod = z.infer<typeof SummaryPeriod>;

/** A summary line as the clinic shows it: the zone's item plus its French text (task K2). */
export const SummaryLine = SummaryItem.and(z.object({ text: z.string() }));
export type SummaryLine = z.infer<typeof SummaryLine>;

/** The before-consultation page: every zone's lines for the period, highest priority first. */
export interface PatientSummaryResponse {
  from: string;
  to: string;
  lines: SummaryLine[];
}
