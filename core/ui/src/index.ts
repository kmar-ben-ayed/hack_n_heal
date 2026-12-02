// Design system: RTL-aware components with age-band variants (child, teen, adult, senior).
// Age changes size, images, voice and wording length. It never changes medical rules.
export { AGE_THEMES, isRtl, type AgeTheme } from "./theme.js";
export type { ClinicPageProps, PatientScreenProps } from "./screen.js";
export { createZoneApi, parseSse, ZoneApiError, type ZoneApi, type ZoneEvent } from "./api.js";
export {
  ACTIVE_FONTS,
  ACTIVE_PALETTE,
  FONT_PAIRS,
  PALETTES,
  color,
  contrast,
  cssVariables,
  fonts,
  googleFontsHref,
  radius,
  space,
  touch,
  type,
  type FontPair,
  type Palette,
} from "./tokens.js";
