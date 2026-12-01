import type { PatientContext, PatientWithModules } from "@hk/contracts";
import type { ZoneApi } from "./api.js";

/**
 * Props every zone's patient screen receives from the app shell. A zone declares its screens in
 * its manifest: `patientRoutes: [{ path, titleKey, moduleId, component: MyScreen }]`, where
 * `MyScreen(props: PatientScreenProps)` is a React Native component. The shell opens it from the
 * home tile and draws the back button; the screen gets who the patient is and what is switched on.
 */
export interface PatientScreenProps {
  ctx: PatientContext;
  /** Returns to the home screen. */
  onBack: () => void;
  /** Calls the API as this patient. */
  api: ZoneApi;
}

/**
 * Props every zone's clinic page receives. Declared like patient screens, in the manifest's
 * `clinicRoutes`; the clinic shows them on the patient page for the modules switched on.
 * `component` is a React (DOM) component.
 */
export interface ClinicPageProps {
  patient: PatientWithModules;
  /** Calls the API as the logged-in doctor. */
  api: ZoneApi;
}
