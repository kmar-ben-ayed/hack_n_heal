import type { ZoneManifest } from "@hk/contracts";
import type { ZoneApiRouter, ZoneServices } from "@hk/auth";
import { QuestionnaireResponse } from "../contracts.js";
import { baseManifest } from "../base.js";
import { createZoneARouter, RESPONSE_ENTRY_TYPE } from "./routes.js";
import { summarize } from "./summary.js";

/**
 * Zone A's API, mounted at /zone-a by apps/api. Server-only entry (`@hk/zone-a/server`): never
 * import it from manifest.ts, which the patient and clinic apps bundle.
 * Content and the Nemotron client are set up when the API mounts the router.
 */
let journal: ZoneServices["journal"] | undefined;
export const apiRouter: ZoneApiRouter = (services) => {
  journal = services.journal;
  return createZoneARouter()(services);
};

/**
 * Zone A for apps/api: the base manifest with the router and the summary lines (core/summary),
 * and no screen code. The summary reads the journal the API handed to the router.
 */
export const manifest: ZoneManifest = {
  ...baseManifest,
  apiRouter,
  async getSummaryItems(patientId, period) {
    if (!journal) return [];
    const entries = await journal.list({ patientId, types: [RESPONSE_ENTRY_TYPE] });
    return summarize(entries.map((e) => ({ entryId: e.id, submittedAt: e.submittedAt, response: QuestionnaireResponse.parse(e.payload) })), period);
  },
};

export { createZoneARouter, RESPONSE_ENTRY_TYPE, TEMPLATE_MODULE, type HistoryItem, type ZoneARouterOptions } from "./routes.js";
export { migrateZoneA } from "./migrate.js";
export { LiveBus, type LiveEvent } from "./live.js";
export { alertCandidates, summarize, summaryTextFr } from "./summary.js";
