# PRODUCT.md

Durable product context for anyone designing or building a screen in this repository.
Visual tokens (palette, fonts, spacing, components) belong in DESIGN.md, which does not exist yet.

## The product in one line

Two connected apps that make a patient's life between consultations visible to their doctor:
a **patient app** to follow the doctor's plan and log symptoms, medication, meals, activity and glucose,
and a **clinic dashboard** where the doctor sets the plan, goals and alert limits and reads a one-page,
traceable summary before each visit.

Promise (landing): *"Ce que vit le patient entre deux consultations, enfin visible."*

## Golden rule (shapes every screen)

The app **records, reminds, summarises and forwards**. It never diagnoses, triages, prescribes,
calculates or changes a dose, or predicts a flare. Every medical rule, plan and threshold comes from
the doctor. Design consequences:

- No screen says "you have...", "your result is normal / abnormal", "take X units" or "risk of flare".
- Patient values (glucose, lab results, meal totals) are never coloured or worded as good or bad.
  Only the doctor's own thresholds can trigger a state, and that state says "Contact your doctor".
- The insulin screen shows the doctor's written rule beside the patient's logged carbs and glucose.
  The patient types the dose they decided. No computed number ever appears.
- Anything written by AI carries a visible "Suggested by AI" label, and "Approved by Dr [name]" where
  the doctor approved it. AI text stays inside the doctor's instructions.
- Every flag in a summary links to the dated entries behind it (source chips). Traceability is a
  visible feature, not a footnote.
- Emergency sheet order is fixed: SAMU 190 first and largest, then the doctor, then the secretary.
- Demo data is synthetic, invented Tunisian names, and labelled as simulated.

## Users

**Primary: adult patient (about 50) with insulin-treated type 2 diabetes**, followed every few months.
Measures glucose but loses the context, shares family meals that are hard to portion, fears night-time
lows, feels overloaded by instructions given once in written French. Wants to know clearly what to do
today, in their own language, and to feel the doctor sees their real weeks.

**Patient with lupus, rheumatoid arthritis or vasculitis on a corticosteroid taper.** Confuses taper
stages, forgets fatigue, pain and stiffness between visits.

**Older patient (65+), often helped by a relative or caregiver.** Needs large text, few choices per
screen, voice, and medicines described by colour, shape and moment ("the small white round pill,
after breakfast").

**Teen patient (13 to 17).** Friendlier tone, progress and streaks, compact layout.

**Doctor (endocrinologist, internist, rheumatologist, GP and others).** Short consultations, many
patients. Needs a reliable, scannable view of who needs attention today, full control over every rule,
and a one-page, printable pre-consultation summary they can trust because every line is sourced.

**Secretary** (reached from the emergency sheet) and **caregiver** (access chosen by the patient) are
secondary roles.

## Surfaces and modes

| Surface | Platform | Mode | What success looks like |
| --- | --- | --- | --- |
| Landing and doctor welcome (D01, D02, P02) | web + mobile | Persuade | The visitor understands the promise and picks their role. |
| Patient app (P01 to P27) | Expo / React Native, mobile first, 390 px | Operate | Today's task done in about a minute, without doubt. |
| Clinic dashboard (D03 to D32) | Next.js, desktop, 1440 px | Operate | The doctor sees who needs attention and configures rules quickly. |
| Before-consultation summary (D16) | web, printable | Read | The doctor understands the last weeks in one page and can open any source. |

## Languages and direction

- Patient app: French, Arabic (RTL, fully mirrored), Tunisian Darija (Arabic script). Voice input next
  to every free-text field, always followed by "Is this what you said?" with Yes / Edit.
- Clinic dashboard: French.
- Digits stay 0 to 9 in every language.
- Copy is plain language, about a 12-year-old reading level. Medical words on patient screens get a
  one-line explanation.

## Age bands (layout changes, not only size)

Defined in `core/ui/src/theme.ts`. Age changes presentation (size, pictograms, voice, caregiver) and
never changes a medical rule, threshold or dose.

- **Child / Teen:** short questions; teen gets progress and streaks.
- **Adult:** standard layout.
- **Senior (65+):** base text 20 to 22 px, at most 3 items per screen, one dose per screen, read aloud by
  default, touch targets 56 to 64 px, pictograms.

## Brand personality

**Calm, warm, trustworthy.** Like a good family clinic in Tunisia: not a hospital, not a tech startup.
The tone is a patient nurse who speaks your language, never an alarm and never a cheerleader.

Three words: *calme, chaleureux, fiable.*

## Aesthetic direction

- Off-white background, white cards with a soft 1 px border, 12 to 16 px radius, little or no shadow.
- Generous 8 px spacing, one main action per screen, buttons full width on mobile.
- Line icons with a 2 px stroke, always with a text label.
- Status is always colour **and** icon **and** word, never colour alone. At most one accent per screen.
- Small flat illustrations on empty states and onboarding (hands, pills, plates, sun). Light Tunisian
  cues (subtle tile pattern, jasmine) only on landing and onboarding.
- **Palette and fonts are not chosen yet.** Options A to D and font pairs 1 to 4 are in the design
  brief (`/mnt/project-files/design-brief/claude-design-prompt.md`). Record the choice in DESIGN.md.

## Anti-references (do not use)

Purple or violet gradients, neon, glassmorphism or blurred panels, emoji as icons, stock 3D blobs,
Inter or Roboto, default bright SaaS blue, dark mode as default, tiny grey text, red/green judgement
colours on patient values, more than one accent colour per screen, fake-precision charts or "health
score" gauges.

## Design principles

1. **The doctor's words, shown as written.** Instructions, limits and rules appear in the doctor's own
   terms and are attributed to them.
2. **Show the source.** Every summary line, AI value or scanned field links back to where it came from.
   "Could not read" beats a guess.
3. **One thing today.** The patient home answers "what do I do now?" before anything else.
4. **Never judge, always route.** Out-of-limit states point to a person (the doctor, SAMU), never to a
   verdict.
5. **Same meaning in every language and age.** RTL, Darija voice and the senior layout are first-class
   designs, not translations of the French adult screen.
6. **Scan first, detail on demand** (clinic). Alerts grouped by the doctor's own levels, level 3 on top.

## Accessibility floor

- WCAG 2.1 AA: 4.5:1 body text, 3:1 large text and icons.
- Touch targets at least 48 px (56 to 64 px in the senior band).
- Full RTL mirroring, including directional icons and progress bars.
- Every reminder can be read aloud; every text input accepts voice.
- Data protection and consent follow Tunisian Law 2004-63 (consent screens, caregiver toggles,
  audit log visible to the doctor).
