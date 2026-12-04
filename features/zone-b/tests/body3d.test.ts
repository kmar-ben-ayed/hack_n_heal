import { describe, expect, it } from "vitest";
import { INJECTION_AREAS } from "../contracts.js";
import { DEFAULT_AVATAR, type AvatarParams } from "../domain/avatar.js";
import { areaAt, BODY_TARGETS, bodyPositions, decodeBase64, morphWeights, parseBody, sliceWidth } from "../domain/body3d.js";
import { BODY_BIN_BASE64 } from "../patient/body3d/bodyData.js";

const data = parseBody(decodeBase64(BODY_BIN_BASE64));
const at = (p: Partial<AvatarParams>) => ({ ...DEFAULT_AVATAR, ...p });
const height = (pos: Float32Array) => {
  let lo = Infinity, hi = -Infinity;
  for (let i = 2; i < pos.length; i += 3) (lo = Math.min(lo, pos[i]!)), (hi = Math.max(hi, pos[i]!));
  return hi - lo;
};

describe("3D injection body (B9)", () => {
  it("reads the baked body: one shared shape of triangles, a woman's and a man's body with every target", () => {
    expect(data.vertexCount).toBeGreaterThan(10_000);
    expect(data.index.length % 3).toBe(0);
    expect(Math.max(...data.index)).toBeLessThan(data.vertexCount);
    for (const sex of ["female", "male"] as const) {
      expect(data.sexes[sex].base).toHaveLength(data.vertexCount * 3);
      for (const t of BODY_TARGETS) expect(data.sexes[sex].targets[t]).toHaveLength(data.vertexCount * 3);
      expect(data.sexes[sex].areas.map((a) => a.area).sort()).toEqual([...INJECTION_AREAS].sort());
    }
  });

  it("is drawn broader for a heavier patient and with a child's shape under 150 cm", () => {
    const belly = (p: Partial<AvatarParams>) => sliceWidth(data, bodyPositions(data, at(p)), 0.05, 0.12);
    expect(belly({ weightKg: 95 })).toBeGreaterThan(belly({ weightKg: 65 }));
    expect(belly({ weightKg: 48 })).toBeLessThan(belly({ weightKg: 65 }));
    expect(morphWeights(at({ heightCm: 120, weightKg: 23 })).child).toBeGreaterThan(0.8);
    expect(morphWeights(at({ heightCm: 165 })).child).toBe(0);
    // A taller adult is drawn taller (the camera then frames the whole body).
    expect(height(bodyPositions(data, at({ heightCm: 185 })))).toBeGreaterThan(height(bodyPositions(data, at({ heightCm: 155 }))));
  });

  it("stays a sound body for extreme or out-of-range values", () => {
    for (const heightCm of [50, 100, 150, 220, 300])
      for (const weightKg of [5, 40, 90, 250, 400])
        for (const sex of ["female", "male"] as const) {
          const w = morphWeights({ heightCm, weightKg, sex, skin: "medium" });
          for (const v of Object.values(w)) expect(v >= 0 && v <= 1).toBe(true);
          const pos = bodyPositions(data, { heightCm, weightKg, sex, skin: "medium" });
          expect(pos.every(Number.isFinite)).toBe(true);
          expect(height(pos)).toBeGreaterThan(0.8);
          expect(height(pos)).toBeLessThan(2.6);
        }
  });

  it("finds each area at its own centre, keeps the patient's left on +x, and nothing on the head", () => {
    for (const sex of ["female", "male"] as const)
      for (const a of data.sexes[sex].areas) {
        const seg = data.segment[a.anchor]!;
        expect(areaAt(data, sex, a.center, seg)).toBe(a.area);
        expect(Math.sign(a.center[0])).toBe(a.area.endsWith("-left") ? 1 : -1);
        // Belly areas sit in front (-y) and well away from the navel; buttock areas behind.
        if (a.area.startsWith("abdomen")) expect(a.center[1]).toBeLessThan(0), expect(Math.abs(a.center[0])).toBeGreaterThan(0.05);
        if (a.area.startsWith("buttock")) expect(a.center[1]).toBeGreaterThan(0);
        expect(areaAt(data, sex, a.center, 5)).toBeNull();
      }
  });
});
