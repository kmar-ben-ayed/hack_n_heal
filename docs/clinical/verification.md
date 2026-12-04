# Verification table (task K4)

For each function the app offers, this table says how far it really goes, so the demo, the video and the
written report never claim more than what is built. Safety features link here.

**Status words**

- **Met**: built end to end (patient app or clinic, API, database) and covered by automated tests.
- **Partial**: built, but a part is missing or waits for the med team (for example a threshold not set yet).
- **Simulated**: shown in the demo with fictitious data or a stand-in for a real service.
- **Not built**: the module id exists so the doctor's switches stay stable, but there is no screen yet.

**Rules that apply to every row**

- The app never diagnoses, prescribes, adjusts a dose, triages or predicts a flare. Every threshold and
  every rule comes from the doctor or from a reviewed file under `data/clinical`.
- A missing answer never lowers a level: core/safety raises it (`core/safety/tests/escalation.test.ts`).
- All patients in the demo are fictitious and marked `simulated: true` (`data/synthetic`).

Last updated 4 December 2026, from the code on branch `zone-B`. The med student reviews this file.

## Shared core

| Function | Status | What the tests check | Incomplete case covered | Test file |
|---|---|---|---|---|
| Activation code and login | Met | Code redeems once for the right patient, expires, a new code ends the old one | Expired, unknown or mistyped code | `core/auth/tests/activation.test.ts` |
| Disease profiles turn modules on by default | Met | Profiles combine without duplicates; injections on by default for type 1 only | Patient with several profiles | `core/auth/tests/profiles.test.ts` |
| Append-only journal | Met | Entries come back unchanged; duplicate ids refused; entries that break the contract refused | Same entry sent twice (offline retry) | `core/journal/tests/journal-store.suite.ts` (run by `memory.test.ts` and `postgres.test.ts`) |
| Safety ladder 0-3 | Met | Bands from a rule; missing value raises the level; levels never go down | Missing value | `core/safety/tests/escalation.test.ts` |
| Alert store for the doctor (K1) | Met | Level 0 not stored; same event only goes up; a higher level reopens a seen alert; only the patient's own doctor reads it | Missing value raises an alert | `core/auth/tests/alerts.test.ts` |
| Before-consultation page (K2) | Met | Lines from several zones, each linked to this patient's dated entries; a line with no source is dropped | Period with no data gives an empty page, not an error | `apps/api/tests/summary.test.ts`, `core/auth/tests/summary.test.ts` |
| Emergency sheet: SAMU 190, then doctor, then secretary (K7) | Met | The doctor saves the numbers; only their own patient reads them | Number not filled in: the sheet says so, SAMU stays first | `core/auth/tests/alerts.test.ts` |
| Demo patient (K3) | Simulated | Seed fills zones A, B and C, the taper and one alert; a second run adds nothing | Unanswered intakes in the scenario | `apps/api/tests/seed.test.ts` |
| Read-aloud (ar, fr, Darija) (K8) | Partial | Listen button reads the screen in the patient's language; reads once on opening for seniors and children; Darija uses the Arabic voice | No speech engine: the button hides | `core/voice/tests/voice.test.ts` (home and every zone B screen; zones A and C screens not yet) |
| Phone reminders and lock-screen cards | Met | Each zone gives its items in the patient's language; only valid items inside the next 3 days are kept, once each; the doctor's numbers are added under a card that asks; the phone replaces everything it scheduled at each refresh | A zone that fails gives an empty list, not an error; notifications refused on the phone: the screens say so | `core/auth/tests/phone.test.ts` (scheduling on the phone itself is checked by hand on a device) |
| Doctor signup with document check | Simulated | Identity, Ordre number, practice, consent and sworn statement checked; the 3 required scans must be declared; the doctor cannot log in until the application is verified; one application per e-mail | Wrong or expired SMS code; missing scan; e-mail already used | `core/auth/tests/signup.test.ts` (the SMS code is shown on screen and a button stands in for the person who checks the Ordre registry; scans never leave the computer, only their name and size) |
| Appointment requests | Simulated | The patient asks only for a free slot of their own doctor; at most 3 open requests; the doctor confirms or declines once, and the read is logged; a confirmed appointment rings on the phone 2 hours before | Slot already taken; time that is not a slot; cancelled request frees the slot | `core/auth/tests/appointments.test.ts` (a fixed demo week, not the doctor's real agenda; no SMS) |
| Paper patient form scan | Simulated | Not tested: the clinic screen always shows the same fictitious form and reading; each value points to its spot on the form; unreadable fields say so and stay empty; the disease profile is never filled from the form | Two fields shown as "Lecture impossible" | (checked by hand in the clinic app) |
| Dictation | Not built | Only the adapter interface exists (`core/voice`) | | |
| Consent (law 2004-63) (K6) | Met | Home is reached only after the current consent text is accepted; one row per version | Consent check fails: the consent screen shows | `core/auth/tests/privacy.test.ts` |
| Caregiver access (K6) | Met | The patient gives a relative a code and picks treatment, symptoms, lifestyle and alerts; switching off hides that part at once; removing ends the code | Wrong or removed code refused, guesses slowed | `core/auth/tests/privacy.test.ts` |
| Access log of doctor reads (K6) | Met | Every doctor read of the record adds a row; the patient sees them by doctor and day | Another doctor's refused read adds nothing | `core/auth/tests/privacy.test.ts` |

## Zone A: clinical follow-up and symptoms

| Module | Status | What the tests check | Incomplete case covered | Test file |
|---|---|---|---|---|
| `a.daily-checkin` | Met | Only the questionnaires the doctor switched on; scale values checked against the doctor's thresholds only; AI questions stay within the template limit and are refused when not grounded | Unfinished questionnaire resumed within 24 h; slow or failing AI falls back to static questions | `features/zone-a/tests/api.test.ts`, `flow.test.ts`, `engine.test.ts` |
| `a.symptom-form` | Met | Patient fills it in, patient and doctor see it; crisis wording raises a level 3 alert | Response resent offline is stored once | `features/zone-a/tests/api.test.ts`, `crisis.test.ts` |
| `a.side-effect-questions` | Met | The doctor adds reviewed questions by id; asked only while the module is on | Module off: no question | `features/zone-a/tests/api.test.ts` |
| `a.glucose-postprandial` | Met | g/L or mg/dL; compared with the doctor's thresholds only; described without judging | Implausible value or after-meal reading without its delay refused | `features/zone-a/tests/glucose.test.ts`, `api.test.ts` |
| `a.lab-scan` | Partial | 8 tests read from the PDF text or OCR on our server; no identity lines kept; an AI value must appear in its line; the patient checks every value before saving | PDF with no text asks for a photo; invented values dropped; a stray OCR digit before a value, or a bare number followed by another, is not read (the patient types it); "des 24 h" is never the value | `features/zone-a/tests/labScan.test.ts` (real OCR on two fictitious reports, an office scan and a phone photo: every value read is right, unread ones are listed; still to test on real reports from Tunisian labs, with personal data removed) |
| `a.doctor-question` | Met | Patient asks, doctor sees it live and answers; crisis wording raises a level 3 alert | | `features/zone-a/tests/api.test.ts` |
| `a.nocturnal-hypo` | Not built | | | |
| RA follow-up (weekly, HAQ, flare form) | Met | Scores and red flags from the med student's monitoring guide; offered to RA patients only | DAS28 needs a marker from the last 30 days; HAQ needs 6 of 8 domains | `features/zone-a/tests/raAnalysis.test.ts` |
| AI summary and doctor-only analysis | Partial | Each AI point must cite real submissions and not contradict an answer; the patient's notes are kept word for word; shown to the doctor only | Without AI, a factual summary citing the submissions | `features/zone-a/tests/aiSummary.test.ts`, `raAnalysis.test.ts` |

## Zone B: treatment

| Module | Status | What the tests check | Incomplete case covered | Test file |
|---|---|---|---|---|
| `b.prescription` (B5 how to take: doctor's note read aloud) | Met | The doctor writes the plan and the patient sees it; an invalid plan is refused | Needs the module, the patient's own doctor and the right role | `features/zone-b/tests/api.test.ts` |
| `b.dose-of-day` | Met | Today's intakes from the plan; the patient answers taken or not taken | An intake not in the plan or on a future day is refused; no answer stays "unrecorded" | `features/zone-b/tests/api.test.ts`, `schedule.test.ts` |
| `b.taper-calendar` (B1) | Met | Dose of each day comes from the doctor's steps; after the last step the app shows no dose and says "ask your doctor" | Day before the start, day after the end | `features/zone-b/tests/taper.test.ts` (cases in `data/test-cases`) |
| `b.reminders` | Met | In-app list of the next seven days; on the phone, a notification rings at the doctor's time for each intake not answered yet, with the doctor's drug name and that day's dose (the taper step's dose) | An intake already answered does not ring; module off: no reminder | `features/zone-b/tests/api.test.ts`, `modules.test.ts` |
| `b.adherence` | Met | The doctor sees the patient's answers per intake | Unrecorded intakes shown apart | `features/zone-b/tests/api.test.ts`, `schedule.test.ts` |
| Missed-dose rule (B2) | Met | The doctor's rule (count in a window, level); unrecorded intakes count as missed; one alert per drug and day; never goes down | No rule set: no alert | `features/zone-b/tests/missed.test.ts` |
| `b.dont-stop` | Met | Shows the doctor's explanation as written, nothing invented | Drug with no explanation: nothing shown | `features/zone-b/tests/missed.test.ts` |
| `b.side-effects` (B4) | Partial | The doctor lists effects per drug in their own words; the patient reports only those; 3 reports of one effect in 7 days give one summary line linked to them | An effect the doctor did not list is refused | `features/zone-b/tests/modules.test.ts` (reviewed list from the med student still to add; agree with zone A's side-effect questions) |
| `b.injection-sites` (B9) | Partial | Area and date kept; after 3 injections in a row on one area the screen asks for another; reminder to feel for lumps. The body is the patient's own 3D body (Anny model, NAVER, Apache-2.0 code and CC0 MakeHuman data), blended from the height and weight they enter and the sex on their record (the form asks only when the doctor left it empty), drawn for everyone as a frosted-glass body with its arteries, veins and heart showing through and its anatomy (kneecaps, thigh and calf muscles, collarbones) shaded, the last injection area glowing with a summary card joined to it; the patient turns it (drag, or front / side / back), zooms, and taps the area or picks it from the area cards, which show how often each area was used in the last 3 injections; a 2D drawing is shown if the phone cannot draw 3D or the patient prefers it. Those values shape the drawing only, no weight figure, index or advice is shown, and the doctor's view leaves them out | Unknown area refused; height, weight or skin tone out of range refused; extreme values give a sound body; each area found at its own place, belly areas away from the navel; the patient's right and left kept on both views; areas never overlap | `features/zone-b/tests/modules.test.ts`, `features/zone-b/tests/avatar.test.ts`, `features/zone-b/tests/body3d.test.ts` (3D body checked in a browser only, not yet on a phone; the body is a blend of model shapes, not a scan of the patient) |
| `b.emergency-card` (B6) | Met | Card in French and Arabic with the drugs the doctor put on it and today's dose from the taper; doctor's number. On the phone, the patient can pin it to the lock screen (a notification that stays, refreshed each time the app opens, with the day its dose is for) | After the last step: no dose, "ask your doctor"; card off: nothing pinned | `features/zone-b/tests/modules.test.ts` (in a browser the card stays an in-app screen) |
| `b.sick-day-plan` (B7) | Met | The patient taps a sign and sees only the doctor's text; the doctor gets a level-2 alert; no dose is changed | No plan written: "contact your doctor" and the alert still goes out | `features/zone-b/tests/modules.test.ts` |
| `b.prescription-photo` (B8) | Partial | The photo is read on our server (OCR in French), never stored; only lines with a dose are kept, name and dose exactly as read, no identity line; times only from what is written; the patient removes wrong lines; drugs already in the plan are flagged and not sent; only the doctor adds a line to the plan | Photo not readable: "take it again"; unreadable field: "ask your pharmacist", and the doctor completes it in the editor | `features/zone-b/tests/photo.test.ts` (real OCR on a fictitious printed prescription), `modules.test.ts` (printed prescriptions only: handwriting is not read; the demo button still gives a fixed example, labelled) |
| `b.insulin` insulin rule display (B3) | Met | The doctor's rule is written out beside the last glucose and meal; no number in any answer is computed by the app; over the maximum or under the floor gives "contact your doctor" and a level-2 alert | No glucose in 12 h raises the level to 1; no rule, no dose entry | `features/zone-b/tests/insulin.test.ts` (wording to be signed off by the med student) |

## Zone C: lifestyle and nutrition

| Module | Status | What the tests check | Incomplete case covered | Test file |
|---|---|---|---|---|
| `c.doctor-goals` | Met | The doctor sets goals, reviews meals and answers; a new list replaces the old one | Hidden from other doctors; module off refused | `features/zone-c/tests/api.test.ts` |
| `c.nutrition-checklist` | Met | Shows only the doctor's limits beside what was logged, without comparing | A child sees no amount | `features/zone-c/tests/habits.test.ts` |
| `c.meal-log` | Met | Meals from the Tunisian food list; ranges, wider for dishes and shared plates | Unknown food or missing value never counted as zero; meal stays "unverified" | `features/zone-c/tests/api.test.ts`, `domain.test.ts` |
| `c.calories-needs` | Met | Says how much was logged; no intake line without its coverage line | Meals without a carb value left out and named; no numbers to a child unless the doctor allows | `features/zone-c/tests/domain.test.ts`, `api.test.ts` |
| `c.activity` | Met | Activity stored and shown in the day-by-day view | | `features/zone-c/tests/improvements.test.ts`, `apps/api/tests/summary.test.ts` |
| `c.uv-reminder` (lupus) | Partial | One card, only for the modules the doctor switched on; the doctor can set this patient's UV threshold, else the med team's applies | No threshold set: no card. The med team's value in `data/clinical/nutrition/weather.yaml` is still empty; the demo patient's UV 6 is a demo value typed by the demo doctor, not validated | `features/zone-c/tests/domain.test.ts`, `api.test.ts` |
| `c.weather` (heat, diabetes) | Partial | Forecast from Open-Meteo by governorate only, once per day; the doctor can set this patient's heat threshold | No threshold set: no card; a weather failure is survived; `ZONE_C_DEMO_WEATHER` gives a fixed demo forecast that the screen calls simulated | `features/zone-c/tests/api.test.ts` |
| `c.alarms` | Partial | The doctor's reminders in time order, the patient's tick kept | Bad reminders, future days refused; no phone notification yet | `features/zone-c/tests/habits.test.ts` |
| `c.meal-tips` | Met | Only tips about the doctor's goals; content files have no banned phrase | | `features/zone-c/tests/api.test.ts`, `habits.test.ts` |
| `c.fatigue-tips` | Met | Same tips whatever the answer, by declared profile; the day's last answer kept | Energy only for today or yesterday | `features/zone-c/tests/habits.test.ts`, `improvements.test.ts` |
| `c.hygiene` | Met | Foot check offered to diabetic patients and recorded | | `features/zone-c/tests/api.test.ts` |

## Simulated for the demo

These are shown in the video and must be named as simulated there (each screen says so): the doctor's SMS code and
document check at signup, the paper form scan, appointment booking (a fixed demo week), the weather when `ZONE_C_DEMO_WEATHER` is set, the demo patient's four weeks of data, and the "demo photo" button of
the prescription photo (a real photo is read for real).
