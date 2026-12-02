import { z } from "zod";
import type { ClinicalReference, PatientQuestion } from "../contracts.js";
import { showAnswer } from "../patient/format.js";
import type { SummaryEntry, Summarizer, SummaryPatient } from "./aiSummary.js";
import { notePoints } from "./aiSummary.js";
import { InvalidJson, withTimeout } from "./engine.js";
import { computeProgress, renderProgress, type ProgressInput } from "./progress.js";
import { detectRa, latestWeekly, rapid3Band, rapid3Simplified, type RaFinding } from "./raRules.js";
import { findBannedPhrases } from "./wording.js";
import type { AnalysisItem, AnalysisReport } from "../analysisTypes.js";

export type { AnalysisItem, AnalysisReport } from "../analysisTypes.js";

/**
 * Decision support for the doctor, never shown to the patient. For a disease with a monitoring guide
 * from the med student (today: rheumatoid arthritis), it lists the guide's situations the patient's data
 * point to, with hypotheses to check and the guide's follow-up suggestions.
 *
 * - The code computes the facts and detects situations from the guide's criteria (raRules.ts).
 * - Nemotron reads the guide, the facts and the detections, and may propose situations "to check" with a
 *   rationale. It may only use the guide's situations and suggestions, must cite the facts it relies on,
 *   use only their numbers, and never propose a treatment change, a dose, a prescription or a certainty.
 * - Situations the code detected are always shown, whatever the model says.
 */

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Tunis" });

const LEVEL_ORDER = { rouge: 0, orange: 1, facteur: 2, vert: 3 } as const;

/** Every fact the analysis may cite, by id: the latest weekly answers, scores, evolution, alerts, notes. */
export function buildFacts(input: ProgressInput & { questions: readonly PatientQuestion[] }): { facts: Map<string, string>; findings: RaFinding[]; rapid3: AnalysisReport["scores"]["rapid3"] } {
  const facts = new Map<string, string>();
  const { latest, previous } = latestWeekly(input.responses, input.since);
  if (latest) {
    facts.set("ra.semaine", `Dernier questionnaire hebdomadaire PR : ${day(latest.submittedAt)}${previous ? ` (précédent : ${day(previous.submittedAt)})` : ""}`);
    for (const i of latest.response.items) {
      if (i.question.origin !== "static" || i.question.answer.type === "text") continue; // free text stays on our server
      const before = previous?.response.items.find((p) => p.question.origin === "static" && p.question.id === i.question.id);
      facts.set(`ra.${i.question.id}`, `${i.question.text.fr} -> ${showAnswer(i.question, i.value, "fr")}${before ? ` (semaine précédente : ${showAnswer(before.question, before.value, "fr")})` : ""}`);
    }
  }
  const r3 = rapid3Simplified(latest);
  const r3prev = rapid3Simplified(previous);
  const rapid3 = r3 ? { score: r3.score, previous: r3prev?.score ?? null, band: rapid3Band(r3.score) } : null;
  if (rapid3)
    facts.set(
      "score.rapid3",
      `RAPID3 simplifié (approximation) : ${rapid3.score} sur 30 (douleur ${r3!.pain} + globale ${r3!.global} + fonction ${r3!.fn}), ${rapid3.band}${rapid3.previous !== null ? ` ; semaine précédente : ${rapid3.previous} sur 30` : ""}`,
    );
  facts.set("score.das28", "DAS28 : non calculable (nombre d'articulations douloureuses et gonflées sur 28 et CRP non saisis)");
  for (const [id, line] of renderProgress(computeProgress(input))) facts.set(`evo.${id}`, line);
  notePoints(input.responses.filter((r) => r.submittedAt >= input.since)).forEach((n, i) => facts.set(`note.${i + 1}`, n.text_fr));
  return { facts, findings: detectRa(latest, previous), rapid3 };
}

const Output = z.object({
  items: z
    .array(z.object({ situationId: z.string(), rationale_fr: z.string(), basis: z.array(z.string()), suggestionIds: z.array(z.string()).default([]) }))
    .max(12),
});

/** Treatment decisions belong to the doctor: no dose, no start/stop/change of a treatment, no prescription. */
const TREATMENT = [
  /\b\d+(?:[.,]\d+)?\s?(?:mg|g|ml|ui)\b/i,
  /\b(?:augment|diminu|r[ée]du|arr[eê]t|suspend|interromp|introdu|d[ée]marr|commenc|prescri|remplac|switch|chang)\w*\s+(?:(?:la|le|les|du|de|sa|son|ses)\s+)?(?:dose|posologie|traitement|m[ée]thotrexate|cortico|biot|anti|ains)/i,
];
const CERTAINTY = [/\bdiagnostic\b/i, /\bconfirm[ée]/i, /\bcertain/i, /\bs[uû]rement\b/i, /\bil s'agit d/i];
const nums = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".").replace(/^0+(?=\d)/, ""));

export const ANALYSIS_SYSTEM = `Tu assistes un médecin qui suit un patient atteint de polyarthrite rhumatoïde. Tu n'es pas médecin et tu ne poses pas de diagnostic.
Tu reçois : le référentiel de surveillance rédigé par l'étudiant en médecine de l'équipe (situations avec un identifiant, un niveau, des critères et des suggestions identifiées), des faits calculés sur les réponses du patient (chacun avec un identifiant) et les situations déjà détectées par des règles.

Ta tâche : indiquer au médecin les situations du référentiel que les faits évoquent, comme pistes à vérifier, et pour chacune les suggestions du référentiel utiles.

Règles strictes :
- N'utilise QUE les situations et suggestions du référentiel (par leurs identifiants). N'invente aucune situation, maladie ou suggestion.
- Pour chaque piste, explique en une ou deux phrases quels faits la soutiennent, en reprenant leurs valeurs ; cite leurs identifiants dans basis.
- Formule comme une hypothèse à vérifier (« évoque », « à vérifier »), jamais comme un diagnostic ou une certitude.
- Ne propose jamais de modifier, arrêter, commencer un traitement ni une dose ; pas de posologie.
- Si un fait montre l'absence d'un critère, ne propose pas la situation ; si tu la proposes avec un critère manquant (par exemple pas de fièvre), écris-le explicitement (« critère non rempli : … ») et ne dis pas qu'elle correspond au critère.
- Classe de la plus urgente (rouge) à la moins urgente.

Réponds UNIQUEMENT avec un objet JSON : {"items": [{"situationId": "...", "rationale_fr": "...", "basis": ["id-fait", ...], "suggestionIds": ["id", ...]}]}
JSON strictement valide : pas de guillemets doubles dans les textes (utilise « »).`;

function renderReference(ref: ClinicalReference): string {
  return ref.situations
    .map((s) => `- (${s.id}) [${s.level}] ${s.hypothesis_fr}. Critères : ${s.criteria_fr} Suggestions : ${s.suggestions.map((x) => `(${x.id}) ${x.text_fr}`).join(" ; ")}`)
    .join("\n");
}

/** AI items that pass every check; the reason for each one refused. */
export function checkAnalysis(raw: unknown, ref: ClinicalReference, facts: Map<string, string>, extraNumbers: readonly string[], banned: readonly string[]) {
  if (raw instanceof InvalidJson) return { ok: false as const, reason: `invalid JSON: ${raw.message}` };
  const parsed = Output.safeParse(raw);
  if (!parsed.success) return { ok: false as const, reason: "invalid format" };
  const kept: { situationId: string; rationale_fr: string; basis: string[]; suggestionIds: string[] }[] = [];
  const refused: string[] = [];
  for (const it of parsed.data.items) {
    const situation = ref.situations.find((s) => s.id === it.situationId);
    const basis = [...new Set(it.basis)].filter((id) => facts.has(id));
    // Fact ids pasted in the text ("(ra.ra-rf-toux)", "[evo...]") are dropped: the basis carries them.
    const text = it.rationale_fr
      .replace(/\s*\[[^\]]*\]/g, "")
      .replace(/\s*\((?:ra|evo|score|note)\.[^)]*\)/g, "")
      .replace(/\s+/g, " ")
      .replace(/\s+([.,;:])/g, "$1")
      .trim()
      .slice(0, 500);
    const allowed = new Set([...basis.flatMap((id) => nums(facts.get(id)!)), ...extraNumbers.flatMap(nums)]);
    const why = !situation
      ? `unknown situation ${it.situationId}`
      : !basis.length
        ? "no fact cited"
        : text.length < 5
          ? "empty rationale"
          : findBannedPhrases(text, banned)[0]
            ? "banned phrase"
            : TREATMENT.some((re) => re.test(text))
              ? "treatment change or dose"
              : CERTAINTY.some((re) => re.test(text))
                ? "stated as a certainty"
                : nums(text).find((n) => !allowed.has(n))
                  ? "number not in the cited facts"
                  : null;
    if (why) {
      refused.push(why);
      continue;
    }
    const allowedSuggestions = new Set(situation!.suggestions.map((s) => s.id));
    kept.push({ situationId: it.situationId, rationale_fr: text, basis, suggestionIds: [...new Set(it.suggestionIds)].filter((id) => allowedSuggestions.has(id)) });
  }
  return { ok: true as const, kept, refused };
}

export interface AnalysisDeps {
  summarizer?: Summarizer;
  banned: readonly string[];
  timeoutMs?: number;
  onRefused?: (reason: string) => void;
}

export async function analyze(
  deps: AnalysisDeps,
  patient: SummaryPatient,
  references: readonly ClinicalReference[],
  input: ProgressInput & { questions: readonly PatientQuestion[] },
): Promise<AnalysisReport> {
  const ref = references.find((r) => patient.profiles.includes(r.profile));
  const { facts, findings, rapid3 } = buildFacts(input);
  const base = {
    supported: !!ref,
    reference: ref ? { id: ref.id, source: ref.source, status: ref.status } : null,
    since: input.since,
    scores: { rapid3, das28: { computable: false, reason: "NAD et NAG (28 articulations) et CRP non saisis" } },
    facts: Object.fromEntries(facts),
  };
  if (!ref) return { ...base, items: [], model: null, dropped: 0 };

  let aiItems: { situationId: string; rationale_fr: string; basis: string[]; suggestionIds: string[] }[] = [];
  let dropped = 0;
  if (deps.summarizer && (findings.length || facts.has("ra.semaine"))) {
    const user = [
      `Patient : ${patient.profiles.join(", ")}, ${patient.ageBand}${patient.sex ? `, ${patient.sex === "female" ? "femme" : "homme"}` : ""}. Période : depuis le ${day(input.since)}.`,
      "",
      "Référentiel (étudiant en médecine) :",
      renderReference(ref),
      "",
      "Faits :",
      // Notes are the patient's own words: shown to the doctor, never sent to the external AI.
      ...[...facts].filter(([id]) => !id.startsWith("note.")).map(([id, line]) => `[${id}] ${line}`),
      "",
      "Situations détectées par les règles :",
      ...(findings.length ? findings.map((f) => `- ${f.situationId} (${f.status === "detected" ? "critère rempli" : "à vérifier"}) ; faits : ${f.basis.join(", ")}`) : ["- aucune"]),
    ].join("\n");
    const dates = [input.since, input.until].map(day);
    let feedback = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const raw = await withTimeout(deps.summarizer.summarize(ANALYSIS_SYSTEM, user + feedback), deps.timeoutMs ?? 25_000);
        const checked = checkAnalysis(raw, ref, facts, dates, deps.banned);
        if (checked.ok) {
          aiItems = checked.kept;
          dropped = checked.refused.length;
          checked.refused.forEach((r) => deps.onRefused?.(r));
          break;
        }
        deps.onRefused?.(checked.reason);
        feedback = `\n\nRéponse précédente refusée (${checked.reason}). Respecte strictement le format et les règles.`;
      } catch (e) {
        deps.onRefused?.(`analysis failed: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
    }
  }

  // Merge: every rule finding is shown; the AI adds its rationale or proposes situations to check.
  const items: AnalysisItem[] = [];
  const bySituation = new Map(aiItems.map((a) => [a.situationId, a]));
  for (const s of ref.situations) {
    const rule = findings.find((f) => f.situationId === s.id);
    const ai = bySituation.get(s.id);
    if (!rule && !ai) continue;
    const basis = [...new Set([...(rule?.basis ?? []), ...(ai?.basis ?? [])])].filter((id) => facts.has(id));
    const suggestionIds = ai?.suggestionIds.length ? ai.suggestionIds : s.suggestions.map((x) => x.id);
    items.push({
      situationId: s.id,
      level: s.level,
      hypothesis_fr: s.hypothesis_fr,
      criteria_fr: s.criteria_fr,
      status: rule?.status === "detected" ? "detected" : "to-check",
      origin: rule && ai ? "rule+ai" : rule ? "rule" : "ai",
      missing_fr: rule?.missing_fr ?? null,
      rationale_fr: ai?.rationale_fr ?? null,
      basis,
      suggestions: s.suggestions.filter((x) => suggestionIds.includes(x.id)),
    });
  }
  items.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || (a.status === "detected" ? -1 : 1));
  return { ...base, items, model: deps.summarizer && aiItems.length ? deps.summarizer.model : null, dropped };
}
