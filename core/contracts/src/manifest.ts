import type { AgeBand, DiseaseProfile, Locale, PatientId, ZoneId } from "./ids.js";
import type { ModuleId } from "./patient.js";
import type { SummaryItem, SummaryPeriod } from "./summary.js";
import type { PhoneItems } from "./phone.js";

/** A screen or page a zone contributes. The component type is left to each app shell. */
export interface ZoneRoute<C = unknown> {
  path: string; // e.g. "/checkin"
  titleKey: string; // i18n key
  /** The module this screen belongs to; hidden when the doctor has it switched off. */
  moduleId: ModuleId;
  component: C;
  /**
   * Optional: the home tile's name when several modules open this same screen (same path). They are
   * then listed once, under this name, instead of once per module.
   */
  homeLabel?: Partial<Record<Locale, string>> & { fr: string };
}

/**
 * What a zone plugs into the apps. The shells mount every enabled manifest.
 * `enabled: false` hides unfinished work on main; per-patient module toggles
 * (doctor-controlled, PDF part 0) are checked at runtime via `profiles`.
 */
export interface ZoneManifest<PatientC = unknown, ClinicC = unknown, Router = unknown> {
  id: Exclude<ZoneId, "core">;
  enabled: boolean;
  /** Disease profiles for which the doctor may switch this zone's modules on. */
  profiles: DiseaseProfile[];
  ageBands: AgeBand[];
  patientRoutes: ZoneRoute<PatientC>[];
  clinicRoutes: ZoneRoute<ClinicC>[];
  /** A `ZoneApiRouter` from @hk/auth: `(services) => FastifyPlugin`, mounted at /<zone-id>. */
  apiRouter?: Router;
  getSummaryItems?: (patientId: PatientId, period: SummaryPeriod) => Promise<SummaryItem[]>;
  /** Reminders and pinned cards for the patient's phone (server side only), in the patient's language. */
  getPhoneItems?: (patient: PhonePatient, from: Date, until: Date) => Promise<PhoneItems>;
}

/** Who the phone items are for: the zone checks its own modules and writes in this language. */
export interface PhonePatient {
  id: PatientId;
  locale: Locale;
  modules: readonly ModuleId[];
}

/**
 * The routes to mount for this patient: zones that are enabled on main, and only screens
 * whose module the doctor switched on. Used by both app shells.
 */
export function routesFor<R extends ZoneRoute>(
  manifests: readonly ZoneManifest[],
  enabledModules: readonly ModuleId[],
  side: "patient" | "clinic",
): { zone: ZoneManifest["id"]; route: R }[] {
  return manifests
    .filter((m) => m.enabled)
    .flatMap((m) =>
      (side === "patient" ? m.patientRoutes : m.clinicRoutes)
        .filter((r) => enabledModules.includes(r.moduleId))
        .map((route) => ({ zone: m.id, route: route as R })),
    );
}
