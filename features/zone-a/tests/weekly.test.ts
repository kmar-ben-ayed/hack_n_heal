import { describe, expect, it } from "vitest";
import { NemotronOutput, type Question, type ResponseItem } from "../contracts.js";
import type { SummaryEntry } from "../server/aiSummary.js";
import { analysisGuides, analyze } from "../server/analysis.js";
import { loadClinicalContent } from "../server/content.js";
import { nextQuestion } from "../server/engine.js";
import { weeklyQuestionnaires } from "../server/weekly.js";
import { computeScore, detectWeekly, weeklyRedFlagValue } from "../server/weeklyRules.js";
import type { LabResult } from "../ra.js";

const content = loadClinicalContent();
const weekly = weeklyQuestionnaires(content);
const ref = (profile: string) => content.references!.find((r) => r.profile === profile)!;
const tpl = (profile: string) => weekly.find((w) => w.profile === profile)!.template;

/** A weekly response with these answers (others left out), as stored. */
function entry(profile: string, answers: Record<string, unknown>, submittedAt = "2026-11-20T10:00:00.000Z", entryId = crypto.randomUUID()): SummaryEntry {
  const t = tpl(profile);
  const items: ResponseItem[] = t.staticQuestions
    .filter((q) => q.id in answers)
    .map(({ askIf: _a, ...q }) => ({ question: { ...q, origin: "static" } as Question, value: answers[q.id] as never, answeredAt: submittedAt }));
  return { entryId, submittedAt, response: { templateId: t.id, templateVersion: t.version, sessionId: crypto.randomUUID(), startedAt: submittedAt, completedAt: submittedAt, items } };
}

describe("weekly questionnaires built from the med student's files", () => {
  it("one per file with a weekly block, every question in the file's order, photos included", () => {
    expect(weekly.map((w) => w.id).sort()).toEqual(["weekly-behcet", "weekly-lupus", "weekly-sarcoidosis", "weekly-sjogren", "weekly-spondyloarthritis"]);
    expect(Object.fromEntries(weekly.map((w) => [w.profile, w.template.staticQuestions.length]))).toEqual({ lupus: 19, behcet: 15, sjogren: 12, sarcoidosis: 13, spondyloarthritis: 13 });
    expect(weekly.filter((w) => w.template.staticQuestions.some((q) => q.answer.type === "photo")).map((w) => w.profile).sort()).toEqual(["behcet", "lupus", "sarcoidosis"]);
    // The AI never sees photo questions as examples, and may not ask for a photo.
    expect(content.examples.some((e) => e.answer.type === "photo")).toBe(false);
    expect(NemotronOutput.safeParse({ done: false, question: { text_fr: "Pouvez-vous envoyer une photo ?", topic: "autres", answer: { type: "photo" }, passageId: "x", reason: "r" } }).success).toBe(false);
  });

  it("asks a question with ask_if only after the answer it depends on", async () => {
    const t = tpl("sjogren");
    const deps = { content, banned: [] };
    const patient = { profiles: ["sjogren" as const], ageBand: "adult" as const, locale: "fr" as const };
    const play = async (answers: Record<string, unknown>) => {
      const items: ResponseItem[] = [];
      for (let i = 0; i < 20; i++) {
        const r = (await nextQuestion(deps, { patient, template: t, doctorQuestions: [], items })).response;
        if (r.done) break;
        items.push({ question: r.question, value: (answers[r.question.id] ?? null) as never, answeredAt: "2026-11-20T10:00:00.000Z" });
      }
      return items.map((i) => i.question.id);
    };
    expect(await play({ "ss-doses": true })).not.toContain("ss-motif");
    const asked = await play({ "ss-doses": false, "ss-nouveau-medicament": true });
    expect(asked.indexOf("ss-motif")).toBe(asked.indexOf("ss-doses") + 1);
    expect(asked).toContain("ss-nouveau-medicament-nom");
  });
});

describe("scores of the guides (scores[].compute)", () => {
  const score = (profile: string, id: string) => ref(profile).scores.find((s) => s.id === id)!;

  it("ESSPRI is the mean of the three EVA, with the guide's band and the previous week", () => {
    const now = entry("sjogren", { "ss-eva-secheresse": 7, "ss-eva-fatigue": 6, "ss-eva-douleurs": 4 });
    const before = entry("sjogren", { "ss-eva-secheresse": 3, "ss-eva-fatigue": 3, "ss-eva-douleurs": 3 }, "2026-11-13T10:00:00.000Z");
    expect(computeScore(score("sjogren", "esspri"), now, [], before)).toMatchObject({ computable: true, value: 5.7, previous: 3, band: expect.stringContaining("supérieur ou égal à 5"), relevantChange: 1 });
  });

  it("a skipped input makes the score non calculable, never low", () => {
    const s = computeScore(score("sjogren", "esspri"), entry("sjogren", { "ss-eva-secheresse": 2, "ss-eva-fatigue": null }), []);
    expect(s).toMatchObject({ computable: false, value: null, band: null });
    expect(s.missing).toEqual(["EVA fatigue : sans réponse", "EVA douleur : sans réponse"]);
  });

  it("BASDAI and ASDAS list the inputs the weekly questionnaire does not collect", () => {
    const e = entry("spondyloarthritis", { "spa-eva-fatigue": 5, "spa-douleur-rachis": 6, "spa-peripherique": 2, "spa-eva-globale": 5, "spa-raideur": "plus-60" });
    const labs: LabResult[] = [{ entryId: "l", submittedAt: "2026-11-19T00:00:00.000Z", sampledOn: "2026-11-19", crp: 12 }];
    const basdai = computeScore(score("spondyloarthritis", "basdai"), e, labs);
    expect(basdai.computable).toBe(false);
    expect(basdai.missing.join(" ")).toContain("enthèses");
    const asdas = computeScore(score("spondyloarthritis", "asdas-crp"), e, labs);
    expect(asdas.computable).toBe(false);
    expect(asdas.inputs.find((i) => i.label_fr.startsWith("CRP"))?.value).toContain("12");
  });

  it("a score the app does not collect is listed with the guide's data", () => {
    expect(computeScore(score("lupus", "sledai-2k"), entry("lupus", {}), [])).toMatchObject({ computable: false, missing: [expect.stringContaining("données non recueillies")] });
  });
});

describe("weekly rules of the guides (weekly_rules)", () => {
  it("a red-flag answer detects the guide's red situation; core/safety gets the value for level 3", () => {
    const e = entry("behcet", { "mb-rf-oeil": true, "mb-fievre": false, "mb-rf-poumon-vaisseaux": false, "mb-rf-neuro": false, "mb-rf-digestif": false, "mb-doses": true });
    const found = detectWeekly(ref("behcet"), e, [], [], "2026-11-16T00:00:00.000Z");
    expect(found).toContainEqual(expect.objectContaining({ situationId: "mb-poussee-oculaire", status: "detected", basis: ["wk.mb-rf-oeil"] }));
    expect(weeklyRedFlagValue(ref("behcet"), found)).toMatchObject({ value: 3 });
  });

  it("all answers 'no': nothing detected and no alert", () => {
    const no = Object.fromEntries(tpl("behcet").staticQuestions.filter((q) => q.answer.type === "yes-no").map((q) => [q.id, q.id === "mb-doses"]));
    const found = detectWeekly(ref("behcet"), entry("behcet", no), [], [], "2026-11-16T00:00:00.000Z");
    expect(found).toEqual([]);
    expect(weeklyRedFlagValue(ref("behcet"), found).value).toBe(0);
  });

  it("a skipped red-flag question escalates to 'to check' for the doctor (missing data never de-escalates)", () => {
    const found = detectWeekly(ref("lupus"), entry("lupus", { "lupus-eva-globale": 3 }), [], [], "2026-11-16T00:00:00.000Z");
    const neuro = found.find((f) => f.situationId === "les-neuro-lupus-avc")!;
    expect(neuro).toMatchObject({ status: "to-check", missing_fr: expect.stringContaining("réponse manquante") });
    // Shown to the doctor, but not an alert on its own.
    expect(weeklyRedFlagValue(ref("lupus"), found).value).toBe(0);
  });

  it("thresholds written in the guide: blood pressure 160/100, platelets under 50 G/L, proteinuria from 0,5 g/24h", () => {
    const e = entry("lupus", { "lupus-tension-haut": 165, "lupus-tension-bas": 90 });
    const labs: LabResult[] = [{ entryId: "l", submittedAt: "2026-11-19T00:00:00.000Z", sampledOn: "2026-11-19", plaquettes: 42, proteinurie: 0.6 }];
    const found = detectWeekly(ref("lupus"), e, [], labs, "2026-11-16T00:00:00.000Z");
    expect(found).toContainEqual(expect.objectContaining({ situationId: "les-poussee-renale", status: "detected", basis: ["wk.lupus-tension-haut"] }));
    expect(found).toContainEqual(expect.objectContaining({ situationId: "les-cytopenie-hemorragie", status: "detected", basis: ["lab.plaquettes"] }));
    expect(found).toContainEqual(expect.objectContaining({ situationId: "les-anomalie-biologique", status: "detected", basis: ["lab.proteinurie"] }));
  });

  it("a patient with two of these diseases: the doctor can switch between both guides", async () => {
    expect(analysisGuides(["lupus", "sjogren"], content.references!, weekly).map((g) => g.profile)).toEqual(["lupus", "sjogren"]);
    expect(analysisGuides(["rheumatoid-arthritis", "lupus"], content.references!, weekly).map((g) => g.profile)).toEqual(["rheumatoid-arthritis", "lupus"]);
    const sj = analysisGuides(["lupus", "sjogren"], content.references!, weekly)[1]!;
    const e = entry("sjogren", { "ss-rf-lymphome": true });
    const input = { since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", responses: [e], glucose: [], questions: [], alerts: [] };
    const first = await analyze({ banned: [] }, { profiles: ["lupus", "sjogren"], ageBand: "adult" }, content.references!, input);
    expect(first).toMatchObject({ profile: "lupus", guides: [{ profile: "lupus" }, { profile: "sjogren" }] });
    const second = await analyze({ banned: [] }, { profiles: ["lupus", "sjogren"], ageBand: "adult" }, content.references!, { ...input, weekly: sj.weekly });
    expect(second.profile).toBe("sjogren");
    expect(second.items.map((i) => i.situationId)).toContain("ss-lymphome");
  });

  it("the analysis reads the weekly answers and shows the computed scores", async () => {
    const e = entry("sjogren", { "ss-eva-secheresse": 7, "ss-eva-fatigue": 6, "ss-eva-douleurs": 4, "ss-rf-lymphome": true });
    const report = await analyze({ banned: [] }, { profiles: ["sjogren"], ageBand: "adult" }, content.references!, { since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", responses: [e], glucose: [], questions: [], alerts: [] });
    expect(report.supported).toBe(true);
    expect(report.weekly).toMatchObject({ title_fr: "Questionnaire hebdomadaire syndrome de Sjögren", date: e.submittedAt });
    expect(report.items.map((i) => i.situationId)).toEqual(expect.arrayContaining(["ss-lymphome", "ss-urgence-respiratoire-infectieuse"]));
    expect(report.items.find((i) => i.situationId === "ss-lymphome")).toMatchObject({ status: "detected", origin: "rule" });
    expect(report.scores.guide.find((s) => s.id === "esspri")).toMatchObject({ computable: true, value: 5.7 });
    expect(report.facts["score.esspri"]).toContain("5,7");
  });
});
