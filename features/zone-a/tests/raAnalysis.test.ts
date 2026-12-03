import { describe, expect, it } from "vitest";
import type { AnswerValue, Question } from "../contracts.js";
import type { SummaryEntry, Summarizer } from "../server/aiSummary.js";
import { analyze, buildFacts, checkAnalysis } from "../server/analysis.js";
import { loadClinicalContent } from "../server/content.js";
import { das28, detectRa, flareCard, flareExcerpt, haqSimplified, labAnomalies, mergeFindings, rapid3Simplified, redFlagLevel, type RaContext } from "../server/raRules.js";
import type { LabResult } from "../ra.js";
import { JOINT_POSITIONS, JOINTS_28 } from "../ra.js";
import { TEMPLATES } from "../server/templates.js";
import { loadBannedPhrases } from "../server/wording.js";

const banned = loadBannedPhrases();
const ref = loadClinicalContent().references!.find((r) => r.profile === "rheumatoid-arthritis")!;
const tpl = TEMPLATES["ra-weekly"];
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

/** A weekly RA questionnaire with the given answers (others skipped). */
function weekly(day: string, answers: Record<string, AnswerValue>): SummaryEntry {
  const at = `${day}T18:00:00.000Z`;
  const items = [...tpl.staticQuestions, ...tpl.closingQuestions].map((q) => ({ question: { ...q, origin: "static" } as Question, value: answers[q.id] ?? null, answeredAt: at }));
  return { entryId: id(), submittedAt: at, response: { templateId: "ra-weekly", templateVersion: 1, sessionId: id(), startedAt: at, completedAt: at, items } };
}
const calm = { "ra-douleur": 3, "ra-globale": 2, "ra-fonction": "sans", "ra-nuits": 0, "ra-derouillage": "moins-30", "ra-observance": true, "ra-effets": ["aucun"] };

describe("the med student's RA guide is loaded", () => {
  it("has the guide's situations with their levels and suggestions", () => {
    expect(ref.situations.map((s) => s.id)).toContain("ra-pneumopathie-mtx");
    expect(ref.situations.find((s) => s.id === "ra-poussee")!.level).toBe("orange");
  });
});

describe("rules from the guide", () => {
  it("red-flag checklist: 3 for monoarthritis, neck, or cough with fever; 2 for fever, cough or eye alone", () => {
    expect(redFlagLevel(weekly("2026-11-20", { ...calm }))).toBe(0);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-oeil": true }))).toBe(2);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-toux": true }))).toBe(2);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-toux": true, "ra-rf-fievre": true }))).toBe(3);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-monoarthrite": true }))).toBe(3);
  });

  it("detects a flare from morning stiffness over 60 min or nights reappearing, and missed doses", () => {
    const before = weekly("2026-11-13", calm);
    const now = weekly("2026-11-20", { ...calm, "ra-nuits": 3, "ra-observance": false, "ra-motif": "oubli" });
    const found = detectRa(now, before);
    expect(found.find((f) => f.situationId === "ra-poussee")).toMatchObject({ status: "detected" });
    expect(found.find((f) => f.situationId === "ra-inobservance")).toMatchObject({ status: "detected" });
    expect(detectRa(weekly("2026-11-20", { ...calm, "ra-derouillage": "plus-60" }), undefined).map((f) => f.situationId)).toContain("ra-poussee");
    expect(detectRa(weekly("2026-11-20", calm), before)).toEqual([]);
  });

  it("simplified RAPID3 = pain + global + function (0/5/10)", () => {
    expect(rapid3Simplified(weekly("2026-11-20", { ...calm, "ra-douleur": 6, "ra-globale": 5, "ra-fonction": "quelque" }))).toMatchObject({ score: 16 });
    expect(rapid3Simplified(weekly("2026-11-20", { "ra-douleur": 6 }))).toBeNull();
  });
});

describe("the whole guide", () => {
  const lab = (sampledOn: string, v: Partial<LabResult>): LabResult => ({ sampledOn, entryId: id(), submittedAt: `${sampledOn}T10:00:00.000Z`, ...v });
  const ctx = (o: Partial<RaContext> = {}): RaContext => ({ setup: null, labs: [], limits: ref.lab_limits, now: "2026-11-21T00:00:00.000Z", ...o });
  const setup = (o: object) => ({ serology: "unknown", treatments: [], symptomaticAllowed: [], comorbidities: [], smoker: "unknown", pregnancy: "none", ...o }) as RaContext["setup"];
  const sit = (found: { situationId: string; status: string }[], s: string) => found.find((f) => f.situationId === s)?.status;

  it("encodes the 28 joints, every treatment of section 2 and the lab limits", () => {
    expect(JOINTS_28).toHaveLength(28);
    expect(new Set(JOINTS_28.map((j) => j.id)).size).toBe(28);
    expect(ref.treatments.map((t) => t.id)).toEqual(expect.arrayContaining(["methotrexate", "leflunomide", "sulfasalazine", "hydroxychloroquine", "anti-tnf-sc", "anti-tnf-iv-rituximab", "tocilizumab", "jak", "infiltration", "corticoides", "ains", "antalgiques"]));
    for (const s of ["ra-vascularite", "ra-post-infiltration", "ra-sjogren", "ra-cutane", "ra-cortico-6-mois", "ra-tabac", "ra-post-partum", "ra-mauvais-pronostic", "ra-bilan-retard", "ra-rupture-tendineuse"])
      expect(ref.situations.map((x) => x.id)).toContain(s);
  });

  it("DAS28-CRP with the guide's formula, DAS28-VS otherwise; needs a marker of the 30 days before", () => {
    const w = weekly("2026-11-20", { ...calm, "ra-globale": 5, "ra-nad": ["poignet-d", "poignet-g", "genou-d", "mcp2-d"], "ra-nag": ["poignet-d"] });
    // 0.56*2 + 0.28*1 + 0.36*ln(11) + 0.014*50 + 0.96 = 3.92
    expect(das28(w, [lab("2026-11-18", { crp: 10 })])).toMatchObject({ value: 3.92, kind: "crp", nad: 4, nag: 1, eva: 50 });
    // 0.56*2 + 0.28*1 + 0.70*ln(30) + 0.014*50 = 4.48
    expect(das28(w, [lab("2026-11-18", { vs: 30 })])).toMatchObject({ value: 4.48, kind: "vs" });
    expect(das28(w, [lab("2026-09-01", { crp: 10 })])).toBeNull();
    expect(das28(weekly("2026-11-20", calm), [lab("2026-11-18", { crp: 10 })])).toBeNull();
  });

  it("a DAS28 rise of more than 1.2 is a flare", () => {
    const before = weekly("2026-11-13", { ...calm, "ra-globale": 2, "ra-nad": ["aucune"], "ra-nag": ["aucune"] });
    const now = weekly("2026-11-20", { ...calm, "ra-globale": 7, "ra-nad": JOINTS_28.slice(0, 8).map((j) => j.id), "ra-nag": JOINTS_28.slice(0, 4).map((j) => j.id) });
    expect(sit(detectRa(now, before, ctx({ labs: [lab("2026-11-12", { crp: 3 }), lab("2026-11-19", { crp: 25 })] })), "ra-poussee")).toBe("detected");
  });

  it("simplified HAQ is the mean of the domains (6 of 8 at least)", () => {
    const tplH = TEMPLATES["ra-haq"];
    const at = "2026-11-20T18:00:00.000Z";
    const answers = ["1", "2", "0", "1", "1", "3", "2", "2"];
    const items = tplH.staticQuestions.map((q, i) => ({ question: { ...q, origin: "static" } as Question, value: answers[i]!, answeredAt: at }));
    const e: SummaryEntry = { entryId: id(), submittedAt: at, response: { templateId: "ra-haq", templateVersion: 1, sessionId: id(), startedAt: at, completedAt: at, items } };
    expect(haqSimplified(e)).toEqual({ score: 1.5, answered: 8 });
    expect(haqSimplified({ ...e, response: { ...e.response, items: items.slice(0, 5) } })).toBeNull();
  });

  it("new red flags: chills with fever, temperature over 38.5 or infiltration with fever call 190; finger, ulcers, tingling: doctor today", () => {
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-rf-fievre": true, "ra-rf-frissons": true }))).toBe(3);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-temperature": 39.2 }))).toBe(3);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-infiltration": true, "ra-rf-fievre": true }))).toBe(3);
    for (const q of ["ra-rf-doigt", "ra-rf-ulcere", "ra-rf-fourmillements", "ra-rf-toux-longue"]) expect(redFlagLevel(weekly("2026-11-20", { ...calm, [q]: true }))).toBe(2);
    expect(redFlagLevel(weekly("2026-11-20", { ...calm, "ra-secheresse": true, "ra-peau": true }))).toBe(0);
  });

  it("detects every sign of the guide from the weekly answers", () => {
    const found = detectRa(weekly("2026-11-20", { ...calm, "ra-rf-doigt": true, "ra-rf-ulcere": true, "ra-secheresse": true, "ra-peau": true, "ra-infiltration": true, "ra-temperature": 38.9 }), undefined, ctx());
    expect(sit(found, "ra-rupture-tendineuse")).toBe("detected");
    expect(sit(found, "ra-vascularite")).toBe("detected");
    expect(sit(found, "ra-sjogren")).toBe("detected");
    expect(sit(found, "ra-cutane")).toBe("detected");
    expect(sit(found, "ra-post-infiltration")).toBe("detected");
    expect(sit(found, "ra-infection-severe")).toBe("detected");
    const mild = detectRa(weekly("2026-11-20", { ...calm, "ra-rf-fievre": true, "ra-temperature": 38.2 }), undefined, ctx());
    expect(mild.find((f) => f.situationId === "ra-infection-severe")).toMatchObject({ status: "to-check", missing_fr: expect.stringMatching(/38,2/) });
  });

  it("lab anomalies, overdue labs and the doctor's setup", () => {
    expect(labAnomalies(lab("2026-11-18", { gb: 3.2, plaquettes: 200, alat: 80 }), ref.lab_limits).map((a) => a.field)).toEqual(["gb", "alat"]);
    const s = setup({ treatments: [{ id: "methotrexate" }], corticoidsSince: "2026-03-01", labEveryWeeks: 4, smoker: "yes", pregnancy: "postpartum", erosive: true });
    const found = detectRa(undefined, undefined, ctx({ setup: s, labs: [lab("2026-08-01", { alat: 80 })] }));
    expect(found.map((f) => f.situationId).sort()).toEqual(["ra-bilan-retard", "ra-cortico-6-mois", "ra-mauvais-pronostic", "ra-post-partum", "ra-tabac"]);
    const fresh = detectRa(undefined, undefined, ctx({ setup: s, labs: [lab("2026-11-19", { alat: 80 })] }));
    expect(sit(fresh, "ra-toxicite")).toBe("detected");
    expect(sit(fresh, "ra-bilan-retard")).toBeUndefined();
    // Infiltration declared by the doctor 5 days ago: surveillance window, to check.
    const inf = detectRa(weekly("2026-11-20", calm), undefined, ctx({ setup: setup({ lastInfiltration: { date: "2026-11-15", joint: "genou droit" } }) }));
    expect(sit(inf, "ra-post-infiltration")).toBe("to-check");
  });

  it("facts carry the protocol, the drug monitoring points, labs and scores, without free text", async () => {
    const s = setup({ treatments: [{ id: "jak" }, { id: "tocilizumab" }], labEveryWeeks: 12 });
    const responses = [weekly("2026-11-20", { ...calm, "ra-nad": ["poignet-d"], "ra-nag": ["aucune"], "ra-note": "Mon voisin Ali" })];
    const { facts } = buildFacts({ since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", responses, glucose: [], questions: [], alerts: [], ra: { setup: s, labs: [lab("2026-11-19", { crp: 4 })], reference: ref } });
    expect(facts.get("surveillance.jak")).toMatch(/zona/);
    expect(facts.get("setup.crp-tocilizumab")).toBeDefined();
    expect(facts.get("score.das28")).toMatch(/DAS28-CRP .*tocilizumab/);
    expect(facts.get("score.haq")).toMatch(/pas encore/);
    expect(facts.get("lab.dernier")).toMatch(/CRP 4 mg\/L/);
  });
});

describe("AI analysis checks", () => {
  const responses = [weekly("2026-11-13", calm), weekly("2026-11-20", { ...calm, "ra-douleur": 7, "ra-globale": 6, "ra-fonction": "quelque", "ra-derouillage": "plus-60", "ra-nuits": 3, "ra-effets": ["aphtes"] })];
  const input = { since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", responses, glucose: [], questions: [], alerts: [] };
  const { facts } = buildFacts(input);
  const item = (o: Record<string, unknown>) => ({ items: [{ situationId: "ra-poussee", rationale_fr: "Dérouillage de plus de 60 minutes et 3 nuits de réveil : évoque une poussée, à vérifier.", basis: ["ra.ra-derouillage", "ra.ra-nuits"], suggestionIds: ["s-consultation-48-72"], ...o }] });
  const check = (o: Record<string, unknown>) => checkAnalysis(item(o), ref, facts, [], banned);

  it("keeps a lead from the guide that cites the facts and their values", () => {
    expect(check({})).toMatchObject({ ok: true, kept: [{ situationId: "ra-poussee", suggestionIds: ["s-consultation-48-72"] }], refused: [] });
  });

  it.each([
    ["an invented situation", { situationId: "ra-lupus" }],
    ["no fact cited", { basis: [] }],
    ["a dose", { rationale_fr: "Évoque une poussée ; prévoir 20 mg de prednisone." }],
    ["a treatment change", { rationale_fr: "Évoque une poussée : augmenter le méthotrexate." }],
    ["a certainty", { rationale_fr: "Il s'agit d'une poussée confirmée." }],
    ["a number not in the facts", { rationale_fr: "Dérouillage de 90 minutes, à vérifier." }],
  ])("drops %s", (_n, o) => {
    expect(check(o)).toMatchObject({ ok: true, kept: [] });
  });

  it("drops suggestions that are not the situation's own", () => {
    expect(check({ suggestionIds: ["s-consultation-48-72", "s-avis-ophtalmo", "s-invented"] })).toMatchObject({ kept: [{ suggestionIds: ["s-consultation-48-72"] }] });
  });

  it("always shows what the rules detected, even when the model says nothing", async () => {
    const silent: Summarizer = { model: "fake", summarize: async () => ({ items: [] }) };
    const report = await analyze({ summarizer: silent, banned }, { profiles: ["rheumatoid-arthritis"], ageBand: "adult" }, [ref], input);
    expect(report.items.map((i) => [i.situationId, i.status, i.origin])).toEqual([
      ["ra-poussee", "detected", "rule"],
      ["ra-toxicite", "to-check", "rule"],
    ]);
    expect(report.scores.rapid3).toMatchObject({ score: 18, previous: 5 });
  });

  it("is not offered for a disease without a guide", async () => {
    const report = await analyze({ banned }, { profiles: ["lupus"], ageBand: "adult" }, [ref], input);
    expect(report).toMatchObject({ supported: false, items: [] });
  });
});

describe("DAS28 module PDF: Sonia's flare (« mes douleurs ont augmenté »)", () => {
  const sit = (found: { situationId: string; status: string }[], s: string) => found.find((f) => f.situationId === s)?.status;
  const flareTpl = TEMPLATES["ra-flare"];
  /** A flare report with the given answers (others skipped). */
  function flare(at: string, answers: Record<string, AnswerValue>): SummaryEntry {
    const items = [...flareTpl.staticQuestions, ...flareTpl.closingQuestions].map((q) => ({ question: { ...q, origin: "static" } as Question, value: answers[q.id] ?? null, answeredAt: at }));
    return { entryId: id(), submittedAt: at, response: { templateId: "ra-flare", templateVersion: 1, sessionId: id(), startedAt: at, completedAt: at, items } };
  }
  const noFlags = { "ra-rf-fievre": false, "ra-rf-frissons": false, "ra-rf-monoarthrite": false, "ra-rf-toux": false };
  const sonia = {
    ...noFlags,
    "ra-nuit-2e-partie": true,
    "ra-raideur-minutes": 75,
    "ra-nad": ["poignet-d", "poignet-g", "mcp1-d", "mcp2-d", "mcp1-g", "mcp2-g"],
    "ra-nag": ["poignet-d", "poignet-g", "mcp2-d", "mcp2-g"],
    "ra-eva": 65,
  };
  const at = "2026-11-20T08:00:00.000Z";
  const crp = { sampledOn: "2026-11-20", entryId: id(), submittedAt: "2026-11-20T08:10:00.000Z", crp: 24 } as LabResult;
  const setup = { serology: "seropositive", rf: true, antiCcp: true, erosive: false, das28Reference: 2.3, treatments: [{ id: "methotrexate", dose: "15 mg", route: "orale", day: "dimanche" }], symptomaticAllowed: [], comorbidities: [], smoker: "unknown", pregnancy: "none", labEveryWeeks: 8 } as unknown as RaContext["setup"];

  it("asks the four questions, then the joints and the EVA on 0-100, with no AI question", () => {
    expect(flareTpl.maxAiQuestions).toBe(0);
    expect(flareTpl.staticQuestions.map((q) => q.id)).toEqual(["ra-nuit-2e-partie", "ra-raideur-minutes", "ra-rf-fievre", "ra-rf-frissons", "ra-rf-monoarthrite", "ra-rf-toux", "ra-nad", "ra-nag", "ra-eva"]);
    expect(flareTpl.staticQuestions.find((q) => q.id === "ra-eva")!.answer).toMatchObject({ type: "scale", min: 0, max: 100 });
  });

  it("computes the auto-DAS28-CRP of the PDF: 4.96, +2.66 from the doctor's reference, and a detected flare", () => {
    const e = flare(at, sonia);
    expect(das28(e, [crp])).toMatchObject({ value: 4.96, kind: "crp", nad: 6, nag: 4, eva: 65, marker: 24 });
    expect(redFlagLevel(e)).toBe(0);
    const { facts, findings, das28: d } = buildFacts({ since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", responses: [e], glucose: [], questions: [], alerts: [], ra: { setup, labs: [crp], reference: ref } });
    expect(d).toMatchObject({ computable: true, value: 4.96, reference: 2.3, previous: null, source: "ra-flare" });
    expect(facts.get("score.das28")).toContain("Auto-DAS28-CRP (auto-évalué");
    expect(facts.get("score.das28")).toContain("référence du médecin : 2,3 (+2,66)");
    expect(facts.get("flare.ra-raideur-minutes")).toContain("75");
    const poussee = findings.find((f) => f.situationId === "ra-poussee")!;
    expect(poussee.status).toBe("detected");
    expect(poussee.basis).toEqual(expect.arrayContaining(["flare.ra-raideur-minutes", "flare.ra-nuit-2e-partie", "score.das28"]));
    // No fever, no hot joint, no cough: no infection or lung situation.
    expect(findings.map((f) => f.situationId)).not.toEqual(expect.arrayContaining(["ra-arthrite-septique"]));
    expect(findings.some((f) => ["ra-infection-severe", "ra-pneumopathie-mtx", "ra-arthrite-septique"].includes(f.situationId))).toBe(false);
  });

  it("the joint map shows the joints of the newest report, and 'aucune' as none", () => {
    const e = flare(at, sonia);
    const window = { since: "2026-11-16T00:00:00.000Z", until: "2026-11-21T00:00:00.000Z", glucose: [], questions: [], alerts: [], ra: { setup, labs: [crp], reference: ref } };
    expect(buildFacts({ ...window, responses: [e] }).joints).toEqual({ date: at, source: "ra-flare", tender: sonia["ra-nad"], swollen: sonia["ra-nag"] });
    const calm = flare("2026-11-20T09:00:00.000Z", { ...sonia, "ra-nag": ["aucune"] });
    expect(buildFacts({ ...window, responses: [calm, e] }).joints).toMatchObject({ swollen: [], tender: sonia["ra-nad"] });
    expect(buildFacts({ ...window, responses: [] }).joints).toBeNull();
    expect(Object.keys(JOINT_POSITIONS).sort()).toEqual(JOINTS_28.map((j) => j.id).sort());
  });

  it("the DAS28 alone is enough: above 3.2 when the reference was under it, even with short stiffness", () => {
    const e = flare(at, { ...sonia, "ra-nuit-2e-partie": false, "ra-raideur-minutes": 20 });
    expect(sit(detectRa(e, undefined, { setup, labs: [crp], limits: ref.lab_limits, now: at }), "ra-poussee")).toBe("detected");
    // Without a reference or a previous score, and no other criterion: swollen joints only to check.
    expect(sit(detectRa(e, undefined, { setup: null, labs: [crp], limits: ref.lab_limits, now: at }), "ra-poussee")).toBe("to-check");
  });

  it("the red flags of the flare report use the same levels as the weekly ones", () => {
    expect(redFlagLevel(flare(at, { ...sonia, "ra-rf-monoarthrite": true }))).toBe(3);
    expect(redFlagLevel(flare(at, { ...sonia, "ra-rf-fievre": true, "ra-rf-frissons": true }))).toBe(3);
    expect(redFlagLevel(flare(at, { ...sonia, "ra-rf-toux": true }))).toBe(2);
    expect(sit(detectRa(flare(at, { ...sonia, "ra-rf-toux": true }), undefined), "ra-pneumopathie-mtx")).toBe("to-check");
  });

  it("night waking reappearing counts across weekly and flare reports", () => {
    const before = weekly("2026-11-13", calm);
    const e = flare(at, { ...noFlags, "ra-nuit-2e-partie": true, "ra-raideur-minutes": 10 });
    expect(sit(detectRa(e, before), "ra-poussee")).toBe("detected");
  });

  it("weekly and flare findings merge: detected wins and facts are joined", () => {
    const merged = mergeFindings(
      [{ situationId: "ra-poussee", status: "to-check", basis: ["ra.ra-nag"], entryIds: ["a"], missing_fr: "x" }],
      [{ situationId: "ra-poussee", status: "detected", basis: ["flare.ra-raideur-minutes"], entryIds: ["b"] }],
    );
    expect(merged).toEqual([{ situationId: "ra-poussee", status: "detected", basis: ["ra.ra-nag", "flare.ra-raideur-minutes"], entryIds: ["a", "b"] }]);
  });

  it("builds the PDF's flare card: score and changes, pain pattern, details, warning signs, adherence, guide suggestions", () => {
    const before = weekly("2026-11-13", { ...calm, "ra-observance": true, "ra-effets": ["nausees"] });
    const e = flare(at, sonia);
    const lines = flareCard(e, before, [before, e], { setup, labs: [crp], limits: ref.lab_limits, now: at }, ref)!;
    const text = flareExcerpt(lines);
    expect(lines.map((l) => l.label)).toEqual(["Source", "Auto-DAS28-CRP", "Sémiologie", "Détail du score", "Signes d'alerte", "Observance", "Suggestions du cahier"]);
    expect(text).toContain("Auto-DAS28-CRP : 4,96, activité modérée selon le cahier (3,2 à 5,1) ; référence du médecin 2,3 (↑ +2,66)");
    expect(text).toContain("réveil par la douleur en deuxième partie de nuit : oui ; raideur des mains au réveil : 75 min");
    expect(text).toContain("NAD 6 (Poignet droit, Poignet gauche");
    expect(text).toContain("EVA 65/100 ; CRP 24 mg/L");
    expect(text).toContain("aucun déclaré parmi les 4 questions posées");
    expect(text).toContain("dernier bilan du 20/11/2026 : aucune valeur hors des limites du référentiel");
    expect(text).toContain("Observance : toutes les doses de traitement de fond prises ; effets ressentis : nausees");
    expect(text).toContain("Proposer une consultation avancée sous 48 à 72 heures");
    // No flare criterion met: no card.
    expect(flareCard(flare(at, { ...noFlags, "ra-nuit-2e-partie": false, "ra-raideur-minutes": 10, "ra-nad": ["aucune"], "ra-nag": ["aucune"], "ra-eva": 10 }), undefined, [], { setup: null, labs: [], limits: ref.lab_limits, now: at }, ref)).toBeNull();
  });

  it("the weekly EVA stays on 10 and counts by steps of 10", () => {
    const w = weekly("2026-11-20", { ...calm, "ra-globale": 6, "ra-nad": ["aucune"], "ra-nag": ["aucune"] });
    expect(das28(w, [crp])).toMatchObject({ eva: 60 });
  });
});

describe("guide section 4B: intercurrent infection", () => {
  it("an infection in progress is an aggravating factor, besides the infection red flag", () => {
    const w = weekly("2026-11-20", { ...calm, "ra-rf-fievre": true });
    expect(detectRa(w, undefined).find((f) => f.situationId === "ra-infection-intercurrente")).toMatchObject({ status: "detected", basis: ["ra.ra-rf-fievre"] });
    expect(ref.situations.find((s) => s.id === "ra-infection-intercurrente")!.level).toBe("facteur");
  });
});
