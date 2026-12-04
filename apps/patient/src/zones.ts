import { clearZoneACaches, manifest as zoneA } from "@hk/zone-a";
import { manifest as zoneB } from "@hk/zone-b";
import { manifest as zoneC } from "@hk/zone-c";

/** The only place zones are wired in. Integration = this list; routesFor() filters by enabled modules. */
export const zones = [zoneA, zoneB, zoneC];

/** On logout: what each zone keeps on the device leaves it (drafts, history copies), never unsent answers. */
export async function clearZoneCaches(): Promise<void> {
  await clearZoneACaches();
}
