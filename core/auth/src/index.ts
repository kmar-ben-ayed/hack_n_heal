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
export {
  createPatient,
  EmailTakenError,
  ensureDemoDoctor,
  getPatientWithModules,
  listPatients,
  patientAccountEmail,
  setModules,
  setPatientCredentials,
  verifyPatientLogin,
} from "./patients.js";
export { defaultModulesFor } from "./profiles.js";
export { createSession, deleteSession, deleteSessionsOf, resolveSession, type Role, type Session } from "./sessions.js";
export { hashPassword, verifyPassword } from "./password.js";
export { createZoneServices, requireConsentingPatient, requireRole, type ZoneApiRouter, type ZoneServices } from "./zone.js";
export { alertSummaries, listAlerts, markAlertSeen, raiseAlert, type RaiseAlertOptions, type RaisedAlert } from "./alerts.js";
export { coreSummaryRoutes, type SummaryRoutesOptions } from "./summary.js";
export { corePhoneRoutes, type PhoneRoutesOptions } from "./phone.js";
export { agendaSlots, appointmentReminders, coreAppointmentRoutes } from "./appointments.js";
export { doctorSignupRoutes, pendingApplication, pendingApplicationMatches } from "./signup.js";
export { FailureLimit, RateLimit } from "./limits.js";
export { accessLogDays, actionOf, doctorOpensPatient, logAccess } from "./access.js";
export {
  acceptConsent,
  addCaregiver,
  caregiverByCode,
  consentStatus,
  corePrivacyRoutes,
  listCaregivers,
  revokeCaregiver,
  updateCaregiver,
} from "./privacy.js";
