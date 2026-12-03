/** Tunisia is UTC+1 all year. */
const OFFSET = 3_600_000;

/** The Tunisian calendar day of an instant, e.g. "2026-12-02". */
export const dayOf = (iso: string) => new Date(Date.parse(iso) + OFFSET).toISOString().slice(0, 10);

/** The Tunisian calendar days a period touches, oldest first. */
export function daysBetween(from: string, to: string): string[] {
  const start = Date.parse(`${dayOf(from)}T00:00:00Z`);
  return Array.from({ length: daysIn(from, to) }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

/** The day before a calendar day. */
export const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** An instant at a Tunisian clock time on a calendar day, e.g. ("2026-12-02", 20) -> 19:00 UTC. */
export const atTunisianHour = (day: string, hour: number) => new Date(Date.parse(`${day}T00:00:00Z`) + (hour - 1) * 3_600_000).toISOString();

/** The start of the period of `days` whole Tunisian days that ends today. */
export const periodStart = (now: Date, days: number) =>
  atTunisianHour(new Date(Date.parse(`${dayOf(now.toISOString())}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10), 0);

/** Number of Tunisian calendar days a period touches, at least 1. */
export const daysIn = (from: string, to: string) =>
  Math.max(1, (Date.parse(`${dayOf(to)}T00:00:00Z`) - Date.parse(`${dayOf(from)}T00:00:00Z`)) / 86_400_000 + 1);
