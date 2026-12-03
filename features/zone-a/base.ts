import type { ZoneManifest } from "@hk/contracts";

/**
 * What zone A is, without any screen or server code. manifest.ts adds the screens (for the apps),
 * server/index.ts adds the API router (for apps/api), so neither side loads the other's code.
 * Set enabled: true once the questionnaires work end to end.
 */
export const baseManifest: ZoneManifest = {
  id: "zone-a",
  enabled: true,
  profiles: ["lupus", "rheumatoid-arthritis", "behcet", "sjogren", "sarcoidosis", "spondyloarthritis", "diabetes-t1", "diabetes-t2", "corticotherapy"],
  ageBands: ["child", "teen", "adult", "senior"],
  patientRoutes: [],
  clinicRoutes: [],
  getSummaryItems: async () => [],
};
