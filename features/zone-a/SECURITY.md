# Zone A: safety, security and privacy

What protects patients and their data in zone A, what is still open, and who owns each open point.
All data in this project is fictitious (`simulated: true`); nothing here has been audited for real use.

## Medical safety

| Risk | Protection | Where |
| --- | --- | --- |
| The app diagnoses or reassures | Banned phrases (`core/safety/rules`) checked on every AI output and every UI string (CI); no "normal / tout va bien" wording | `server/wording.ts`, `pnpm check:wording` |
| An AI question suggests a cause or a disease | Questions must cite a disease passage, ask for a detail only, and pass the wording checks; refused questions fall back to static ones | `server/engine.ts` |
| AI summaries or analysis invent or judge | Every point cites the submissions or computed facts it uses; numbers must exist in them; judging words, doses, treatment changes, prescriptions and certainties are refused; rule findings are always shown | `server/aiSummary.ts`, `server/progress.ts`, `server/analysis.ts` |
| A crisis note goes unnoticed | Deterministic phrase list (fr, ar, Darija): the patient sees 190 at once, a level 3 alert reaches the doctor live; notes are never left to the AI | `safety/crisis.ts` |
| Alert levels decided by AI | Levels come only from `core/safety` with the doctor's thresholds or the med student's reviewed defaults | `thresholds.ts`, `server/raRules.ts` |
| Clinical content unchecked | Every file in `data/clinical` comes from the med student and names its `source`; the loader refuses any invalid file (decision 0002: no review status, content delivered and encoded as it comes) | `server/content.ts` |

## Privacy (law 2004-63, medical secrecy)

**What leaves our server.** Only calls to NVIDIA's API (Nemotron), and only:
- disease profile(s), age band, sex, language
- the fixed and AI questions and the patient's *structured* answers (scales, yes/no, choices, durations, numbers)
- the clinical passages and the med student's example questions and guide
- for the doctor's analysis: figures computed from those answers

**Lab reports attached by the patient** (PDF or photo): read on our server (PDF text or OCR with
tesseract.js, French data bundled), kept in memory only, never stored and never sent. Only the lines that
name one of our 8 tests may go to Nemotron, when the code could not read them; its values must appear in
those lines. The patient checks every value before saving (`server/labScan.ts`, `tests/labScan.test.ts`).

**Never sent:** name, ids that identify a person, email, contact, and **no free text written by the patient**
(notes, "question pour mon médecin", text answers). The AI only learns that something was written
(`server/privacy.ts`, tested in `tests/privacy.test.ts`). Free text is added to the doctor's summaries by
our code, verbatim.

**Switch:** `ZONE_A_AI=off` stops every external AI call (questions, translation, summaries, analysis);
the app then runs on static questions and factual summaries. Use it if a patient or a hospital refuses
processing by a provider outside Tunisia.

**Who sees what.**
- A patient only reaches their own data; a doctor only their own patients (every route, tested).
- Every time a doctor reads a patient's zone A data, it is logged (`zone_a.access_log`), and the patient
  sees it in their history: "Qui a consulté mes données".
- AI decision support (`Aide à l'analyse`) is shown to the doctor only, never to the patient.

**On the phone.** The unfinished questionnaire (24 h), answers waiting to be sent, and a copy of the
patient's history are kept on the device (AsyncStorage; localStorage on the web) so the app works
offline. They are keyed per patient. See open point 2.

## Integrity and abuse

- **Forged AI questions:** questions issued by the server carry an HMAC signature; a submission with an
  AI question that was not issued, or was edited, is refused. Set `ZONE_A_SECRET` in production (without
  it, a key derived from `DATABASE_URL` is used and the API warns).
- **Forged fixed or doctor questions:** compared with the server's templates and the doctor's questions.
- **Cost and abuse:** at most 60 AI question calls per patient per hour, then static questions only.
- **Request size:** at most 60 answers per questionnaire; every input validated with zod.
- **Replays:** a questionnaire is stored once per session id.
- **Logs** carry ids and reasons only, never answers or notes.
- **Live updates** carry ids only; screens refetch through the same access checks.

## Open points

| # | Point | Owner |
| --- | --- | --- |
| 1 | Consent screens: tell the patient that their structured answers are processed by an external AI (NVIDIA) and let them refuse (the switch is global today). The consent screen exists, but only the patient app checks it (`apps/patient/src/App.tsx`): the API accepts entries and calls NVIDIA before consent. Done on branch `a/safety-measures`: every zone route answers 403 `consent-required` until the current version is accepted, so nothing is stored or sent to NVIDIA before. Still open: a per-patient refusal of the AI only | core (Kmar) + med student |
| 2 | Clear zone A's phone caches on logout (`hk.zone-a.*` keys); zone A cannot see the logout. Done on branch `a/safety-measures`: logout removes drafts and history copies; answers not sent yet stay, so nothing the patient reported is lost | core (Kmar) |
| 3 | Done: `CLINIC_ORIGIN` now takes several origins, comma-separated (clinic and patient web app) | — |
| 4 | Right to access and erasure: export and delete a patient's zone A data | zone A + core |
| 5 | NVIDIA's retention and location of API data: check the terms before any real use | team |
| 6 | HTTPS, secret storage and backups in deployment | team |
| 7 | Review by the med student of the crisis phrase list, the RA guide encoding and every draft content, in particular: the lab limits (adult values added by the team), the red-flag levels shown to the patient, DAS28 from joints counted by the patient, the DAS28-VS formula (not in the guide), the simplified HAQ (one item per domain) and the weekly v2 wording | med student |

## Review of 4 December 2026

A review of the whole repository on `main` (commit `8fea9c0`): `core/auth`, the API, the three zones' routes,
zone A's AI calls, uploads, both apps, the safety tooling, and `pnpm audit --prod`.

**What holds.** Every doctor route in zones A, B and C checks that the patient is theirs, and sub-items
(alerts, photos, questions, appointments) are matched to that patient. Passwords use scrypt with a
constant-time comparison; session tokens are random and stored only as a SHA-256 hash. Every query goes through
Drizzle with parameters. The patient's free text never reaches NVIDIA (`server/engine.ts`, `server/aiSummary.ts`,
`server/analysis.ts` drops `note.*` facts). `.env` is git-ignored and was never committed. Tests, typecheck,
boundaries, `validate:data` and `check:wording` all pass.

**Findings**, most serious first. Numbers follow the open points above.

| # | Finding | Where | Suggested fix | Owner | Status (branch `a/safety-measures`) |
| --- | --- | --- | --- | --- | --- |
| 8 | `next@15.1.3` has a critical remote-code-execution advisory (React flight protocol) and several denial-of-service ones. The audit lists 79 advisories (5 critical, 41 high), mostly in build tools. Drizzle's SQL-injection advisory concerns identifiers, which the code only writes as fixed names | `apps/clinic/package.json` | Update `next` to 15.5.16 or later, then run `pnpm audit --prod` again | core (Kmar) | Done: `next@15.5.29` |
| 9 | Anyone can get a doctor account: the SMS code comes back in the response and `simulate-verification` needs no login. A new doctor only sees their own patients, so no one else's data is exposed | `core/auth/src/signup.ts` | A demo flag, off by default; in production, verification by an admin | core (Kmar) | Done: `DEMO_SIGNUP=on` needed, off by default; SMS code ends after 5 wrong tries. Admin verification still to build |
| 10 | Doctor login has no rate limit. An unknown email skips the password hash (a faster answer), and `pending-verification` tells that an application is pending | `core/auth/src/routes.ts` (`/doctor/login`) | The same limit as patient login plus a per-IP limit; hash a dummy password for unknown emails; one error message | core (Kmar) | Done |
| 11 | Activation codes are stored in plain text, unlike session tokens and caregiver codes: anyone who reads the database can take over a patient with an unused code, for up to 7 days. `/activate` has no rate limit | `core/auth/src/activation.ts` | Store `sha256(code)` as for caregiver codes; a per-IP limit on `/activate` | core (Kmar) | Done; unused codes issued before the change stop working |
| 12 | The clinic's logout only forgets the token in the browser: it stays valid for up to a day | `apps/clinic/src/lib/api.ts` | A `POST /core/doctor/logout` that deletes the session | core (Kmar) | Done |
| 13 | Zone C meal photos are journal entries, and the journal is append-only: a photo can never be deleted (see point 4) | `features/zone-c/server/routes.ts` (`/meal-photos`) | A `zone_c` photo table that can be purged, like zone A's `photos` | zone C (Amine) | Done for new photos (`zone_c.meal_photos`, unused ones purged after 2 days); older journal photos and erasure on request stay with point 4 |
| 14 | No limit on the prescription OCR (tesseract), which is heavy on the CPU | `features/zone-b/server/photo.ts` (`/prescription-photo/read`) | An hourly limit per patient, like zone A's lab scan | zone B (Kmar) | Done |
| 15 | Minor: the login-failure and SMS-code maps never shrink; tokens kept in `localStorage` on the web; no CSP or security headers on the API or the clinic; live streams stay open after logout (they carry ids only) | `core/auth/src/routes.ts`, `core/auth/src/signup.ts`, `apps/clinic/next.config.ts`, `server/live.ts` | Prune the maps; `@fastify/helmet` and a CSP in `next.config.ts`; close streams when the session ends | core (Kmar) + zone A | Done: pruned maps, API and clinic headers, streams close after logout. Open: tokens in `localStorage`, a script CSP (needs Next.js nonces) |
| 16 | The wording check reads only `features/*/i18n/strings.json`: not `core/i18n/src/*.ts` (every core patient string) nor text written in `.tsx` screens. On Windows it reads no file, because its path test expects `/` (CI on Linux is not affected) | `tooling/check-safety-wording.ts` | Scan `core/i18n` and the screens' strings; match paths with either separator | core (Kmar) | Done for `core/i18n` and Windows. Open: text written in `.tsx` screens |
| 17 | The `ar` and `ar-TN` banned-phrase lists are empty, so AI translations into Arabic and Darija are never checked | `core/safety/rules/banned-phrases.yaml` | Fill both lists | med student | Open |
| 18 | The French ban "vous avez" would flag two harmless strings once `core/i18n` is checked: `patient.ts:108` ("Ce que vous avez envoyé, jour par jour.") and `patient.ts:173` ("Vous avez déjà 3 demandes en cours.") | `core/safety/rules/banned-phrases.yaml` | A narrower phrase, or a list of allowed exceptions | med student | Interim: both strings reworded to avoid the phrase; the med student confirms or narrows the ban |
| 19 | The progress report's cache key has no profile, age band or sex: two patients with the same figures share one AI narrative, written for whichever came first. No personal data leaks, but the wording may not fit the second | `server/routes.ts` (`progressCache`) | Add `forSummary(p)` to the key | zone A | Done (progress and analysis caches) |
| 20 | `README.md` says to start the API with `npx tsx --env-file`; `pnpm --filter @hk/app-api dev` already reads `.env`. `docs/USER_GUIDE.md` §3 says the API does not read `.env` | `README.md`, `docs/USER_GUIDE.md` | Update both | zone A + core (Kmar) | Done |

No reassuring wording ("normal", "rassuré", "rien de grave", "pas d'inquiétude") was found in any text shown to
the patient.
