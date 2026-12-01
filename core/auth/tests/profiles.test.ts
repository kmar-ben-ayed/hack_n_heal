import { describe, expect, it } from "vitest";
import { defaultModulesFor } from "../src/index.js";

describe("profile defaults", () => {
  it("combine profiles without duplicates", () => {
    const m = defaultModulesFor(["lupus", "corticotherapy"]);
    expect(m).toContain("c.uv-reminder");
    expect(m).toContain("b.taper-calendar");
    expect(new Set(m).size).toBe(m.length);
  });
  it("only turn injections on by default for type 1", () => {
    expect(defaultModulesFor(["diabetes-t1"])).toContain("b.injection-sites");
    expect(defaultModulesFor(["diabetes-t2"])).not.toContain("b.injection-sites");
  });
});
