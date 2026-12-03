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
    <div style={{ background: color.surfaceSunken, borderRadius: 8, padding: "10px 14px", margin: "8px 0" }}>
      <p style={{ margin: "0 0 6px", display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <strong style={{ fontSize: 14 }}>Résumé</strong>
        {summary.kind === "ai" ? (
          <span className="badge badge-primary" title={`Rédigé par l'assistant IA (${summary.model}), sans interprétation`}>Assistant IA · à vérifier</span>
        ) : (
          <span className="badge">Sans IA · chiffres bruts</span>
        )}
        {summary.dropped > 0 && <span className="badge badge-warning">{summary.dropped} point(s) écarté(s)</span>}
      </p>
      {summary.points.length === 0 ? (
        <p className="muted">Rien à résumer.</p>
      ) : (
        <ul style={{ margin: 0 }}>
          {(all ? summary.points : summary.points.slice(0, SUMMARY_LINES_SHOWN)).map((p, i) => (
            <li key={i}>
              <PointText text={p.text_fr} />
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

/** "Moyennes sur 3 réponse(s) : fatigue 6/10 · douleur 2/10." reads as a title and one line per value. */
function PointText({ text }: { text: string }) {
  const at = text.indexOf(" : ");
  const parts = at < 0 ? [] : text.slice(at + 3).replace(/\.$/, "").split(" · ");
  if (parts.length < 2) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <ul style={{ margin: "2px 0 0", paddingLeft: "1.1em" }}>
        {parts.map((x, i) => <li key={i}>{x}</li>)}
      </ul>
    </>
  );
}
