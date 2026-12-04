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
| `tests/` | unit and API tests; the worked case comes from `data/test-cases/zone-c-meal-day.yaml` |

Rules: import only from `@hk/*` core packages and this folder. Never import another zone.
Read other zones' data through `core/journal`. Alert levels are decided by `core/safety`, not here.

## Status (what is implemented, partial, simulated or not done)

| Feature (PDF p.6 and docs/annex-a) | Status | Notes |
| --- | --- | --- |
| Doctor's goals, daily checklist | Implemented | Goals come only from the doctor. |
| Meal logging, without image AI | Implemented | Tunisian foods and dishes, household portions, family plate, Ramadan meal names, today or yesterday, repeat or remove a meal. |
| Calories shown with nutritional needs | Implemented | Ranges, never calories alone. Children and teens get no amounts unless the doctor allows it. |
| Activity next to symptoms and glucose | Implemented | Activity dated (now, hours ago, yesterday); the doctor's day-by-day view puts it beside meals, glucose (zone A), energy and symptoms. |
| Doctor's diet advice as Tunisian foods (annex A, value proposition) | Implemented | For each nutrient a goal names, the foods holding the most per usual portion, from the food table. No AI. |
| Pre-consultation summary with sources | Implemented | Summary lines, day-by-day table, source dates that open the day. One-tap doctor answer. |
| Alarms with the doctor's limits | Partial | Shown in the app beside what was logged. No phone notification yet. |
| UV and heat reminder (doctor-enabled) | Partial | Built and tested; never shown until the med team sets the thresholds in `weather.yaml`. Forecast from Open-Meteo. |
| Practical Tunisian meal tips, energy tips, hygiene | Implemented, content in draft | Texts await the med team's review. |
| Arabic and Darija | Partial | Every text exists in fr, ar and ar-TN. Darija is a draft to check with a native speaker. |
| Voice, read aloud, pictograms, caregiver | Not done here | Provided by the core (`core/voice`, `core/ui`), not built yet. |
| Meal photo and photo check | Not done | Fields reserved on `c.meal`. |
| AI | Not used | Zone C sends nothing to an external AI. |

Simulated: demo patients and their entries are synthetic. Every file in `data/clinical/nutrition` is `status: draft`
(values from Ciqual 2020, home dish recipes and uncertainty percentages are examples to validate). A worked case is in
`data/test-cases/zone-c-meal-day.yaml`, checked by `tests/docs.test.ts`.

## Limits to keep

- Carb estimates are for the doctor review only. They never feed a dose, in this zone or another.
- Totals are ranges; an unknown food or value is said to be missing, never counted as zero. Cooking salt is unknown.
- A meal from the family plate gets a wider range (`shared_plate` in `dishes.yaml`). Meals, activity and energy can be noted for yesterday, not earlier (the server refuses older dates).
- Glucose after a meal is shown next to the logged meal eaten at the time the patient gave (45 min either way), never compared to it.
- The doctor's plan has one fixed row per limit (carbs, protein, fat, salt, water, calories), general remarks in the doctor's words and meal times. Salt can be set in teaspoons, counted as 5 g each (WHO, draft value). Water is a goal only: meals never count it. Fibre, sugars and sodium are no longer offered but older plans stay readable.
- Calories are never shown alone. Children and teens get no amounts (removed by the server) unless the doctor allows it.
- Glucose (`a.glucose-reading`) is read from the journal and only displayed. Alerts stay with zone A and `core/safety`.
- A weather card needs the doctor switch, a governorate and a threshold in `weather.yaml` (empty until the med team sets it).
- Reminders and limits (`c.alarms`) show the doctor's words beside what was logged. They send no phone notification and never compare the two.
- Energy tips (`c.fatigue-tips`) never depend on what the patient answered.
- The Ramadan meal rhythm is set by the doctor and only renames meals. It says nothing about fasting.
- A removed meal (`c.meal-cancel`) stays in the journal; the doctor sees how many were removed. Read meals with `MEAL_TYPES`.
- Not built: photo storage and the photo check (fields are reserved on `c.meal`).
