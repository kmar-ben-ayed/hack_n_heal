import type { ZoneManifest } from "@hk/contracts";
import { baseManifest } from "./base.js";
import { GoalsEditor } from "./clinic/GoalsEditor.js";
import { RemindersEditor } from "./clinic/RemindersEditor.js";
import { ReviewPanel } from "./clinic/ReviewPanel.js";
import { AdviceScreen } from "./patient/AdviceScreen.js";
import { AlarmsScreen } from "./patient/AlarmsScreen.js";
import { DietScreen } from "./patient/DietScreen.js";
import { ActivityScreen } from "./patient/ActivityScreen.js";
import { HygieneScreen } from "./patient/FollowScreens.js";
import { GoalsScreen } from "./patient/GoalsScreen.js";

/** The home tile for the diet page, whichever of its modules are on. */
const DIET_LABEL = { fr: "Régime alimentaire", ar: "نظامي الغذائي", "ar-TN": "نظام الماكلة متاعي" };
/** The home tile for the advice page, whichever of its modules are on. */
const ADVICE_LABEL = { fr: "Mes conseils", ar: "نصائحي", "ar-TN": "النصايح متاعي" };

/**
 * Zone C (lifestyle and nutrition) for the patient and clinic apps: the base manifest plus the
 * screens and pages. Server code is NOT imported here (see server/index.ts).
 */
export const manifest: ZoneManifest = {
  ...baseManifest,
  patientRoutes: [
    { path: "/goals", titleKey: "c.goals.title", moduleId: "c.doctor-goals", component: GoalsScreen },
    // One diet page, one home tile: meals, the day's goals to tick, the estimate and the week.
    { path: "/regime", titleKey: "c.diet.title", moduleId: "c.meal-log", component: DietScreen, homeLabel: DIET_LABEL },
    { path: "/regime", titleKey: "c.diet.title", moduleId: "c.nutrition-checklist", component: DietScreen, homeLabel: DIET_LABEL },
    { path: "/regime", titleKey: "c.diet.title", moduleId: "c.calories-needs", component: DietScreen, homeLabel: DIET_LABEL },
    { path: "/activity", titleKey: "c.activity.title", moduleId: "c.activity", component: ActivityScreen },
    // One advice page, one home tile: each of its modules opens it, and it shows the sections of the modules switched on.
    { path: "/conseils", titleKey: "c.advice.title", moduleId: "c.meal-tips", component: AdviceScreen, homeLabel: ADVICE_LABEL },
    { path: "/conseils", titleKey: "c.advice.title", moduleId: "c.weather", component: AdviceScreen, homeLabel: ADVICE_LABEL },
    { path: "/conseils", titleKey: "c.advice.title", moduleId: "c.uv-reminder", component: AdviceScreen, homeLabel: ADVICE_LABEL },
    { path: "/conseils", titleKey: "c.advice.title", moduleId: "c.fatigue-tips", component: AdviceScreen, homeLabel: ADVICE_LABEL },
    { path: "/hygiene", titleKey: "c.hygiene.title", moduleId: "c.hygiene", component: HygieneScreen, homeLabel: { fr: "Mon hygiène", ar: "عنايتي اليومية", "ar-TN": "العناية متاعي" } },
    { path: "/alarms", titleKey: "c.alarms.title", moduleId: "c.alarms", component: AlarmsScreen, homeLabel: { fr: "Mes alarmes", ar: "منبهاتي", "ar-TN": "المنبهات متاعي" } },
  ],
  clinicRoutes: [
    // Both sit on c.doctor-goals, on by default for every profile, so the doctor's answer is always reachable.
    { path: "/goals", titleKey: "c.goals.title", moduleId: "c.doctor-goals", component: GoalsEditor },
    { path: "/reminders", titleKey: "c.alarms.title", moduleId: "c.alarms", component: RemindersEditor },
    { path: "/review", titleKey: "c.meal.title", moduleId: "c.doctor-goals", component: ReviewPanel },
  ],
};
