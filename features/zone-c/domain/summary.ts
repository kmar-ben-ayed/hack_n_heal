import type { EntryId, JournalEntry, SummaryItem, SummaryPeriod } from "@hk/contracts";
import { ActivityInput, ChecklistTick, EnergyInput, HygieneTick, Meal, MealCancel, MealSlot, ReminderTick, Settings, type Goal, type MealRhythm, type ReviewLine, type SaltSource } from "../contracts.js";
import { dayOf, daysBetween, daysIn } from "./day.js";
import type { FoodTable } from "./foods.js";
import { formatRange, totalsOf } from "./totals.js";

/** Main meals a day: what "logged out of" means in the coverage line. */
export const MEALS_PER_DAY: Record<MealRhythm, number> = { usual: 3, ramadan: 2 };

const SLOT_FR: Record<MealSlot, string> = { breakfast: "petit-déjeuner", lunch: "déjeuner", dinner: "dîner", suhoor: "s’hour", iftar: "iftar", snack: "collation" };
const SALT_FR: Record<SaltSource, string> = {
  bread: "pain",
  harissa: "harissa",
  olives: "olives",
  cheese: "fromage",
  canned: "conserves",
  cured: "charcuterie",
  processed: "produits industriels",
};

/** Every type mealsIn needs: a meal list without the cancellations would count removed meals. */
export const MEAL_TYPES = ["c.meal", "c.meal-cancel"];

/** Removed meal -> the entry that removed it. */
const cancelledIn = (entries: readonly JournalEntry[]) =>
  new Map(
    entries
      .filter((e) => e.type === "c.meal-cancel")
      .flatMap((e) => {
        const p = MealCancel.safeParse(e.payload);
        return p.success ? [[p.data.entryId, e.id] as const] : [];
      }),
  );

const allMealsIn = (entries: readonly JournalEntry[]) =>
  entries
    .filter((e) => e.type === "c.meal")
    .flatMap((e) => {
      const p = Meal.safeParse(e.payload);
      return p.success ? [{ id: e.id, at: p.data.eatenAt, meal: p.data }] : [];
    });

/** The valid meals among these entries, dated by when they were eaten, without those the patient removed. */
export function mealsIn(entries: readonly JournalEntry[]) {
  const cancelled = cancelledIn(entries);
  return allMealsIn(entries).filter((m) => !cancelled.has(m.id));
}

/** The meal rhythm the doctor had set by the end of each day. */
function rhythmOn(entries: readonly JournalEntry[]): (day: string) => MealRhythm {
  const set = entries
    .filter((e) => e.type === "c.settings-set" && e.source === "doctor")
    .flatMap((e) => {
      const p = Settings.safeParse(e.payload);
      return p.success ? [{ day: dayOf(e.submittedAt), rhythm: p.data.mealRhythm }] : [];
    });
  return (day) => set.filter((s) => s.day <= day).at(-1)?.rhythm ?? "usual";
}

export const inPeriod = (at: string, p: SummaryPeriod) => Date.parse(at) >= Date.parse(p.from) && Date.parse(at) <= Date.parse(p.to);

/** Facts only, each with the entries behind it. Logging coverage always comes with intake, so gaps stay visible. */
/**
 * `hygiene` names the hygiene items (data/clinical/nutrition/hygiene.yaml) so their line reads as the patient saw them.
 */
export function summarize(entries: readonly JournalEntry[], goals: readonly Goal[], period: SummaryPeriod, table: FoodTable, hygiene: ReadonlyMap<string, string> = new Map()): SummaryItem[] {
  const out: SummaryItem[] = [];
  const add = (kind: SummaryItem["kind"], messageKey: string, params: SummaryItem["params"], ids: EntryId[], priority = 0) => {
    if (ids.length) out.push({ zone: "zone-c", kind, messageKey, params, sourceEntryIds: [...new Set(ids)], priority });
  };
  const days = daysIn(period.from, period.to);

  const meals = mealsIn(entries).filter((m) => inPeriod(m.at, period));
  const rhythm = rhythmOn(entries);
  // One per slot and day, at most the day's expected number: extra entries must not hide a missing day.
  const coverage = daysBetween(period.from, period.to).map((day) => {
    const expected = MEALS_PER_DAY[rhythm(day)];
    const slots = new Set(meals.filter((m) => dayOf(m.at) === day && m.meal.slot !== "snack").map((m) => m.meal.slot)).size;
    return { expected, logged: Math.min(slots, expected), ramadan: rhythm(day) === "ramadan" };
  });
  const ramadanDays = coverage.filter((c) => c.ramadan).length;
  add(
    "adherence",
    "c.summary.meals",
    {
      logged: coverage.reduce((s, c) => s + c.logged, 0),
      expected: coverage.reduce((s, c) => s + c.expected, 0),
      ...(ramadanDays ? { ramadanDays } : {}),
    },
    meals.map((m) => m.id),
    1,
  );
  const cancelled = cancelledIn(entries);
  const removed = allMealsIn(entries).filter((m) => cancelled.has(m.id) && inPeriod(m.at, period));
  add("highlight", "c.summary.removed", { count: removed.length }, removed.map((m) => cancelled.get(m.id)!));

  for (const slot of MealSlot.options) {
    const of = meals.filter((m) => m.meal.slot === slot);
    const known = of.map((m) => ({ id: m.id, t: totalsOf([m.meal], table) })).filter(({ t }) => !t.incomplete.includes("carbs"));
    if (!known.length) continue;
    const range = formatRange({
      low: Math.min(...known.map(({ t }) => t.nutrients.carbs.low)),
      high: Math.max(...known.map(({ t }) => t.nutrients.carbs.high)),
    });
    add("trend", "c.summary.carbs", { slot, range, count: known.length, total: of.length }, known.map((k) => k.id));
  }

  const all = totalsOf(meals.map((m) => m.meal), table);
  const salt = (Object.entries(all.saltSources) as [SaltSource, number][]).sort((a, b) => b[1] - a[1]);
  const salty = meals.filter(({ meal }) => meal.saltAddedAtTable || Object.keys(totalsOf([meal], table).saltSources).length > 0);
  add(
    "trend",
    "c.summary.salt",
    { list: salt.map(([s, n]) => `${SALT_FR[s]} ${String(Math.round(n * 10) / 10).replace(".", ",")}`).join(", "), table: all.saltAddedAtTable },
    salty.map((m) => m.id),
  );

  for (const g of goals) {
    // The last tick of a day wins: entries are in submission order.
    const byDay = new Map<string, { id: EntryId; done: boolean }>();
    for (const e of entries.filter((x) => x.type === "c.checklist-tick")) {
      const p = ChecklistTick.safeParse(e.payload);
      if (p.success && p.data.goalId === g.id && p.data.day >= dayOf(period.from) && p.data.day <= dayOf(period.to))
        byDay.set(p.data.day, { id: e.id, done: p.data.done });
    }
    const last = [...byDay.values()];
    add("adherence", "c.summary.goal", { goal: g.text, done: last.filter((x) => x.done).length, answered: last.length, days }, last.map((x) => x.id));
  }

  const moves = entries
    .filter((e) => e.type === "c.activity")
    .flatMap((e) => {
      const p = ActivityInput.safeParse(e.payload);
      return p.success && inPeriod(p.data.doneAt, period) ? [{ id: e.id, a: p.data }] : [];
    });
  add(
    "trend",
    "c.summary.activity",
    { minutes: moves.reduce((s, m) => s + m.a.minutes, 0), days: new Set(moves.map((m) => dayOf(m.a.doneAt))).size },
    moves.map((m) => m.id),
  );

  const inDays = (day: string) => day >= dayOf(period.from) && day <= dayOf(period.to);
  const energy = new Map<string, { id: EntryId; e: EnergyInput }>();
  const reminders = new Map<string, { id: EntryId; done: boolean }>();
  const care = new Map<string, { id: EntryId; item: string; done: boolean }>();
  for (const x of entries) {
    const e = x.type === "c.energy" ? EnergyInput.safeParse(x.payload) : null;
    if (e?.success && inDays(e.data.day)) energy.set(e.data.day, { id: x.id, e: e.data });
    const r = x.type === "c.reminder-tick" ? ReminderTick.safeParse(x.payload) : null;
    const h = x.type === "c.hygiene" ? HygieneTick.safeParse(x.payload) : null;
    if (h?.success && inDays(h.data.day)) care.set(`${h.data.day} ${h.data.itemId}`, { id: x.id, item: h.data.itemId, done: h.data.done });
    if (r?.success && inDays(r.data.day)) reminders.set(`${r.data.day} ${r.data.reminderId}`, { id: x.id, done: r.data.done });
  }
  const noted = [...energy.values()];
  add(
    "trend",
    "c.summary.energy",
    {
      low: noted.filter((x) => x.e.energy === "low").length,
      medium: noted.filter((x) => x.e.energy === "medium").length,
      high: noted.filter((x) => x.e.energy === "high").length,
      poor: noted.filter((x) => x.e.sleep === "poor").length,
      answered: noted.length,
      days,
    },
    noted.map((x) => x.id),
  );
  const ticked = [...reminders.values()];
  const ticks = [...care.values()];
  const items = [...new Set(ticks.map((t) => t.item))];
  add(
    "adherence",
    "c.summary.hygiene",
    { list: items.map((i) => `« ${hygiene.get(i) ?? i} » ${ticks.filter((t) => t.item === i && t.done).length} j`).join(", "), days },
    ticks.map((t) => t.id),
  );
  add("adherence", "c.summary.reminders", { done: ticked.filter((x) => x.done).length, answered: ticked.length }, ticked.map((x) => x.id));
  return out;
}

/** The line as the doctor reads it (the clinic is in French). */
export function summaryTextFr(i: SummaryItem): string {
  const p = i.params;
  switch (i.messageKey) {
    case "c.summary.meals":
      return `Repas notés : ${p.logged} sur ${p.expected} attendus (${p.ramadanDays ? `2 par jour pendant ${p.ramadanDays} jour(s) de rythme Ramadan, 3 sinon` : "3 par jour"}). Les repas non notés sont inconnus.`;
    case "c.summary.carbs":
      return `Glucides estimés par ${SLOT_FR[p.slot as MealSlot]} : ${p.range} g (${p.count} chiffrés sur ${p.total} notés).`;
    case "c.summary.salt":
      return `Sources de sel notées (portions) : ${p.list || "aucune"}${p.table ? ` ; sel ajouté à table : ${p.table} repas` : ""}. Le sel de cuisson est inconnu.`;
    case "c.summary.goal":
      return `« ${p.goal} » : coché ${p.done} jour(s), ${p.answered} jour(s) renseigné(s) sur ${p.days}.`;
    case "c.summary.activity":
      return `Activité notée : ${p.minutes} min au total, sur ${p.days} jour(s).`;
    case "c.summary.removed":
      return `Repas retirés par le patient (notés par erreur) : ${p.count}. Ils restent dans le journal et ne sont pas comptés.`;
    case "c.summary.energy":
      return `Énergie notée par le patient : peu ${p.low} j, moyenne ${p.medium} j, beaucoup ${p.high} j ; mal dormi ${p.poor} j (${p.answered} jour(s) renseigné(s) sur ${p.days}).`;
    case "c.summary.hygiene":
      return `Hygiène cochée : ${p.list} (sur ${p.days} jour(s)).`;
    case "c.summary.reminders":
      return `Rappels : ${p.done} cochés sur ${p.answered} renseignés.`;
    default:
      return i.messageKey;
  }
}

export function reviewLines(items: readonly SummaryItem[], entries: readonly JournalEntry[]): ReviewLine[] {
  const at = new Map<string, string>(entries.map((e) => [e.id, e.occurredAt ?? e.submittedAt]));
  return items.map((i) => ({ text: summaryTextFr(i), sources: i.sourceEntryIds.map((id) => ({ id, at: at.get(id) ?? "" })) }));
}
