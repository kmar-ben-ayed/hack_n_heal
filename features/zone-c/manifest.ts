import type { ZoneManifest } from "@hk/contracts";
import { baseManifest } from "./base.js";
import { GoalsEditor } from "./clinic/GoalsEditor.js";
import { RemindersEditor } from "./clinic/RemindersEditor.js";
import { ReviewPanel } from "./clinic/ReviewPanel.js";
import { AlarmsScreen } from "./patient/AlarmsScreen.js";
import { EnergyScreen } from "./patient/EnergyScreen.js";
import { ActivityScreen, ChecklistScreen, HygieneScreen, TipsScreen, WeatherScreen } from "./patient/FollowScreens.js";
import { GoalsScreen } from "./patient/GoalsScreen.js";
import { MealScreen } from "./patient/MealScreen.js";
import { TodayScreen } from "./patient/TodayScreen.js";

/**
 * Zone C (lifestyle and nutrition) for the patient and clinic apps: the base manifest plus the
 * screens and pages. Server code is NOT imported here (see server/index.ts).
 */
export const manifest: ZoneManifest = {
  ...baseManifest,
  patientRoutes: [
    { path: "/goals", titleKey: "c.goals.title", moduleId: "c.doctor-goals", component: GoalsScreen },
    { path: "/checklist", titleKey: "c.checklist.title", moduleId: "c.nutrition-checklist", component: ChecklistScreen },
    { path: "/meals", titleKey: "c.meal.title", moduleId: "c.meal-log", component: MealScreen },
    { path: "/today", titleKey: "c.today.title", moduleId: "c.calories-needs", component: TodayScreen },
    { path: "/activity", titleKey: "c.activity.title", moduleId: "c.activity", component: ActivityScreen },
    { path: "/sun", titleKey: "c.weather.title", moduleId: "c.uv-reminder", component: WeatherScreen },
    { path: "/weather", titleKey: "c.weather.title", moduleId: "c.weather", component: WeatherScreen },
    { path: "/tips", titleKey: "c.tips.title", moduleId: "c.meal-tips", component: TipsScreen },
    { path: "/hygiene", titleKey: "c.hygiene.title", moduleId: "c.hygiene", component: HygieneScreen },
    { path: "/alarms", titleKey: "c.alarms.title", moduleId: "c.alarms", component: AlarmsScreen },
    { path: "/energy", titleKey: "c.energy.title", moduleId: "c.fatigue-tips", component: EnergyScreen },
  ],
  clinicRoutes: [
    // Both sit on c.doctor-goals, on by default for every profile, so the doctor's answer is always reachable.
    { path: "/goals", titleKey: "c.goals.title", moduleId: "c.doctor-goals", component: GoalsEditor },
    { path: "/reminders", titleKey: "c.alarms.title", moduleId: "c.alarms", component: RemindersEditor },
    { path: "/review", titleKey: "c.meal.title", moduleId: "c.doctor-goals", component: ReviewPanel },
  ],
};
