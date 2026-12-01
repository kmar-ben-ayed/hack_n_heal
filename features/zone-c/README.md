# Zone C: Lifestyle and nutrition

Owner: see `.github/CODEOWNERS`. PDF page: 6.

Doctor's goals only (no generic plan), daily nutrition checklist, meal logging without image AI, calories always shown with nutritional needs, activity next to symptoms and glucose, UV reminder for lupus (doctor-enabled), alarms with doctor limits, practical Tunisian meal tips reviewed by the med team. Optional: fatigue and energy tips. Limit: calories alone are never sufficient.

| Folder | What goes here |
| --- | --- |
| `contracts.ts` | zod schemas for this zone's journal entry types (`c.*`) and API |
| `manifest.ts` | what this zone plugs into the apps; `enabled: false` until it works end to end |
| `server/` | API routes, services, Drizzle tables (schema `zone_c`), migrations `c_NNNN_*.sql` |
| `patient/` | patient app screens (React Native) |
| `clinic/` | doctor dashboard pages (React) |
| `tests/` | unit tests; clinical cases come from `data/test-cases/` |

Rules: import only from `@hk/*` core packages and this folder. Never import another zone.
Read other zones' data through `core/journal`. Alert levels are decided by `core/safety`, not here.
