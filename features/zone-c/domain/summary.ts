import type { EntryId, JournalEntry, SummaryItem, SummaryPeriod } from "@hk/contracts";
import { ActivityInput, ChecklistTick, Meal, MealSlot, type Goal, type ReviewLine, type SaltSource } from "../contracts.js";
import { dayOf, daysIn } from "./day.js";
import type { FoodTable } from "./foods.js";
import { formatRange, totalsOf } from "./totals.js";

/** Three main meals a day: what "logged out of" means in the coverage line. */
export const MEALS_PER_DAY = 3;

const SLOT_FR: Record<MealSlot, string> = { breakfast: "petit-déjeuner", lunch: "déjeuner", dinner: "dîner", snack: "collation" };
const SALT_FR: Record<SaltSource, string> = {
  bread: "pain",
  harissa: "harissa",
  olives: "olives",
  cheese: "fromage",
  canned: "conserves",
  cured: "charcuterie",
  processed: "produits industriels",
};

/** The valid meals among these entries, dated by when they were eaten. */
export const mealsIn = (entries: readonly JournalEntry[]) =>
  entries
    .filter((e) => e.type === "c.meal")
    .flatMap((e) => {
      const p = Meal.safeParse(e.payload);
      return p.success ? [{ id: e.id, at: p.data.eatenAt, meal: p.data }] : [];
    });

export const inPeriod = (at: string, p: SummaryPeriod) => Date.parse(at) >= Date.parse(p.from) && Date.parse(at) <= Date.parse(p.to);

/** Facts only, each with the entries behind it. Logging coverage always comes with intake, so gaps stay visible. */
export function summarize(entries: readonly JournalEntry[], goals: readonly Goal[], period: SummaryPeriod, table: FoodTable): SummaryItem[] {
  const out: SummaryItem[] = [];
  const add = (kind: SummaryItem["kind"], messageKey: string, params: SummaryItem["params"], ids: EntryId[], priority = 0) => {
    if (ids.length) out.push({ zone: "zone-c", kind, messageKey, params, sourceEntryIds: [...new Set(ids)], priority });
  };
  const days = daysIn(period.from, period.to);

  const meals = mealsIn(entries).filter((m) => inPeriod(m.at, period));
  // One per slot and day: a second entry for the same lunch must not inflate the coverage.
  const logged = new Set(meals.filter((m) => m.meal.slot !== "snack").map((m) => `${dayOf(m.at)} ${m.meal.slot}`)).size;
  add("adherence", "c.summary.meals", { logged, expected: days * MEALS_PER_DAY }, meals.map((m) => m.id), 1);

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
  return out;
}

/** The line as the doctor reads it (the clinic is in French). */
export function summaryTextFr(i: SummaryItem): string {
  const p = i.params;
  switch (i.messageKey) {
    case "c.summary.meals":
      return `Repas notés : ${p.logged} sur ${p.expected} attendus (3 par jour). Les repas non notés sont inconnus.`;
    case "c.summary.carbs":
      return `Glucides estimés par ${SLOT_FR[p.slot as MealSlot]} : ${p.range} g (${p.count} chiffrés sur ${p.total} notés).`;
    case "c.summary.salt":
      return `Sources de sel notées (portions) : ${p.list || "aucune"}${p.table ? ` ; sel ajouté à table : ${p.table} repas` : ""}. Le sel de cuisson est inconnu.`;
    case "c.summary.goal":
      return `« ${p.goal} » : coché ${p.done} jour(s), ${p.answered} jour(s) renseigné(s) sur ${p.days}.`;
    case "c.summary.activity":
      return `Activité notée : ${p.minutes} min au total, sur ${p.days} jour(s).`;
    default:
      return i.messageKey;
  }
}

export function reviewLines(items: readonly SummaryItem[], entries: readonly JournalEntry[]): ReviewLine[] {
  const at = new Map<string, string>(entries.map((e) => [e.id, e.occurredAt ?? e.submittedAt]));
  return items.map((i) => ({ text: summaryTextFr(i), sources: i.sourceEntryIds.map((id) => ({ id, at: at.get(id) ?? "" })) }));
}
