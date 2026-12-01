import { routesFor, type ModuleId, type ZoneManifest } from "@hk/contracts";

const ZONES = ["a", "b", "c"] as const;

/**
 * What the home screen lists: per zone, the modules the doctor switched on, and whether the
 * zone already ships a screen for it (otherwise it shows as "coming soon").
 */
export function homeSections(manifests: readonly ZoneManifest[], enabled: readonly ModuleId[]) {
  const mounted = new Set(routesFor(manifests, enabled, "patient").map((r) => r.route.moduleId));
  return ZONES.map((zone) => ({
    zone,
    modules: enabled
      .filter((m) => m.startsWith(`${zone}.`))
      .map((moduleId) => ({ moduleId, available: mounted.has(moduleId) })),
  })).filter((s) => s.modules.length > 0);
}
