import type { AgeBand, DiseaseProfile, Sex } from "@hk/contracts";
import { SUMMARY_FORMAT, SummaryOutput, isWeeklyTemplate, type DoctorSummary, type QuestionnaireResponse, type StaticTemplateId, type SummaryPoint, type TemplateId } from "../contracts.js";
import { weeklyTitleFr } from "./weekly.js";
import { showAnswer } from "../patient/format.js";
import { InvalidJson, SUGGESTIVE, withTimeout } from "./engine.js";
import { extractJson, type ChatClient } from "./nvidia.js";
import { summarize, summaryTextFr } from "./summary.js";
import { findBannedPhrases } from "./wording.js";
import { findCrisisPhrase } from "../safety/crisis.js";

/**
 * AI summaries for the doctor: one per submission, and one for everything since the last appointment.
 * Nemotron only restates what the patient answered. Every point must cite the submissions it comes
 * from and pass the checks below; failing points are dropped, and with no AI (or nothing left) the
 * doctor gets the factual summary instead. The doctor always sees the answers behind each point.
 */

export interface SummaryEntry {
  entryId: string;
  submittedAt: string;
  response: QuestionnaireResponse;
}

export interface SummaryPatient {
  profiles: DiseaseProfile[];
  ageBand: AgeBand;
  sex?: Sex;
}

/** Turns a prompt into raw model output (Nemotron, or a fake in tests). */
export interface Summarizer {
  readonly model: string;
  summarize(system: string, user: string): Promise<unknown>;
}

/** Interpretation, judgement or advice: not allowed in a summary that restates answers. */
export const INTERPRETS = [
  /\bdiagnosti/i,
  /\bpouss[ée]e\b/i,
  /\brassur/i,
  /\binqui[ée]t/i,
  /\bgrave\b/i,
  /\b(?:a)?normal/i,
  /\brisque/i,
  /\bsugg[èe]r/i,
  /\b[ée]voqu/i,
  /\bcompatible/i,
  /\bprobable/i,
  /\bn[ée]cessit/i,
  /\bil faut\b/i,
  /\bdevrai(?:t|ent)\b/i,
  /\brecommand/i,
  /\bconseill/i,
  /\bsurveill/i,
  /\baggravation\b/i,
  // Qualifying a value is judging it: "fatigue importante (7/10)" -> only "fatigue 7/10".
  /\b(?:tr[eè]s |assez |plut[oô]t )?(?:important|mod[ée]r|l[ée]g[eè]r|s[ée]v[eè]r|[ée]lev[ée]|faible|fort|intense|excellent|parfait|bon(?:ne)?|mauvais|bien|mal)(?:e|s|es)?\b/i,
  /\bhandicap/i,
  /\b(?:d[ée]s)?agr[ée]abl/i,
  /\bperturb/i,
  /\bpr[ée]occup/i,
  /\bpositi(?:f|ve)\b|\bn[ée]gati(?:f|ve)\b/i,
];

export const SUMMARY_SYSTEM = `Tu rédiges, pour le médecin, un résumé des réponses que son patient a données dans l'application. Tu n'es pas médecin.

Règles strictes :
- Rapporter uniquement ce que le patient a répondu : valeurs, durées, zones, choix, notes. Rien d'autre.
- Aucune interprétation, aucune hypothèse, aucun diagnostic, aucune cause, aucun conseil, aucun jugement (pas de « inquiétant », « normal », « grave », « risque »).
- Ne jamais qualifier une valeur : écrire « fatigue 7/10 », jamais « fatigue importante », « douleur modérée », « bonne journée », « excellente », « sommeil perturbé ».
- Ne reprends PAS les notes libres (texte écrit par le patient) : elles sont ajoutées telles quelles, automatiquement.
- Pour une question oui/non, écris la réponse telle quelle (« fourmillements aux pieds : oui »).
- Décrire les évolutions dans le temps seulement en citant les valeurs et les dates (ex. : fatigue 4/10 le 02/12, puis 8/10 le 05/12).
- Citer les notes libres du patient entre guillemets, telles quelles.
- Signaler les questions laissées sans réponse seulement si elles portent sur un sujet important pour le médecin.
- Chaque point cite les identifiants des soumissions dont il vient (entryIds).
- Aucun chiffre qui ne figure pas dans les réponses ou les dates.
- Écris des phrases courtes et lisibles pour un médecin pressé ; regroupe les valeurs liées (ex. « Journée 9/10, fatigue 0/10, douleur 0/10 ») ; ne recopie jamais l'intitulé des questions ni le format « question -> réponse ».
- Mets d'abord ce qui sort de l'ordinaire dans les réponses (valeurs extrêmes, « oui » à une question du médecin, réponses manquantes importantes).
- Peu de points, du plus utile au moins utile : un médecin doit tout lire en quelques secondes. Pour une période, résume la tendance (premières et dernières valeurs), pas chaque jour.

Réponds UNIQUEMENT avec un objet JSON, sans texte autour : {"points": [{"text_fr": "...", "entryIds": ["..."]}]}
JSON strictement valide : pas de guillemets doubles dans les textes (utilise « »).`;

const date = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Tunis" });
const TEMPLATE_FR: Record<StaticTemplateId, string> = { "daily-checkin": "point du jour", "symptom-report": "signalement de symptômes", "ra-weekly": "questionnaire hebdomadaire PR", "ra-haq": "questionnaire trimestriel de fonction (HAQ simplifié)", "ra-flare": "signalement « mes douleurs ont augmenté » (PR)" };
/** French name of a questionnaire: code templates above, weekly ones from their data file. */
export const templateFr = (id: TemplateId) => (isWeeklyTemplate(id) ? (weeklyTitleFr(id) ?? id).replace(/^Q/, "q") : TEMPLATE_FR[id]);
const ORIGIN_FR = { static: "questionnaire", doctor: "question du médecin", ai: "question de l'assistant" } as const;
const AGE_FR = { child: "enfant", teen: "adolescent", adult: "adulte", senior: "personne âgée" } as const;

/** The answers as the model reads them, oldest first. */
export function renderEntries(patient: SummaryPatient, entries: readonly SummaryEntry[]): string {
  const sorted = [...entries].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  return [
    `Patient : ${[patient.sex === "female" ? "femme" : patient.sex === "male" ? "homme" : null, AGE_FR[patient.ageBand]].filter(Boolean).join(", ")}. Maladie(s) déclarée(s) par le médecin : ${patient.profiles.join(", ")}.`,
    "",
    ...sorted.flatMap((e) => [
      `Soumission ${e.entryId} · ${date(e.submittedAt)} · ${templateFr(e.response.templateId)}`,
      // Free-text answers are not shown to the model: code adds them verbatim (or grouped when very short).
      ...e.response.items
        .filter((i) => i.question.answer.type !== "text" && i.question.answer.type !== "photo")
        .map((i) => `- ${i.question.text.fr} -> ${showAnswer(i.question, i.value, "fr")} (${ORIGIN_FR[i.question.origin]})`),
      "",
    ]),
  ].join("\n");
}

/** Numbers a point may contain: those in the cited answers, questions and dates, and small counts. */
function allowedNumbers(cited: readonly SummaryEntry[]): Set<string> {
  const nums = new Set<string>();
  const add = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).forEach((n) => nums.add(n.replace(",", ".").replace(/^0+(?=\d)/, "")));
  for (const e of cited) {
    add(date(e.submittedAt));
    for (const i of e.response.items) {
      add(i.question.text.fr);
      add(showAnswer(i.question, i.value, "fr"));
    }
  }
  for (let n = 1; n <= cited.length; n++) nums.add(String(n)); // "3 signalements"
  return nums;
}

const STOP_WORDS = new Set(["avez", "vous", "votre", "cette", "depuis", "pendant", "quelque", "chose", "remarque", "remarqué", "derniers", "dernier", "temps", "aujourd", "comment", "quelle", "quel"]);
const NEGATION = /\b(?:pas|sans|aucune?|non|ni|jamais|absence)\b/i;

/**
 * Yes/no answers: if a clause of the point names the question's subject, its negation must match the
 * answer ("fourmillements : oui" vs "pas de fourmillements"). Checked when the cited submissions agree.
 */
function contradictsYesNo(text: string, cited: readonly SummaryEntry[]): string | null {
  const byQuestion = new Map<string, { words: string[]; values: Set<boolean> }>();
  for (const e of cited)
    for (const i of e.response.items) {
      if (i.question.answer.type !== "yes-no" || typeof i.value !== "boolean") continue;
      const key = i.question.text.fr;
      const words = key
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .split(/[^a-z]+/)
        .filter((w) => w.length >= 7 && !STOP_WORDS.has(w));
      const q = byQuestion.get(key) ?? { words, values: new Set<boolean>() };
      q.values.add(i.value);
      byQuestion.set(key, q);
    }
  const clauses = text.split(/[.;\n]|,(?=\s*(?:et\s+)?(?:pas|sans|aucun|non)\b)/);
  for (const [question, { words, values }] of byQuestion) {
    if (values.size !== 1 || !words.length) continue;
    const answer = [...values][0];
    for (const clause of clauses) {
      const plain = clause.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (!words.some((w) => plain.includes(w))) continue;
      const saysNo = NEGATION.test(plain) || /:\s*non\b/.test(plain);
      const saysYes = /:\s*oui\b/.test(plain);
      if ((answer && saysNo && !saysYes) || (!answer && !saysNo)) return `contradicts the answer to: ${question}`;
    }
  }
  return null;
}

const QUOTE = /«\s*([^»]+?)\s*»|"([^"]+)"/g;
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Why a point is refused, or null if it passes. */
function refusePoint(text: string, cited: readonly SummaryEntry[], banned: readonly string[]): string | null {
  // Quotes must be the patient's own words, verbatim; they are then left out of the wording checks.
  const said = cited.flatMap((e) => e.response.items.flatMap((i) => (typeof i.value === "string" ? [squash(i.value)] : [])));
  for (const m of text.matchAll(QUOTE)) {
    const quote = squash(m[1] ?? m[2] ?? "");
    if (!said.some((s) => s.includes(quote))) return `quote not in the patient's answers: ${quote}`;
  }
  const own = text.replace(QUOTE, " ");
  const hit = findBannedPhrases(own, banned)[0];
  if (hit) return `banned phrase: ${hit}`;
  const re = [...SUGGESTIVE, ...INTERPRETS].find((r) => r.test(own));
  if (re) return `interpretation: ${re}`;
  const contradiction = contradictsYesNo(own, cited);
  if (contradiction) return contradiction;
  const allowed = allowedNumbers(cited);
  const unknown = (own.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".").replace(/^0+(?=\d)/, "")).find((n) => !allowed.has(n));
  if (unknown) return `number not in the answers: ${unknown}`;
  return null;
}

/** Keeps the points that cite real submissions and pass every check. */
export function checkSummary(raw: unknown, entries: readonly SummaryEntry[], banned: readonly string[]): { ok: true; points: SummaryPoint[]; dropped: number } | { ok: false; reason: string } {
  if (raw instanceof InvalidJson) return { ok: false, reason: `invalid JSON: ${raw.message}` };
  const parsed = SummaryOutput.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: `invalid format: ${parsed.error.issues[0]?.message ?? ""}` };
  const byId = new Map(entries.map((e) => [e.entryId, e]));
  const points: SummaryPoint[] = [];
  let dropped = 0;
  for (const p of parsed.data.points) {
    const cited = [...new Set(p.entryIds)].filter((id) => byId.has(id));
    const text = p.text_fr.trim().slice(0, 400);
    if (!cited.length || text.length < 3 || refusePoint(text, cited.map((id) => byId.get(id)!), banned)) {
      dropped++;
      continue;
    }
    points.push({ text_fr: text, entryIds: cited });
  }
  return points.length ? { ok: true, points, dropped } : { ok: false, reason: `no valid point (${dropped} dropped)` };
}

/** The factual summary (no AI): same lines as the one-page summary. */
const ALL_TIME = { from: "1970-01-01T00:00:00.000Z", to: "9999-12-31T00:00:00.000Z" };
const toPoint = (i: { sourceEntryIds: readonly string[] } & Parameters<typeof summaryTextFr>[0]) => ({ text_fr: summaryTextFr(i), entryIds: [...i.sourceEntryIds] as string[] });

/** The factual summary: the same short lines as the one-page summary (scales on one line, latest notes). */
export function factsSummary(entries: readonly SummaryEntry[], now: Date): DoctorSummary {
  const points = summarize(entries, ALL_TIME).map(toPoint);
  return { kind: "facts", points, entryIds: entries.map((e) => e.entryId), generatedAt: now.toISOString(), dropped: 0, format: SUMMARY_FORMAT };
}

/** Notes as summary points, compact: crisis and latest notes verbatim first, the "+N other notes" line last. */
function compactNotes(entries: readonly SummaryEntry[]): { first: SummaryPoint[]; last: SummaryPoint[] } {
  const items = summarize(entries, ALL_TIME).filter((i) => i.kind === "patient-question");
  return { first: items.filter((i) => i.messageKey === "a.summary.patient-note").map(toPoint), last: items.filter((i) => i.messageKey !== "a.summary.patient-note").map(toPoint) };
}

/**
 * A note worth its own line: crisis wording always; otherwise at least 2 words and 8 letters.
 * Very short notes ("le", "ok") are not dropped (an Arabizi word like "dou5a" can mean dizziness):
 * they are grouped in one line at the end, for the doctor to read in the answers.
 */
export function isShortNote(text: string): boolean {
  if (findCrisisPhrase(text)) return false;
  const words = text.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  return words.length < 2 || letters < 8;
}

/** The patient's free-text answers, verbatim (never left to the AI): full notes, and short ones grouped. */
export function noteGroups(entries: readonly SummaryEntry[]): { notes: SummaryPoint[]; shortGroup: SummaryPoint | null } {
  const notes: SummaryPoint[] = [];
  const short: { text: string; day: string; entryId: string }[] = [];
  const seen = new Map<string, SummaryPoint>();
  for (const e of [...entries].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)))
    for (const i of e.response.items) {
      if (i.question.answer.type !== "text" || typeof i.value !== "string" || !i.value.trim()) continue;
      const text = i.value.trim();
      if (isShortNote(text)) {
        short.push({ text, day: date(e.submittedAt).slice(0, 5), entryId: e.entryId });
        continue;
      }
      const key = text.toLowerCase();
      const same = seen.get(key);
      if (same) {
        if (!same.entryIds.includes(e.entryId)) same.entryIds.push(e.entryId); // same note again: one line
        continue;
      }
      const point = { text_fr: `Note du patient (${date(e.submittedAt)}) : « ${text} »`, entryIds: [e.entryId] };
      seen.set(key, point);
      notes.push(point);
    }
  const shortGroup = short.length
    ? {
        text_fr: `Notes très courtes, sans phrase (${short.length}) : ${short.map((s) => `« ${s.text} » (${s.day})`).join(", ")} ; à lire dans le détail des réponses.`,
        entryIds: [...new Set(short.map((s) => s.entryId))],
      }
    : null;
  return { notes, shortGroup };
}

/** Every note as points: full ones first, the short-notes line last. */
export function notePoints(entries: readonly SummaryEntry[]): SummaryPoint[] {
  const { notes, shortGroup } = noteGroups(entries);
  return shortGroup ? [...notes, shortGroup] : notes;
}

const plainText = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\ble \d{1,2}\/\d{1,2}(?:\/\d{4})?/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Full notes first, then AI points (minus those repeating a note or each other), then the short-notes line. */
function withoutRepeats(entries: readonly SummaryEntry[], aiPoints: SummaryPoint[], maxAiPoints: number): SummaryPoint[] {
  const { first, last } = compactNotes(entries);
  const said = entries.flatMap((e) => e.response.items.flatMap((i) => (i.question.answer.type === "text" && typeof i.value === "string" ? [i.value] : [])));
  const noteTexts = said.map((t) => plainText(t));
  const seen = new Set<string>();
  const kept = aiPoints.filter((p) => {
    const t = plainText(p.text_fr.replace(/^note[^:]*:\s*/i, ""));
    // A point that only lists unanswered questions tells the doctor nothing.
    const parts = p.text_fr.split(/[,;·]/).map((x) => x.trim()).filter(Boolean);
    if (parts.length && parts.every((x) => /sans r[ée]ponse|non renseign/i.test(x))) return false;
    if (!t || seen.has(t) || noteTexts.some((n) => n === t || (n.length > 3 && t.includes(n) && t.length <= n.length + 15))) return false;
    seen.add(t);
    return true;
  });
  return [...first, ...kept.slice(0, maxAiPoints), ...last];
}

export interface SummaryDeps {
  summarizer?: Summarizer;
  banned: readonly string[];
  timeoutMs?: number;
  now?: () => Date;
  onRefused?: (reason: string) => void;
}

/** AI summary of these submissions, or the factual one when AI is off, fails or leaves nothing. */
/** At most this many AI points: a summary is read in seconds. One submission: 3; a period: 4. */
export const MAX_AI_POINTS = { one: 3, period: 4 } as const;

export async function summarizeEntries(deps: SummaryDeps, patient: SummaryPatient, entries: readonly SummaryEntry[]): Promise<DoctorSummary> {
  const maxAiPoints = entries.length > 1 ? MAX_AI_POINTS.period : MAX_AI_POINTS.one;
  const now = deps.now ?? (() => new Date());
  if (!deps.summarizer || !entries.length) return factsSummary(entries, now());
  let feedback = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await withTimeout(deps.summarizer.summarize(SUMMARY_SYSTEM, renderEntries(patient, entries) + `\nAu plus ${maxAiPoints} points.` + feedback), deps.timeoutMs ?? 20_000);
      const checked = checkSummary(raw, entries, deps.banned);
      if (checked.ok)
        return { kind: "ai", model: deps.summarizer.model, points: withoutRepeats(entries, checked.points, maxAiPoints), format: SUMMARY_FORMAT, entryIds: entries.map((e) => e.entryId), generatedAt: now().toISOString(), dropped: checked.dropped };
      deps.onRefused?.(checked.reason);
      feedback = `\n\nTa réponse précédente a été refusée (${checked.reason}). Respecte strictement les règles et le format JSON.`;
    } catch (e) {
      deps.onRefused?.(`summarizer failed: ${e instanceof Error ? e.message : String(e)}`);
      break;
    }
  }
  return factsSummary(entries, now());
}

export function createNemotronSummarizer(client: ChatClient): Summarizer {
  return {
    model: client.model,
    async summarize(system, user) {
      const reply = await client.chat([{ role: "system", content: system }, { role: "user", content: user }], { temperature: 0.1, maxTokens: 900 });
      try {
        return extractJson(reply);
      } catch (e) {
        return new InvalidJson(e instanceof Error ? e.message : String(e));
      }
    },
  };
}
