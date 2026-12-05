import type { AgeBand, Locale } from "@hk/contracts";
import { AGE_THEMES, isRtl } from "../theme.js";
import { fonts, type } from "../tokens.js";

export type Weight = "regular" | "medium" | "semibold";

/**
 * Everything a patient screen needs to size and orient itself: text scale and touch size from the
 * age band, direction and font family from the language. Pass it to the shared components.
 */
export interface PatientUi {
  locale: Locale;
  rtl: boolean;
  fontScale: number;
  minTouch: number;
  showPictograms: boolean;
  /** Seniors and children: screens with a listen button read themselves once when they open (task K8). */
  readAloudByDefault: boolean;
  /**
   * Easy mode, switched on by the patient or a relative on the phone (off by default): big text and buttons,
   * pictures first, every screen read aloud, and a home screen with only today's tasks and the zones.
   * For patients who read little or not at all.
   */
  easy: boolean;
  /** Scales a base size by the age band. */
  fs: (n: number) => number;
  /** The font family for a weight in this language (custom fonts carry their own weight). */
  family: (w?: Weight) => string;
}

let easyMode = false;
/** The app sets this from the phone's saved choice before it draws; every screen's patientUi() follows it. */
export function setEasyMode(on: boolean) {
  easyMode = on;
}

export function patientUi(locale: Locale, ageBand: AgeBand = "adult"): PatientUi {
  const band = AGE_THEMES[ageBand];
  // Easy mode never makes things smaller than the age band already does.
  const t = easyMode
    ? { ...band, fontScale: Math.max(band.fontScale, 1.4), minTouch: Math.max(band.minTouch, 68), showPictograms: true, readAloudByDefault: true }
    : band;
  const rtl = isRtl(locale);
  return {
    locale,
    rtl,
    fontScale: t.fontScale,
    minTouch: t.minTouch,
    showPictograms: t.showPictograms,
    readAloudByDefault: t.readAloudByDefault,
    easy: easyMode,
    fs: (n) => Math.round(n * t.fontScale),
    family: (w = "regular") => familyFor(rtl, w),
  };
}

export const familyFor = (arabic: boolean, w: Weight = "regular") => {
  const n = fonts.native;
  if (arabic) return w === "regular" ? n.arabicRegular : n.arabicSemibold;
  return w === "regular" ? n.regular : w === "medium" ? n.medium : n.semibold;
};

export const lineHeight = (size: number, arabic: boolean) =>
  Math.round(size * (arabic ? type.lineHeight.arabic : type.lineHeight.latin));
