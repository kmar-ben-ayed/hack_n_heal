# Zone B: Care and treatment management

Owner: see `.github/CODEOWNERS`. PDF page: 5.

Doctor writes the plan (drug, dose, rhythm, taper steps); dose of the day and taper calendar with fixed rules, no AI; reminders with pill shape and colour; adherence (taken/missed); side effects to watch per drug; a personal frosted-glass 3D body for injection sites (vessels, sculpted anatomy, a summary card joined to the last area), with zoom, front/side/back and area cards (blended from the height, weight and sex with the Anny model; 2D drawing as fallback; regenerate the body with tooling/bake-anny-body.py); "don't stop on your own". Optional: emergency steroid card, sick-day plan, prescription photo fallback. Limit: the app never changes a dose. Taper logic is tested against the med team's cases in data/test-cases/.

| Folder | What goes here |
| --- | --- |
| `contracts.ts` | zod schemas for this zone's journal entry types (`b.*`) and API |
| `manifest.ts` | what this zone plugs into the apps; `enabled: false` until it works end to end |
| `server/` | API routes, services, Drizzle tables (schema `zone_b`), migrations `b_NNNN_*.sql` |
| `patient/` | patient app screens (React Native) |
| `clinic/` | doctor dashboard pages (React) |
| `tests/` | unit tests; clinical cases come from `data/test-cases/` |

Rules: import only from `@hk/*` core packages and this folder. Never import another zone.
Read other zones' data through `core/journal`. Alert levels are decided by `core/safety`, not here.
