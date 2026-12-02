import type { AgeBand, Locale } from "@hk/contracts";

/**
 * Presentation per age band (PDF p.3). Age changes size, images, voice and who gets reminders.
 * It never changes medical rules, thresholds or doses.
 */
export interface AgeTheme {
  fontScale: number;
  minTouch: number; // px, minimum button height. Never under 48 (PRODUCT.md accessibility floor).
  showPictograms: boolean;
  readAloudByDefault: boolean;
  caregiverByDefault: boolean;
  shortQuestions: boolean;
}

export const AGE_THEMES: Record<AgeBand, AgeTheme> = {
  child: { fontScale: 1.15, minTouch: 56, showPictograms: true, readAloudByDefault: true, caregiverByDefault: true, shortQuestions: true },
  teen: { fontScale: 1, minTouch: 48, showPictograms: false, readAloudByDefault: false, caregiverByDefault: false, shortQuestions: true },
  adult: { fontScale: 1, minTouch: 48, showPictograms: false, readAloudByDefault: false, caregiverByDefault: false, shortQuestions: false },
  senior: { fontScale: 1.35, minTouch: 64, showPictograms: true, readAloudByDefault: true, caregiverByDefault: false, shortQuestions: true },
};

export const isRtl = (locale: Locale) => locale === "ar" || locale === "ar-TN";
