// Server entry: the zone's router without its screens (the app bundles import "@hk/zone-a" instead).
import type { SummaryItem } from "@hk/contracts";
import { manifest as zoneA, summaryTextFr as zoneAText } from "@hk/zone-a/server";
import { manifest as zoneB, summaryTextFr as zoneBText } from "@hk/zone-b/server";
import { manifest as zoneC, summaryTextFr as zoneCText } from "@hk/zone-c/server";

/** The only place zones are wired in. Integration = this list. */
export const zones = [zoneA, zoneB, zoneC].filter((z) => z.enabled);

/** A summary line in French, worded by the zone that wrote it (before-consultation page). */
export function summaryText(item: SummaryItem): string {
  const text = { "zone-a": zoneAText, "zone-b": zoneBText, "zone-c": zoneCText }[item.zone as "zone-a" | "zone-b" | "zone-c"];
  return text ? text(item) : item.messageKey;
}
