import type { ZoneManifest } from "@hk/contracts";
import { baseManifest } from "./base.js";
import { DailyCheckinFollowUp, SymptomReportFollowUp } from "./clinic/FollowUpPage.js";
import { OverviewPage, OverviewPageIfNoCheckin } from "./clinic/OverviewPage.js";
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
    // Summary since the last appointment, all questionnaires: shown once (see OverviewPageIfNoCheckin).
    { path: "/overview", titleKey: "a.overview.title", moduleId: "a.daily-checkin", component: OverviewPage },
    { path: "/overview-symptoms", titleKey: "a.overview.title", moduleId: "a.symptom-form", component: OverviewPageIfNoCheckin },
    { path: "/checkin", titleKey: "a.daily-checkin.title", moduleId: "a.daily-checkin", component: DailyCheckinFollowUp },
    { path: "/symptoms", titleKey: "a.symptom-form.title", moduleId: "a.symptom-form", component: SymptomReportFollowUp },
  ],
};
