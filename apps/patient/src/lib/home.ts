import { routesFor, type ModuleId, type ZoneManifest } from "@hk/contracts";

const ZONES = ["a", "b", "c"] as const;

/**
 * What the home screen lists: per zone, the modules the doctor switched on, and the path of the
 * zone screen that opens from the tile (null while the zone has not shipped one: "coming soon").
 */
export function homeSections(manifests: readonly ZoneManifest[], enabled: readonly ModuleId[]) {
  const mounted = new Map(routesFor(manifests, enabled, "patient").map((r) => [r.route.moduleId, `${r.zone}${r.route.path}`]));
  return ZONES.map((zone) => ({
    zone,
    modules: enabled
      .filter((m) => m.startsWith(`${zone}.`))
      .map((moduleId) => ({ moduleId, path: mounted.get(moduleId) ?? null })),
  })).filter((s) => s.modules.length > 0);
}

/** The zone screen behind a home tile, or null if the doctor switched its module off since. */
export function findPatientRoute(manifests: readonly ZoneManifest[], enabled: readonly ModuleId[], path: string) {
  return routesFor(manifests, enabled, "patient").find((r) => `${r.zone}${r.route.path}` === path)?.route ?? null;
}
