import { routesFor, type ModuleId, type ZoneManifest, type ZoneRoute } from "@hk/contracts";

const ZONES = ["a", "b", "c"] as const;

export interface HomeTile {
  moduleId: ModuleId;
  path: string | null;
  /** Set when several modules open this screen: the tile's name, instead of the module's. */
  label?: ZoneRoute["homeLabel"];
}

/**
 * What the home screen lists: per zone, the modules the doctor switched on, and the path of the
 * zone screen that opens from the tile (null while the zone has not shipped one: "coming soon").
 * Modules that open the same screen are one tile, named by the screen's homeLabel.
 */
export function homeSections(manifests: readonly ZoneManifest[], enabled: readonly ModuleId[]) {
  const mounted = new Map(routesFor(manifests, enabled, "patient").map((r) => [r.route.moduleId, { path: `${r.zone}${r.route.path}`, label: r.route.homeLabel }]));
  return ZONES.map((zone) => {
    const shown = new Set<string>();
    const modules = enabled
      .filter((m) => m.startsWith(`${zone}.`))
      .flatMap((moduleId): HomeTile[] => {
        const route = mounted.get(moduleId);
        if (!route) return [{ moduleId, path: null }];
        if (shown.has(route.path)) return [];
        shown.add(route.path);
        return [route.label ? { moduleId, path: route.path, label: route.label } : { moduleId, path: route.path }];
      });
    return { zone, modules };
  }).filter((s) => s.modules.length > 0);
}

/** The zone screen behind a home tile, or null if the doctor switched its module off since. */
export function findPatientRoute(manifests: readonly ZoneManifest[], enabled: readonly ModuleId[], path: string) {
  return routesFor(manifests, enabled, "patient").find((r) => `${r.zone}${r.route.path}` === path)?.route ?? null;
}
