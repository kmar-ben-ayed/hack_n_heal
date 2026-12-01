import type { ZoneManifest } from "@hk/contracts";
import { baseManifest } from "./base.js";
import { DailyCheckinFollowUp, SymptomReportFollowUp } from "./clinic/FollowUpPage.js";
import { DailyCheckinScreen, SymptomReportScreen } from "./patient/QuestionnaireScreen.js";

/**
 * Zone A for the patient and clinic apps: the base manifest plus the screens and pages.
 * Server code is NOT imported here (see server/index.ts).
 */
export const manifest: ZoneManifest = {
  ...baseManifest,
  patientRoutes: [
    { path: "/checkin", titleKey: "a.daily-checkin.title", moduleId: "a.daily-checkin", component: DailyCheckinScreen },
    { path: "/symptoms", titleKey: "a.symptom-form.title", moduleId: "a.symptom-form", component: SymptomReportScreen },
  ],
  clinicRoutes: [
    { path: "/checkin", titleKey: "a.daily-checkin.title", moduleId: "a.daily-checkin", component: DailyCheckinFollowUp },
    { path: "/symptoms", titleKey: "a.symptom-form.title", moduleId: "a.symptom-form", component: SymptomReportFollowUp },
  ],
};
