import { z } from "zod";
import type { JournalEntry, SummaryPeriod } from "@hk/contracts";
import { ActivityInput, ChecklistTick, EnergyInput, HygieneTick, ReminderTick, type GlucosePoint, type ReviewDay, type ReviewMeal, type WeekDay } from "../contracts.js";
import { dayOf, daysBetween } from "./day.js";
import { inPeriod, mealsIn } from "./summary.js";

/** Last value per key, in submission order: a later tick replaces an earlier one. */
const lastBy = <T>(list: readonly T[], key: (x: T) => string) => [...new Map(list.map((x) => [key(x), x])).values()];

const parsed = <T>(entries: readonly JournalEntry[], type: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>) =>
  entries
    .filter((e) => e.type === type)
    .flatMap((e) => {
      const p = schema.safeParse(e.payload);
      return p.success ? [{ id: e.id, value: p.data }] : [];
    });

const activitiesIn = (entries: readonly JournalEntry[]) => parsed(entries, "c.activity", ActivityInput);
/** One answer per day: the last one. */
export const energyIn = (entries: readonly JournalEntry[]) => lastBy(parsed(entries, "c.energy", EnergyInput), (e) => e.value.day);
const ticksIn = (entries: readonly JournalEntry[]) =>
  lastBy(parsed(entries, "c.checklist-tick", ChecklistTick), (t) => `${t.value.day} ${t.value.goalId}`);

const doneTicks = <T extends { day: string; done: boolean }>(entries: readonly JournalEntry[], type: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, key: (t: T) => string) =>
  lastBy(parsed(entries, type, schema), (t) => `${t.value.day} ${key(t.value)}`).filter((t) => t.value.done);

/** Zone A's questionnaires, reached through the journal only: the scale answers are shown as given, never evaluated. */
const Questionnaire = z.object({
  completedAt: z.string().datetime(),
  items: z.array(z.object({ question: z.object({ text: z.object({ fr: z.string() }), answer: z.object({ type: z.string(), max: z.number().optional() }) }), value: z.unknown() })),
});
const symptomsIn = (entries: readonly JournalEntry[]) =>
  parsed(entries, "a.questionnaire-response", Questionnaire).flatMap(({ value }) =>
    value.items.flatMap(({ question, value: v }) =>
      question.answer.type === "scale" && typeof v === "number" ? [{ at: value.completedAt, text: question.text.fr, value: v, max: question.answer.max ?? null }] : [],
    ),
  );

/** The doctor's day-by-day view, newest first: what was noted, side by side. Days with nothing are left out. */
export function reviewDays(entries: readonly JournalEntry[], meals: readonly ReviewMeal[], glucose: readonly GlucosePoint[], period: SummaryPeriod): ReviewDay[] {
  const activities = activitiesIn(entries).filter((a) => inPeriod(a.value.doneAt, period));
  const energy = energyIn(entries);
  const ticks = ticksIn(entries);
  const symptoms = symptomsIn(entries).filter((s) => inPeriod(s.at, period));
  const reminders = doneTicks(entries, "c.reminder-tick", ReminderTick, (t) => t.reminderId);
  const hygiene = doneTicks(entries, "c.hygiene", HygieneTick, (t) => t.itemId);
  const byTime = <T extends { at: string }>(list: T[]) => list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return daysBetween(period.from, period.to)
    .map((day): ReviewDay => {
      const dayTicks = ticks.filter((t) => t.value.day === day);
      const e = energy.find((x) => x.value.day === day)?.value;
      return {
        day,
        meals: byTime(meals.filter((m) => dayOf(m.at) === day)),
        glucose: byTime(glucose.filter((g) => dayOf(g.at) === day)),
        activityMinutes: activities.filter((a) => dayOf(a.value.doneAt) === day).reduce((s, a) => s + a.value.minutes, 0),
        energy: e ? { energy: e.energy, sleep: e.sleep } : null,
        symptoms: byTime(symptoms.filter((s) => dayOf(s.at) === day)),
        goalsDone: dayTicks.filter((t) => t.value.done).length,
        goalsAnswered: dayTicks.length,
        remindersDone: reminders.filter((t) => t.value.day === day).length,
        hygieneDone: hygiene.filter((t) => t.value.day === day).length,
      };
    })
    .filter((d) => d.meals.length || d.glucose.length || d.activityMinutes || d.energy || d.symptoms.length || d.goalsAnswered || d.remindersDone || d.hygieneDone)
    .reverse();
}

/** A reading taken after a meal, matched with the logged meal eaten at that time (45 min either way), if any. */
export function pairWithMeal(reading: { at: string; minutesAfterMeal: number | null }, meals: readonly ReviewMeal[]): GlucosePoint["meal"] {
  if (reading.minutesAfterMeal === null) return null;
  const eaten = Date.parse(reading.at) - reading.minutesAfterMeal * 60_000;
  const best = meals
    .map((m) => ({ m, gap: Math.abs(Date.parse(m.at) - eaten) }))
    .filter(({ gap }) => gap <= 45 * 60_000)
    .sort((a, b) => a.gap - b.gap)[0]?.m;
  return best ? { entryId: best.entryId, slot: best.slot, carbs: best.carbs, carbsComplete: best.carbsComplete } : null;
}

/** The patient's last days, newest first, empty days included. Counts of what was noted: no nutrient, no score. */
export function weekDays(entries: readonly JournalEntry[], from: string, to: string): WeekDay[] {
  const meals = mealsIn(entries);
  const activities = activitiesIn(entries);
  const ticks = ticksIn(entries);
  return daysBetween(from, to)
    .map((day) => ({
      day,
      meals: meals.filter((m) => dayOf(m.at) === day).length,
      activityMinutes: activities.filter((a) => dayOf(a.value.doneAt) === day).reduce((s, a) => s + a.value.minutes, 0),
      goalsDone: ticks.filter((t) => t.value.day === day && t.value.done).length,
    }))
    .reverse();
}
