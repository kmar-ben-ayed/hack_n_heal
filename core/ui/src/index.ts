// Design system: RTL-aware components with age-band variants (child, teen, adult, senior).
// Age changes size, images, voice and wording length. It never changes medical rules.
export { AGE_THEMES, isRtl, type AgeTheme } from "./theme.js";
export type { ClinicPageProps, PatientScreenProps } from "./screen.js";
export { createZoneApi, ZoneApiError, type ZoneApi } from "./api.js";
