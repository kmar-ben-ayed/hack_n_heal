import { describe, expect, it } from "vitest";
import { readAloudEngine, readableText, setReadAloudEngine, speechLanguage } from "../src/index.js";

describe("read-aloud (K8)", () => {
  it("uses the French voice for French and the Arabic voice for Arabic and Darija", () => {
    expect(speechLanguage("fr")).toBe("fr-FR");
    expect(speechLanguage("ar")).toBe("ar");
    expect(speechLanguage("ar-TN")).toBe("ar");
  });
  it("reads the lines in order, skipping empty ones and symbols, with a pause after each", () => {
    expect(readableText(["Bonjour Leïla", null, "", "• Prednisone 10 mg ›", "Prise faite ?"])).toBe("Bonjour Leïla. Prednisone 10 mg. Prise faite ?");
    expect(readableText(["مرحبا", "هل أخذت الدواء؟"])).toBe("مرحبا. هل أخذت الدواء؟");
  });
  it("has no engine until the app registers one", () => {
    expect(readAloudEngine()).toBeNull();
    const e = { speak: () => undefined, stop: () => undefined };
    setReadAloudEngine(e);
    expect(readAloudEngine()).toBe(e);
    setReadAloudEngine(null);
  });
});
