import type { ZoneManifest } from "@hk/contracts";
import type { ZoneApiRouter, ZoneServices } from "@hk/auth";
import { baseManifest } from "../base.js";
import { adherenceSummary, createZoneBRouter } from "./routes.js";
import { sideEffectSummary } from "./sideEffects.js";
import { phoneItems } from "./phone.js";

/**
 * Zone B's API, mounted at /zone-b by apps/api. Server-only entry (`@hk/zone-b/server`): never
 * import it from manifest.ts, which the patient and clinic apps bundle.
 */
let journal: ZoneServices["journal"] | undefined;
export const apiRouter: ZoneApiRouter = (services) => {
  journal = services.journal;
  return createZoneBRouter()(services);
};

/** Zone B for apps/api: the router and the summary lines, no screen code. */
export const manifest: ZoneManifest = {
  ...baseManifest,
  apiRouter,
  getSummaryItems: async (patientId, period) =>
    journal ? [...(await adherenceSummary(journal, patientId, period)), ...(await sideEffectSummary(journal, patientId, period))] : [],
  getPhoneItems: async (patient, from, until) => (journal ? phoneItems(journal, patient, from, until) : { reminders: [], pinned: [] }),
};

export { createZoneBRouter, adherenceSummary, checkMissedDoses, summaryTextFr, missedThreshold, planVersions, recordEntries, type ZoneBRouterOptions } from "./routes.js";
export { sideEffectSummary } from "./sideEffects.js";
export { phoneItems } from "./phone.js";
export { pinnedCard } from "./card.js";
