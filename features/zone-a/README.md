# Zone A: Clinical follow-up and symptom load

Owner: see `.github/CODEOWNERS`. PDF page: 4.

Dynamic symptom form, one-minute daily check-in, timestamped journal, side-effect questions chosen by the doctor, post-meal glucose, lab-report photo timeline, "question for my doctor" button, the zone's items in the one-page summary. Optional: nocturnal hypoglycaemia signs without a sensor. Limits: never equate reported feelings with disease activity; no validated flare prediction; questions based on validated scales with references (e.g. FACIT-F).

| Folder | What goes here |
| --- | --- |
| `contracts.ts` | zod schemas for this zone's journal entry types (`a.*`) and API |
| `manifest.ts` | what this zone plugs into the apps; `enabled: false` until it works end to end |
| `server/` | API routes, services, Drizzle tables (schema `zone_a`), migrations `a_NNNN_*.sql` |
| `patient/` | patient app screens (React Native) |
| `clinic/` | doctor dashboard pages (React) |
| `tests/` | unit tests; clinical cases come from `data/test-cases/` |

Rules: import only from `@hk/*` core packages and this folder. Never import another zone.
Read other zones' data through `core/journal`. Alert levels are decided by `core/safety`, not here.

## Running with Nemotron (AI questions)

Without `NVIDIA_API_KEY` the questionnaires work, just without AI questions. To turn them on, put the key
in the repository's `.env` (git-ignored) as `NVIDIA_API_KEY=nvapi-...`, then start the API so it reads that file:

```powershell
npx tsx --env-file=.env apps/api/src/server.ts
```

Variables already set in the terminal win over `.env`. Leave `CLINIC_ORIGIN` empty in `.env` on your PC,
or the patient app on port 8081 is blocked. Optional: `NEMOTRON_MODEL` (default
`nvidia/nemotron-3.5-lightning-30b-a3b`; `GET https://integrate.api.nvidia.com/v1/models` lists what a key
can use) and `NEMOTRON_THINKING=1` (lets the model reason first: slower).

What the engine does with each model answer: it checks the format, that the cited passage exists for the
patient's disease, banned phrases, cause-suggesting wording and repeats (also near-repeats). A refused
proposal gets one retry with the reason; after that, or on an error or after 10 s, the questionnaire goes on
without AI. Refusals are logged by the API as `AI question refused`. Machine translations go to Modern
Standard Arabic (Darija readers see it too) because machine Darija was unreliable in tests.
