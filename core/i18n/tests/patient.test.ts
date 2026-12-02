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

import { MODULE_LABELS, t } from "../src/index.js";

describe("module names for patients", () => {
  it("exist in every language and drop the doctor's notes", () => {
    for (const loc of ["fr", "ar", "ar-TN"] as const) for (const v of Object.values(MODULE_LABELS[loc])) expect(v).not.toBe("");
    expect(MODULE_LABELS.fr["a.nocturnal-hypo"]).toBe("Hypoglycémies nocturnes");
  });
  it("fill in numbers", () => {
    expect(t("fr", "home.today-count", { n: 5 })).toContain("5 rubriques");
  });
});
