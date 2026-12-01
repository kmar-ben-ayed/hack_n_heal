import { describe, expect, it } from "vitest";
import {
  AlertCandidate,
  EntryId,
  JournalEntry,
  ModuleId,
  Patient,
  PatientModules,
  SummaryItem,
  ThresholdRule,
} from "../src/index.js";

const patientId = "11111111-1111-4111-8111-111111111111";
const entryId = "33333333-3333-4333-8333-333333333333";
const t = "2026-01-05T20:00:00.000Z";

const valid = {
  journal: { id: entryId, patientId, zone: "zone-a", type: "a.daily-checkin", payload: { fatigue: 7 }, submittedAt: t, recordedAt: t, source: "patient" },
  summary: { zone: "zone-a", kind: "highlight", messageKey: "a.summary.fatigue-streak", params: { days: 6 }, sourceEntryIds: [entryId] },
  alert: { zone: "zone-a", patientId, ruleId: "r1", observation: { metric: "glucose-postprandial-mg-dl", value: 250 }, sourceEntryIds: [entryId] },
  rule: { id: "r1", metric: "glucose-postprandial-mg-dl", bands: [{ above: 180, level: 2 }], levelIfMissing: 1, setBy: "doctor" },
  patient: { id: patientId, displayName: "Fictif", ageBand: "adult", locale: "fr", profiles: ["lupus", "corticotherapy"], doctorId: "d0c70000-0000-4000-8000-000000000001", simulated: true },
  modules: { patientId, enabled: ["a.daily-checkin", "b.dose-of-day"] },
};

describe("contracts v1 accept valid examples", () => {
  it("JournalEntry", () => expect(JournalEntry.parse(valid.journal).inputMode).toBe("form"));
  it("SummaryItem", () => expect(() => SummaryItem.parse(valid.summary)).not.toThrow());
  it("AlertCandidate", () => expect(() => AlertCandidate.parse(valid.alert)).not.toThrow());
  it("ThresholdRule", () => expect(() => ThresholdRule.parse(valid.rule)).not.toThrow());
  it("Patient", () => expect(() => Patient.parse(valid.patient)).not.toThrow());
  it("PatientModules", () => expect(() => PatientModules.parse(valid.modules)).not.toThrow());
});

describe("contracts v1 reject what the safety rules forbid", () => {
  it("a journal type without a zone prefix", () =>
    expect(() => JournalEntry.parse({ ...valid.journal, type: "checkin" })).toThrow());
  it("a summary item with no source entries (every claim must be traceable)", () =>
    expect(() => SummaryItem.parse({ ...valid.summary, sourceEntryIds: [] })).toThrow());
  it("a rule where missing data stays at level 0 (missing info escalates)", () =>
    expect(() => ThresholdRule.parse({ ...valid.rule, levelIfMissing: 0 })).toThrow());
  it("a threshold band with no bound", () =>
    expect(() => ThresholdRule.parse({ ...valid.rule, bands: [{ level: 2 }] })).toThrow());
  it("a patient with no doctor-declared profile", () =>
    expect(() => Patient.parse({ ...valid.patient, profiles: [] })).toThrow());
  it("an unknown module id", () =>
    expect(() => PatientModules.parse({ ...valid.modules, enabled: ["a.diagnosis"] })).toThrow());
  it("an alert level outside 0-3", () =>
    expect(() => ThresholdRule.parse({ ...valid.rule, bands: [{ above: 1, level: 4 }] })).toThrow());
});

describe("module ids", () => {
  it("are all prefixed by their owning zone", () =>
    expect(ModuleId.options.every((m) => /^[abc]\./.test(m))).toBe(true));
  it("entry ids must be uuids", () => expect(() => EntryId.parse("x")).toThrow());
});

import { routesFor, type ZoneManifest } from "../src/index.js";

describe("routesFor", () => {
  const zone = (id: "zone-a" | "zone-c", enabled: boolean): ZoneManifest => ({
    id, enabled, profiles: [], ageBands: [],
    patientRoutes: [
      { path: "/checkin", titleKey: "x", moduleId: "a.daily-checkin", component: null },
      { path: "/meals", titleKey: "y", moduleId: "c.meal-log", component: null },
    ],
    clinicRoutes: [],
  });
  it("mounts only enabled zones and modules the doctor switched on", () => {
    const r = routesFor([zone("zone-a", true), zone("zone-c", false)], ["a.daily-checkin"], "patient");
    expect(r.map((x) => `${x.zone}${x.route.path}`)).toEqual(["zone-a/checkin"]);
  });
});
