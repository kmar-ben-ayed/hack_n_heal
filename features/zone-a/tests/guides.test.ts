import { describe, expect, it } from "vitest";
import { analyze } from "../server/analysis.js";
import { examplesFor, loadClinicalContent, passagesFor } from "../server/content.js";

/**
 * The med student's monitoring guides for lupus, Behçet and Sjögren (PDF "Cahier de surveillance", sections 1 to 7).
 * The counts are those of the PDFs, so a later edit cannot drop part of a guide without this test saying so.
 */
const content = loadClinicalContent();
const guide = (profile: string) => content.references!.find((r) => r.profile === profile)!;
const byLevel = (profile: string) =>
  Object.fromEntries(["rouge", "orange", "vert"].map((l) => [l, guide(profile).situations.filter((s) => s.level === l).length]));

describe("monitoring guides delivered on 3 Dec 2026", () => {
  it.each([
    // profile, section 5 (rouge, orange, vert), section 2, section 3, 1A, 1B, section 7
    ["lupus", { rouge: 5, orange: 4, vert: 1 }, 9, 3, 3, 5, 4],
    ["behcet", { rouge: 5, orange: 4, vert: 1 }, 10, 3, 3, 7, 3],
    ["sjogren", { rouge: 3, orange: 3, vert: 1 }, 6, 3, 3, 7, 3],
  ] as const)("%s: every section of the guide is in the data", (profile, levels, treatments, scores, setup, followUp, excluded) => {
    const g = guide(profile);
    expect(byLevel(profile)).toEqual(levels);
    expect(g.situations.some((s) => s.level === "facteur")).toBe(true);
    expect(g.treatments).toHaveLength(treatments);
    expect(g.scores).toHaveLength(scores);
    expect(g.setup).toHaveLength(setup);
    expect(g.follow_up).toHaveLength(followUp);
    expect(g.excluded).toHaveLength(excluded);
    expect(g.levels).toBeDefined();
  });

  it.each([
    ["lupus", 18],
    ["behcet", 14],
    ["sjogren", 12],
  ] as const)("%s: the weekly questionnaire (section 6) and the five passage topics are there", (profile, questions) => {
    expect(examplesFor(content, [profile])).toHaveLength(questions);
    expect(new Set(passagesFor(content, [profile]).map((p) => p.topic))).toEqual(new Set(["symptomes", "signes-associes", "signes-alerte", "facteurs", "evolution"]));
  });

  it("the analysis panel stays off for these guides: no rules check their answers yet", async () => {
    for (const profile of ["lupus", "behcet", "sjogren"] as const) {
      const report = await analyze({ banned: [] }, { profiles: [profile], ageBand: "adult" }, content.references!, { since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", responses: [], glucose: [], questions: [], alerts: [] });
      expect(report).toMatchObject({ supported: false, items: [] });
    }
  });
});
