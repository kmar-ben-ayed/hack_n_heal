import type { LabField } from "./ra.js";

/** Shapes of a lab report reading, shared by the server and the patient app (no server code here). */

export interface ScannedValue {
  field: LabField;
  /** In our unit (ra.ts LAB_FIELDS). */
  value: number;
  /** As written on the report ("6 500 /mm3"). */
  read: string;
  /** The report line it comes from, shown to the patient to check. */
  line: string;
  /** Read by our code, or by the AI from the retrieved lines (checked against the line). */
  by: "rules" | "ai";
}

export interface LabScanResult {
  status: "ok" | "nothing-found" | "no-text" | "unreadable" | "too-large";
  /** Date of the blood sample found on the report (never a birth date), or null. */
  sampledOn: string | null;
  values: ScannedValue[];
  missing: LabField[];
  model: string | null;
}
