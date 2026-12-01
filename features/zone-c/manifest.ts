import type { ZoneManifest } from "@hk/contracts";

/** Zone C: Lifestyle and nutrition. Set enabled: true once the first screen works end to end. */
export const manifest: ZoneManifest = {
  id: "zone-c",
  enabled: false,
  profiles: ["lupus", "rheumatoid-arthritis", "diabetes-t1", "diabetes-t2", "corticotherapy"],
  ageBands: ["child", "teen", "adult", "senior"],
  patientRoutes: [],
  clinicRoutes: [],
  getSummaryItems: async () => [],
};
