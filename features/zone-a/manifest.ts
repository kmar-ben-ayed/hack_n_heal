import type { ZoneManifest } from "@hk/contracts";
import { baseManifest } from "./base.js";
import { AlertBanner, AlertBannerIfNoCheckin } from "./clinic/AlertBanner.js";
import { DailyCheckinFollowUp, RaFlareFollowUp, RaHaqFollowUp, RaWeeklyFollowUp, SymptomReportFollowUp, WeeklyFollowUp } from "./clinic/FollowUpPage.js";
import { DailyHub } from "./patient/DailyHub.js";
import { OverviewPage, OverviewPageIfNoCheckin } from "./clinic/OverviewPage.js";
import { DoctorQuestionScreen } from "./patient/DoctorQuestionScreen.js";
import { GlucoseScreen } from "./patient/GlucoseScreen.js";
import { GlucosePage } from "./clinic/GlucosePage.js";
import { DailyCheckinScreen, SymptomReportScreen } from "./patient/QuestionnaireScreen.js";
import { PatientQuestionsPage } from "./clinic/PatientQuestionsPage.js";
import { LabsPage, RaSetupPage } from "./clinic/RaPages.js";
import { LabScreen } from "./patient/LabScreen.js";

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
  clinicRoutes: [
    // Urgent alerts first, shown once (see AlertBannerIfNoCheckin).
    { path: "/alerts", titleKey: "a.alerts.title", moduleId: "a.daily-checkin", component: AlertBanner },
    { path: "/alerts-symptoms", titleKey: "a.alerts.title", moduleId: "a.symptom-form", component: AlertBannerIfNoCheckin },
    // Summary since the last appointment, all questionnaires: shown once (see OverviewPageIfNoCheckin).
    { path: "/overview", titleKey: "a.overview.title", moduleId: "a.daily-checkin", component: OverviewPage },
    { path: "/overview-symptoms", titleKey: "a.overview.title", moduleId: "a.symptom-form", component: OverviewPageIfNoCheckin },
    { path: "/checkin", titleKey: "a.daily-checkin.title", moduleId: "a.daily-checkin", component: DailyCheckinFollowUp },
    { path: "/symptoms", titleKey: "a.symptom-form.title", moduleId: "a.symptom-form", component: SymptomReportFollowUp },
    { path: "/ra-setup", titleKey: "a.ra-setup.title", moduleId: "a.daily-checkin", component: RaSetupPage },
    { path: "/ra-weekly", titleKey: "a.ra-weekly.title", moduleId: "a.daily-checkin", component: RaWeeklyFollowUp },
    { path: "/ra-haq", titleKey: "a.ra-haq.title", moduleId: "a.daily-checkin", component: RaHaqFollowUp },
    { path: "/ra-flare", titleKey: "a.ra-flare.title", moduleId: "a.daily-checkin", component: RaFlareFollowUp },
    // Weekly questionnaires from data/clinical/scales (one page per questionnaire the patient is offered).
    { path: "/weekly", titleKey: "a.weekly.title", moduleId: "a.daily-checkin", component: WeeklyFollowUp },
    { path: "/labs", titleKey: "a.labs.title", moduleId: "a.lab-scan", component: LabsPage },
    { path: "/glucose", titleKey: "a.glucose.title", moduleId: "a.glucose-postprandial", component: GlucosePage },
    { path: "/questions", titleKey: "a.doctor-question.title", moduleId: "a.doctor-question", component: PatientQuestionsPage },
  ],
};
