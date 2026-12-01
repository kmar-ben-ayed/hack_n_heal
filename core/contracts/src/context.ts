import type { ModuleId, Patient } from "./patient.js";

/**
 * What every zone screen and route reads to know who it is serving.
 * In tests and early development use `devPatientContext` from @hk/auth;
 * after activation (step 4b) the real one comes from GET /core/me.
 * Zones depend only on this shape, so switching from fake to real changes no zone code.
 */
export interface PatientContext {
  patient: Patient;
  enabledModules: readonly ModuleId[];
}

export function isModuleEnabled(ctx: PatientContext, moduleId: ModuleId): boolean {
  return ctx.enabledModules.includes(moduleId);
}
