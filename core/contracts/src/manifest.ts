import type { AgeBand, DiseaseProfile, PatientId, ZoneId } from "./ids.js";
import type { ModuleId } from "./patient.js";
import type { SummaryItem, SummaryPeriod } from "./summary.js";

/** A screen or page a zone contributes. The component type is left to each app shell. */
export interface ZoneRoute<C = unknown> {
  path: string; // e.g. "/checkin"
  titleKey: string; // i18n key
  /** The module this screen belongs to; hidden when the doctor has it switched off. */
  moduleId: ModuleId;
  component: C;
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
  apiRouter?: Router;
  getSummaryItems?: (patientId: PatientId, period: SummaryPeriod) => Promise<SummaryItem[]>;
}
