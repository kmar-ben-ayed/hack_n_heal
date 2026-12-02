import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DiseaseProfile } from "@hk/contracts";
import { examplesFor, loadClinicalContent, passagesFor } from "../server/content.js";

describe("clinical content in data/clinical", () => {
  const content = loadClinicalContent();

  it("loads and validates every sample file", () => {
    expect(content.passages.length).toBeGreaterThan(0);
    expect(content.examples.length).toBeGreaterThan(0);
  });

  it.each(DiseaseProfile.options)("has passages and example questions for %s", (profile) => {
    expect(passagesFor(content, [profile]).length).toBeGreaterThan(0);
    expect(examplesFor(content, [profile]).length).toBeGreaterThan(0);
  });

  it("combines profiles and filters by topic", () => {
    const both = passagesFor(content, ["lupus", "corticotherapy"]);
    expect(new Set(both.map((p) => p.profile))).toEqual(new Set(["lupus", "corticotherapy"]));
    expect(passagesFor(content, ["lupus"], ["signes-alerte"]).every((p) => p.topic === "signes-alerte")).toBe(true);
  });

  it("drops drafts in the demo build", () => {
    // Every sample is a draft today, so the reviewed-only build has no content yet.
    expect(loadClinicalContent({ reviewedOnly: true })).toEqual({ passages: [], examples: [], sideEffects: [], references: [] });
  });
});

describe("loadClinicalContent errors", () => {
  const tempRoot = () => {
    const root = mkdtempSync(join(tmpdir(), "zone-a-content-"));
    mkdirSync(join(root, "diseases"));
    mkdirSync(join(root, "scales"));
    return root;
  };
  const passage = (id: string, extra = "") =>
    `id: ${id}\nsource: "test source"\nstatus: draft\nreviewed_by: null\nprofile: lupus\ntopic: symptomes\ntext_fr: "Un texte de test assez long."\n${extra}`;

  it("names the file that is invalid", () => {
    const root = tempRoot();
    writeFileSync(join(root, "diseases", "bad.yaml"), passage("bad").replace("profile: lupus", "profile: grippe"));
    expect(() => loadClinicalContent({ root })).toThrow(/bad\.yaml/);
  });

  it("refuses duplicate ids", () => {
    const root = tempRoot();
    writeFileSync(join(root, "diseases", "a.yaml"), passage("same-id"));
    writeFileSync(join(root, "diseases", "b.yaml"), passage("same-id"));
    expect(() => loadClinicalContent({ root })).toThrow(/duplicate clinical id: same-id/);
  });
});
