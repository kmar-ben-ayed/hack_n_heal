import type { PatientContext } from "@hk/contracts";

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
}
