---
name: HackNHeal
status: chosen (palette E, font pair 1). Source of truth for every value: core/ui/src/tokens.ts
# Switch palette or fonts by changing ACTIVE_PALETTE / ACTIVE_FONTS in core/ui/src/tokens.ts.
# All four palettes (A-D) and font pairs (1-4) from the design brief live there and pass the
# WCAG tests in core/ui/tests/tokens.test.ts.
colors:  # palette A, Jasmin et olive
  bg: "#FBF8F3"            # warm off-white page
  surface: "#FFFFFF"       # cards, inputs, sidebar
  surface-sunken: "#F3EEE6" # wells, table header, code box, disabled buttons
  ink: "#1E2A2A"           # main text (14:1 on bg)
  ink-soft: "#34403F"
  muted: "#5B6B6A"         # captions (5.3:1 on bg)
  line: "#E7E0D5"          # decorative borders
  line-strong: "#868F8C"   # input, checkbox and switch borders (3.3:1 on white)
  primary: "#1F5F5B"       # deep teal: main action, links (7:1), selected state
  primary-hover: "#174845"
  primary-soft: "#E3EFEC"  # selected rows, focus halo
  on-primary: "#FFFFFF"
  accent: "#C9711E"        # saffron: fills, logo, illustration only. Never small text, never a health value
  accent-soft: "#F6E7D4"
  success: "#2F7D4F"       # interface states only
  warning: "#9A5B00"       # also the simulated-data label
  danger: "#B3261E"        # errors, SAMU 190 button
typography:
  family:
    latin: "IBM Plex Sans 400/500/600"
    arabic: "IBM Plex Sans Arabic 400/600 (used for every RTL line)"
    code: "IBM Plex Mono 500"
  loading: { clinic: "Google Fonts <link> built from tokens", patient: "expo-font + @expo-google-fonts packages" }
  clinic: { h1: 28px, h2: 22px, h3: 18px, body: 15px, table: 14px, small: 13px, code: 40px }
  patient: { display: 32px, h1: 26px, h2: 21px, h3: 18px, body: 17px, input: 18px, button: 18px, small: 14px, code: 30px }  # x AGE_THEMES[band].fontScale
  line-height: { latin: 1.5, arabic: 1.7 }
rounded: { control: 10px, card: 14px, sheet: 20px, pill: 999px }
spacing: { xxs: 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, xxl: 48, xxxl: 64 }  # 8 px grid
touch: { min: 48px, clinic-desktop-control: 44px (48px on touch screens) }
age-bands:  # core/ui/src/theme.ts — presentation only, never medical rules
  child:  { fontScale: 1.15, minTouch: 56 }
  teen:   { fontScale: 1.00, minTouch: 48 }
  adult:  { fontScale: 1.00, minTouch: 48 }
  senior: { fontScale: 1.35, minTouch: 64 }
---

# DESIGN.md

Visual system for the patient app (Expo / React Native, mobile first) and the clinic dashboard
(Next.js, desktop). Product context, users, safety rules and principles live in `PRODUCT.md`;
this file is about how screens look.

## Status: chosen

Since 2026-12-04 the active palette is **E · Sauge et menthe** (soft sage page, deep forest green,
mint fills), with rounder corners (cards 20 px, controls 12 px), after Marwen's reference boards.
The front matter above still lists palette A's values; `core/ui/src/tokens.ts` is the source of truth.

Palette **A · Jasmin et olive** and font pair **1 · IBM Plex Sans + Plex Sans Arabic** were picked
on 2026-12-01 (proposed by Claude while Kmar had not chosen; switchable in one line).

- Why A: deep teal reads as care without the cold or "SaaS" blue PRODUCT.md rejects; saffron adds
  warmth in fills only. B is still a blue; C's terracotta sits too close to danger red; D is the
  fallback if the senior band needs even quieter screens.
- Why Plex: the Latin and Arabic were drawn together, so a drug name inside an Arabic sentence
  shares one baseline, and its tabular digits keep clinic tables aligned.

Every value lives in `core/ui/src/tokens.ts`. The clinic gets them as CSS variables
(`cssVariables()` in `apps/clinic/src/app/layout.tsx`); the patient app and zone screens use the
React Native components in `@hk/ui/native`, which read the same tokens.

## Overview

Calm and warm: a warm off-white page, white cards with a soft 1 px border, no shadows, deep teal
for the one action that matters, saffron only in fills and the mark. Plex type throughout.

- **Clinic** (desktop first): a 248 px white sidebar (mark, "Mes patients", "Nouveau patient",
  simulated label, log out) that becomes a top bar under 1024 px; content up to 1120 px. The login
  page is split: a teal panel with the promise and a faint Tunisian tile pattern (the only place the
  pattern appears), and the form.
- **Patient** (390 px first): a top strip with the simulated label and the red-outlined "Urgence"
  button; home opens with the greeting and the teal "Aujourd'hui" card, then the doctor's modules
  grouped by zone, named in the patient's language. Pre-login screens stack each French line with its
  Arabic line (RTL) under it.

## Colors

Palette A values are in the frontmatter. Contrast (WCAG 2.1, checked by `tokens.test.ts` for all
four palettes): ink 14:1, muted 5.3:1, links (primary) 7:1 on bg, white on primary 7.4:1, warning
5.1:1, danger 6.5:1, input borders (line-strong) 3.3:1 on white and on bg.

The two gaps the scaffold had (links at 4.36:1, input borders at 1.6:1) are fixed.

Rules that hold whatever palette is chosen:

- **One accent per screen.** The accent marks the main action and links. Nothing else is coloured.
- **`error` is for the interface, never for health values.** It says a code was wrong or the network
  failed. A glucose, lab value or meal total is never shown in red, green or any judging colour.
  Only a doctor-set threshold can produce a state, and that state reads "Contactez votre médecin"
  with an icon and a word, not colour alone.
- **The simulated label is always visible** on any screen showing demo data, in `simulated` at 13 px.
- Light only (`userInterfaceStyle: "light"`). Keep role names so a dark mode can be added later.

Known gaps in today's values: accent links on `bg` (patient login, home logout) sit at 4.36:1, just
under 4.5:1 for 16 px text; input borders at 1.6:1 are under the 3:1 WCAG 1.4.11 asks of a control's
boundary. Fix both when the palette is picked.

## Typography

IBM Plex Sans (400, 500, 600) for Latin, IBM Plex Sans Arabic (400, 600) for every right-to-left
line, IBM Plex Mono 500 for activation codes. Sizes are in the frontmatter; patient sizes are
multiplied by the age band's `fontScale`, including hints and errors. Line height 1.5 for Latin and
1.7 for Arabic. Digits stay 0 to 9 in every language (dates use `ar-TN-u-nu-latn`).

Headings are 600 with slight negative tracking in the clinic; table headers are 12 px uppercase,
tracked, in `muted`. Codes use 0.12 em letter-spacing so `K7Q4-2M9X` reads character by character.

## Age bands

`core/ui/src/theme.ts` (`AGE_THEMES`) is the one source for age-adapted presentation. Every patient
screen reads it; no screen hardcodes a senior or child variant.

| Band | Font scale | Min touch | Pictograms | Read aloud | Caregiver | Short questions |
| --- | --- | --- | --- | --- | --- | --- |
| child | 1.15 | 56 px | yes | yes | yes | yes |
| teen | 1.00 | 48 px | no | no | no | yes |
| adult | 1.00 | 48 px | no | no | no | no |
| senior | 1.35 | 64 px | yes | yes | no | yes |

A band changes size, pictograms, voice and who gets reminders. It never changes a medical rule,
threshold or dose. A test keeps every band at 48 px or more. Pictograms for the senior band are not
drawn yet (they need an SVG or image set).

## Direction (RTL)

- `isRtl(locale)` is true for `ar` and `ar-TN`. RTL text sets `writingDirection: "rtl"` and, where the
  block is not centred, `textAlign: "right"`.
- Directional glyphs mirror: the back bar shows "←" in LTR and "→" in RTL.
- Bilingual pre-login screens centre every line, so French and Arabic sit together without mirroring
  the layout.

## Layout and spacing

Spacing runs on a loose 4 px base (8, 10, 12, 14, 16, 20, 24). Move it to a strict 8 px scale with the
token rewrite.

- Clinic: content max 880 px with 16 px gutters; cards 20 px padding, 16 px apart; a `.zones` grid of
  `repeat(auto-fit, minmax(240px, 1fr))` with 16 px gaps.
- Patient auth: centred vertically, max 480 px, 24 px padding, 12 px between items.
- Patient home: scrolls, max 560 px, 20 px padding, 10 px between items, 8 px within a zone section.
- Patient zone screens: a full-width back bar (band `minTouch` tall, 1 px `line-soft` bottom border),
  then the zone's own screen.

## Elevation

Flat. No shadows anywhere; separation is the 1 px border and the white-on-off-white step. Keep it that
way (PRODUCT.md: "little or no shadow").

## Components

Clinic (`apps/clinic/src/components`, styles in `globals.css`, all on CSS variables):

- **AppShell**: sidebar / top bar, active item in `primary-soft` with `primary` text.
- **Buttons** `.btn` (primary), `.btn-secondary` (white, strong border), `.btn-ghost`, `.btn-danger`;
  44 px on desktop, 48 px on touch screens. Disabled is sunken grey with muted text, not faded.
- **Inputs** `.input` with visible labels, hints under, `aria-invalid` red border, 3 px teal focus halo.
- **Choice cards** `.choice` for checkboxes and radios (profiles, age band, language).
- **Switch** (role="switch") for module toggles, grouped by zone with "n sur m".
- **Badge** (icon + word) for account state; **chip** for declared profiles. Never for health values.
- **Table** with whole-row links; becomes stacked cards under 760 px.
- **States**: `EmptyState`, `ErrorState` (with Réessayer), skeleton rows, `FieldError`.
- **Code box**: dashed sunken well, Plex Mono 40 px, "Copier le code".

Patient (`core/ui/src/native`, import from `@hk/ui/native`, for the shell and zones A, B, C):

- `patientUi(locale, ageBand)`: scale, touch size, direction and font family in one object.
- `Txt` (variants display, h1-h3, body, label, small; tones), `Button` (primary, secondary, ghost,
  danger; full width; band touch size), `TextField` (label above, hint, error, Show/Hide, bilingual
  lines), `Card` (surface, primary, accent), `SimLabel`, `Tag`, `Page`.
- App shell pieces in `apps/patient/src/components`: `BrandMark`, `EmergencyButton` and
  `EmergencySheet` (SAMU 190 first and largest; doctor and secretary rows say the number is not
  available yet until the data exists).

Still to build on these: dose card, glucose card, alert banner, AI label ("Suggéré par l'IA" /
"Approuvé par Dr …"), source-link chip, question item, calendar item, bottom navigation.

## Do's and Don'ts

Do:
- Read sizes and touch targets from `AGE_THEMES`; read direction from `isRtl`.
- Use role names (`color.primary`, `var(--c-muted)`) and keep raw hex and font names out of screens.
  Zones build patient screens from `@hk/ui/native`.
- Show status with colour, an icon and a word together.
- Label every demo screen as simulated.

Don't:
- Colour or word any patient value as good or bad.
- Add a second accent, a gradient, glass, shadows, emoji icons or dark-by-default.
- Shrink text below 13 px or use grey lighter than `muted` for anything a person must read.
- Use saffron (`accent`) for text, or any colour to judge a patient value.
