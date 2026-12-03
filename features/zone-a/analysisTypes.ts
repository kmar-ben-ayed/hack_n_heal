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
  reference: { id: string; source: string } | null;
  /** The guide's DAS28 bands and level meanings, as written in the clinical reference file (null without a guide). */
  guide: {
    das28Bands: { remission_below: number; low_max: number; moderate_max: number };
    levels: Record<AnalysisItem["level"], string>;
  } | null;
  since: string;
  scores: {
    rapid3: { score: number; previous: number | null; band: string } | null;
    /** DAS28 from the weekly joint counts and a CRP (or VS) of the 30 days before; approximation. */
    das28:
      | { computable: false; reason: string }
      | {
          computable: true;
          reason: "";
          value: number;
          kind: "crp" | "vs";
          band: string;
          previous: number | null;
          reference: number | null;
          /** Questionnaire the joint counts come from: weekly, or "mes douleurs ont augmenté". */
          source: "ra-weekly" | "ra-flare";
          date: string;
        };
    /** Every computable auto-DAS28, oldest first (weekly and flare reports, all dates), for the curve. */
    das28Series: { date: string; value: number; kind: "crp" | "vs"; source: "ra-weekly" | "ra-flare" }[];
    /** Joints the patient marked in the newest joint report of the period (tender = NAD, swollen = NAG). */
    joints: { date: string; source: "ra-weekly" | "ra-flare"; tender: string[]; swollen: string[] } | null;
    /** Simplified HAQ (quarterly); due = more than 3 months old. */
    haq: { score: number; date: string; previous: number | null; due: boolean } | null;
  };
  facts: Record<string, string>;
  items: AnalysisItem[];
  model: string | null;
  dropped: number;
}
