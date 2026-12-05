# Architecture

How the HackNHeal Track 2 platform is built, where each feature goes, and what the AI is allowed to do.
Read this before adding a screen, a table, an alert or an AI call.

> **Golden rule.** The app records, reminds and reports. It never diagnoses, triages, predicts flares or
> changes a dose on its own. Every plan, dose, goal, threshold and alert rule comes from the doctor
> (or from content the med student provided). When information is missing, the alert level goes up, never down.

## 1. The big picture

Two apps for two kinds of users, one API, one database.

| Part | Tech | Who uses it | Folder |
| --- | --- | --- | --- |
| Patient app | Expo (React Native, also runs on the web) | patient, or a caregiver for a child | `apps/patient` |
| Clinic dashboard | Next.js | doctor (and later the secretary) | `apps/clinic` |
| API | Fastify (Node 22) | both apps | `apps/api` |
| Database | Postgres 16 with Drizzle; PGlite in tests | the API only | `core/db`, `features/*/server` |

```mermaid
flowchart LR
  subgraph Phone["Patient app (Expo)"]
    PH[Home tiles<br/>per enabled module]
    PZ[Zone screens A / B / C]
  end
  subgraph Clinic["Clinic dashboard (Next.js)"]
    CL[Patient list<br/>+ alert column]
    CP[Patient page<br/>modules, code, alerts, zone pages]
  end
  subgraph API["API (Fastify)"]
    CORE["/core<br/>login, patients, activation,<br/>modules, alerts"]
    ZA["/zone-a"]
    ZB["/zone-b"]
    ZC["/zone-c"]
    SAFE["core/safety<br/>escalation ladder 0-3"]
  end
  subgraph DB["Postgres"]
    J[("core.journal_entries<br/>append-only")]
    CA[("core.alerts")]
    CT[("core.patients, doctors,<br/>modules, sessions, codes,<br/>consents, caregivers, access log")]
    ZT[("zone_a.*, zone_c.*<br/>zone-owned tables")]
  end
  NV["NVIDIA API<br/>(Nemotron)"]
  OM["Open-Meteo<br/>(UV, heat)"]

  PH --> PZ
  PZ -- "Bearer patient session" --> ZA & ZB & ZC
  PH -- "activation, login, /me" --> CORE
  CL & CP -- "Bearer doctor session" --> CORE
  CP -- "zone pages" --> ZA & ZB & ZC
  ZA & ZB & ZC -- "raiseAlert" --> SAFE --> CA
  ZA & ZB & ZC --> J
  CORE --> CT & CA
  ZA & ZC --> ZT
  ZA -. "structured answers only,<br/>never free text or identity" .-> NV
  ZC -. "meal photo, on the patient's tap,<br/>never name or id" .-> NV
  ZC -. "governorate + day" .-> OM
```

## 2. Repository layout

One TypeScript monorepo (pnpm workspaces + Turborepo), split by **zone** rather than by layer
(decision [0001](decisions/0001-monorepo-vertical-slices.md)).

| Folder | Owner | What lives there |
| --- | --- | --- |
| `apps/patient`, `apps/clinic`, `apps/api` | Kmar | thin shells: login, home, patient list and page, and the list of zones (`src/zones.ts`) |
| `core/contracts` | Kmar + one zone owner for changes | the shapes every zone shares (zod schemas) |
| `core/auth` | Kmar | doctor login and signup, patient creation, activation codes, patient accounts, module switches, sessions, zone services, the alert store, consent, caregiver access, the access log, appointments |
| `core/db` | Kmar | `core` schema and its migrations |
| `core/journal` | Kmar | the one read/write path for patient entries |
| `core/safety` | Kmar + med student | escalation ladder, banned phrases (`rules/`) |
| `core/summary` | Kmar | gathers every zone's summary lines |
| `core/ui`, `core/i18n`, `core/voice` | Kmar | design tokens and native components, shared strings, voice adapters |
| `features/zone-a` | Marwen | clinical follow-up and symptom load (PDF p.4) |
| `features/zone-b` | Kmar | care and treatment management (PDF p.5) |
| `features/zone-c` | Amine | lifestyle and nutrition (PDF p.6) |
| `data/` | data collector | synthetic patients, clinical content, test cases, seed script |
| `data/clinical`, `data/test-cases`, `core/safety/rules`, `docs/clinical` | med student | anything clinical |

Each zone is a **vertical slice**: its patient screens (`patient/`), clinic pages (`clinic/`), API routes
and tables (`server/`), pure rules (`domain/`), strings (`i18n/`), contracts (`contracts.ts`) and tests.

### Where does a new feature go?

| You are adding... | Put it in |
| --- | --- |
| a screen or rule that belongs to one zone's PDF page | that zone's folder |
| something every zone needs (login, alerts, consent, summary, voice) | `core/` |
| a shape two zones must agree on | `core/contracts` (needs Kmar + one zone owner) |
| a new module card the doctor can switch on | an id in `ModuleId` (`core/contracts/src/patient.ts`), labels in `core/i18n/src/modules.ts`, a route in the zone manifest |
| clinical text, drug lists, thresholds, test cases | `data/clinical` or `data/test-cases` (med student) |
| a table | the zone's own schema (`zone_a`, `zone_b`, `zone_c`), or `core` for shared data |

## 3. How zones plug in

A zone never imports another zone (ESLint `boundaries` rule, `pnpm boundaries`). Zones meet only
through `core/contracts`, the journal and the zone services.

**Zone manifest** (`ZoneManifest`). Each zone exports:
- `manifest.ts` for the apps: `patientRoutes` and `clinicRoutes`, each tied to a `ModuleId`;
- `server/index.ts` for the API: `apiRouter` (mounted at `/<zone-id>`) and `getSummaryItems`.

The apps show a route only if the doctor switched its module on for this patient (`routesFor`).
A module without a screen yet shows "Bientôt" on the patient's home. `enabled: false` hides a whole zone.
Integration is the three-line list in `apps/*/src/zones.ts`.

**Zone services** (`ZoneServices` in `core/auth/src/zone.ts`). Every zone router receives:

| Service | What it does |
| --- | --- |
| `db` | the database (a zone writes only to its own schema) |
| `journal` | append and read patient entries |
| `requirePatient`, `requireDoctor` | login checks (Bearer session) |
| `currentPatient(req)` | the calling patient with their enabled modules |
| `patientForCurrentDoctor(req, id)` | the patient only if this doctor follows them, else null |
| `raiseAlert(candidate, rule, opts)` | stores an alert the doctor sees; core/safety decides the level |

## 4. Shared contracts (`core/contracts`)

| Contract | Role |
| --- | --- |
| `Patient`, `ModuleId`, `PatientWithModules` | the patient as the doctor configured them; the disease profile and age band are declared, never inferred |
| `JournalEntry` | every patient or doctor input, with `submittedAt`, `recordedAt`, optional `occurredAt`, `source` and `inputMode` |
| `SummaryItem` | one line of the pre-consultation summary; must cite `sourceEntryIds` (at least one) |
| `AlertCandidate`, `ThresholdRule`, `AlertDecision` | a zone's observation, the doctor's rule, and core/safety's decision |
| `CoreAlert`, `PatientAlertSummary` | a stored alert and the per-patient count for the clinic list |
| `ZoneManifest` | what a zone plugs into each app |

Adding a field or an id is additive. Renaming or removing one is a breaking change and bumps
`CONTRACTS_VERSION` after agreement.

## 5. The journal (append-only)

`core.journal_entries` holds every input: doses taken, symptom forms, glucose readings, meals, the
doctor's plans. A database trigger refuses `UPDATE` and `DELETE`, so history cannot be rewritten:
a correction is a new entry, and the latest one counts (for example a dose answered "not taken" then "taken").

- Every entry is typed with a zone prefix (`a.*`, `b.*`, `c.*`) and validated by the zone's zod schema.
- `source` says who wrote it (`patient`, `caregiver`, `doctor`). Zone B only trusts a plan written by a doctor.
- Zones read each other's data only through the journal (zone C reads glucose entries, never zone A's tables).
- Summary lines and alerts point back to the entries behind them, so the doctor can check every claim.

## 6. Safety ladder and alerts

The escalation ladder comes from the PDF ("+" section) and lives in `core/safety`:

| Level | Meaning | Patient sees | Doctor |
| --- | --- | --- | --- |
| 0 | recorded | nothing extra | in the history |
| 1 | note | "added to your summary" | line in the summary, alert in the list |
| 2 | care team today | "contact your doctor today" | alert |
| 3 | emergency | "call 190 (SAMU)" | alert; `notifyCaregiver` is set, but no caregiver notification is sent yet |

Rules:
1. **A zone never picks a level.** It sends an `AlertCandidate` (metric + value) and the doctor's
   `ThresholdRule`; `evaluate()` decides. Rules are set by the doctor, or are reviewed defaults from the
   med student (`setBy`).
2. **Missing data escalates.** A null value takes the rule's `levelIfMissing`, which is never 0.
3. **Levels never go down.** `escalate()` keeps the higher level. In the alert store, raising the same
   event again (same dedupe key) can only raise its level, and a higher level opens a seen alert again.
4. **Fixed wording.** The message is a reviewed key (`safety.contact-doctor-today`...), never generated text,
   and never "all is fine". Banned phrases (`core/safety/rules/banned-phrases.yaml`) are checked in CI
   on every UI string (`pnpm check:wording`) and on every AI output.

**Alert store.** `core.alerts` (patient, zone, rule, level 1-3, message key, short factual excerpt,
source entry ids, seen at/by). Any zone writes through `raiseAlert`; the clinic reads `GET /core/alerts`
(open alerts per patient, shown as a column on the patient list, highest level first) and
`GET /core/patients/:id/alerts`, and marks one seen with `PUT /core/patients/:id/alerts/:alertId/seen`.
Zone A still keeps its own `zone_a.alerts` table and screens; moving them to the store is agreed with Marwen first.
Crisis wording (self-harm, in fr, ar and Darija) is detected by a fixed phrase list on the phone, which shows 190 at
once, and again on the server, which raises a level-3 alert.

The emergency button on the patient home always shows SAMU 190 first and largest, then the doctor,
then the secretary.

## 7. Where AI is used, and its guard rails

AI is used in **zone A** (Nemotron) and, for one feature, in **zone C** (meal photos, a Nemotron vision
model), both through NVIDIA's API. Zone B uses fixed rules only (its prescription photo is read by OCR on our
server, without AI). There are **two switches**: `ZONE_A_AI=off` turns off every zone A call (the app then runs
on static questions and factual summaries), `ZONE_C_AI=off` hides the meal photo button. Without
`NVIDIA_API_KEY`, both are off. Details: [features/zone-a/SECURITY.md](../features/zone-a/SECURITY.md).

| Use | What the AI may do | Guard rails |
| --- | --- | --- |
| Follow-up questions in the symptom form | ask for a detail about what the patient already reported | must cite a passage from the med student's disease content; no cause, no disease name, no advice; banned-phrase check; refused questions fall back to static ones; questions are HMAC-signed so a forged question is refused; 60 calls per patient per hour |
| Doctor-side summaries (per submission and since the last appointment) | restate the patient's own answers | every point cites its submissions; every number must exist in them; judging words, doses, treatment changes and certainties are refused; shown to the doctor only; without AI the doctor gets the factual summary |
| Doctor-side progress highlights | write highlights from figures the code computed (this period vs the previous one) | each point cites the rows it uses and is checked against them; directions are neutral (up / down / stable); shown to the doctor only |
| Doctor-side "aide à l'analyse" (RA guide, weekly rules) | propose situations "to check" from the facts and detections the code computed | uses only the code's numbers; never a treatment change, a dose, a prescription or a certainty; shown to the doctor only |
| Lab report reading | read a value the code could not read, from the retrieved line only | the document is read on our server (PDF text or OCR) and never sent or stored; only lines naming one of the 9 tests in `labDictionary.ts` go out (CRP, VS, white cells, haemoglobin, platelets, ASAT, ALAT, creatinine, 24 h proteinuria; no HbA1c or glucose yet); the value must appear in its line; the patient checks every value before saving; never says a result is normal or worrying |
| Translation of AI questions | translate between fr, ar and Darija | same wording checks after translation |
| Meal photo (zone C) | name the foods it sees, in French, using the Tunisian food list's names | only when the patient taps the button, never with a name or id; no amounts, calories, judgement or advice; at most 8 items; the patient reads, corrects and sends; nothing is computed from it; 20 photos per patient per hour; 20 s timeout, then the patient types |

**What the AI never does:** pick an alert level, read a crisis note (a fixed phrase list does that and
shows 190 at once), see the patient's name, ids, contact or free text, compute or suggest a dose, or
talk to the patient about a diagnosis.

Fixed-rule features that look "smart" but are not AI: the taper calendar and dose of the day, the insulin
rule display and prescription-photo OCR (zone B), DAS28 and flare criteria and crisis wording (zone A),
calorie needs and UV/heat reminders (zone C).

## 8. Zone B in one paragraph

The doctor writes the plan (`b.prescription-set` entry): each drug with the dose in the doctor's own words,
a daily or weekly schedule, dates, and optionally a **taper** (steps of dose and number of days, the
first starting on the drug's start date). `domain/schedule.ts` turns the plan into intakes with fixed
rules: the patient sees each day's dose exactly as written, answers "taken" or "not taken" (`b.dose`),
and sees reminders and their own adherence. Before a taper starts or after its last step, the app shows no
dose and tells the patient to ask their doctor. Unanswered intakes count as "unrecorded", never as taken,
and raise the adherence line in the summary.

## 9. Data and privacy

- **Synthetic data only.** Every seeded or demo patient has `simulated: true` and the apps show a
  "données simulées" label. No real patient data is used anywhere.
- **Law 2004-63 (personal data, Tunisia) and medical secrecy.** A patient only reaches their own data and a
  doctor only their own patients (checked on every route and tested). Every doctor route that opens a patient's
  record writes a row in `core.access_log`; the patient sees it by day ("Qui a consulté mes données").
- **Consent (task K6).** Right after activation, and after login while not accepted, the patient sees the consent
  text (`ConsentScreen`) and cannot reach home without accepting it. One row per accepted version (`CONSENT_VERSION`).
- **Caregiver access (task K6).** The patient gives a relative a code and picks what they see (treatment, symptoms,
  lifestyle, alerts), and can change or stop it at any time (`CaregiverScreen`, `POST /core/caregiver/view`).
- **What leaves our server:** zone A's structured answers to NVIDIA (no identity, no free text), a meal photo to
  NVIDIA when the patient taps the button (no identity), and a governorate and day to Open-Meteo for the UV/heat
  forecast. Meal photos are kept in `zone_c.meal_photos`, outside the journal, so they can be deleted.
- **Accounts:** the doctor creates the patient and gets a one-time activation code; the patient sets their own
  email and password. Passwords are hashed; only a hash of each session token is stored. Five wrong logins
  block an email for 15 minutes.
- **Doctor signup:** the form (identity, Ordre registration, practice, scans) and the stored application are real.
  The SMS and the check against the Ordre registry are **simulated** for the demo (a button validates the
  application). Scans are not stored, only their name, type and size.
- **Not built yet:** data export and erasure on request, caregiver notifications, phone notifications for zone C
  alerts, the real Ordre registry check, the INPDP declaration and health-data hosting.

## 10. Running and testing

```bash
pnpm install
pnpm db:up          # Postgres in Docker (or run tests only: they use PGlite, no Docker)
pnpm test           # every package
pnpm boundaries     # zones don't import each other
pnpm check:wording  # banned phrases in UI strings
pnpm validate:data  # headers of data/clinical and data/test-cases
```

Core migrations live in `core/db/migrations` (Drizzle; `pnpm --filter @hk/db generate` after changing
`core/db/src/schema.ts`). Zone A applies its own SQL migrations (`features/zone-a/server/migrations`) at start-up in schema `zone_a`, and zone C in schema `zone_c` (meal photos). Zone B keeps everything in the journal today.

## 11. Decisions

Each team decision is recorded in `docs/decisions/NNNN-title.md` (context, decision, consequences):
[0001](decisions/0001-monorepo-vertical-slices.md) monorepo with vertical slices,
[0002](decisions/0002-clinical-content-without-review-status.md) clinical content without a review status.
