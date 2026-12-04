import { afterEach, describe, expect, it } from "vitest";
import { clearZoneACaches } from "../patient/storage.js";

class MemoryStorage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const g = globalThis as { localStorage?: unknown };
afterEach(() => delete g.localStorage);

describe("logout on a shared device", () => {
  it("removes zone A's drafts and history copies, keeps unsent answers and other keys", async () => {
    const ls = new MemoryStorage();
    g.localStorage = ls;
    ls.setItem("hk.zone-a.draft.p1.a.daily-checkin", "{}");
    ls.setItem("hk.zone-a.history.p1", "[]");
    ls.setItem("hk.zone-a.outbox.p1", "[1]");
    ls.setItem("hk.zone-c.alarms-off", "[]");
    expect(await clearZoneACaches()).toBe(2);
    expect(ls.getItem("hk.zone-a.draft.p1.a.daily-checkin")).toBeNull();
    expect(ls.getItem("hk.zone-a.history.p1")).toBeNull();
    expect(ls.getItem("hk.zone-a.outbox.p1")).toBe("[1]");
    expect(ls.getItem("hk.zone-c.alarms-off")).toBe("[]");
  });
});
