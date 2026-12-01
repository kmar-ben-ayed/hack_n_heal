import type { ZoneManifest } from "@hk/contracts";

/** Zone B: Care and treatment management. Set enabled: true once the first screen works end to end. */
export const manifest: ZoneManifest = {
  id: "zone-b",
  enabled: false,
  profiles: ["lupus", "rheumatoid-arthritis", "diabetes-t1", "diabetes-t2", "corticotherapy"],
  ageBands: ["child", "teen", "adult", "senior"],
  patientRoutes: [],
  clinicRoutes: [],
  getSummaryItems: async () => [],
};
