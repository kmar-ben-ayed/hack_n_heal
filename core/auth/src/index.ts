// PDF part 0: doctor creates the patient, picks disease profile(s) + age band, gets a one-time activation code.
// The patient enters the code; the app configures itself. The patient never picks their disease.
// Until that flow exists (step 4b), use the fake patient below in development and tests.
export { DEV_DOCTOR_ID, devPatient, devPatientContext, devPatientContextWith } from "./dev.js";
export {
  ActivationError,
  CODE_ALPHABET,
  CODE_PATTERN,
  DEFAULT_VALID_DAYS,
  generateCode,
  issueActivationCode,
  normalizeCode,
  redeemActivationCode,
  type ActivationFailure,
} from "./activation.js";
export { coreAuthRoutes } from "./routes.js";
export { createPatient, ensureDemoDoctor, getPatientWithModules, listPatients, setModules } from "./patients.js";
export { defaultModulesFor } from "./profiles.js";
export { createSession, resolveSession, type Role, type Session } from "./sessions.js";
export { hashPassword, verifyPassword } from "./password.js";
