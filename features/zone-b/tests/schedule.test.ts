import { describe, expect, it } from "vitest";
import { PrescriptionSet, type Medication } from "../contracts.js";
import { adherence, dayOf, dosesOn, latestRecords, planFor, slotInstant, weekdayOf, type PlanVersion, type RecordEntry } from "../domain/schedule.js";

const MTX = "00000000-0000-4000-8000-00000000000a";
const FOL = "00000000-0000-4000-8000-00000000000b";
const PRED = "00000000-0000-4000-8000-00000000000c";
const mtx: Medication = { id: MTX, name: "Méthotrexate", dose: "15 mg", schedule: { kind: "weekly", weekday: 0, time: "08:00" }, shape: "round", color: "yellow", startDate: "2026-11-01" };
const fol: Medication = { id: FOL, name: "Acide folique", dose: "5 mg", schedule: { kind: "weekly", weekday: 3, time: "08:00" }, startDate: "2026-11-01" };
const pred: Medication = { id: PRED, name: "Prednisone", dose: "5 mg", schedule: { kind: "daily", times: ["20:00", "08:00"] }, startDate: "2026-12-01", endDate: "2026-12-04" };
const v1: PlanVersion = { entryId: "e1", at: "2026-11-01T09:00:00.000Z", medications: [mtx, fol, pred] };
const rec = (medicationId: string, slot: string, status: "taken" | "not-taken", at: string, entryId = at): RecordEntry => ({ entryId, at, record: { medicationId, slot, status } });

describe("zone B schedule: fixed rules from the doctor's plan", () => {
  it("Tunisian days and times (UTC+1)", () => {
    expect(dayOf("2026-12-02T23:30:00.000Z")).toBe("2026-12-03");
    expect(slotInstant("2026-12-06T08:00")).toBe("2026-12-06T07:00:00.000Z");
    expect(weekdayOf("2026-12-06")).toBe(0); // Sunday
  });

  it("weekly drugs on their weekday only, daily drugs at every time, within start and end dates", () => {
    const none = new Map();
    expect(dosesOn([v1], none, "2026-12-06").map((d) => d.name)).toEqual(["Méthotrexate"]); // Sunday, prednisone ended on the 4th
    expect(dosesOn([v1], none, "2026-12-02").map((d) => `${d.slot} ${d.name}`)).toEqual(["2026-12-02T08:00 Acide folique", "2026-12-02T08:00 Prednisone", "2026-12-02T20:00 Prednisone"]);
    expect(dosesOn([v1], none, "2026-12-05")).toEqual([]);
    expect(dosesOn([], none, "2026-12-02")).toEqual([]);
  });

  it("a new plan applies from the day it is saved; earlier days keep the plan of the time", () => {
    const v2: PlanVersion = { entryId: "e2", at: "2026-12-03T10:00:00.000Z", medications: [{ ...mtx, dose: "20 mg" }] };
    expect(planFor([v1, v2], "2026-12-02")?.entryId).toBe("e1");
    expect(planFor([v1, v2], "2026-12-03")?.entryId).toBe("e2");
    expect(planFor([v2], "2026-11-29")?.entryId).toBe("e2"); // before the first save: the first plan
    expect(dosesOn([v1, v2], new Map(), "2026-11-29")[0]!.dose).toBe("15 mg");
    expect(dosesOn([v1, v2], new Map(), "2026-12-06")[0]!.dose).toBe("20 mg");
  });

  it("the last answer for an intake counts; intakes without an answer stay 'unrecorded', never 'taken'", () => {
    const records = latestRecords([
      rec(MTX, "2026-11-29T08:00", "not-taken", "2026-11-29T09:00:00.000Z"),
      rec(MTX, "2026-11-29T08:00", "taken", "2026-11-29T18:00:00.000Z"),
      rec(PRED, "2026-12-01T08:00", "taken", "2026-12-01T08:10:00.000Z"),
      rec(PRED, "2026-12-01T20:00", "not-taken", "2026-12-01T21:00:00.000Z"),
    ]);
    const { lines, doses } = adherence([v1], records, "2026-11-29", new Date("2026-12-02T10:00:00.000Z"));
    expect(lines.find((l) => l.medicationId === MTX)).toMatchObject({ planned: 1, taken: 1, notTaken: 0, unrecorded: 0 });
    // 1st: 08:00 taken, 20:00 not taken; 2nd: 08:00 (07:00Z) passed, unanswered; 2nd 20:00 is still to come.
    expect(lines.find((l) => l.medicationId === PRED)).toMatchObject({ planned: 3, taken: 1, notTaken: 1, unrecorded: 1 });
    expect(lines.find((l) => l.medicationId === FOL)).toMatchObject({ planned: 1, unrecorded: 1 }); // Wednesday 2nd
    expect(doses[0]!.slot >= doses[doses.length - 1]!.slot).toBe(true); // newest first
  });

  it("the plan schema refuses bad times, duplicate ids and an end before the start", () => {
    expect(PrescriptionSet.safeParse({ medications: [mtx, fol] }).success).toBe(true);
    expect(PrescriptionSet.safeParse({ medications: [{ ...pred, schedule: { kind: "daily", times: ["8h"] } }] }).success).toBe(false);
    expect(PrescriptionSet.safeParse({ medications: [mtx, mtx] }).success).toBe(false);
    expect(PrescriptionSet.safeParse({ medications: [{ ...pred, endDate: "2026-11-30" }] }).success).toBe(false);
  });
});
