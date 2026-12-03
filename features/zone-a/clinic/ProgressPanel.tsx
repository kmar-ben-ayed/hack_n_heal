import { useCallback, useEffect, useState } from "react";
import { color, type ZoneApi } from "@hk/ui";
import { subscribeLive } from "../liveShared.js";
import type { Direction, ProgressReport, ProgressRow } from "../progressTypes.js";

type Report = ProgressReport & { lines: Record<string, string> };

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-TN", { day: "2-digit", month: "2-digit" });
const num = (n: number | null) => (n === null ? "—" : String(n).replace(".", ","));
/** Neutral arrows: whether up is good depends on the measure; the doctor judges. */
const ARROW: Record<Direction, string> = { up: "↑ en hausse", down: "↓ en baisse", stable: "→ stable", "n/a": "—" };

function cells(r: ProgressRow) {
  if (r.kind === "yes-no") return [`${r.yes!.previous} oui / ${r.previous.n}`, `${r.yes!.current} oui / ${r.current.n}`, "", ""];
  const show = (s: ProgressRow["current"]) => (s.n ? `${num(s.mean)} ${r.unit} (${s.n} val., ${num(s.min)}–${num(s.max)})` : "aucune valeur");
  return [show(r.previous), show(r.current), r.delta === null ? "—" : `${r.delta > 0 ? "+" : ""}${num(r.delta)}`, ARROW[r.direction]];
}

/**
 * How the patient's measures moved since the last appointment, against the previous period of the same
 * length. The table is computed; the highlights are written by the AI from that table only, each one
 * expandable to the exact figures it is based on.
 */
export function ProgressPanel({ api, patientId }: { api: ZoneApi; patientId: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true);
    api.get<Report>(`/zone-a/patients/${patientId}/progress`).then(
      (r) => (setReport(r), setLoading(false)),
      () => setLoading(false),
    );
  }, [api, patientId]);
  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${patientId}/events`, (e) => {
      if (["response", "glucose", "alert", "patient-question", "visit", "reconnected", "poll"].includes(e.type)) load();
    });
  }, [api, patientId, load]);

  if (!report) return loading ? <p className="muted">Calcul de l'évolution…</p> : null;
  const e = report.engagement;
  return (
    <div>
      <h3>Évolution</h3>
      <p className="muted">
        Du {day(report.since)} au {day(report.until)}, comparé à la période précédente de même durée (du {day(report.previousSince)} au {day(report.since)}).
        {loading && " · mise à jour…"}
      </p>

      {report.narrative.kind === "ai" && report.narrative.points.length > 0 && (
        <div style={{ background: color.surfaceSunken, borderRadius: 8, padding: "8px 12px", margin: "8px 0" }}>
          <p className="muted" style={{ margin: "0 0 4px" }}>
            Points saillants rédigés par l'assistant IA ({report.narrative.model}) à partir du tableau ci-dessous uniquement · sans interprétation
            {report.narrative.dropped > 0 && ` · ${report.narrative.dropped} point(s) écarté(s) par les contrôles`}
          </p>
          <ul style={{ margin: 0 }}>
            {report.narrative.points.map((p, i) => (
              <li key={i}>
                {p.text_fr}
                <details style={{ display: "inline-block", marginLeft: 8 }}>
                  <summary className="muted" style={{ cursor: "pointer" }}>Sur quoi c'est basé</summary>
                  <ul className="muted">{p.basis.map((b) => <li key={b}>{report.lines[b] ?? b}</li>)}</ul>
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.rows.length > 0 ? (
        <table className="table">
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Mesure</th>
              <th>Période précédente</th>
              <th>Depuis le rendez-vous</th>
              <th>Écart</th>
              <th>Sens</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((r) => {
              const [prev, cur, delta, dir] = cells(r);
              return (
                <tr key={r.id}>
                  <td>{r.kind === "yes-no" ? `« ${r.label} »` : r.label}</td>
                  <td>{prev}</td>
                  <td>{cur}</td>
                  <td>{delta}</td>
                  <td>{dir}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="muted">Pas encore de mesure à comparer.</p>
      )}
      <div className="za-tiles">
        <div className="za-tile">
          <span className="za-tile-label">Points du jour</span>
          <strong>{e.checkinDays}<small> / {e.periodDays} j</small></strong>
          <span className="za-tile-sub">avant : {e.checkinDaysPrevious}</span>
        </div>
        <div className="za-tile">
          <span className="za-tile-label">Symptômes signalés</span>
          <strong>{e.symptomReports}</strong>
          <span className="za-tile-sub">avant : {e.symptomReportsPrevious}</span>
        </div>
        <div className="za-tile">
          <span className="za-tile-label">Questions du patient</span>
          <strong>{e.questionsAsked}</strong>
          <span className="za-tile-sub">{e.questionsOpen} sans réponse</span>
        </div>
        <div className="za-tile">
          <span className="za-tile-label">Alertes</span>
          <strong>{e.alerts[3] + e.alerts[2] + e.alerts[1]}</strong>
          <span className="za-tile-sub">niv. 3 : {e.alerts[3]} · niv. 2 : {e.alerts[2]} · niv. 1 : {e.alerts[1]}</span>
          <span className="za-tile-sub">{e.alertsOpen} non traitée(s)</span>
        </div>
      </div>
    </div>
  );
}
