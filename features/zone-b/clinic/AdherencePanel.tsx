import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import type { AdherenceResponse, Dose, DoseStatus } from "../contracts.js";

/** Every answer has the same weight of colour: none says good or bad. A word or a mark always goes with it. */
const STATUS: Record<DoseStatus, { text: string; mark: string; cls: string }> = {
  taken: { text: "pris", mark: "✓", cls: "st-taken" },
  "not-taken": { text: "pas pris", mark: "✕", cls: "st-not" },
  unsure: { text: "pas sûr", mark: "?", cls: "st-unsure" },
  unrecorded: { text: "sans réponse", mark: "", cls: "st-none" },
};
const ORDER: DoseStatus[] = ["taken", "not-taken", "unsure", "unrecorded"];
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const dayNum = (d: string) => d.slice(8);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const PERIODS = [7, 28, 90] as const;

/**
 * What the patient answered for each past intake of the plan. Counts and a day-by-day grid, no score:
 * an intake without an answer is "sans réponse", never taken; "pas sûr" is never taken either.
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

  const total = (k: "planned" | "taken" | "notTaken" | "unsure" | "unrecorded") => data?.lines.reduce((n, l) => n + (l[k] ?? 0), 0) ?? 0;
  const missed = data?.doses.filter((d) => d.status !== "taken") ?? [];
  const dayList = data ? Array.from({ length: days }, (_, i) => addDays(data.from, i)).filter((d) => d <= data.to) : [];
  // One grid row per drug and time of day: several intakes a day each get their own row.
  const rows = data
    ? [...new Map(data.doses.map((d) => [`${d.medicationId}|${d.slot.slice(11)}`, { key: `${d.medicationId}|${d.slot.slice(11)}`, name: d.name, dose: d.dose, time: d.slot.slice(11) }])).values()].sort(
        (a, b) => a.name.localeCompare(b.name) || a.time.localeCompare(b.time),
      )
    : [];
  const cell = new Map<string, Dose>(data?.doses.map((d) => [`${d.medicationId}|${d.slot.slice(11)}|${d.slot.slice(0, 10)}`, d]) ?? []);

  return (
    <div className="card kit">
      <div className="kit-head">
        <div>
          <h2 className="kit-title">Suivi de la prise</h2>
          <p className="muted small">Ce que le patient a répondu pour chaque prise passée. Une prise sans réponse, ou « pas sûr », n&apos;est jamais comptée comme prise.</p>
        </div>
        <div className="segmented" role="group" aria-label="Période">
          {PERIODS.map((p) => (
            <button key={p} type="button" aria-pressed={p === days} onClick={() => setDays(p)}>{p} jours</button>
          ))}
        </div>
      </div>

      {failed && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
      {!data && !failed && <span className="skeleton" style={{ width: 260 }} />}
      {data && data.lines.length === 0 && <div className="kit-empty">Aucune prise passée sur la période (pas de plan, ou plan commencé après).</div>}

      {data && data.lines.length > 0 && (
        <>
          <div className="kpis">
            <div className="kpi kpi-lead"><span className="kpi-n">{total("planned")}</span><span className="kpi-l">prises passées</span></div>
            <div className="kpi"><span className="kpi-n">{total("taken")}</span><span className="kpi-l"><i className="dot st-taken" /> pris</span></div>
            <div className="kpi"><span className="kpi-n">{total("notTaken")}</span><span className="kpi-l"><i className="dot st-not" /> pas pris</span></div>
            <div className="kpi"><span className="kpi-n">{total("unsure")}</span><span className="kpi-l"><i className="dot st-unsure" /> pas sûr</span></div>
            <div className="kpi"><span className="kpi-n">{total("unrecorded")}</span><span className="kpi-l"><i className="dot st-none" /> sans réponse</span></div>
          </div>

          <div className="med-list">
            {data.lines.map((l) => {
              const parts = [
                { n: l.taken, s: "taken" as const },
                { n: l.notTaken, s: "not-taken" as const },
                { n: l.unsure ?? 0, s: "unsure" as const },
                { n: l.unrecorded, s: "unrecorded" as const },
              ];
              return (
                <div key={l.medicationId} className="med-row">
                  <div className="med-name">
                    <strong>{l.name}</strong>
                    <span className="muted small">{l.dose}</span>
                  </div>
                  <div className="split" aria-hidden="true">
                    {parts.filter((p) => p.n > 0).map((p) => <span key={p.s} className={STATUS[p.s].cls} style={{ flex: p.n }} />)}
                  </div>
                  <div className="med-counts small">
                    {parts.map((p) => <span key={p.s}><i className={`dot ${STATUS[p.s].cls}`} /> {p.n} {STATUS[p.s].text}</span>)}
                    <span className="muted">sur {l.planned}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid-scroll">
            <table className={`dose-grid ${days === 90 ? "dense" : ""}`}>
              <caption className="sr-only">Réponse pour chaque prise, jour par jour</caption>
              <thead>
                <tr>
                  <th scope="col" className="g-name">Prise</th>
                  {dayList.map((d) => <th key={d} scope="col" title={day(d)}>{days === 90 && Number(dayNum(d)) % 5 !== 1 ? "" : dayNum(d)}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <th scope="row" className="g-name"><span>{r.name}</span> <span className="muted">{r.time}</span></th>
                    {dayList.map((d) => {
                      const x = cell.get(`${r.key}|${d}`);
                      return (
                        <td key={d}>
                          {x ? <span className={`g-cell ${STATUS[x.status].cls}`} title={`${day(d)} ${r.time} · ${STATUS[x.status].text}`}>{days === 90 ? "" : STATUS[x.status].mark}</span> : <span className="g-cell g-off" />}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="legend small">
            {ORDER.map((s) => <span key={s}><i className={`g-cell ${STATUS[s].cls}`}>{STATUS[s].mark}</i> {STATUS[s].text}</span>)}
            <span><i className="g-cell g-off" /> pas prévue</span>
          </div>
        </>
      )}

      {missed.length > 0 && (
        <details className="kit-details" open={missed.length <= 8}>
          <summary>Prises pas prises, pas sûres ou sans réponse ({missed.length})</summary>
          <ul className="kit-list">
            {missed.map((d) => (
              <li key={`${d.medicationId}|${d.slot}`}>
                <span className={`tag ${STATUS[d.status].cls}`}>{STATUS[d.status].mark} {STATUS[d.status].text}</span>
                <span>{day(d.slot.slice(0, 10))} {d.slot.slice(11)}</span>
                <strong>{d.name}</strong> <span className="muted">{d.dose}</span>
                {d.recordedAt && <span className="muted small"> · réponse du {new Date(d.recordedAt).toLocaleString("fr-TN", { timeZone: "Africa/Tunis", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
