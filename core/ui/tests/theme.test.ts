import { describe, expect, it } from "vitest";
import { AGE_THEMES, isRtl } from "../src/index.js";

describe("age themes", () => {
  it("make text and buttons bigger for seniors than adults", () => {
    expect(AGE_THEMES.senior.fontScale).toBeGreaterThan(AGE_THEMES.adult.fontScale);
    expect(AGE_THEMES.senior.minTouch).toBeGreaterThan(AGE_THEMES.adult.minTouch);
  });
  it("turn caregiver access on by default only for children", () => {
    expect(Object.entries(AGE_THEMES).filter(([, t]) => t.caregiverByDefault).map(([k]) => k)).toEqual(["child"]);
  });
  it("lay out Arabic and Darija right to left", () => {
    expect(isRtl("ar")).toBe(true);
    expect(isRtl("ar-TN")).toBe(true);
    expect(isRtl("fr")).toBe(false);
  });
});
