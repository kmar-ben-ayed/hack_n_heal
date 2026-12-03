# Zone C: Lifestyle and nutrition

Owner: see `.github/CODEOWNERS`. PDF page: 6.

Doctor's goals only (no generic plan), daily nutrition checklist, meal logging without image AI, calories always shown with nutritional needs, activity next to symptoms and glucose, UV reminder for lupus (doctor-enabled), alarms with doctor limits, practical Tunisian meal tips reviewed by the med team. Optional: fatigue and energy tips. Limit: calories alone are never sufficient.

| Folder | What goes here |
| --- | --- |
| `contracts.ts` | zod schemas for this zone's journal entry types (`c.*`) and API |
| `manifest.ts` | what this zone plugs into the apps; `enabled: false` until it works end to end |
| `base.ts` | the manifest without screens or server code |
| `domain/` | pure rules: units, food table, totals, visibility by age, weather card, summary lines, day-by-day view |
| `i18n/` | strings (`c.*`) in fr, ar and Darija; scanned for banned phrases |
| `server/` | API routes and the loader of `data/clinical/nutrition`. No tables: goals, settings and review answers are `source: doctor` journal entries |
| `patient/` | patient app screens (React Native) |
| `clinic/` | doctor dashboard pages (React) |
| `tests/` | unit tests; clinical cases come from `data/test-cases/` |

Rules: import only from `@hk/*` core packages and this folder. Never import another zone.
Read other zones' data through `core/journal`. Alert levels are decided by `core/safety`, not here.

## Limits to keep

- Carb estimates are for the doctor review only. They never feed a dose, in this zone or another.
- Totals are ranges; an unknown food or value is said to be missing, never counted as zero. Cooking salt is unknown.
- A meal from the family plate gets a wider range (`shared_plate` in `dishes.yaml`). Meals and energy can be noted for yesterday, not earlier.
- Glucose after a meal is shown next to the logged meal eaten at the time the patient gave (45 min either way), never compared to it.
- Calories are never shown alone. Children and teens get no amounts (removed by the server) unless the doctor allows it.
- Glucose (`a.glucose-reading`) is read from the journal and only displayed. Alerts stay with zone A and `core/safety`.
- A weather card needs the doctor switch, a governorate and a threshold in `weather.yaml` (empty until the med team sets it).
- Set `ZONE_C_REVIEWED_ONLY=1` for a demo with reviewed content only: files still in `draft` then count as empty.
- Reminders and limits (`c.alarms`) show the doctor's words beside what was logged. They send no phone notification and never compare the two.
- Energy tips (`c.fatigue-tips`) never depend on what the patient answered.
- The Ramadan meal rhythm is set by the doctor and only renames meals. It says nothing about fasting.
- A removed meal (`c.meal-cancel`) stays in the journal; the doctor sees how many were removed. Read meals with `MEAL_TYPES`.
- Not built: photo storage and the photo check (fields are reserved on `c.meal`).
