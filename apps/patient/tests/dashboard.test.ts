import { describe, expect, it } from "vitest";
import type { ModuleId } from "@hk/contracts";
import { buildDashboard } from "../src/lib/dashboard";

const now = new Date(2026, 11, 4, 15, 0);
const at = (daysAgo: number, h = 10) => new Date(2026, 11, 4 - daysAgo, h).toISOString();
const paths = new Map<ModuleId, string>([["a.daily-checkin", "a/checkin"], ["b.dose-of-day", "b/today"], ["a.doctor-question", "a/question"]]);

describe("patient home dashboard", () => {
  it("lists to-dos first, then news, then what was sent today", () => {
    const d = buildDashboard({
      activity: [{ type: "b.dose", submittedAt: at(0) }],
      enabled: ["a.daily-checkin", "b.dose-of-day", "a.doctor-question"],
      paths,
      newReplies: 1,
      weeklyDue: true,
      now,
    });
    expect(d.feed.map((f) => [f.kind, f.state])).toEqual([
      ["checkin", "todo"],
      ["weekly", "todo"],
      ["reply", "info"],
      ["doses", "done"],
    ]);
    expect(d.feed.find((f) => f.kind === "doses")).toMatchObject({ count: 1, path: "b/today" });
  });

  it("shows only lines whose module the doctor switched on", () => {
    const d = buildDashboard({ activity: [], enabled: ["c.meal-log"], paths, newReplies: 2, weeklyDue: true, now });
    expect(d.feed.map((f) => f.kind)).toEqual(["meals"]);
    expect(d.feed[0]!.path).toBeNull();
  });

  it("counts the last 7 days, today last, and entries per zone", () => {
    const d = buildDashboard({
      activity: [
        { type: "a.questionnaire-response", submittedAt: at(0) },
        { type: "a.glucose-reading", submittedAt: at(2) },
        { type: "b.dose", submittedAt: at(2) },
        { type: "c.meal", submittedAt: at(9) }, // older than the week
      ],
      enabled: ["a.daily-checkin", "b.dose-of-day", "c.meal-log"],
      paths,
      now,
    });
    expect(d.week).toHaveLength(7);
    expect(d.week.at(-1)).toMatchObject({ today: true, count: 1 });
    expect(d.week.at(-3)!.count).toBe(2);
    expect(d.activeDays).toBe(2);
    expect(d.perZone).toEqual([
      { zone: "a", count: 2 },
      { zone: "b", count: 1 },
      { zone: "c", count: 0 },
    ]);
  });
});
