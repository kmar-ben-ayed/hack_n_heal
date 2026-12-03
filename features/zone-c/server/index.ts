import type { ZoneManifest } from "@hk/contracts";
import type { ZoneApiRouter, ZoneServices } from "@hk/auth";
import { baseManifest } from "../base.js";
import { summarize } from "../domain/summary.js";
import type { NutritionContent } from "./content.js";
import { createZoneCRouter, defaultContent, goalsOf, hygieneNames } from "./routes.js";

/**
 * Zone C's API, mounted at /zone-c by apps/api. Server-only entry (`@hk/zone-c/server`): never
 * import it from manifest.ts, which the patient and clinic apps bundle.
 */
let mounted: { journal: ZoneServices["journal"]; content: NutritionContent } | undefined;
export const apiRouter: ZoneApiRouter = (services) => {
  mounted = { journal: services.journal, content: defaultContent() };
  return createZoneCRouter({ content: mounted.content })(services);
};

/** Zone C for apps/api: the router and the summary lines, no screen code. */
export const manifest: ZoneManifest = {
  ...baseManifest,
  apiRouter,
  async getSummaryItems(patientId, period) {
    if (!mounted) return [];
    const { journal, content } = mounted;
    return summarize(await journal.list({ patientId }), await goalsOf(journal, patientId), period, content.foods, hygieneNames(content));
  },
};

export { createZoneCRouter, type ZoneCRouterOptions } from "./routes.js";
export { loadNutritionContent, type NutritionContent } from "./content.js";
export { summaryTextFr } from "../domain/summary.js";
