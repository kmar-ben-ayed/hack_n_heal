import type { ActivityItem, ModuleId } from "@hk/contracts";

/** One line of the home's "today" list, like a notification. Counts are facts, never a judgement. */
export interface FeedItem {
  kind: "checkin" | "weekly" | "reply" | "doses" | "glucose" | "meals" | "activity";
  zone: "a" | "b" | "c";
  /** The module screen it opens, or null when that screen is not available. */
  path: string | null;
  /** todo: nothing sent today; done: something sent today; info: news for the patient. */
  state: "todo" | "done" | "info";
  /** Entries of that kind sent today (or new replies, for "reply"). */
  count: number;
}

export interface WeekDay {
  /** Local day, yyyy-mm-dd. */
  key: string;
  date: Date;
  count: number;
  today: boolean;
}

export interface Dashboard {
  feed: FeedItem[];
  week: WeekDay[];
  activeDays: number;
  perZone: { zone: "a" | "b" | "c"; count: number }[];
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Which entry types each feed line counts, and the module that switches it on. */
const LINES: { kind: FeedItem["kind"]; module: ModuleId; types: string[] }[] = [
  { kind: "checkin", module: "a.daily-checkin", types: ["a.questionnaire-response"] },
  { kind: "doses", module: "b.dose-of-day", types: ["b.dose"] },
  { kind: "glucose", module: "a.glucose-postprandial", types: ["a.glucose-reading"] },
  { kind: "meals", module: "c.meal-log", types: ["c.meal"] },
  { kind: "activity", module: "c.activity", types: ["c.activity"] },
];

/**
 * The patient home, computed from what the patient sent (types and times only), the modules the doctor
 * switched on, and two facts from zone A (a weekly questionnaire is due, the doctor replied).
 * To-dos come first, then news, then what is already sent today.
 */
export function buildDashboard(input: {
  activity: ActivityItem[];
  enabled: readonly ModuleId[];
  paths: ReadonlyMap<ModuleId, string>;
  weeklyDue?: boolean;
  newReplies?: number;
  now?: Date;
}): Dashboard {
  const now = input.now ?? new Date();
  const today = dayKey(now);
  const byDay = new Map<string, ActivityItem[]>();
  for (const a of input.activity) {
    const k = dayKey(new Date(a.submittedAt));
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }
  const todays = byDay.get(today) ?? [];
  const on = (m: ModuleId) => input.enabled.includes(m);

  const feed: FeedItem[] = [];
  for (const l of LINES) {
    if (!on(l.module)) continue;
    const count = todays.filter((a) => l.types.includes(a.type)).length;
    feed.push({ kind: l.kind, zone: l.module[0] as FeedItem["zone"], path: input.paths.get(l.module) ?? null, state: count ? "done" : "todo", count });
  }
  if (input.weeklyDue && on("a.daily-checkin")) feed.push({ kind: "weekly", zone: "a", path: input.paths.get("a.daily-checkin") ?? null, state: "todo", count: 0 });
  if (input.newReplies && on("a.doctor-question"))
    feed.push({ kind: "reply", zone: "a", path: input.paths.get("a.doctor-question") ?? null, state: "info", count: input.newReplies });
  const order = { todo: 0, info: 1, done: 2 } as const;
  feed.sort((x, y) => order[x.state] - order[y.state]);

  const week: WeekDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = dayKey(d);
    week.push({ key, date: d, count: byDay.get(key)?.length ?? 0, today: key === today });
  }
  const weekKeys = new Set(week.map((w) => w.key));
  const inWeek = input.activity.filter((a) => weekKeys.has(dayKey(new Date(a.submittedAt))));
  const zones = (["a", "b", "c"] as const).filter((z) => input.enabled.some((m) => m.startsWith(`${z}.`)));

  return {
    feed,
    week,
    activeDays: week.filter((w) => w.count > 0).length,
    perZone: zones.map((zone) => ({ zone, count: inWeek.filter((a) => a.type.startsWith(`${zone}.`)).length })),
  };
}
