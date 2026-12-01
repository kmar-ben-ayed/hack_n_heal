import { manifest as zoneA } from "@hk/zone-a";
// Zone servers come from a separate entry so the patient and clinic bundles never load server code.
import { apiRouter as zoneARouter } from "@hk/zone-a/server";
import { manifest as zoneB } from "@hk/zone-b";
import { manifest as zoneC } from "@hk/zone-c";

/** The only place zones are wired in. Integration = this list. */
export const zones = [{ ...zoneA, apiRouter: zoneARouter }, zoneB, zoneC].filter((z) => z.enabled);
