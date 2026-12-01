import { describe, expect, it } from "vitest";
import { isModuleEnabled, ModuleId, Patient } from "@hk/contracts";
import { devPatientContext, devPatientContextWith } from "../src/index.js";

describe("dev patient context", () => {
  it("is a valid, simulated patient with every module on", () => {
    expect(Patient.parse(devPatientContext.patient).simulated).toBe(true);
    expect(devPatientContext.enabledModules).toEqual(ModuleId.options);
  });
  it("can switch modules off", () => {
    const ctx = devPatientContextWith(["a.daily-checkin"]);
    expect(isModuleEnabled(ctx, "a.daily-checkin")).toBe(true);
    expect(isModuleEnabled(ctx, "c.meal-log")).toBe(false);
  });
});
