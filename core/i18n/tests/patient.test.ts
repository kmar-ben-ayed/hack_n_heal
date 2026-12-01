import { describe, expect, it } from "vitest";
import { PATIENT_STRINGS } from "../src/index.js";

describe("patient strings", () => {
  it("exist in every language for every key", () => {
    const keys = Object.keys(PATIENT_STRINGS.fr).sort();
    for (const loc of ["ar", "ar-TN"] as const) {
      expect(Object.keys(PATIENT_STRINGS[loc]).sort()).toEqual(keys);
      for (const k of keys) expect(PATIENT_STRINGS[loc][k as keyof typeof PATIENT_STRINGS.fr]).not.toBe("");
    }
  });
});
