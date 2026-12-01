import { DoctorId, ModuleId, Patient, PatientId, type PatientContext } from "@hk/contracts";

/**
 * FAKE patient for development and tests until activation (step 4b) exists.
 * Fictitious, simulated, adult with type 2 diabetes on insulin (the Annex A primary user),
 * every module switched on. Never use in the demo build.
 */
export const DEV_DOCTOR_ID = DoctorId.parse("d0c70000-0000-4000-8000-000000000001");

export const devPatient: Patient = Patient.parse({
  id: PatientId.parse("de500000-0000-4000-8000-000000000001"),
  displayName: "Patient fictif (dev)",
  ageBand: "adult",
  locale: "ar-TN",
  profiles: ["diabetes-t2"],
  doctorId: DEV_DOCTOR_ID,
  simulated: true,
});

export const devPatientContext: PatientContext = {
  patient: devPatient,
  enabledModules: ModuleId.options,
};

/** Same fake patient with only some modules on, to test that screens hide correctly. */
export function devPatientContextWith(enabledModules: ModuleId[]): PatientContext {
  return { patient: devPatient, enabledModules };
}
