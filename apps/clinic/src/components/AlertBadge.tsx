import type { CoreAlert } from "@hk/contracts";
import { Icon } from "./Icon";

type Level = CoreAlert["level"];

/** Escalation ladder (core/safety), in the doctor's words. Level 0 is never stored. */
export const LEVEL_LABELS: Record<Level, string> = {
  1: "Note pour le résumé",
  2: "À voir aujourd'hui",
  3: "Urgence",
};

/** What the patient was told, from core/safety's fixed message keys. */
export const PATIENT_MESSAGE_FR: Record<string, string> = {
  "safety.added-to-summary": "Ajouté au résumé de consultation.",
  "safety.contact-doctor-today": "Invité à contacter son médecin aujourd'hui.",
  "safety.emergency-call-190": "Invité à appeler le SAMU (190).",
};

/** An alert level as an icon and words, never colour alone. */
export function AlertBadge({ level, count }: { level: Level; count?: number }) {
  const tone = level === 3 ? "badge-danger" : level === 2 ? "badge-warning" : "";
  return (
    <span className={`badge ${tone}`}>
      <Icon name="alert" size={14} /> {LEVEL_LABELS[level]}
      {count !== undefined && count > 1 && <span className="muted"> · {count}</span>}
    </span>
  );
}
