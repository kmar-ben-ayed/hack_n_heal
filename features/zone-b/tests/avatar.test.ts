import { describe, expect, it } from "vitest";
import { INJECTION_AREAS } from "../contracts.js";
import { avatarHair, avatarShape, buildFactor, DEFAULT_AVATAR, headsTall, VIEWBOX, viewOf, type AvatarParams } from "../domain/avatar.js";

const at = (p: Partial<AvatarParams>) => avatarShape({ ...DEFAULT_AVATAR, ...p });
const spot = (p: Partial<AvatarParams>, view: "front" | "back", area: string) => at(p).spots[view].find((s) => s.area === area)!;
const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe("injection avatar (B9)", () => {
  it("is drawn broader for a heavier patient of the same height, slimmer for a taller one of the same weight", () => {
    expect(buildFactor(165, 90)).toBeGreaterThan(buildFactor(165, 65));
    expect(buildFactor(185, 65)).toBeLessThan(buildFactor(165, 65));
    expect(spot({ weightKg: 95 }, "front", "abdomen-left").cx).toBeGreaterThan(spot({ weightKg: 60 }, "front", "abdomen-left").cx);
    expect(spot({ weightKg: 95 }, "back", "buttock-right").cx).toBeGreaterThan(spot({ weightKg: 60 }, "back", "buttock-right").cx);
  });

  it("stays inside its box for extreme or out-of-range values", () => {
    for (const heightCm of [50, 90, 120, 165, 220, 300])
      for (const weightKg of [5, 15, 40, 70, 150, 250, 400])
        for (const sex of ["female", "male"] as const) {
          const s = at({ heightCm, weightKg, sex });
          const xs: number[] = [], ys: number[] = [];
          for (const d of [s.torso, s.neck, s.shorts, s.top?.front ?? "", s.top?.back ?? "", ...s.arms, ...s.legs]) numbers(d).forEach((n, i) => (i % 2 ? ys : xs).push(n));
          for (const v of [...s.spots.front, ...s.spots.back]) xs.push(v.cx - v.rx, v.cx + v.rx), ys.push(v.cy - v.ry, v.cy + v.ry);
          expect(xs.every((x) => Number.isFinite(x) && x >= 0 && x <= VIEWBOX.width), `${heightCm}/${weightKg}/${sex}`).toBe(true);
          expect(ys.every((y) => Number.isFinite(y) && y >= 0 && y <= VIEWBOX.height), `${heightCm}/${weightKg}/${sex}`).toBe(true);
        }
  });

  it("keeps the patient's own right and left: their right is on the screen's left from the front, on the right from the back", () => {
    for (const p of [{}, { sex: "male" as const, weightKg: 110 }, { heightCm: 110, weightKg: 19 }]) {
      expect(spot(p, "front", "arm-right").cx).toBeLessThan(100);
      expect(spot(p, "front", "abdomen-right").cx).toBeLessThan(100);
      expect(spot(p, "front", "thigh-right").cx).toBeLessThan(100);
      expect(spot(p, "back", "arm-right").cx).toBeGreaterThan(100);
      expect(spot(p, "back", "buttock-right").cx).toBeGreaterThan(100);
    }
  });

  it("shows every injection area once, on the side it belongs to, and the areas do not overlap", () => {
    const s = at({});
    const shown = [...s.spots.front.map((x) => [x.area, "front"]), ...s.spots.back.map((x) => [x.area, "back"])];
    for (const a of INJECTION_AREAS) expect(shown.some(([area, v]) => area === a && v === viewOf(a))).toBe(true);
    for (const view of ["front", "back"] as const) {
      const list = s.spots[view];
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]!, b = list[j]!;
          const apart = Math.abs(a.cx - b.cx) >= a.rx + b.rx || Math.abs(a.cy - b.cy) >= a.ry + b.ry;
          expect(apart, `${a.area} / ${b.area}`).toBe(true);
        }
    }
  });

  it("draws a child's height with a larger head, and the body by sex", () => {
    expect(headsTall(110)).toBeLessThan(headsTall(170));
    expect(at({ heightCm: 110, weightKg: 19 }).head.ry).toBeGreaterThan(at({}).head.ry);
    const f = at({ sex: "female" }), m = at({ sex: "male" });
    expect(f.top).not.toBeNull();
    expect(m.top).toBeNull();
    // Shoulders broader than hips for the male drawing, the other way round for the female one.
    expect(spot({ sex: "male" }, "front", "arm-right").cx).toBeLessThan(spot({ sex: "female" }, "front", "arm-right").cx);
    expect(spot({ sex: "female" }, "back", "buttock-left").cx).toBeLessThan(spot({ sex: "male" }, "back", "buttock-left").cx);
    expect(avatarHair(f.head, "female", "front").behind).not.toBeNull();
    expect(avatarHair(m.head, "male", "front").behind).toBeNull();
  });
});
