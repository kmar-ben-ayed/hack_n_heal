import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import type { AdherenceResponse, Dose } from "../contracts.js";

const STATUS: Record<Dose["status"], { text: string; mark: string; color: string }> = {
  taken: { text: "pris", mark: "✓", color: "#1a7f37" },
  "not-taken": { text: "pas pris", mark: "✗", color: "#bf5600" },
  unrecorded: { text: "sans réponse", mark: "?", color: "#6e7781" },
};
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const PERIODS = [7, 28, 90] as const;

/**
 * What the patient answered for each past intake of the plan. Counts only, no score: an intake without
 * an answer is shown as "sans réponse", never as taken.
 */
export function AdherencePanel({ patient, api }: ClinicPageProps) {
  const { id } = patient.patient;
  const [days, setDays] = useState<(typeof PERIODS)[number]>(28);
  const [data, setData] = useState<AdherenceResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    api.get<AdherenceResponse>(`/zone-b/patients/${id}/adherence?days=${days}`).then(setData, () => setFailed(true));
  }, [api, id, days]);

  const missed = data?.doses.filter((d) => d.status !== "taken") ?? [];
  return (
    <div className="card stack">
      <h2>Suivi de la prise</h2>
      <p className="muted">
        Réponses du patient (« pris », « pas pris ») aux prises passées du plan. Une prise sans réponse reste « sans réponse » : elle
        n&apos;est jamais comptée comme prise.
      </p>
      <div className="row" role="group" aria-label="Période">
        {PERIODS.map((p) => (
          <button key={p} type="button" className={p === days ? "btn btn-sm" : "btn btn-secondary btn-sm"} aria-pressed={p === days} onClick={() => setDays(p)}>
            {p} jours
          </button>
        ))}
      </div>
      {failed && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
      {data && data.lines.length === 0 && <p className="muted">Aucune prise passée sur la période (pas de plan, ou plan commencé après).</p>}
      {data && data.lines.length > 0 && (
        <table>
          <thead>
            <tr><th scope="col">Médicament</th><th scope="col">Prises passées</th><th scope="col">Pris</th><th scope="col">Pas pris</th><th scope="col">Sans réponse</th></tr>
          </thead>
          <tbody>
            {data.lines.map((l) => (
              <tr key={l.medicationId}>
                <th scope="row">{l.name} · {l.dose}</th>
                <td>{l.planned}</td>
                <td>{l.taken}</td>
                <td><strong>{l.notTaken}</strong></td>
                <td><strong>{l.unrecorded}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {missed.length > 0 && (
        <details open={missed.length <= 8}>
          <summary style={{ cursor: "pointer" }}>Prises pas prises ou sans réponse ({missed.length})</summary>
          <ul>
            {missed.map((d) => (
              <li key={`${d.medicationId}|${d.slot}`}>
                <span style={{ color: STATUS[d.status].color, fontWeight: 600 }}>{STATUS[d.status].mark} {STATUS[d.status].text}</span> · {day(d.slot.slice(0, 10))} {d.slot.slice(11)} · {d.name} {d.dose}
                {d.recordedAt && <span className="muted"> · réponse du {new Date(d.recordedAt).toLocaleString("fr-TN", { timeZone: "Africa/Tunis", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
