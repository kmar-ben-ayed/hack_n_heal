import { color } from "@hk/ui";
import { useState } from "react";
import type { DoctorSummary } from "../contracts.js";

/** Lines shown before "Voir tout": a summary is read in seconds. */
export const SUMMARY_LINES_SHOWN = 4;

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-TN", { day: "2-digit", month: "2-digit" });
/** Dates of a point's submissions, short: one date, two dates, or "first–last". */
const span = (isos: string[]) => {
  const days = [...new Set([...isos].sort().map(day))];
  return days.length <= 2 ? days.join(", ") : `${days[0]}–${days.at(-1)}`;
};

/**
 * A summary for the doctor. AI summaries are labelled and every point links to the submissions it
 * comes from (dates), so the doctor can check it against the answers.
 */
export function SummaryView({ summary, dates }: { summary: DoctorSummary | null | undefined; dates?: Map<string, string> }) {
  const [all, setAll] = useState(false);
  if (summary === undefined) return null;
  if (summary === null) return <p className="muted">Résumé en cours de rédaction…</p>;
  return (
    <div style={{ background: summary.kind === "ai" ? color.surfaceSunken : color.surfaceSunken, borderRadius: 8, padding: "8px 12px", margin: "8px 0" }}>
      <p className="muted" style={{ margin: "0 0 4px" }}>
        {summary.kind === "ai"
          ? `Résumé rédigé par l'assistant IA (${summary.model}) · à vérifier avec les réponses · sans interprétation`
          : "Résumé factuel (assistant IA non disponible)"}
        {summary.dropped > 0 && ` · ${summary.dropped} point(s) écarté(s) par les contrôles`}
      </p>
      {summary.points.length === 0 ? (
        <p className="muted">Rien à résumer.</p>
      ) : (
        <ul style={{ margin: 0 }}>
          {(all ? summary.points : summary.points.slice(0, SUMMARY_LINES_SHOWN)).map((p, i) => (
            <li key={i}>
              {p.text_fr}
              {dates && p.entryIds.some((id) => dates.has(id)) && (
                <span className="muted">
                  {" "}
                  ({span(p.entryIds.map((id) => dates.get(id)).filter((d): d is string => !!d))})
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {summary.points.length > SUMMARY_LINES_SHOWN && (
        <button className="btn btn-secondary btn-sm" style={{ marginTop: 4 }} onClick={() => setAll((v) => !v)}>
          {all ? "Réduire" : `Voir tout (${summary.points.length})`}
        </button>
      )}
    </div>
  );
}
