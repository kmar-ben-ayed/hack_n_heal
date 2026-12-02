import { describe, expect, it } from "vitest";
import { describeReadingFr, formatGL, GlucoseReadingInput, toMgDl, type GlucoseReading } from "../glucose.js";
import { glucoseFacts } from "../server/glucoseSummary.js";

describe("glucose values", () => {
  it("accepts g/L (with a comma) or mg/dL and stores mg/dL", () => {
    expect(toMgDl("1,20", "g/L")).toBe(120);
    expect(toMgDl("0.95", "g/L")).toBe(95);
    expect(toMgDl("182", "mg/dL")).toBe(182);
    expect(toMgDl("abc", "mg/dL")).toBeNull();
    expect(toMgDl("", "g/L")).toBeNull();
    expect(formatGL(120)).toBe("1,20");
  });

  it("refuses implausible values and an after-meal reading without its delay", () => {
    const base = { measuredAt: "2026-12-02T12:00:00.000Z", context: "fasting" as const };
    expect(GlucoseReadingInput.safeParse({ ...base, valueMgDl: 95 }).success).toBe(true);
    expect(GlucoseReadingInput.safeParse({ ...base, valueMgDl: 1200 }).success).toBe(false); // typed 12 g/L as mg/dL x100
    expect(GlucoseReadingInput.safeParse({ ...base, valueMgDl: 5 }).success).toBe(false);
    expect(GlucoseReadingInput.safeParse({ ...base, valueMgDl: 160, context: "after-meal" }).success).toBe(false);
  });

  it("describes a reading for the doctor without judging it", () => {
    const text = describeReadingFr({ valueMgDl: 182, measuredAt: "2026-12-02T13:00:00.000Z", context: "after-meal", minutesAfterMeal: 120, meal: "lunch" });
    expect(text).toBe("182 mg/dL (1,82 g/L) · après repas · 120 min après le déjeuner");
  });
});

describe("glucose lines in the overview", () => {
  const r = (id: number, v: number, day: number, context: GlucoseReading["context"]): GlucoseReading => ({
    entryId: `00000000-0000-4000-8000-00000000000${id}`,
    submittedAt: `2026-12-0${day}T12:00:00.000Z`,
    measuredAt: `2026-12-0${day}T12:00:00.000Z`,
    valueMgDl: v,
    context,
    ...(context === "after-meal" ? { minutesAfterMeal: 120 } : {}),
  });

  it("gives count, range and average per context, citing the readings", () => {
    const lines = glucoseFacts([r(1, 160, 1, "after-meal"), r(2, 210, 3, "after-meal"), r(3, 98, 2, "fasting")]);
    expect(lines.map((l) => l.text_fr)).toEqual([
      "Glycémie après repas : 2 mesure(s) du 01/12 au 03/12, de 160 à 210 mg/dL, moyenne 185 mg/dL.",
      "Glycémie à jeun : 1 mesure(s) le 02/12, de 98 à 98 mg/dL, moyenne 98 mg/dL.",
    ]);
    expect(lines[0]!.entryIds).toHaveLength(2);
  });
});
