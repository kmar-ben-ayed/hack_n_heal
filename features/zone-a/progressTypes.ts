/** Shapes of the progress report, shared by the server and the clinic page (no server code here). */

export type Direction = "up" | "down" | "stable" | "n/a";

export interface Stats {
  n: number;
  mean: number | null;
  min: number | null;
  max: number | null;
}

export interface ProgressRow {
  id: string;
  kind: "scale" | "glucose" | "yes-no";
  label: string;
  unit: string;
  current: Stats;
  previous: Stats;
  /** current.mean - previous.mean, when both periods have values. */
  delta: number | null;
  direction: Direction;
  /** yes-no rows: how many "oui" out of the answers, per period. */
  yes?: { current: number; previous: number };
  /** The submissions and readings behind this row (current period). */
  entryIds: string[];
}

export interface Engagement {
  periodDays: number;
  checkinDays: number;
  checkinDaysPrevious: number;
  symptomReports: number;
  symptomReportsPrevious: number;
  questionsAsked: number;
  questionsOpen: number;
  alerts: { 1: number; 2: number; 3: number };
  alertsOpen: number;
}

export interface ProgressPoint {
  text_fr: string;
  /** Row ids (and engagement ids) the point is based on: what the doctor expands to check it. */
  basis: string[];
}

export interface ProgressReport {
  since: string;
  previousSince: string;
  until: string;
  rows: ProgressRow[];
  engagement: Engagement;
  narrative: { kind: "ai" | "none"; model?: string; points: ProgressPoint[]; dropped: number } ;
}
