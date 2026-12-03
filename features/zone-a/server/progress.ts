import { isWeeklyTemplate } from "../contracts.js";
import { z } from "zod";
import type { GlucoseContext, GlucoseReading } from "../glucose.js";
import { CONTEXT_FR } from "../glucose.js";
import type { PatientQuestion } from "../contracts.js";
import type { SummaryEntry } from "./aiSummary.js";
import { INTERPRETS } from "./aiSummary.js";
import { InvalidJson, SUGGESTIVE, withTimeout } from "./engine.js";
import type { Summarizer, SummaryPatient } from "./aiSummary.js";
import { findBannedPhrases } from "./wording.js";

/**
 * Progress for the doctor: this period (since the last appointment) against the previous period of the
 * same length. Everything is computed here; Nemotron only writes highlights from these numbers, each
 * citing the rows it uses, and every point is checked against them. Directions are neutral (up / down /
 * stable): whether "up" is good depends on the measure, and that judgement is the doctor's.
 */

export type { Direction, Engagement, ProgressPoint, ProgressReport, ProgressRow, Stats } from "../progressTypes.js";
import type { Direction, Engagement, ProgressPoint, ProgressReport, ProgressRow, Stats } from "../progressTypes.js";

export interface ProgressAlert {
  level: number;
  createdAt: string;
  acknowledgedAt: string | null;
}

type Scale = { id: string; template: string; question: string; label: string; unit?: string; tolerance?: number };
const SCALES: Scale[] = [
  { id: "a.ra-weekly.ra-douleur", template: "ra-weekly", question: "ra-douleur", label: "Douleur articulaire (hebdo PR)" },
  { id: "a.ra-weekly.ra-globale", template: "ra-weekly", question: "ra-globale", label: "Évaluation globale de la maladie (hebdo PR)" },
  { id: "a.ra-weekly.ra-fatigue", template: "ra-weekly", question: "ra-fatigue", label: "Fatigue (hebdo PR)" },
  { id: "a.ra-weekly.ra-nuits", template: "ra-weekly", question: "ra-nuits", label: "Nuits avec réveil par la douleur (hebdo PR)", unit: "nuits", tolerance: 1 },
  { id: "a.daily-checkin.journee", template: "daily-checkin", question: "journee", label: "Journée dans l'ensemble" },
  { id: "a.daily-checkin.fatigue", template: "daily-checkin", question: "fatigue", label: "Fatigue" },
  { id: "a.daily-checkin.douleur", template: "daily-checkin", question: "douleur", label: "Douleur" },
  { id: "a.symptom-report.intensite", template: "symptom-report", question: "intensite", label: "Intensité des symptômes signalés" },
];
const GLUCOSE_CONTEXTS: GlucoseContext[] = ["after-meal", "fasting", "before-meal", "bedtime", "night", "other"];

const round1 = (n: number) => Math.round(n * 10) / 10;
function stats(values: number[]): Stats {
  if (!values.length) return { n: 0, mean: null, min: null, max: null };
  return { n: values.length, mean: round1(values.reduce((a, b) => a + b, 0) / values.length), min: Math.min(...values), max: Math.max(...values) };
}
function compare(cur: Stats, prev: Stats, tolerance: number): { delta: number | null; direction: Direction } {
  if (cur.mean === null || prev.mean === null) return { delta: null, direction: "n/a" };
  const delta = round1(cur.mean - prev.mean);
  return { delta, direction: Math.abs(delta) < tolerance ? "stable" : delta > 0 ? "up" : "down" };
}
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" });

export interface ProgressInput {
  since: string;
  until: string;
  responses: readonly SummaryEntry[];
  glucose: readonly GlucoseReading[];
  questions: readonly PatientQuestion[];
  alerts: readonly ProgressAlert[];
}

/** The computed part: period against the previous period of the same length. */
export function computeProgress({ since, until, responses, glucose, questions, alerts }: ProgressInput): Omit<ProgressReport, "narrative"> {
  const span = Date.parse(until) - Date.parse(since);
  const previousSince = new Date(Date.parse(since) - span).toISOString();
  const inCur = (iso: string) => iso >= since && iso <= until;
  const inPrev = (iso: string) => iso >= previousSince && iso < since;
  const rows: ProgressRow[] = [];

  // Weekly questionnaires from data: every 0-10 scale they ask, labelled with the question as written.
  const weeklyScales = new Map<string, Scale>();
  for (const r of responses)
    if (isWeeklyTemplate(r.response.templateId))
      for (const i of r.response.items)
        if (i.question.origin === "static" && i.question.answer.type === "scale")
          weeklyScales.set(`a.${r.response.templateId}.${i.question.id}`, { id: `a.${r.response.templateId}.${i.question.id}`, template: r.response.templateId, question: i.question.id, label: i.question.text.fr });
  for (const s of [...SCALES, ...weeklyScales.values()]) {
    const pick = (keep: (iso: string) => boolean) =>
      responses.flatMap((r) =>
        r.response.templateId === s.template && keep(r.submittedAt)
          ? r.response.items.flatMap((i) => (i.question.origin === "static" && i.question.id === s.question && typeof i.value === "number" ? [{ v: i.value, id: r.entryId }] : []))
          : [],
      );
    const cur = pick(inCur);
    const prev = pick(inPrev);
    if (!cur.length && !prev.length) continue;
    const current = stats(cur.map((x) => x.v));
    const previous = stats(prev.map((x) => x.v));
    rows.push({ id: s.id, kind: "scale", label: s.label, unit: s.unit ?? "/10", current, previous, ...compare(current, previous, s.tolerance ?? 0.5), entryIds: [...new Set(cur.map((x) => x.id))] });
  }

  for (const c of GLUCOSE_CONTEXTS) {
    const cur = glucose.filter((g) => g.context === c && inCur(g.measuredAt));
    const prev = glucose.filter((g) => g.context === c && inPrev(g.measuredAt));
    if (!cur.length && !prev.length) continue;
    const current = stats(cur.map((g) => g.valueMgDl));
    const previous = stats(prev.map((g) => g.valueMgDl));
    rows.push({ id: `a.glucose.${c}`, kind: "glucose", label: `Glycémie ${CONTEXT_FR[c]}`, unit: "mg/dL", current, previous, ...compare(current, previous, 10), entryIds: cur.map((g) => g.entryId) });
  }

  // Yes/no answers to the doctor's own questions (side effects...): how often "oui".
  const yesNo = new Map<string, { label: string; cur: boolean[]; prev: boolean[]; ids: string[] }>();
  for (const r of responses)
    for (const i of r.response.items) {
      if (i.question.origin !== "doctor" || i.question.answer.type !== "yes-no" || typeof i.value !== "boolean") continue;
      const key = `dq.${i.question.doctorQuestionId}`;
      const row = yesNo.get(key) ?? { label: i.question.text.fr, cur: [], prev: [], ids: [] };
      if (inCur(r.submittedAt)) (row.cur.push(i.value), row.ids.push(r.entryId));
      else if (inPrev(r.submittedAt)) row.prev.push(i.value);
      yesNo.set(key, row);
    }
  for (const [id, r] of yesNo) {
    if (!r.cur.length && !r.prev.length) continue;
    const yc = r.cur.filter(Boolean).length;
    const yp = r.prev.filter(Boolean).length;
    rows.push({
      id,
      kind: "yes-no",
      label: r.label,
      unit: "",
      current: { n: r.cur.length, mean: null, min: null, max: null },
      previous: { n: r.prev.length, mean: null, min: null, max: null },
      delta: null,
      direction: "n/a",
      yes: { current: yc, previous: yp },
      entryIds: r.ids,
    });
  }

  const daysOf = (keep: (iso: string) => boolean) => new Set(responses.filter((r) => r.response.templateId === "daily-checkin" && keep(r.submittedAt)).map((r) => dayKey(r.submittedAt))).size;
  const curAlerts = alerts.filter((a) => inCur(a.createdAt));
  const engagement: Engagement = {
    periodDays: Math.max(1, Math.round(span / 86_400_000)),
    checkinDays: daysOf(inCur),
    checkinDaysPrevious: daysOf(inPrev),
    symptomReports: responses.filter((r) => r.response.templateId === "symptom-report" && inCur(r.submittedAt)).length,
    symptomReportsPrevious: responses.filter((r) => r.response.templateId === "symptom-report" && inPrev(r.submittedAt)).length,
    questionsAsked: questions.filter((q) => inCur(q.askedAt)).length,
    questionsOpen: questions.filter((q) => !q.answeredAt).length,
    alerts: { 1: curAlerts.filter((a) => a.level === 1).length, 2: curAlerts.filter((a) => a.level === 2).length, 3: curAlerts.filter((a) => a.level === 3).length },
    alertsOpen: alerts.filter((a) => !a.acknowledgedAt).length,
  };
  return { since, previousSince, until, rows, engagement };
}

const DIR_FR: Record<Direction, string> = { up: "en hausse", down: "en baisse", stable: "stable", "n/a": "pas de comparaison possible" };
const fmt = (n: number | null) => (n === null ? "-" : String(n).replace(".", ","));

/** Each row and engagement figure as one line with its id: what Nemotron reads and what points cite. */
export function renderProgress(p: Omit<ProgressReport, "narrative">): Map<string, string> {
  const lines = new Map<string, string>();
  for (const r of p.rows) {
    if (r.kind === "yes-no")
      lines.set(r.id, `Question du médecin « ${r.label} » : « oui » ${r.yes!.current} fois sur ${r.current.n} réponses (période précédente : ${r.yes!.previous} sur ${r.previous.n})`);
    else
      lines.set(
        r.id,
        `${r.label} (${r.unit}) : période actuelle ${r.current.n} valeur(s), moyenne ${fmt(r.current.mean)}, min ${fmt(r.current.min)}, max ${fmt(r.current.max)} ; période précédente ${r.previous.n} valeur(s), moyenne ${fmt(r.previous.mean)} ; écart ${r.delta === null ? "-" : (r.delta > 0 ? "+" : "") + fmt(r.delta)} ; ${DIR_FR[r.direction]}`,
      );
  }
  const e = p.engagement;
  lines.set("eng.checkins", `Points du jour remplis : ${e.checkinDays} jour(s) sur ${e.periodDays} (période précédente : ${e.checkinDaysPrevious})`);
  lines.set("eng.symptoms", `Signalements de symptômes : ${e.symptomReports} (période précédente : ${e.symptomReportsPrevious})`);
  lines.set("eng.questions", `Questions écrites par le patient pour son médecin : ${e.questionsAsked} sur la période ; en attente d'une réponse du médecin : ${e.questionsOpen}`);
  lines.set("eng.alerts", `Alertes déclenchées sur la période : niveau 1 : ${e.alerts[1]}, niveau 2 : ${e.alerts[2]}, niveau 3 : ${e.alerts[3]} ; pas encore prises en charge par le médecin : ${e.alertsOpen}`);
  return lines;
}

export const PROGRESS_SYSTEM = `Tu aides un médecin à voir l'évolution de son patient entre deux périodes. Tu n'es pas médecin.
Tu reçois des lignes de chiffres déjà calculés, chacune avec un identifiant entre crochets.

Règles strictes :
- N'utilise que ces chiffres. N'en calcule pas d'autres, n'en arrondis pas d'autres.
- Pour décrire un changement, reprends le sens indiqué dans la ligne : « en hausse », « en baisse » ou « stable ».
- Aucun jugement : pas de « amélioration », « aggravation », « bon », « mauvais », « inquiétant », « normal ».
- Aucun diagnostic, aucune cause, aucun conseil.
- Chaque point cite les identifiants des lignes utilisées (basis).
- 2 à 4 points courts, du changement le plus marqué au moins marqué ; ne cite que ce qui a changé ou demande l'attention du médecin.
- Si une question oui/non du médecin a changé (ex. « oui » 3 fois sur 3 contre 0 sur 3), fais-en un point.
- S'il y a des alertes non traitées ou des questions sans réponse, fais-en un point.
- N'écris pas les identifiants dans le texte : mets-les seulement dans basis.

Réponds UNIQUEMENT avec un objet JSON : {"points": [{"text_fr": "...", "basis": ["identifiant", ...]}]}
JSON strictement valide : pas de guillemets doubles dans les textes (utilise « »).`;

const Output = z.object({ points: z.array(z.object({ text_fr: z.string(), basis: z.array(z.string()) })).max(10) });
const norm = (n: string) => n.replace(",", ".").replace(/^0+(?=\d)/, "").replace(/^\+/, "");
const numbersIn = (s: string) => (s.match(/[+-]?\d+(?:[.,]\d+)?/g) ?? []).map((n) => norm(n.replace(/^-/, "")));

const UP = /\b(?:hausse|augment|plus haut|mont[ée])/i;
const DOWN = /\b(?:baisse|diminu|plus bas|descend)/i;
const STABLE = /\b(?:stable|inchang|similaire|identique)/i;
const JUDGES = [/\bam[ée]lior/i, /\bd[ée]t[ée]rior/i, /\bprogr[eè]s\b/i, /\bfavorable/i];

/** Keeps the points that cite real rows, use only their numbers and agree with their directions. */
export function checkProgress(raw: unknown, lines: Map<string, string>, rows: readonly ProgressRow[], banned: readonly string[], extraNumbers: readonly string[] = []): { ok: true; points: ProgressPoint[]; dropped: number } | { ok: false; reason: string } {
  if (raw instanceof InvalidJson) return { ok: false, reason: `invalid JSON: ${raw.message}` };
  const parsed = Output.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "invalid format" };
  const points: ProgressPoint[] = [];
  let dropped = 0;
  for (const p of parsed.data.points) {
    const basis = [...new Set(p.basis)].filter((id) => lines.has(id));
    // Models sometimes paste the row ids into the text: the basis already carries them.
    const text = p.text_fr.replace(/\s*\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim().slice(0, 400);
    const allowed = new Set([...basis.flatMap((id) => numbersIn(lines.get(id)!)), ...extraNumbers.flatMap(numbersIn)]);
    const cited = rows.filter((r) => basis.includes(r.id));
    const dirs = new Set(cited.map((r) => r.direction));
    const bad =
      !basis.length ||
      text.length < 3 ||
      findBannedPhrases(text, banned).length > 0 ||
      [...SUGGESTIVE, ...INTERPRETS, ...JUDGES].some((re) => re.test(text)) ||
      numbersIn(text).some((n) => !allowed.has(n)) ||
      (UP.test(text) && !dirs.has("up")) ||
      (DOWN.test(text) && !dirs.has("down")) ||
      (STABLE.test(text) && cited.length > 0 && !dirs.has("stable"));
    if (bad) dropped++;
    else points.push({ text_fr: text, basis });
  }
  return points.length ? { ok: true, points: points.slice(0, MAX_HIGHLIGHTS), dropped } : { ok: false, reason: `no valid point (${dropped} dropped)` };
}

/** Highlights kept, at most: the table below holds everything else. */
export const MAX_HIGHLIGHTS = 4;

/** Computed progress plus, when AI is on, highlights written from it and checked. */
export async function progressReport(
  deps: { summarizer?: Summarizer; banned: readonly string[]; timeoutMs?: number; onRefused?: (r: string) => void },
  patient: SummaryPatient,
  input: ProgressInput,
): Promise<ProgressReport> {
  const computed = computeProgress(input);
  const lines = renderProgress(computed);
  const none = { kind: "none" as const, points: [], dropped: 0 };
  const hasData = computed.rows.length > 0 || computed.engagement.symptomReports > 0 || computed.engagement.questionsAsked > 0;
  if (!deps.summarizer || !hasData) return { ...computed, narrative: none };
  const user = [
    `Patient : ${patient.profiles.join(", ")}, ${patient.ageBand}${patient.sex ? `, ${patient.sex === "female" ? "femme" : "homme"}` : ""}.`,
    `Période actuelle : du ${dayKey(computed.since)} au ${dayKey(computed.until)} ; période précédente : du ${dayKey(computed.previousSince)} au ${dayKey(computed.since)}.`,
    "",
    ...[...lines].map(([id, line]) => `[${id}] ${line}`),
  ].join("\n");
  let feedback = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await withTimeout(deps.summarizer.summarize(PROGRESS_SYSTEM, user + feedback), deps.timeoutMs ?? 20_000);
      const dates = [computed.since, computed.until, computed.previousSince].map(dayKey);
      const checked = checkProgress(raw, lines, computed.rows, deps.banned, dates);
      if (checked.ok) return { ...computed, narrative: { kind: "ai", model: deps.summarizer.model, points: checked.points, dropped: checked.dropped } };
      deps.onRefused?.(checked.reason);
      feedback = `\n\nRéponse précédente refusée (${checked.reason}). Respecte strictement les règles.`;
    } catch (e) {
      deps.onRefused?.(`progress failed: ${e instanceof Error ? e.message : String(e)}`);
      break;
    }
  }
  return { ...computed, narrative: none };
}
