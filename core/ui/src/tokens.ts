/**
 * Design tokens for both apps. The ONE place to change colours, fonts, sizes, spacing and radii.
 *
 * To switch palette or font pair, change ACTIVE_PALETTE or ACTIVE_FONTS below. Nothing else.
 * The clinic turns these into CSS variables (cssVariables()); the patient app reads them in
 * its StyleSheets. Role names stay stable; only values change.
 *
 * Palettes and font pairs are the options A to D and 1 to 4 from the design brief.
 * tests/tokens.test.ts checks every palette against WCAG 2.1 AA, so a new palette that fails
 * contrast fails CI.
 */

export interface Palette {
  /** Short name shown in DESIGN.md and the brief. */
  label: string;
  bg: string; // page background
  surface: string; // cards, inputs, sidebar
  surfaceSunken: string; // wells, table header, code box
  ink: string; // main text
  inkSoft: string; // body copy that is not the main line
  muted: string; // captions, hints: still 4.5:1 on bg
  line: string; // decorative borders and rules (not a control boundary)
  lineStrong: string; // input and checkbox borders: 3:1 on surface (WCAG 1.4.11)
  primary: string; // main action, links, selected state
  primaryHover: string;
  primarySoft: string; // selected rows, focus halo, tinted fills
  onPrimary: string;
  /** Warm accent: fills, illustrations, large numbers. Never small text, never a health verdict. */
  accent: string;
  accentSoft: string;
  /** Interface states only (a form saved, a code wrong, network down). Never a patient value. */
  success: string;
  successSoft: string;
  warning: string; // also the "simulated data" label
  warningSoft: string;
  danger: string; // errors and the SAMU 190 button
  dangerSoft: string;
}

export const PALETTES = {
  /** A. Jasmin et olive: deep teal and saffron on warm off-white. */
  jasmin: {
    label: "A · Jasmin et olive",
    bg: "#FBF8F3",
    surface: "#FFFFFF",
    surfaceSunken: "#F3EEE6",
    ink: "#1E2A2A",
    inkSoft: "#34403F",
    muted: "#5B6B6A",
    line: "#E7E0D5",
    lineStrong: "#868F8C",
    primary: "#1F5F5B",
    primaryHover: "#174845",
    primarySoft: "#E3EFEC",
    onPrimary: "#FFFFFF",
    accent: "#C9711E",
    accentSoft: "#F6E7D4",
    success: "#2F7D4F",
    successSoft: "#E4F1E8",
    warning: "#9A5B00",
    warningSoft: "#F8ECD9",
    danger: "#B3261E",
    dangerSoft: "#F9E4E1",
  },
  /** B. Sidi Bou Said: harbour blue and sand gold. */
  sidiBouSaid: {
    label: "B · Sidi Bou Saïd",
    bg: "#F6F8FA",
    surface: "#FFFFFF",
    surfaceSunken: "#ECF0F4",
    ink: "#14212B",
    inkSoft: "#2B3944",
    muted: "#52606D",
    line: "#DDE3EA",
    lineStrong: "#7F8B96",
    primary: "#0F4C81",
    primaryHover: "#0B3A63",
    primarySoft: "#E3EDF6",
    onPrimary: "#FFFFFF",
    accent: "#B7791F",
    accentSoft: "#F5EAD6",
    success: "#2E7D4F",
    successSoft: "#E4F1E8",
    warning: "#9A5B00",
    warningSoft: "#F8ECD9",
    danger: "#B42318",
    dangerSoft: "#F9E4E1",
  },
  /** C. Terracotta et pin. */
  terracotta: {
    label: "C · Terracotta et pin",
    bg: "#FAF6F1",
    surface: "#FFFFFF",
    surfaceSunken: "#F2EBE3",
    ink: "#2A1F1A",
    inkSoft: "#40332C",
    muted: "#6B5B52",
    line: "#E9DFD4",
    lineStrong: "#8A8278",
    primary: "#9C3F27",
    primaryHover: "#7E321F",
    primarySoft: "#F5E4DC",
    onPrimary: "#FFFFFF",
    accent: "#2E5E4E",
    accentSoft: "#E1ECE7",
    success: "#2E6B45",
    successSoft: "#E3EFE7",
    warning: "#8F5A00",
    warningSoft: "#F6EBD8",
    danger: "#B3261E",
    dangerSoft: "#F9E4E1",
  },
  /** D. Sauge et encre: quietest, highest contrast. */
  sage: {
    label: "D · Sauge et encre",
    bg: "#F4F6F1",
    surface: "#FFFFFF",
    surfaceSunken: "#EAEEE6",
    ink: "#172019",
    inkSoft: "#2C362E",
    muted: "#56625A",
    line: "#DCE3D8",
    lineStrong: "#7F8A82",
    primary: "#2F5D45",
    primaryHover: "#244836",
    primarySoft: "#E2ECE4",
    onPrimary: "#FFFFFF",
    accent: "#B7862A",
    accentSoft: "#F7EDCF",
    success: "#2F6E3E",
    successSoft: "#E3EFE6",
    warning: "#8A5A00",
    warningSoft: "#F6EBD8",
    danger: "#B3261E",
    dangerSoft: "#F9E4E1",
  },
  /** E. Sauge et menthe: soft sage page, deep forest green, mint fills (the 2026-12-04 reference boards). */
  mint: {
    label: "E · Sauge et menthe",
    bg: "#EEF2EC",
    surface: "#FFFFFF",
    surfaceSunken: "#E3E9E1",
    ink: "#13241B",
    inkSoft: "#2A3B31",
    muted: "#526157",
    line: "#D6DED3",
    lineStrong: "#76847A",
    primary: "#1E4A35",
    primaryHover: "#153727",
    primarySoft: "#DAE8DE",
    onPrimary: "#FFFFFF",
    accent: "#8FD1AC",
    accentSoft: "#DCF1E4",
    success: "#2F6E3E",
    successSoft: "#E3EFE6",
    warning: "#875800",
    warningSoft: "#F6EBD8",
    danger: "#B3261E",
    dangerSoft: "#F9E4E1",
  },
  /** F. Holst: forest green and sage steps on warm cream (the "Holst" swatch board, 2026-12-04). */
  holst: {
    label: "F · Holst",
    bg: "#F7F3EA",
    surface: "#FFFDF8",
    surfaceSunken: "#EFEADF",
    ink: "#1B2A21",
    inkSoft: "#2F4236",
    muted: "#4C6155",
    line: "#E2DED2",
    lineStrong: "#7D8B80",
    primary: "#314C3B",
    primaryHover: "#263C2E",
    primarySoft: "#E4EADF",
    onPrimary: "#FFFDF8",
    accent: "#92AA97",
    accentSoft: "#E3E9DE",
    success: "#2F6E3E",
    successSoft: "#E3EFE6",
    warning: "#875800",
    warningSoft: "#F6EBD8",
    danger: "#B3261E",
    dangerSoft: "#F9E4E1",
  },
} satisfies Record<string, Palette>;

export interface FontPair {
  label: string;
  /** CSS font-family stacks. Latin first, then the Arabic face, then system fallbacks. */
  heading: string;
  body: string;
  mono: string;
  /** Google Fonts css2 query (families and weights), for the clinic's <link>. */
  googleQuery: string;
  /** Family names as registered on native (expo-font), per weight. */
  native: { regular: string; medium: string; semibold: string; arabicRegular: string; arabicSemibold: string; mono: string };
}

const SYS = "system-ui, -apple-system, 'Segoe UI', sans-serif";

export const FONT_PAIRS = {
  /** 1. IBM Plex Sans + IBM Plex Sans Arabic: drawn together, one baseline for mixed lines. */
  plex: {
    label: "1 · IBM Plex Sans + Plex Sans Arabic",
    heading: `'IBM Plex Sans', 'IBM Plex Sans Arabic', ${SYS}`,
    body: `'IBM Plex Sans', 'IBM Plex Sans Arabic', ${SYS}`,
    mono: "'IBM Plex Mono', ui-monospace, monospace",
    googleQuery:
      "family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Sans+Arabic:wght@400;500;600&family=IBM+Plex+Mono:wght@500",
    native: {
      regular: "IBMPlexSans_400Regular",
      medium: "IBMPlexSans_500Medium",
      semibold: "IBMPlexSans_600SemiBold",
      arabicRegular: "IBMPlexSansArabic_400Regular",
      arabicSemibold: "IBMPlexSansArabic_600SemiBold",
      mono: "IBMPlexMono_500Medium",
    },
  },
  /** 2. Readex Pro: one family for Latin and Arabic, large x-height. */
  readex: {
    label: "2 · Readex Pro",
    heading: `'Readex Pro', ${SYS}`,
    body: `'Readex Pro', ${SYS}`,
    mono: "ui-monospace, monospace",
    googleQuery: "family=Readex+Pro:wght@400;500;600",
    native: {
      regular: "ReadexPro_400Regular",
      medium: "ReadexPro_500Medium",
      semibold: "ReadexPro_600SemiBold",
      arabicRegular: "ReadexPro_400Regular",
      arabicSemibold: "ReadexPro_600SemiBold",
      mono: "monospace",
    },
  },
  /** 3. Baloo Bhaijaan 2 (titles) + Rubik (text). */
  rounded: {
    label: "3 · Baloo Bhaijaan 2 + Rubik",
    heading: `'Baloo Bhaijaan 2', 'Rubik', ${SYS}`,
    body: `'Rubik', ${SYS}`,
    mono: "ui-monospace, monospace",
    googleQuery: "family=Baloo+Bhaijaan+2:wght@600&family=Rubik:wght@400;500;600",
    native: {
      regular: "Rubik_400Regular",
      medium: "Rubik_500Medium",
      semibold: "BalooBhaijaan2_600SemiBold",
      arabicRegular: "Rubik_400Regular",
      arabicSemibold: "BalooBhaijaan2_600SemiBold",
      mono: "monospace",
    },
  },
  /** 4. El Messiri (titles) + Tajawal (text). */
  mediterranean: {
    label: "4 · El Messiri + Tajawal",
    heading: `'El Messiri', 'Tajawal', ${SYS}`,
    body: `'Tajawal', ${SYS}`,
    mono: "ui-monospace, monospace",
    googleQuery: "family=El+Messiri:wght@600&family=Tajawal:wght@400;500;700",
    native: {
      regular: "Tajawal_400Regular",
      medium: "Tajawal_500Medium",
      semibold: "ElMessiri_600SemiBold",
      arabicRegular: "Tajawal_400Regular",
      arabicSemibold: "ElMessiri_600SemiBold",
      mono: "monospace",
    },
  },
} satisfies Record<string, FontPair>;

// ---- The two switches -------------------------------------------------------------------
export const ACTIVE_PALETTE: keyof typeof PALETTES = "holst";
export const ACTIVE_FONTS: keyof typeof FONT_PAIRS = "plex";
// -----------------------------------------------------------------------------------------

export const color: Palette = PALETTES[ACTIVE_PALETTE];
export const fonts: FontPair = FONT_PAIRS[ACTIVE_FONTS];

/** 8 px grid. space[n] = n * 4 for half steps, use the named steps in screens. */
export const space = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, xxl: 48, xxxl: 64 } as const;

export const radius = { control: 12, card: 20, sheet: 28, pill: 999 } as const;

/** Minimum control heights. 48 px is the floor for anything a finger presses (PRODUCT.md). */
export const touch = { min: 48, desktopControl: 44 } as const;

/** Type scale in px. Patient sizes are multiplied by the age band's fontScale. */
export const type = {
  clinic: { h1: 28, h2: 22, h3: 18, body: 15, table: 14, small: 13, code: 40 },
  patient: { display: 32, h1: 26, h2: 21, h3: 18, body: 17, input: 18, button: 18, small: 14, code: 30 },
  lineHeight: { latin: 1.5, arabic: 1.7, tight: 1.25 },
  weight: { regular: "400", medium: "500", semibold: "600" },
} as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** CSS custom properties for the web (clinic, and the patient app on web if needed). */
export function cssVariables(p: Palette = color, f: FontPair = fonts): string {
  const vars: string[] = [];
  for (const [k, v] of Object.entries(p)) if (k !== "label") vars.push(`--c-${kebab(k)}:${v}`);
  for (const [k, v] of Object.entries(space)) vars.push(`--s-${k}:${v}px`);
  for (const [k, v] of Object.entries(radius)) vars.push(`--r-${k}:${v}px`);
  for (const [k, v] of Object.entries(type.clinic)) vars.push(`--t-${k}:${v}px`);
  vars.push(`--touch-min:${touch.min}px`, `--touch-desktop:${touch.desktopControl}px`);
  vars.push(`--f-heading:${f.heading}`, `--f-body:${f.body}`, `--f-mono:${f.mono}`);
  vars.push(`--lh-latin:${type.lineHeight.latin}`, `--lh-arabic:${type.lineHeight.arabic}`);
  return `:root{${vars.join(";")}}`;
}

export const googleFontsHref = (f: FontPair = fonts) => `https://fonts.googleapis.com/css2?${f.googleQuery}&display=swap`;

/** WCAG 2.1 contrast ratio between two #rrggbb colours. Used by tests and by anyone adding a palette. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) =>
      c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
    ) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
