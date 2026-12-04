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
  /** Scales a base size by the age band. */
  fs: (n: number) => number;
  /** The font family for a weight in this language (custom fonts carry their own weight). */
  family: (w?: Weight) => string;
}

export function patientUi(locale: Locale, ageBand: AgeBand = "adult"): PatientUi {
  const t = AGE_THEMES[ageBand];
  const rtl = isRtl(locale);
  return {
    locale,
    rtl,
    fontScale: t.fontScale,
    minTouch: t.minTouch,
    showPictograms: t.showPictograms,
    readAloudByDefault: t.readAloudByDefault,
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
