import type { ZoneManifest } from "@hk/contracts";
import { baseManifest } from "./base.js";
import { AdherencePanel } from "./clinic/AdherencePanel.js";
import { InsulinRuleEditor } from "./clinic/InsulinRuleEditor.js";
import { InjectionSitesPanel, ProposalsPanel, SickDayEditor } from "./clinic/ZoneBPanels.js";
import { PrescriptionEditor, PrescriptionEditorIfNoPlanModule } from "./clinic/PrescriptionEditor.js";
import { DontStopScreen, EmergencyCardScreen, HistoryScreen, InjectionScreen, InsulinScreen, PhotoScreen, PlanScreen, SickDayScreen, SideEffectsScreen, TaperScreen, TodayScreen, UpcomingScreen } from "./patient/screens.js";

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
    { path: "/dont-stop", titleKey: "b.dont-stop", moduleId: "b.dont-stop", component: DontStopScreen },
    { path: "/taper", titleKey: "b.taper-calendar", moduleId: "b.taper-calendar", component: TaperScreen },
    { path: "/insulin", titleKey: "b.insulin", moduleId: "b.insulin", component: InsulinScreen },
    { path: "/side-effects", titleKey: "b.side-effects", moduleId: "b.side-effects", component: SideEffectsScreen },
    { path: "/emergency-card", titleKey: "b.emergency-card", moduleId: "b.emergency-card", component: EmergencyCardScreen },
    { path: "/sick-day", titleKey: "b.sick-day-plan", moduleId: "b.sick-day-plan", component: SickDayScreen },
    { path: "/prescription-photo", titleKey: "b.prescription-photo", moduleId: "b.prescription-photo", component: PhotoScreen },
    { path: "/injection-sites", titleKey: "b.injection-sites", moduleId: "b.injection-sites", component: InjectionScreen },
  ],
  clinicRoutes: [
    { path: "/plan", titleKey: "b.prescription", moduleId: "b.prescription", component: PrescriptionEditor },
    { path: "/plan-dose", titleKey: "b.prescription", moduleId: "b.dose-of-day", component: PrescriptionEditorIfNoPlanModule },
    { path: "/adherence", titleKey: "b.adherence", moduleId: "b.adherence", component: AdherencePanel },
    { path: "/insulin", titleKey: "b.insulin", moduleId: "b.insulin", component: InsulinRuleEditor },
    { path: "/sick-day", titleKey: "b.sick-day-plan", moduleId: "b.sick-day-plan", component: SickDayEditor },
    { path: "/proposals", titleKey: "b.prescription-photo", moduleId: "b.prescription-photo", component: ProposalsPanel },
    { path: "/injection-sites", titleKey: "b.injection-sites", moduleId: "b.injection-sites", component: InjectionSitesPanel },
  ],
};
