import type { AdherenceLine, Dose, DoseRecord, Medication, MissedRule, TaperDay, TaperStepView, TaperView } from "../contracts.js";

/** Tunisia is UTC+1 all year. */
const OFFSET = 3_600_000;
const DAY_MS = 86_400_000;

/** The Tunisian calendar day of an instant, e.g. "2026-12-03". */
export const dayOf = (iso: string) => new Date(Date.parse(iso) + OFFSET).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** 0 = Sunday ... 6 = Saturday. */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
/** "2026-12-06T08:00" (Tunisian time) as an instant. */
export const slotInstant = (slot: string) => new Date(Date.parse(`${slot}:00Z`) - OFFSET).toISOString();

/** A saved plan: the doctor's medications from the moment they saved it. */
export interface PlanVersion {
  entryId: string;
  at: string;
  medications: Medication[];
}
/** A patient's answer, with the entry it comes from. */
export interface RecordEntry {
  entryId: string;
  at: string;
  record: DoseRecord;
}

/**
 * The plan that applies on a day: the last one saved on or before that day. Days before the first save
 * follow the first plan (its start dates say from when).
 */
export function planFor(versions: readonly PlanVersion[], day: string): PlanVersion | null {
  let found: PlanVersion | null = null;
  for (const v of versions) if (dayOf(v.at) <= day) found = v;
  return found ?? versions[0] ?? null;
}

/** The taper's steps with their dates: the first starts on the drug's start date, each follows the one before. */
export function taperSteps(m: Medication): TaperStepView[] {
  if (!m.taper) return [];
  let from = m.startDate;
  return m.taper.steps.map((s) => {
    const step = { dose: s.dose, days: s.days, from, to: addDays(from, s.days - 1) };
    from = addDays(from, s.days);
    return step;
  });
}

/** Where a day falls in the doctor's taper. Only the doctor's steps give a dose; outside them there is none. */
export function taperDay(m: Medication, day: string): TaperDay | null {
  const steps = taperSteps(m);
  if (!steps.length) return null;
  if (day < m.startDate) return { kind: "before", startDate: m.startDate };
  const i = steps.findIndex((s) => s.from <= day && day <= s.to);
  if (i < 0) return { kind: "ended", lastDay: steps[steps.length - 1]!.to };
  const s = steps[i]!;
  const dayInStep = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${s.from}T00:00:00Z`)) / DAY_MS) + 1;
  return { kind: "step", dose: s.dose, step: i + 1, steps: steps.length, dayInStep, stepDays: s.days };
}

/** The doctor's dose for that day: the step's dose for a taper, the plan's dose otherwise; null if not on that day. */
export function doseOn(m: Medication, day: string): string | null {
  if (!active(m, day)) return null;
  const t = taperDay(m, day);
  return t ? (t.kind === "step" ? t.dose : null) : m.dose;
}

/** A taper as the patient's calendar shows it, from a given day. */
export function taperView(m: Medication, day: string, nextDays = 14): TaperView {
  const steps = taperSteps(m);
  return {
    medicationId: m.id,
    name: m.name,
    ...(m.shape && { shape: m.shape }),
    ...(m.color && { color: m.color }),
    ...(m.note && { note: m.note }),
    schedule: m.schedule,
    startDate: m.startDate,
    endDate: steps[steps.length - 1]!.to,
    steps,
    today: taperDay(m, day)!,
    next: Array.from({ length: nextDays }, (_, i) => {
      const d = addDays(day, i);
      return { day: d, dose: doseOn(m, d) };
    }),
  };
}

const active = (m: Medication, day: string) => {
  if (m.startDate > day) return false;
  if (m.taper) return taperDay(m, day)?.kind === "step";
  return !m.endDate || day <= m.endDate;
};
const timesOn = (m: Medication, day: string): string[] =>
  m.schedule.kind === "daily" ? [...m.schedule.times].sort() : m.schedule.weekday === weekdayOf(day) ? [m.schedule.time] : [];

/** The answer per drug and intake. The API takes one answer per intake; were there several, the last counts. */
export function latestRecords(records: readonly RecordEntry[]): Map<string, RecordEntry> {
  const byKey = new Map<string, RecordEntry>();
  for (const r of [...records].sort((a, b) => a.at.localeCompare(b.at))) byKey.set(`${r.record.medicationId}|${r.record.slot}`, r);
  return byKey;
}

/** Every planned intake of a day, in time order, with the patient's answer if there is one. */
export function dosesOn(versions: readonly PlanVersion[], records: Map<string, RecordEntry>, day: string): Dose[] {
  const plan = planFor(versions, day);
  if (!plan) return [];
  return plan.medications
    .filter((m) => active(m, day))
    .flatMap((m) =>
      timesOn(m, day).map((time): Dose => {
        const slot = `${day}T${time}`;
        const r = records.get(`${m.id}|${slot}`);
        const t = taperDay(m, day);
        return {
          medicationId: m.id,
          name: m.name,
          dose: t?.kind === "step" ? t.dose : m.dose,
          ...(t?.kind === "step" && { taper: { step: t.step, steps: t.steps } }),
          ...(m.shape && { shape: m.shape }),
          ...(m.color && { color: m.color }),
          ...(m.note && { note: m.note }),
          slot,
          at: slotInstant(slot),
          status: r?.record.status ?? "unrecorded",
          ...(r && { recordedAt: r.at }),
        };
      }),
    )
    .sort((a, b) => a.slot.localeCompare(b.slot) || a.name.localeCompare(b.name));
}

/** Is this intake planned (so the patient may answer for it)? */
export const isPlanned = (versions: readonly PlanVersion[], record: DoseRecord) =>
  dosesOn(versions, new Map(), record.slot.slice(0, 10)).some((d) => d.medicationId === record.medicationId && d.slot === record.slot);

/**
 * Intakes whose time has passed, from `fromDay` to now, and the count per drug. An intake without an
 * answer is "unrecorded": never counted as taken.
 */
export function adherence(versions: readonly PlanVersion[], records: Map<string, RecordEntry>, fromDay: string, now: Date): { lines: AdherenceLine[]; doses: Dose[] } {
  const today = dayOf(now.toISOString());
  const doses: Dose[] = [];
  for (let day = fromDay; day <= today; day = addDays(day, 1)) doses.push(...dosesOn(versions, records, day).filter((d) => Date.parse(d.at) <= now.getTime()));
  const lines = new Map<string, AdherenceLine>();
  for (const d of doses) {
    const l = lines.get(d.medicationId) ?? { medicationId: d.medicationId, name: d.name, dose: d.dose, planned: 0, taken: 0, notTaken: 0, unsure: 0, unrecorded: 0 };
    l.name = d.name;
    l.dose = d.dose;
    l.planned++;
    if (d.status === "taken") l.taken++;
    else if (d.status === "not-taken") l.notTaken++;
    else if (d.status === "unsure") l.unsure++;
    else l.unrecorded++;
    lines.set(d.medicationId, l);
  }
  return { lines: [...lines.values()], doses: doses.reverse() };
}

/**
 * Missed intakes of one drug over the rule's window (today and the days before), counting only intakes whose
 * time has passed. "Not taken", "not sure" and "no answer" all count: a missing answer is never good news.
 */
export function missedCount(
  versions: readonly PlanVersion[],
  records: Map<string, RecordEntry>,
  medicationId: string,
  rule: MissedRule,
  now: Date,
): { missed: number; notTakenEntryIds: string[] } {
  const today = dayOf(now.toISOString());
  const { doses } = adherence(versions, records, addDays(today, -(rule.windowDays - 1)), now);
  const mine = doses.filter((d) => d.medicationId === medicationId && d.status !== "taken");
  const ids = mine.flatMap((d) => (d.status === "not-taken" || d.status === "unsure" ? [records.get(`${d.medicationId}|${d.slot}`)?.entryId].filter((x): x is string => !!x) : []));
  return { missed: mine.length, notTakenEntryIds: ids };
}
