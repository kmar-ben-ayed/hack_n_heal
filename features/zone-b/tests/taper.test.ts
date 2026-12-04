import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { Medication, PrescriptionSet, type Medication as Med } from "../contracts.js";
import { addDays, doseOn, dosesOn, taperDay, taperSteps, taperView, type PlanVersion } from "../domain/schedule.js";

/**
 * Taper cases from the med team (data/test-cases/*.yaml with a `plan.steps` list): the app must give the
 * doctor's dose on each expected date, nothing before the start and nothing after the last step.
 */
interface TaperCase {
  id: string;
  plan: { start_date: string; steps: { dose_mg: number; days: number }[] };
  expected: { date: string; dose_mg: number | null }[];
}
const DIR = fileURLToPath(new URL("../../../data/test-cases", import.meta.url));
const cases: { file: string; c: TaperCase }[] = readdirSync(DIR)
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => ({ file: f, c: parse(readFileSync(join(DIR, f), "utf8")) as TaperCase }))
  .filter(({ c }) => Array.isArray(c?.plan?.steps));

const ID = "00000000-0000-4000-8000-0000000000c1";
const fromCase = (c: TaperCase): Med =>
  Medication.parse({
    id: ID,
    name: "Prednisone",
    dose: `${c.plan.steps[0]!.dose_mg} mg`,
    schedule: { kind: "daily", times: ["08:00"] },
    startDate: c.plan.start_date,
    taper: { steps: c.plan.steps.map((s) => ({ dose: `${s.dose_mg} mg`, days: s.days })) },
  });

describe("taper cases from data/test-cases", () => {
  it("there is at least one taper case", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  for (const { file, c } of cases) {
    describe(`${file} (${c.id})`, () => {
      const m = fromCase(c);
      const total = c.plan.steps.reduce((n, s) => n + s.days, 0);
      const lastDay = addDays(c.plan.start_date, total - 1);

      it("gives the doctor's dose on every expected date", () => {
        for (const e of c.expected) expect(doseOn(m, e.date), e.date).toBe(e.dose_mg === null ? null : `${e.dose_mg} mg`);
      });

      it("the day before the start has no dose and says when it starts", () => {
        const before = addDays(c.plan.start_date, -1);
        expect(doseOn(m, before)).toBeNull();
        expect(taperDay(m, before)).toEqual({ kind: "before", startDate: c.plan.start_date });
        expect(dosesOn([{ entryId: "e", at: "2025-01-01T00:00:00.000Z", medications: [m] }], new Map(), before)).toEqual([]);
      });

      it("the last day still has the last step's dose; the day after, the plan has ended and gives no dose", () => {
        expect(doseOn(m, lastDay)).toBe(`${c.plan.steps.at(-1)!.dose_mg} mg`);
        const after = addDays(lastDay, 1);
        expect(doseOn(m, after)).toBeNull();
        expect(taperDay(m, after)).toEqual({ kind: "ended", lastDay });
        expect(dosesOn([{ entryId: "e", at: "2025-01-01T00:00:00.000Z", medications: [m] }], new Map(), after)).toEqual([]);
      });

      it("every day between start and end has exactly one of the doctor's step doses", () => {
        const written = new Set(c.plan.steps.map((s) => `${s.dose_mg} mg`));
        for (let d = c.plan.start_date; d <= lastDay; d = addDays(d, 1)) expect(written.has(doseOn(m, d)!), d).toBe(true);
      });
    });
  }
});

describe("taper calendar rules", () => {
  const pred: Med = {
    id: ID,
    name: "Prednisone",
    dose: "20 mg",
    schedule: { kind: "daily", times: ["08:00"] },
    startDate: "2026-12-01",
    taper: { steps: [{ dose: "20 mg", days: 3 }, { dose: "10 mg", days: 2 }] },
  };
  const mtx: Med = { id: "00000000-0000-4000-8000-00000000000a", name: "Méthotrexate", dose: "15 mg", schedule: { kind: "weekly", weekday: 0, time: "08:00" }, startDate: "2026-11-01" };
  const v: PlanVersion = { entryId: "e1", at: "2026-11-30T09:00:00.000Z", medications: [mtx, pred] };

  it("steps follow each other from the start date", () => {
    expect(taperSteps(pred)).toEqual([
      { dose: "20 mg", days: 3, from: "2026-12-01", to: "2026-12-03" },
      { dose: "10 mg", days: 2, from: "2026-12-04", to: "2026-12-05" },
    ]);
    expect(taperDay(pred, "2026-12-04")).toEqual({ kind: "step", dose: "10 mg", step: 2, steps: 2, dayInStep: 1, stepDays: 2 });
  });

  it("the dose of the day shows the step dose and which step it is; a weekly drug alongside is untouched", () => {
    // Sunday 6 December: the taper has ended, the weekly drug is still due.
    expect(dosesOn([v], new Map(), "2026-12-06").map((d) => `${d.name} ${d.dose}`)).toEqual(["Méthotrexate 15 mg"]);
    const d = dosesOn([v], new Map(), "2026-12-04");
    expect(d.map((x) => `${x.name} ${x.dose}`)).toEqual(["Prednisone 10 mg"]);
    expect(d[0]!.taper).toEqual({ step: 2, steps: 2 });
  });

  it("the calendar view lists the coming days, with no dose outside the doctor's steps", () => {
    const view = taperView(pred, "2026-12-04", 4);
    expect(view.endDate).toBe("2026-12-05");
    expect(view.next).toEqual([
      { day: "2026-12-04", dose: "10 mg" },
      { day: "2026-12-05", dose: "10 mg" },
      { day: "2026-12-06", dose: null },
      { day: "2026-12-07", dose: null },
    ]);
  });

  it("the plan schema refuses an empty taper, a step without dose or days, and an end date with a taper", () => {
    expect(PrescriptionSet.safeParse({ medications: [pred, mtx] }).success).toBe(true);
    expect(Medication.safeParse({ ...pred, taper: { steps: [] } }).success).toBe(false);
    expect(Medication.safeParse({ ...pred, taper: { steps: [{ dose: "", days: 3 }] } }).success).toBe(false);
    expect(Medication.safeParse({ ...pred, taper: { steps: [{ dose: "5 mg", days: 0 }] } }).success).toBe(false);
    expect(Medication.safeParse({ ...pred, endDate: "2026-12-10" }).success).toBe(false);
  });
});
