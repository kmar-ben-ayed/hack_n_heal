import type { ZoneManifest } from "@hk/contracts";
import { baseManifest } from "./base.js";
import { AdherencePanel } from "./clinic/AdherencePanel.js";
import { PrescriptionEditor, PrescriptionEditorIfNoPlanModule } from "./clinic/PrescriptionEditor.js";
import { HistoryScreen, PlanScreen, TodayScreen, UpcomingScreen } from "./patient/screens.js";

/**
 * Zone B (care and treatment) for the patient and clinic apps: the base manifest plus the screens and
 * pages. Server code is NOT imported here (see server/index.ts).
 */
export const manifest: ZoneManifest = {
  ...baseManifest,
  patientRoutes: [
    { path: "/plan", titleKey: "b.prescription", moduleId: "b.prescription", component: PlanScreen },
    { path: "/today", titleKey: "b.dose-of-day", moduleId: "b.dose-of-day", component: TodayScreen },
    { path: "/upcoming", titleKey: "b.reminders", moduleId: "b.reminders", component: UpcomingScreen },
    { path: "/history", titleKey: "b.adherence", moduleId: "b.adherence", component: HistoryScreen },
  ],
  clinicRoutes: [
    { path: "/plan", titleKey: "b.prescription", moduleId: "b.prescription", component: PrescriptionEditor },
    { path: "/plan-dose", titleKey: "b.prescription", moduleId: "b.dose-of-day", component: PrescriptionEditorIfNoPlanModule },
    { path: "/adherence", titleKey: "b.adherence", moduleId: "b.adherence", component: AdherencePanel },
  ],
};
