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
