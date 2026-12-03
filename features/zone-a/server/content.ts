import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import type { DiseaseProfile } from "@hk/contracts";
import { LAB_FIELDS } from "../ra.js";
import { ClinicalReference, DiseasePassage, ExampleQuestion, ExampleQuestionSet, SideEffectSet, type PassageTopic, type RaThresholds } from "../contracts.js";

/** data/clinical at the repository root. */
export const DEFAULT_CLINICAL_ROOT = fileURLToPath(new URL("../../../data/clinical/", import.meta.url));

/** Disease passages and the med student's example questions, validated. */
export interface ClinicalContent {
  passages: DiseasePassage[];
  examples: ExampleQuestion[];
  /** Reviewed side-effect questions per treatment (empty when none are loaded). */
  sideEffects?: SideEffectSet[];
  /** Monitoring guides per disease (the AI analysis is offered only where one exists). */
  references?: ClinicalReference[];
  /** Question sets the patient fills in as a weekly questionnaire (those with a `weekly` block). */
  weekly?: ExampleQuestionSet[];
}

export interface LoadOptions {
  root?: string;
}

const yamlFiles = (dir: string, prefix = "") =>
  readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && /\.ya?ml$/.test(f))
    .sort()
    .map((f) => join(dir, f));

function parseFile<T>(file: string, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { message: string } } }): T {
  const result = schema.safeParse(parse(readFileSync(file, "utf8")));
  if (!result.success) throw new Error(`${file}: ${result.error.message}`);
  return result.data;
}

/** Reads data/clinical/diseases/*.yaml and data/clinical/scales/questions-*.yaml. Throws on any invalid file. */
export function loadClinicalContent({ root = DEFAULT_CLINICAL_ROOT }: LoadOptions = {}): ClinicalContent {
  const passages = yamlFiles(join(root, "diseases"))
    .map((f) => parseFile(f, DiseasePassage));

  const sets = yamlFiles(join(root, "scales"), "questions-").map((f) => parseFile(f, ExampleQuestionSet));
  // Photo questions are for the doctor only: never shown to the AI as examples.
  const examples = sets.flatMap((s) => s.questions.filter((q) => q.answer.type !== "photo").map((q) => ExampleQuestion.parse({ ...q, profile: s.profile })));
  const weekly = sets.filter((s) => s.weekly);

  const seen = new Set<string>();
  for (const id of [...passages.map((p) => p.id), ...examples.map((e) => e.id)]) {
    if (seen.has(id)) throw new Error(`duplicate clinical id: ${id}`);
    seen.add(id);
  }
  const sideEffects = yamlFiles(join(root, "scales"), "side-effects-")
    .map((f) => parseFile(f, SideEffectSet));
  for (const id of sideEffects.flatMap((s) => s.questions.map((q) => q.id))) {
    if (seen.has(id)) throw new Error(`duplicate clinical id: ${id}`);
    seen.add(id);
  }
  let references: ClinicalReference[] = [];
  try {
    references = yamlFiles(join(root, "references")).map((f) => parseFile(f, ClinicalReference));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  checkWeeklyRules(references, weekly);
  return { passages, examples, sideEffects, references, weekly };
}

/** Every question, score input and lab a guide's weekly rules name must exist: fail at start-up, not silently. */
function checkWeeklyRules(references: readonly ClinicalReference[], weekly: readonly ExampleQuestionSet[]) {
  for (const ref of references) {
    const set = weekly.find((w) => w.profile === ref.profile);
    const questions = new Set(set?.questions.map((q) => q.id) ?? []);
    const inputs = ref.scores.flatMap((s) => s.compute?.inputs ?? []);
    if ((ref.weekly_rules.length || inputs.some((i) => i.question)) && !set) throw new Error(`${ref.id}: weekly rules without a weekly questionnaire for ${ref.profile}`);
    for (const c of [...ref.weekly_rules.flatMap((r) => r.any), ...inputs]) {
      if (c.question && !questions.has(c.question)) throw new Error(`${ref.id}: unknown weekly question ${c.question}`);
      if (c.lab && !(c.lab in LAB_FIELDS)) throw new Error(`${ref.id}: unknown lab value ${c.lab}`);
    }
  }
}

/** Passages for any of the patient's diseases, optionally limited to some topics. */
let raCache: ClinicalReference | undefined;
/**
 * The RA monitoring guide from data/clinical/references, read once. Its thresholds and level names come from
 * the med student's file; the app fails at start-up rather than run RA rules without them.
 */
export function raGuide(root = DEFAULT_CLINICAL_ROOT): ClinicalReference & { thresholds: RaThresholds; levels: NonNullable<ClinicalReference["levels"]> } {
  raCache ??= (loadClinicalContent({ root }).references ?? []).find((r) => r.profile === "rheumatoid-arthritis");
  if (!raCache?.thresholds || !raCache.levels) throw new Error("data/clinical/references: the RA guide with its thresholds and levels is missing");
  return raCache as ClinicalReference & { thresholds: RaThresholds; levels: NonNullable<ClinicalReference["levels"]> };
}

export function passagesFor(content: ClinicalContent, profiles: readonly DiseaseProfile[], topics?: readonly PassageTopic[]) {
  return content.passages.filter((p) => profiles.includes(p.profile) && (!topics || topics.includes(p.topic)));
}

/** Example questions for any of the patient's diseases. */
export function examplesFor(content: ClinicalContent, profiles: readonly DiseaseProfile[]) {
  return content.examples.filter((e) => profiles.includes(e.profile));
}
