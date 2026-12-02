import { describe, expect, it } from "vitest";
import type { Question, QuestionnaireResponse } from "../contracts.js";
import { checkSummary, renderEntries, summarizeEntries, type Summarizer, type SummaryEntry } from "../server/aiSummary.js";
import { InvalidJson } from "../server/engine.js";
import { TEMPLATES } from "../server/templates.js";
import { loadBannedPhrases } from "../server/wording.js";

const banned = loadBannedPhrases();
const patient = { profiles: ["lupus" as const], ageBand: "adult" as const, sex: "female" as const };
const daily = TEMPLATES["daily-checkin"];
const fatigue: Question = { ...daily.staticQuestions.find((q) => q.id === "fatigue")!, origin: "static" };
const note: Question = { ...daily.closingQuestions[0]!, origin: "static" };

const e1 = "00000000-0000-4000-8000-000000000001";
const e2 = "00000000-0000-4000-8000-000000000002";
function entry(id: string, day: number, fatigueValue: number, noteText?: string): SummaryEntry {
  const at = `2026-12-0${day}T18:00:00.000Z`;
  const response: QuestionnaireResponse = {
    templateId: "daily-checkin",
    templateVersion: 1,
    sessionId: id,
    startedAt: at,
    completedAt: at,
    items: [{ question: fatigue, value: fatigueValue, answeredAt: at }, ...(noteText ? [{ question: note, value: noteText, answeredAt: at }] : [])],
  };
  return { entryId: id, submittedAt: at, response };
}
const entries = [entry(e1, 2, 4), entry(e2, 5, 8, "Je dors mal.")];

describe("what Nemotron reads", () => {
  it("lists each submission with its id, date, questions and answers, oldest first, nothing identifying", () => {
    const text = renderEntries(patient, [...entries].reverse());
    expect(text.indexOf(e1)).toBeLessThan(text.indexOf(e2));
    expect(text).toContain("02/12/2026");
    expect(text).toContain("fatigue aujourd'hui ? -> 4 / 10");
    expect(text).toContain("femme, adulte");
    expect(text).not.toMatch(/displayName|email|Salma/);
  });
});

describe("summary checks", () => {
  const point = (text_fr: string, ids = [e1, e2]) => ({ points: [{ text_fr, entryIds: ids }] });

  it("keeps a factual point that cites real submissions", () => {
    const r = checkSummary(point("Fatigue 4/10 le 02/12, puis 8/10 le 05/12. Note : « Je dors mal. »"), entries, banned);
    expect(r).toMatchObject({ ok: true, points: [{ entryIds: [e1, e2] }], dropped: 0 });
  });

  it.each([
    ["a number not in the answers", "Fatigue moyenne de 6,5/10."],
    ["an interpretation", "La fatigue est inquiétante."],
    ["a diagnosis hint", "Évoque une poussée de lupus."],
    ["advice", "Il faut adapter le traitement."],
    ["reassurance", "Tout va bien depuis le 02/12."],
    ["a value judged", "Fatigue importante (8/10) le 05/12."],
    ["a day judged", "Bonne journée le 02/12."],
    ["a made-up quote", "Note : « Je ne dors plus du tout. »"],
  ])("drops %s", (_name, text) => {
    expect(checkSummary(point(text), entries, banned)).toMatchObject({ ok: false });
  });

  it("drops a point that contradicts a yes/no answer", () => {
    const feet: Question = { id: "pieds", origin: "static", topic: "signes-associes", text: { fr: "Avez-vous remarqué des fourmillements aux pieds ?" }, machineTranslated: false, answer: { type: "yes-no" } };
    const yes: SummaryEntry = { ...entries[0]!, response: { ...entries[0]!.response, items: [{ question: feet, value: true, answeredAt: entries[0]!.submittedAt }] } };
    expect(checkSummary(point("Pas de fourmillements aux pieds.", [e1]), [yes], banned)).toMatchObject({ ok: false });
    expect(checkSummary(point("Fourmillements aux pieds : oui.", [e1]), [yes], banned)).toMatchObject({ ok: true });
    const no: SummaryEntry = { ...yes, response: { ...yes.response, items: [{ question: feet, value: false, answeredAt: yes.submittedAt }] } };
    expect(checkSummary(point("Fourmillements aux pieds signalés.", [e1]), [no], banned)).toMatchObject({ ok: false });
  });

  it("lets the patient's own words through when quoted verbatim, even with judging words", () => {
    expect(checkSummary(point("Note du 05/12 : « Je dors mal. »", [e2]), entries, banned)).toMatchObject({ ok: true });
  });

  it("drops a point that cites no real submission, keeps the others", () => {
    const raw = { points: [{ text_fr: "Fatigue 8/10 le 05/12.", entryIds: [e2] }, { text_fr: "Fatigue 4/10.", entryIds: ["00000000-0000-4000-8000-000000000999"] }] };
    expect(checkSummary(raw, entries, banned)).toMatchObject({ ok: true, points: [{ entryIds: [e2] }], dropped: 1 });
  });
});

describe("summarizeEntries", () => {
  const fake = (...replies: unknown[]): Summarizer & { prompts: string[] } => {
    const prompts: string[] = [];
    return { model: "fake", prompts, summarize: async (_s, u) => (prompts.push(u), replies.shift()) };
  };

  it("returns the AI summary when it passes, with the patient's notes added verbatim by code", async () => {
    const s = await summarizeEntries({ summarizer: fake({ points: [{ text_fr: "Fatigue 4/10 puis 8/10.", entryIds: [e1, e2] }] }), banned }, patient, entries);
    expect(s).toMatchObject({ kind: "ai", model: "fake", entryIds: [e1, e2] });
    expect(s.points[0]).toEqual({ text_fr: "Note (05/12) : « Je dors mal. »", entryIds: [e2] });
  });

  it("never loses a note, even when the model leaves it out or rewords it", async () => {
    const crisis = entry("00000000-0000-4000-8000-000000000003", 6, 2, "Je veux mourir");
    const s = await summarizeEntries({ summarizer: fake({ points: [{ text_fr: "Le patient exprime des idées noires.", entryIds: [crisis.entryId] }, { text_fr: "Fatigue 2/10.", entryIds: [crisis.entryId] }] }), banned }, patient, [crisis]);
    expect(s.points.map((p) => p.text_fr)).toContain("Note (06/12) : « Je veux mourir »");
  });

  it("leaves out AI points that only repeat a note or each other", async () => {
    const f = fake({ points: [{ text_fr: "Je dors mal.", entryIds: [e2] }, { text_fr: "Fatigue 8/10 le 05/12.", entryIds: [e2] }, { text_fr: "Fatigue 8/10 le 05/12", entryIds: [e2] }] });
    const s = await summarizeEntries({ summarizer: f, banned }, patient, entries);
    expect(s.points.map((p) => p.text_fr)).toEqual(["Note (05/12) : « Je dors mal. »", "Fatigue 8/10 le 05/12."]);
  });

  it("retries once with the reason, then falls back to the factual summary", async () => {
    const f = fake(new InvalidJson("bad"), { points: [{ text_fr: "C'est grave.", entryIds: [e1] }] });
    const s = await summarizeEntries({ summarizer: f, banned }, patient, entries);
    expect(f.prompts[1]).toContain("refusée");
    expect(s.kind).toBe("facts");
    expect(s.points.some((p) => p.text_fr.startsWith("Note ("))).toBe(true);
  });

  it("without AI, gives the factual summary citing the submissions", async () => {
    const s = await summarizeEntries({ banned }, patient, entries);
    expect(s.kind).toBe("facts");
    expect(s.points.every((p) => p.entryIds.length > 0)).toBe(true);
  });
});

describe("notes in summaries", () => {
  it("shows the 2 latest notes and counts the others in one line (crisis notes always shown)", async () => {
    const many = ["Je dors mal depuis lundi.", "J'ai mal aux genoux le matin.", "Je me sens très fatiguée ce soir.", "nheb nmout", "ok"].map((t, i) => entry(`00000000-0000-4000-8000-00000000020${i}`, 1 + i, 5, t));
    const texts = (await summarizeEntries({ banned }, patient, many)).points.map((p) => p.text_fr);
    expect(texts.filter((t) => t.startsWith("Note ("))).toEqual(["Note (03/12) : « Je me sens très fatiguée ce soir. »", "Note (04/12) : « nheb nmout »", "Note (02/12) : « J'ai mal aux genoux le matin. »"].sort((a, b) => (texts.indexOf(a) - texts.indexOf(b))));
    expect(texts.at(-1)).toBe("+ 2 autre(s) note(s), dont 1 très courte(s) : dans le détail des réponses.");
  });

  const withNotes = (...notes: string[]) => notes.map((t, i) => entry(`00000000-0000-4000-8000-00000000010${i}`, 2 + (i % 5), 5, t));

  it("gives full notes their own line and groups very short ones at the end", async () => {
    const s = await summarizeEntries({ banned }, patient, withNotes("Je dors mal depuis lundi.", "le", "chay", "dou5a"));
    const texts = s.points.map((p) => p.text_fr);
    expect(texts[0]).toBe("Note (02/12) : « Je dors mal depuis lundi. »");
    expect(texts.at(-1)).toBe("+ 3 autre(s) note(s), dont 3 très courte(s) : dans le détail des réponses.");
    expect(texts.filter((t) => t.startsWith("Note ("))).toHaveLength(1);
  });

  it("never groups crisis wording, however short", async () => {
    const s = await summarizeEntries({ banned }, patient, withNotes("nheb nmout"));
    expect(s.points[0]!.text_fr).toBe("Note (02/12) : « nheb nmout »");
  });

  it("shows the same note sent twice once, citing both submissions", async () => {
    const s = await summarizeEntries({ banned }, patient, withNotes("Je dors mal depuis lundi.", "je dors mal depuis lundi."));
    const notes = s.points.filter((p) => p.text_fr.startsWith("Note ("));
    expect(notes).toHaveLength(1);
    expect(notes[0]!.entryIds).toHaveLength(2);
  });
});
