import { useCallback, useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import type { Overview } from "../contracts.js";
import { AnalysisPanel } from "./AnalysisPanel.js";
import { ProgressPanel } from "./ProgressPanel.js";
import { SummaryView } from "./SummaryView.js";
import { subscribeLive } from "../liveShared.js";

const toInputDate = (iso: string) => iso.slice(0, 10);
const longDate = (iso: string) => new Date(iso).toLocaleDateString("fr-TN", { day: "2-digit", month: "long", year: "numeric" });

/**
 * Everything the patient sent since the last appointment (all questionnaires), summarized for the
 * doctor. The doctor sets the last appointment date; until then the last 30 days are covered.
 * Updates live when the patient sends something or a summary is ready.
 */
function Overview_({ patient, api, analysis = true }: ClinicPageProps & { analysis?: boolean }) {
  const pid = patient.patient.id;
  const [data, setData] = useState<Overview | null>(null);
  const [dates, setDates] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visitDate, setVisitDate] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    api.get<Overview>(`/zone-a/patients/${pid}/overview`).then(
      (o) => {
        setData(o);
        setVisitDate(o.lastVisitAt ? toInputDate(o.lastVisitAt) : "");
        setError(null);
        setLoading(false);
      },
      () => (setError("Impossible de charger le résumé."), setLoading(false)),
    );
    api.get<{ entryId: string; submittedAt: string }[]>(`/zone-a/patients/${pid}/responses`).then((h) => setDates(new Map(h.map((x) => [x.entryId, x.submittedAt]))), () => undefined);
  }, [api, pid]);

  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
      if (e.type === "response" || e.type === "visit" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, pid, load]);

  async function saveVisit(at: string) {
    try {
      await api.put(`/zone-a/patients/${pid}/last-visit`, { at });
      load();
    } catch {
      setError("Date refusée (elle ne peut pas être dans le futur).");
    }
  }

  return (
    <div className="card">
      <h2>Depuis le dernier rendez-vous</h2>
      <p className="muted">
        {data?.lastVisitAt ? `Dernier rendez-vous : ${longDate(data.lastVisitAt)}.` : "Aucun rendez-vous enregistré : résumé des 30 derniers jours."}{" "}
        {data && `${data.count} réponse(s) depuis le ${longDate(data.since)}.`}
      </p>
      <p>
        <label htmlFor={`visit-${pid}`}>Date du dernier rendez-vous</label>{" "}
        <input className="input" style={{ width: "auto" }} id={`visit-${pid}`} type="date" value={visitDate} max={toInputDate(new Date().toISOString())} onChange={(e) => setVisitDate(e.target.value)} />{" "}
        <button className="btn btn-secondary btn-sm" disabled={!visitDate} onClick={() => saveVisit(new Date(`${visitDate}T00:00:00`).toISOString())}>
          Enregistrer
        </button>{" "}
        <button className="btn btn-sm" onClick={() => saveVisit(new Date().toISOString())}>Consultation aujourd'hui</button>
      </p>
      {error && <p className="field-error">{error}</p>}
      {analysis && <AnalysisPanel api={api} patientId={pid} />}
      <ProgressPanel api={api} patientId={pid} />
      <h3>Résumé des réponses</h3>
      {loading && !data && <p className="muted">Rédaction du résumé…</p>}
      {data && data.count === 0 && <p className="muted">Pas de nouvelle réponse depuis le dernier rendez-vous.</p>}
      {data?.summary && <SummaryView summary={data.summary} dates={dates} />}
      {loading && data && <p className="muted">Mise à jour…</p>}
    </div>
  );
}

/** Shown once per patient page: the copy for the symptom form steps aside when the daily check-in is on too. */
export const OverviewPage = Overview_;
/** The summary without the analysis panel: the workspace gives the analysis its own section. */
export const SynthesisPage = (props: ClinicPageProps) => <Overview_ {...props} analysis={false} />;
export function OverviewPageIfNoCheckin(props: ClinicPageProps) {
  return props.patient.enabledModules.includes("a.daily-checkin") ? null : <Overview_ {...props} />;
}
