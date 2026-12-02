import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import type { DiseaseProfile } from "@hk/contracts";
import { ClinicalReference, DiseasePassage, ExampleQuestion, ExampleQuestionSet, SideEffectSet, type PassageTopic } from "../contracts.js";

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
}

export interface LoadOptions {
  root?: string;
  /** Demo build: keep only content the med student marked `reviewed`. */
  reviewedOnly?: boolean;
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
export function loadClinicalContent({ root = DEFAULT_CLINICAL_ROOT, reviewedOnly = false }: LoadOptions = {}): ClinicalContent {
  const keep = (status: "draft" | "reviewed") => !reviewedOnly || status === "reviewed";

  const passages = yamlFiles(join(root, "diseases"))
    .map((f) => parseFile(f, DiseasePassage))
    .filter((p) => keep(p.status));

  const examples = yamlFiles(join(root, "scales"), "questions-")
    .map((f) => parseFile(f, ExampleQuestionSet))
    .filter((s) => keep(s.status))
    .flatMap((s) => s.questions.map((q) => ExampleQuestion.parse({ ...q, profile: s.profile })));

  const seen = new Set<string>();
  for (const id of [...passages.map((p) => p.id), ...examples.map((e) => e.id)]) {
    if (seen.has(id)) throw new Error(`duplicate clinical id: ${id}`);
    seen.add(id);
  }
  const sideEffects = yamlFiles(join(root, "scales"), "side-effects-")
    .map((f) => parseFile(f, SideEffectSet))
    .filter((s) => keep(s.status));
  for (const id of sideEffects.flatMap((s) => s.questions.map((q) => q.id))) {
    if (seen.has(id)) throw new Error(`duplicate clinical id: ${id}`);
    seen.add(id);
  }
  let references: ClinicalReference[] = [];
  try {
    references = yamlFiles(join(root, "references")).map((f) => parseFile(f, ClinicalReference)).filter((r) => keep(r.status));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return { passages, examples, sideEffects, references };
}

/** Passages for any of the patient's diseases, optionally limited to some topics. */
export function passagesFor(content: ClinicalContent, profiles: readonly DiseaseProfile[], topics?: readonly PassageTopic[]) {
  return content.passages.filter((p) => profiles.includes(p.profile) && (!topics || topics.includes(p.topic)));
}

/** Example questions for any of the patient's diseases. */
export function examplesFor(content: ClinicalContent, profiles: readonly DiseaseProfile[]) {
  return content.examples.filter((e) => profiles.includes(e.profile));
}
