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
| 1 | Consent screens: tell the patient that their structured answers are processed by an external AI (NVIDIA) and let them refuse (the switch is global today) | core (Kmar) + med student |
| 2 | Clear zone A's phone caches on logout (`hk.zone-a.*` keys); zone A cannot see the logout | core (Kmar) |
| 3 | CORS accepts a single origin (`CLINIC_ORIGIN`), so clinic and patient web app cannot both be allowed in production | core (Kmar) |
| 4 | Right to access and erasure: export and delete a patient's zone A data | zone A + core |
| 5 | NVIDIA's retention and location of API data: check the terms before any real use | team |
| 6 | HTTPS, secret storage and backups in deployment | team |
| 7 | Review by the med student of the crisis phrase list, the RA guide encoding and every draft content, in particular: the lab limits (adult values added by the team), the red-flag levels shown to the patient, DAS28 from joints counted by the patient, the DAS28-VS formula (not in the guide), the simplified HAQ (one item per domain) and the weekly v2 wording | med student |
