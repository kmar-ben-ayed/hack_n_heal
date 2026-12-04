import type { ZoneManifest } from "@hk/contracts";
import { baseManifest } from "./base.js";
import { workspaceFor } from "./clinic/Workspace.js";
import { DailyHub } from "./patient/DailyHub.js";
import { DoctorQuestionScreen } from "./patient/DoctorQuestionScreen.js";
import { GlucoseScreen } from "./patient/GlucoseScreen.js";
import { DailyCheckinScreen, SymptomReportScreen } from "./patient/QuestionnaireScreen.js";
import { LabScreen } from "./patient/LabScreen.js";

/** For the patient app's logout: zone A's drafts and history copies leave the device. */
export { clearZoneACaches } from "./patient/storage.js";

/**
 * Zone A for the patient and clinic apps: the base manifest plus the screens and pages.
 * Server code is NOT imported here (see server/index.ts).
 */
export const manifest: ZoneManifest = {
  ...baseManifest,
  patientRoutes: [
    { path: "/checkin", titleKey: "a.daily-checkin.title", moduleId: "a.daily-checkin", component: DailyHub },
    { path: "/symptoms", titleKey: "a.symptom-form.title", moduleId: "a.symptom-form", component: SymptomReportScreen },
    { path: "/question", titleKey: "a.doctor-question.title", moduleId: "a.doctor-question", component: DoctorQuestionScreen },
    { path: "/glucose", titleKey: "a.glucose.title", moduleId: "a.glucose-postprandial", component: GlucoseScreen },
    { path: "/labs", titleKey: "a.labs.title", moduleId: "a.lab-scan", component: LabScreen },
  ],
  // One workspace for the doctor (alerts on top, then a menu with one section per feature), mounted by the
  // first zone A module switched on so it shows once whatever the doctor enabled.
  clinicRoutes: [
    { path: "/workspace", titleKey: "a.overview.title", moduleId: "a.daily-checkin", component: workspaceFor("a.daily-checkin") },
    { path: "/workspace-symptoms", titleKey: "a.overview.title", moduleId: "a.symptom-form", component: workspaceFor("a.symptom-form") },
    { path: "/workspace-labs", titleKey: "a.labs.title", moduleId: "a.lab-scan", component: workspaceFor("a.lab-scan") },
    { path: "/workspace-glucose", titleKey: "a.glucose.title", moduleId: "a.glucose-postprandial", component: workspaceFor("a.glucose-postprandial") },
    { path: "/workspace-questions", titleKey: "a.doctor-question.title", moduleId: "a.doctor-question", component: workspaceFor("a.doctor-question") },
  ],
};
