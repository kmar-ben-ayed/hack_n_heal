import { describe, expect, it } from "vitest";
import { PALETTES, contrast, cssVariables, touch } from "../src/tokens.js";
import { AGE_THEMES } from "../src/theme.js";

// Every palette option must pass WCAG 2.1 AA in the roles it is used for, so switching is safe.
describe.each(Object.entries(PALETTES))("palette %s", (_name, p) => {
  it("keeps body and muted text at 4.5:1 or more", () => {
    for (const bg of [p.bg, p.surface]) {
      expect(contrast(p.ink, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.inkSoft, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.muted, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.primary, bg)).toBeGreaterThanOrEqual(4.5); // links
      expect(contrast(p.warning, bg)).toBeGreaterThanOrEqual(4.5); // simulated label
      expect(contrast(p.danger, bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(p.muted, p.surfaceSunken)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.primary, p.primarySoft)).toBeGreaterThanOrEqual(4.5);
  });
  it("keeps button text readable", () => {
    expect(contrast(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.onPrimary, p.primaryHover)).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#FFFFFF", p.danger)).toBeGreaterThanOrEqual(4.5);
  });
  it("gives input borders 3:1 against the field and the page (WCAG 1.4.11)", () => {
    expect(contrast(p.lineStrong, p.surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(p.lineStrong, p.bg)).toBeGreaterThanOrEqual(3);
  });
});

describe("tokens", () => {
  it("export every colour role as a CSS variable", () => {
    expect(cssVariables()).toContain("--c-primary:");
    expect(cssVariables()).toContain("--f-body:");
  });
  it("never let a patient touch target fall under 48 px", () => {
    for (const t of Object.values(AGE_THEMES)) expect(t.minTouch).toBeGreaterThanOrEqual(touch.min);
    expect(AGE_THEMES.senior.minTouch).toBeGreaterThanOrEqual(56);
  });
});
