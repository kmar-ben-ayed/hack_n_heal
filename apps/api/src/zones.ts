// Server entry: the zone's router without its screens (the app bundles import "@hk/zone-a" instead).
import { manifest as zoneA } from "@hk/zone-a/server";
import { manifest as zoneB } from "@hk/zone-b/server";
import { manifest as zoneC } from "@hk/zone-c/server";

/** The only place zones are wired in. Integration = this list. */
export const zones = [zoneA, zoneB, zoneC].filter((z) => z.enabled);
