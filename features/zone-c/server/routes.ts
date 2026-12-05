import type { FastifyReply, FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import type { EntryId, JournalEntry, ModuleId, PatientId, PatientWithModules } from "@hk/contracts";
import type { ZoneApiRouter } from "@hk/auth";
import { makeEntry, type JournalStore } from "@hk/journal";
import {
  ActivityInput,
  ChecklistTick,
  DEFAULT_SETTINGS,
  EnergyInput,
  GoalsSet,
  HygieneTick,
  Meal,
  MealCancel,
  MealInput,
  MealPhoto,
  PHOTO_MAX_BYTES,
  RemindersSet,
  ReminderTick,
  ReviewResponse,
  Settings,
  SLOTS,
  type AlarmsResponse,
  type ChecklistResponse,
  type EnergyResponse,
  type GlucosePoint,
  type Goal,
  type AdviceTip,
  type HygieneResponse,
  type MealRecognition,
  type DoctorNote,
  type LastReview,
  type FoodList,
  type LocalText,
  type MealRecord,
  type Reminder,
  type ReviewData,
  type ReviewMeal,
  type TodayResponse,
  type WeatherResponse,
} from "../contracts.js";
import { dayBefore, dayOf } from "../domain/day.js";
import { foodOptions, isKnownItem } from "../domain/foods.js";
import { foodLists } from "../domain/lists.js";
import { inPeriod, MEAL_TYPES, mealsIn, reviewLines, summarize } from "../domain/summary.js";
import { energyIn, pairWithMeal, reviewDays, weekDays } from "../domain/timeline.js";
import { totalsOf } from "../domain/totals.js";
import { numbersVisible } from "../domain/visibility.js";
import { weatherCard } from "../domain/weather.js";
import { loadNutritionContent, type NutritionContent } from "./content.js";
import { migrateZoneC, photoStore } from "./photos.js";
import { createWeatherClient, demoWeatherFromEnv, type WeatherClient } from "./weatherClient.js";
import { mealVisionFromEnv, type MealVision } from "./mealVision.js";

export interface ZoneCRouterOptions {
  content?: NutritionContent;
  weather?: WeatherClient;
  /** Recognises the foods on a meal photo. null: no AI. Absent: from the environment (mealVision.ts). */
  vision?: MealVision | null;
  now?: () => Date;
}

/** Photos the AI looks at per patient per hour (cost and abuse). */
const RECOGNITIONS_PER_HOUR = 20;

/** Under this many minutes noted over 7 days, the "little activity" tips show. EXAMPLE, to validate by the med team. */
export const LOW_ACTIVITY_MIN = 30;

/** Hygiene item -> its French name, for the doctor's lines. */
export const hygieneNames = (c: NutritionContent) => new Map(c.hygiene.map((h) => [h.id, h.name.fr]));

export const defaultContent = () => loadNutritionContent();

/** Zone A's reading, reached through the journal only. Zone C shows it and never evaluates it. */
const GLUCOSE_TYPE = "a.glucose-reading";
const GlucoseReading = z.object({ valueMgDl: z.number(), measuredAt: z.string().datetime(), context: z.string(), minutesAfterMeal: z.number().optional() });
const Period = z.object({ from: z.string().datetime(), to: z.string().datetime() }).refine((p) => p.from <= p.to, "from is after to");

/** The doctor's latest valid entry of a type: the journal is append-only, so the last one counts. */
async function latest<T>(journal: JournalStore, patientId: PatientId, type: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>) {
  const entries = await journal.list({ patientId, types: [type] });
  for (const e of entries.reverse()) {
    const p = schema.safeParse(e.payload);
    if (p.success && e.source === "doctor") return { value: p.data, at: e.submittedAt };
  }
  return null;
}
/** The doctor's whole plan: limits, general remarks, meal times. */
const planOf = async (j: JournalStore, id: PatientId): Promise<GoalsSet> => (await latest(j, id, "c.goals-set", GoalsSet))?.value ?? { goals: [] };
export const goalsOf = async (j: JournalStore, id: PatientId): Promise<Goal[]> => (await planOf(j, id)).goals;
const settingsOf = async (j: JournalStore, id: PatientId): Promise<Settings> => (await latest(j, id, "c.settings-set", Settings))?.value ?? DEFAULT_SETTINGS;
const remindersOf = async (j: JournalStore, id: PatientId): Promise<Reminder[]> =>
  ((await latest(j, id, "c.reminders-set", RemindersSet))?.value.reminders ?? []).sort((a, b) => a.time.localeCompare(b.time));
async function lastReview(j: JournalStore, id: PatientId): Promise<LastReview | null> {
  const r = await latest(j, id, "c.review-response", ReviewResponse);
  return r && { at: r.at, answer: r.value.answer, message: r.value.message };
}

export function createZoneCRouter(opts: ZoneCRouterOptions = {}): ZoneApiRouter {
  const content = opts.content ?? defaultContent();
  const weather = opts.weather ?? demoWeatherFromEnv() ?? createWeatherClient();
  const now = opts.now ?? (() => new Date());
  const vision = opts.vision === undefined ? mealVisionFromEnv([...content.foods.values()].map((f) => f.name.fr)) : opts.vision;

  return (s) => async (app) => {
    const patientOnly = { preHandler: s.requirePatient };
    const doctorOnly = { preHandler: s.requireDoctor };
    const { journal } = s;
    await migrateZoneC(s.db);
    const photos = photoStore(s.db);
    /** A meal photo of this patient: in zone C's table, or (photos sent before it existed) in the journal. */
    async function photoOf(patientId: PatientId, id: string): Promise<{ mime: string; dataBase64: string } | null> {
      const stored = await photos.get(patientId, id);
      if (stored) return stored;
      const legacy = await journal.get(id as EntryId);
      return legacy && legacy.patientId === patientId && legacy.type === "c.meal-photo" ? (legacy.payload as { mime: string; dataBase64: string }) : null;
    }

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ZodError) return reply.code(400).send({ error: "invalid-request", detail: err.issues });
      const status = (err as { statusCode?: number }).statusCode;
      if (status && status < 500) return reply.code(status).send({ error: "invalid-request" });
      app.log.error(err);
      return reply.code(500).send({ error: "internal" });
    });

    /** The calling patient if the doctor switched on one of these modules; otherwise answers 403. */
    async function patientWith(req: FastifyRequest, reply: FastifyReply, ...modules: ModuleId[]): Promise<PatientWithModules | null> {
      const ctx = await s.currentPatient(req);
      if (!ctx) {
        reply.code(404).send({ error: "not-found" });
        return null;
      }
      if (!modules.some((m) => ctx.enabledModules.includes(m))) {
        reply.code(403).send({ error: "module-disabled" });
        return null;
      }
      return ctx;
    }
    async function followed(req: FastifyRequest, reply: FastifyReply): Promise<PatientWithModules | null> {
      const ctx = await s.patientForCurrentDoctor(req, (req.params as { id: string }).id);
      if (!ctx) reply.code(404).send({ error: "not-found" });
      return ctx;
    }
    const append = (patientId: PatientId, type: string, payload: Record<string, unknown>, occurredAt?: string, source: JournalEntry["source"] = "patient") =>
      journal.append(makeEntry({ patientId, zone: "zone-c", type, payload, occurredAt, source }, now));
    const isFuture = (iso: string) => Date.parse(iso) > now().getTime() + 5 * 60_000;
    /** Meals and activities are noted the same day, while the patient remembers them. */
    const isNotToday = (iso: string) => dayOf(iso) !== today();
    /** Photos sent in the last hour, per patient: a phone stuck in a loop cannot fill the journal. */
    const photosSent = new Map<string, number[]>();
    const recognized = new Map<string, number[]>();
    const badRequest = (reply: FastifyReply, detail: string) => reply.code(400).send({ error: "invalid-request", detail });
    const today = () => dayOf(now().toISOString());
    const visibleTo = async (ctx: PatientWithModules) => numbersVisible(ctx.patient.ageBand, await settingsOf(journal, ctx.patient.id));
    /** The goals as this patient may see them: hidden numbers never leave the server. */
    async function goalsFor(ctx: PatientWithModules): Promise<Goal[]> {
      const goals = await goalsOf(journal, ctx.patient.id);
      return (await visibleTo(ctx)) ? goals : goals.map(({ amount: _amount, unit: _unit, ...g }) => g);
    }

    const mealsOfDay = async (id: PatientId, day: string) =>
      mealsIn(await journal.list({ patientId: id, types: MEAL_TYPES })).filter((m) => dayOf(m.at) === day);

    // ---------------------------------------------------------------- patient

    app.get("/foods", patientOnly, async (req, reply) => {
      if (!(await patientWith(req, reply, "c.meal-log"))) return reply;
      return foodOptions(content.foods);
    });

    app.post("/meals", patientOnly, async (req, reply) => {
      const input = MealInput.parse(req.body);
      const ctx = await patientWith(req, reply, "c.meal-log");
      if (!ctx) return reply;
      if (isFuture(input.eatenAt)) return badRequest(reply, "eatenAt is in the future");
      if (isNotToday(input.eatenAt)) return badRequest(reply, "only today");
      if (!input.items.every((i) => isKnownItem(content.foods, i))) return badRequest(reply, "unknown food or measure");
      if (input.photoRef && !(await photoOf(ctx.patient.id, input.photoRef))) return badRequest(reply, "unknown photo");
      const meal: Meal = { ...input, photoRef: input.photoRef ?? null, verification: "unverified" };
      const entry = await append(ctx.patient.id, "c.meal", meal, input.eatenAt);
      return reply.code(201).send({ entryId: entry.id });
    });

    /** The photo of a meal, sent before the meal itself: the meal then names it. */
    app.post("/meal-photos", patientOnly, async (req, reply) => {
      const input = MealPhoto.parse(req.body);
      const ctx = await patientWith(req, reply, "c.meal-log");
      if (!ctx) return reply;
      const bytes = Buffer.from(input.dataBase64, "base64");
      if (!bytes.length || bytes.length > PHOTO_MAX_BYTES) return reply.code(413).send({ error: "too-large" });
      if (!looksLike(bytes, input.mime)) return badRequest(reply, "not an image of this type");
      const hour = now().getTime() - 3_600_000;
      const recent = (photosSent.get(ctx.patient.id) ?? []).filter((t) => t > hour);
      if (recent.length >= PHOTOS_PER_HOUR) return reply.code(429).send({ error: "too-many-photos" });
      photosSent.set(ctx.patient.id, [...recent, now().getTime()]);
      // Photos no meal names are deleted after a while; the others stay with their meal.
      const used = new Set(mealsIn(await journal.list({ patientId: ctx.patient.id, types: MEAL_TYPES })).flatMap((m) => (m.meal.photoRef ? [m.meal.photoRef] : [])));
      await photos.purgeUnused(ctx.patient.id, used, now());
      const photoId = await photos.add(ctx.patient.id, input.mime, bytes, now());
      return reply.code(201).send({ photoId });
    });

    /** Whether this server can recognise the foods on a photo: the button shows only then. */
    app.get("/meal-photos/ai", patientOnly, async (req, reply) => {
      if (!(await patientWith(req, reply, "c.meal-log"))) return reply;
      return { on: !!vision };
    });

    /**
     * The foods the AI sees on a meal photo, for the patient to check and correct before sending. Nothing is
     * stored here: the photo is sent to the AI only, with no name or id; the meal is saved as usual.
     */
    app.post("/meal-photos/recognize", patientOnly, async (req, reply) => {
      const input = MealPhoto.parse(req.body);
      const ctx = await patientWith(req, reply, "c.meal-log");
      if (!ctx) return reply;
      if (!vision) return { status: "off", items: [] } satisfies MealRecognition;
      const bytes = Buffer.from(input.dataBase64, "base64");
      if (!bytes.length || bytes.length > PHOTO_MAX_BYTES) return reply.code(413).send({ error: "too-large" });
      if (!looksLike(bytes, input.mime)) return badRequest(reply, "not an image of this type");
      const hour = now().getTime() - 3_600_000;
      const recent = (recognized.get(ctx.patient.id) ?? []).filter((t) => t > hour);
      if (recent.length >= RECOGNITIONS_PER_HOUR) return reply.code(429).send({ error: "too-many-photos" });
      recognized.set(ctx.patient.id, [...recent, now().getTime()]);
      try {
        return { status: "ok", items: await vision.recognize(input) } satisfies MealRecognition;
      } catch (e) {
        app.log.warn(`meal photo AI unavailable: ${String(e)}`);
        return { status: "unavailable", items: [] } satisfies MealRecognition;
      }
    });

    /** The meals of the day to offer, by the rhythm the doctor set. */
    app.get("/meal-slots", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.meal-log");
      if (!ctx) return reply;
      return { slots: SLOTS[(await settingsOf(journal, ctx.patient.id)).mealRhythm] };
    });

    /** Takes back a meal logged by mistake. The journal keeps both entries. */
    app.post("/meals/cancel", patientOnly, async (req, reply) => {
      const input = MealCancel.parse(req.body);
      const ctx = await patientWith(req, reply, "c.meal-log");
      if (!ctx) return reply;
      const meals = mealsIn(await journal.list({ patientId: ctx.patient.id, types: MEAL_TYPES }));
      if (!meals.some((m) => m.id === input.entryId)) return badRequest(reply, "not one of the patient's meals");
      const entry = await append(ctx.patient.id, "c.meal-cancel", input);
      return reply.code(201).send({ entryId: entry.id });
    });

    /** The patient's latest meals, newest first: used to repeat one in a tap. */
    app.get("/meals", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.meal-log");
      if (!ctx) return reply;
      const meals = mealsIn(await journal.list({ patientId: ctx.patient.id, types: MEAL_TYPES }));
      const out: MealRecord[] = meals
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .slice(0, 10)
        .map(({ id, meal }) => ({ ...meal, entryId: id }));
      return out;
    });

    app.get("/goals", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.doctor-goals");
      if (!ctx) return reply;
      const plan = await latest(journal, ctx.patient.id, "c.goals-set", GoalsSet);
      return {
        goals: await goalsFor(ctx),
        remarks: plan?.value.remarks || null,
        // Snacks have no set time any more; an older plan may still hold one.
        mealTimes: (plan?.value.mealTimes ?? []).filter((m) => m.slot !== "snack"),
        updatedAt: plan?.at ?? null,
        lastReview: await lastReview(journal, ctx.patient.id),
      };
    });

    app.get("/today", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.calories-needs");
      if (!ctx) return reply;
      const id = ctx.patient.id;
      const day = today();
      const meals = await mealsOfDay(id, day);
      const visible = await visibleTo(ctx);
      const out: TodayResponse = {
        day,
        numbersVisible: visible,
        mealsLogged: meals.length,
        totals: visible ? totalsOf(meals.map((m) => m.meal), content.foods) : null,
        goals: await goalsFor(ctx),
        lastReview: await lastReview(journal, id),
      };
      return out;
    });

    app.get("/week", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, ...DIET_MODULES);
      if (!ctx) return reply;
      const to = now();
      const entries = await journal.list({ patientId: ctx.patient.id, types: [...MEAL_TYPES, "c.activity", "c.checklist-tick"] });
      return weekDays(entries, new Date(to.getTime() - 6 * 86_400_000).toISOString(), to.toISOString());
    });

    /** Everything the doctor said about the diet, newest first: review answers and new plans. */
    app.get("/doctor-notes", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, ...DIET_MODULES, "c.doctor-goals");
      if (!ctx) return reply;
      const entries = await journal.list({ patientId: ctx.patient.id, types: ["c.review-response", "c.goals-set"] });
      // Newest first; at the same time, the one stored last comes first.
      const notes: DoctorNote[] = entries.reverse().flatMap((e): DoctorNote[] => {
        if (e.source !== "doctor") return [];
        if (e.type === "c.goals-set") {
          const p = GoalsSet.safeParse(e.payload);
          return p.success ? [{ at: e.submittedAt, kind: "plan", ...(p.data.remarks ? { message: p.data.remarks } : {}) }] : [];
        }
        const p = ReviewResponse.safeParse(e.payload);
        return p.success ? [{ at: e.submittedAt, kind: p.data.answer, ...(p.data.message ? { message: p.data.message } : {}) }] : [];
      });
      return notes.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
    });

    app.get("/alarms", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.alarms");
      if (!ctx) return reply;
      const id = ctx.patient.id;
      const day = today();
      const done = new Map<string, boolean>();
      for (const e of await journal.list({ patientId: id, types: ["c.reminder-tick"] })) {
        const p = ReminderTick.safeParse(e.payload);
        if (p.success && p.data.day === day) done.set(p.data.reminderId, p.data.done);
      }
      const out: AlarmsResponse = {
        day,
        reminders: (await remindersOf(journal, id)).map((reminder) => ({ reminder, done: done.get(reminder.id) ?? false })),
      };
      return out;
    });

    app.post("/alarms", patientOnly, async (req, reply) => {
      const input = ReminderTick.parse(req.body);
      const ctx = await patientWith(req, reply, "c.alarms");
      if (!ctx) return reply;
      if (input.day > today()) return badRequest(reply, "day is in the future");
      if (!(await remindersOf(journal, ctx.patient.id)).some((r) => r.id === input.reminderId)) return badRequest(reply, "not one of the doctor's reminders");
      const entry = await append(ctx.patient.id, "c.reminder-tick", input);
      return reply.code(201).send({ entryId: entry.id });
    });

    /**
     * The tips that fit this patient: by profile, by the week's activity (under LOW_ACTIVITY_MIN minutes noted
     * over 7 days), and by the doctor's goals. Each says why it is shown. General wording only.
     */
    app.get("/advice", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.fatigue-tips", "c.uv-reminder", "c.weather", "c.meal-tips");
      if (!ctx) return reply;
      const since = [today()];
      while (since.length < 7) since.unshift(dayBefore(since[0]!));
      const weekMinutes = (await journal.list({ patientId: ctx.patient.id, types: ["c.activity"] }))
        .flatMap((e) => {
          const p = ActivityInput.safeParse(e.payload);
          return p.success && dayOf(p.data.doneAt) >= since[0]! ? [p.data.minutes] : [];
        })
        .reduce((a, b) => a + b, 0);
      const mine = ctx.patient.profiles as string[];
      const out: AdviceTip[] = content.lifestyle.flatMap((t): AdviceTip[] => {
        const profile = t.profiles ? t.profiles.find((p) => mine.includes(p)) : undefined;
        if (t.profiles && !profile) return [];
        if (t.lowActivity) return weekMinutes < LOW_ACTIVITY_MIN ? [{ id: t.id, text: t.text, because: { weekMinutes } }] : [];
        return profile ? [{ id: t.id, text: t.text, because: { profile } }] : [];
      });
      if (ctx.enabledModules.includes("c.meal-tips")) {
        const goals = (await goalsOf(journal, ctx.patient.id)).map((g) => g.nutrient);
        for (const t of content.tips) {
          const goal = t.nutrients.find((n) => goals.includes(n));
          if (goal) out.push({ id: t.id, text: t.text, because: { goal } });
        }
      }
      return out;
    });

    app.get("/energy", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.fatigue-tips");
      if (!ctx) return reply;
      const entries = await journal.list({ patientId: ctx.patient.id, types: ["c.energy"] });
      const out: EnergyResponse = {
        day: today(),
        yesterday: dayBefore(today()),
        recent: energyIn(entries).map((e) => e.value).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 7),
        tips: content.fatigue.filter((t) => !t.profiles || t.profiles.some((p) => ctx.patient.profiles.includes(p))).map((t) => t.text),
      };
      return out;
    });

    app.post("/energy", patientOnly, async (req, reply) => {
      const input = EnergyInput.parse(req.body);
      const ctx = await patientWith(req, reply, "c.fatigue-tips");
      if (!ctx) return reply;
      if (input.day > today()) return badRequest(reply, "day is in the future");
      if (input.day < dayBefore(today())) return badRequest(reply, "only today or yesterday");
      const entry = await append(ctx.patient.id, "c.energy", input);
      return reply.code(201).send({ entryId: entry.id });
    });

    app.get("/checklist", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.nutrition-checklist");
      if (!ctx) return reply;
      const day = today();
      const done = new Map<string, boolean>();
      for (const e of await journal.list({ patientId: ctx.patient.id, types: ["c.checklist-tick"] })) {
        const p = ChecklistTick.safeParse(e.payload);
        if (p.success && p.data.day === day) done.set(p.data.goalId, p.data.done);
      }
      const out: ChecklistResponse = { day, items: (await goalsFor(ctx)).map((goal) => ({ goal, done: done.get(goal.id) ?? false })) };
      return out;
    });

    app.post("/checklist", patientOnly, async (req, reply) => {
      const input = ChecklistTick.parse(req.body);
      const ctx = await patientWith(req, reply, "c.nutrition-checklist");
      if (!ctx) return reply;
      if (input.day > today()) return badRequest(reply, "day is in the future");
      // The checklist holds the doctor's goals and nothing else.
      if (!(await goalsOf(journal, ctx.patient.id)).some((g) => g.id === input.goalId)) return badRequest(reply, "not one of the doctor's goals");
      const entry = await append(ctx.patient.id, "c.checklist-tick", input);
      return reply.code(201).send({ entryId: entry.id });
    });

    app.post("/activity", patientOnly, async (req, reply) => {
      const input = ActivityInput.parse(req.body);
      const ctx = await patientWith(req, reply, "c.activity");
      if (!ctx) return reply;
      if (isFuture(input.doneAt)) return badRequest(reply, "doneAt is in the future");
      if (isNotToday(input.doneAt)) return badRequest(reply, "only today");
      const entry = await append(ctx.patient.id, "c.activity", input, input.doneAt);
      return reply.code(201).send({ entryId: entry.id });
    });

    app.get("/activity", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.activity");
      if (!ctx) return reply;
      return (await journal.list({ patientId: ctx.patient.id, types: ["c.activity"] }))
        .flatMap((e) => {
          const p = ActivityInput.safeParse(e.payload);
          return p.success ? [{ ...p.data, entryId: e.id }] : [];
        })
        .reverse()
        .slice(0, 60);
    });

    const hygieneFor = (ctx: PatientWithModules) => content.hygiene.filter((h) => !h.profiles || h.profiles.some((p) => ctx.patient.profiles.includes(p)));

    app.get("/hygiene", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.hygiene");
      if (!ctx) return reply;
      const day = today();
      const days = [day];
      while (days.length < 7) days.unshift(dayBefore(days[0]!));
      // The last tick of an item on a day wins.
      const done = new Map<string, boolean>();
      for (const e of await journal.list({ patientId: ctx.patient.id, types: ["c.hygiene"] })) {
        const p = HygieneTick.safeParse(e.payload);
        if (p.success && p.data.day >= days[0]!) done.set(`${p.data.itemId}|${p.data.day}`, p.data.done);
      }
      const out: HygieneResponse = {
        day,
        items: hygieneFor(ctx).map((h) => ({
          id: h.id,
          name: h.name,
          done: done.get(`${h.id}|${day}`) ?? false,
          week: days.filter((d) => done.get(`${h.id}|${d}`)),
        })),
      };
      return out;
    });

    app.post("/hygiene", patientOnly, async (req, reply) => {
      const input = HygieneTick.parse(req.body);
      const ctx = await patientWith(req, reply, "c.hygiene");
      if (!ctx) return reply;
      if (input.day > today()) return badRequest(reply, "day is in the future");
      if (!hygieneFor(ctx).some((h) => h.id === input.itemId)) return badRequest(reply, "unknown item");
      const entry = await append(ctx.patient.id, "c.hygiene", input);
      return reply.code(201).send({ entryId: entry.id });
    });

    /** Only tips about a nutrient the doctor put in the goals. */
    app.get("/tips", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.meal-tips");
      if (!ctx) return reply;
      const named = new Set((await goalsOf(journal, ctx.patient.id)).map((g) => g.nutrient));
      const out: LocalText[] = content.tips.filter((t) => t.nutrients.some((n) => named.has(n))).map((t) => t.text);
      return out;
    });

    /** The doctor's goals turned into Tunisian foods, per usual portion. No amounts for a band that gets none. */
    app.get("/food-lists", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.meal-tips");
      if (!ctx) return reply;
      const lists = foodLists(await goalsOf(journal, ctx.patient.id), content.foods);
      const out: FoodList[] = (await visibleTo(ctx)) ? lists : lists.map((l) => ({ ...l, foods: l.foods.map((f) => ({ ...f, amount: null })) }));
      return out;
    });

    app.get("/weather", patientOnly, async (req, reply) => {
      const ctx = await patientWith(req, reply, "c.uv-reminder", "c.weather");
      if (!ctx) return reply;
      const settings = await settingsOf(journal, ctx.patient.id);
      const { governorate } = settings;
      const empty = (status: WeatherResponse["status"]): WeatherResponse => ({ status, kinds: [], advice: [] });
      if (!governorate) return empty("no-location");
      const card = (f: { uv: number | null; tempMax: number | null }) => weatherCard(f, ctx.enabledModules, ctx.patient.profiles, content.weather, settings);
      // Nothing to compare with: do not call the weather service.
      if (card({ uv: null, tempMax: null }).status === "not-configured") return empty("not-configured");
      try {
        const forecast = await weather(governorate, today());
        return forecast.simulated ? { ...card(forecast), simulated: true } : card(forecast);
      } catch (e) {
        app.log.warn(`weather unavailable: ${String(e)}`);
        return empty("unavailable");
      }
    });

    // ---------------------------------------------------------------- doctor

    app.get("/patients/:id/goals", doctorOnly, async (req, reply) => {
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      return planOf(journal, ctx.patient.id);
    });

    app.put("/patients/:id/goals", doctorOnly, async (req, reply) => {
      const input = GoalsSet.parse(req.body);
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      await append(ctx.patient.id, "c.goals-set", input, undefined, "doctor");
      return input;
    });

    app.get("/patients/:id/settings", doctorOnly, async (req, reply) => {
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      return settingsOf(journal, ctx.patient.id);
    });

    app.put("/patients/:id/settings", doctorOnly, async (req, reply) => {
      const input = Settings.parse(req.body);
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      await append(ctx.patient.id, "c.settings-set", input, undefined, "doctor");
      return input;
    });

    app.get("/patients/:id/reminders", doctorOnly, async (req, reply) => {
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      return { reminders: await remindersOf(journal, ctx.patient.id) };
    });

    app.put("/patients/:id/reminders", doctorOnly, async (req, reply) => {
      const input = RemindersSet.parse(req.body);
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      await append(ctx.patient.id, "c.reminders-set", input, undefined, "doctor");
      return input;
    });

    /** A meal photo, loaded only when the doctor asks to see it. */
    app.get("/patients/:id/meal-photos/:photoId", doctorOnly, async (req, reply) => {
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      const { photoId } = z.object({ photoId: z.string().uuid() }).parse(req.params);
      const photo = await photoOf(ctx.patient.id, photoId);
      return photo ? MealPhoto.parse(photo) : reply.code(404).send({ error: "not-found" });
    });

    app.get("/patients/:id/review", doctorOnly, async (req, reply) => {
      const period = Period.parse(req.query);
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      const id = ctx.patient.id;
      const entries = await journal.list({ patientId: id });
      const meals = mealsIn(entries).filter((m) => inPeriod(m.at, period));
      const reviewMeals: ReviewMeal[] = meals
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .map(({ id: entryId, at, meal }) => {
          const t = totalsOf([meal], content.foods);
          return {
            entryId,
            at,
            slot: meal.slot,
            sharedPlate: meal.sharedPlate,
            photoId: meal.photoRef,
            aiAssisted: meal.aiAssisted === true,
            foods: meal.items.map((i) => ("freeText" in i ? `« ${i.freeText} »` : `${content.foods.get(i.foodId)?.name.fr ?? i.foodId} × ${i.count}`)),
            carbs: t.nutrients.carbs,
            carbsComplete: !t.incomplete.includes("carbs"),
          };
        });
      const readings = entries
        .filter((e) => e.type === GLUCOSE_TYPE)
        .flatMap((e) => {
          const p = GlucoseReading.safeParse(e.payload);
          return p.success && p.data.context === "after-meal" && inPeriod(p.data.measuredAt, period)
            ? [{ entryId: e.id, at: p.data.measuredAt, valueMgDl: p.data.valueMgDl, minutesAfterMeal: p.data.minutesAfterMeal ?? null }]
            : [];
        });
      const glucose: GlucosePoint[] = readings.map((r) => ({ ...r, meal: pairWithMeal(r, reviewMeals) }));
      const out: ReviewData = {
        ...period,
        mealsLogged: meals.length,
        lines: reviewLines(summarize(entries, await goalsOf(journal, id), period, content.foods, hygieneNames(content)), entries),
        meals: reviewMeals,
        glucose,
        days: reviewDays(entries, reviewMeals, glucose, period),
        lastReview: await lastReview(journal, id),
      };
      return out;
    });

    app.post("/patients/:id/review-response", doctorOnly, async (req, reply) => {
      const input = ReviewResponse.parse(req.body);
      const ctx = await followed(req, reply);
      if (!ctx) return reply;
      const entry = await append(ctx.patient.id, "c.review-response", input, undefined, "doctor");
      return reply.code(201).send({ entryId: entry.id });
    });
  };
}

const PHOTOS_PER_HOUR = 20;

/** The file's first bytes match the declared type (a renamed file is refused). */
function looksLike(bytes: Uint8Array, mime: MealPhoto["mime"]): boolean {
  const at = (i: number, ...v: number[]) => v.every((b, k) => bytes[i + k] === b);
  if (mime === "image/jpeg") return at(0, 0xff, 0xd8, 0xff);
  if (mime === "image/png") return at(0, 0x89, 0x50, 0x4e, 0x47);
  return at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50);
}

/** The modules of the diet page: any of them opens its week and the doctor's notes. */
const DIET_MODULES: ModuleId[] = ["c.meal-log", "c.nutrition-checklist", "c.calories-needs"];
