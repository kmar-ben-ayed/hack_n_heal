import { describe, expect, it } from "vitest";
import { escalate, evaluate, type ThresholdRule } from "../src/index.js";

const rule: ThresholdRule = {
  id: "demo-glucose-pp",
  metric: "glucose-postprandial-mg-dl",
  bands: [
    { above: 180, level: 2 },
    { below: 70, level: 2 },
    { below: 54, level: 3 },
  ],
  levelIfMissing: 1,
  setBy: "reviewed-default",
};
const base = {
  zone: "zone-a" as const,
  patientId: "00000000-0000-4000-8000-000000000001" as never,
  ruleId: rule.id,
  sourceEntryIds: [],
};
const check = (value: number | null) =>
  evaluate({ ...base, observation: { metric: rule.metric, value } }, rule);

describe("escalation ladder", () => {
  it("never goes down", () => {
    expect(escalate(2, 1)).toBe(2);
    expect(escalate(1, 3)).toBe(3);
  });
  it("in range is recorded only", () => expect(check(120).level).toBe(0));
  it("above the doctor's limit says contact your doctor", () => {
    const d = check(260);
    expect(d.level).toBe(2);
    expect(d.messageKey).toBe("safety.contact-doctor-today");
    expect(d.notifyDoctor).toBe(true);
  });
  it("the most severe matching band wins", () => expect(check(50).level).toBe(3));
  it("missing value escalates, never stays at 0", () => expect(check(null).level).toBeGreaterThan(0));
});
