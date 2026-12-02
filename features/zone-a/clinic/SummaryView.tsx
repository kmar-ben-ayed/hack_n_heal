import type { DoctorSummary } from "../contracts.js";

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-TN", { day: "2-digit", month: "2-digit" });

/**
 * A summary for the doctor. AI summaries are labelled and every point links to the submissions it
 * comes from (dates), so the doctor can check it against the answers.
 */
export function SummaryView({ summary, dates }: { summary: DoctorSummary | null | undefined; dates?: Map<string, string> }) {
  if (summary === undefined) return null;
  if (summary === null) return <p className="muted">Résumé en cours de rédaction…</p>;
  return (
    <div style={{ background: summary.kind === "ai" ? "#f3f6fc" : "#f6f7f9", borderRadius: 8, padding: "8px 12px", margin: "8px 0" }}>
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
          {summary.points.map((p, i) => (
            <li key={i}>
              {p.text_fr}
              {dates && (
                <span className="muted">
                  {" "}
                  ({p.entryIds.map((id) => (dates.get(id) ? day(dates.get(id)!) : "?")).join(", ")})
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
