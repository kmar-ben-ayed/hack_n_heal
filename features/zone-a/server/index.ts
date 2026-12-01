import type { ZoneManifest } from "@hk/contracts";
import type { ZoneApiRouter } from "@hk/auth";
import { baseManifest } from "../base.js";
import { createZoneARouter } from "./routes.js";

/**
 * Zone A's API, mounted at /zone-a by apps/api. Server-only entry (`@hk/zone-a/server`): never
 * import it from manifest.ts, which the patient and clinic apps bundle.
 * Content and the Nemotron client are set up when the API mounts the router.
 */
export const apiRouter: ZoneApiRouter = (services) => createZoneARouter()(services);

/** Zone A for apps/api: the base manifest with the router, and no screen code. */
export const manifest: ZoneManifest = { ...baseManifest, apiRouter };

export { createZoneARouter, RESPONSE_ENTRY_TYPE, TEMPLATE_MODULE, type HistoryItem, type ZoneARouterOptions } from "./routes.js";
export { migrateZoneA } from "./migrate.js";
