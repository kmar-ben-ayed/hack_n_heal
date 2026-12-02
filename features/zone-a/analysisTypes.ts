/** Shapes of the doctor's analysis report, shared by the server and the clinic page (no server code here). */

export interface AnalysisItem {
  situationId: string;
  level: "rouge" | "orange" | "vert" | "facteur";
  /** The med student's wording, from the guide. */
  hypothesis_fr: string;
  criteria_fr: string;
  /** "detected": the guide's criterion is met by the answers (rules); "to-check": a lead for the doctor. */
  status: "detected" | "to-check";
  origin: "rule" | "ai" | "rule+ai";
  /** For a partial match found by the rules: the guide's criterion that the answers do not meet. */
  missing_fr: string | null;
  /** The AI's explanation of which facts support it (checked), or null. */
  rationale_fr: string | null;
  /** Fact ids behind it: what the doctor expands to verify. */
  basis: string[];
  /** Follow-up actions from the guide. */
  suggestions: { id: string; text_fr: string }[];
}

export interface AnalysisReport {
  /** False when there is no monitoring guide for the patient's diseases yet. */
  supported: boolean;
  reference: { id: string; source: string; status: string } | null;
  since: string;
  scores: {
    rapid3: { score: number; previous: number | null; band: string } | null;
    das28: { computable: boolean; reason: string };
  };
  facts: Record<string, string>;
  items: AnalysisItem[];
  model: string | null;
  dropped: number;
}
