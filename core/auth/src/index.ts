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
