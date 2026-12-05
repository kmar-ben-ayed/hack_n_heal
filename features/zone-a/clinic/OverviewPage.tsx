import { useCallback, useEffect, useMemo, useState } from "react";
import type { DoctorAppointment } from "@hk/contracts";
import type { ClinicPageProps } from "@hk/ui";
import type { Overview } from "../contracts.js";
import { AnalysisPanel } from "./AnalysisPanel.js";
import { ProgressPanel } from "./ProgressPanel.js";
import { SummaryView } from "./SummaryView.js";
import { dayKey, VisitCalendar } from "./VisitCalendar.js";
import { subscribeLive } from "../liveShared.js";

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
  const [busy, setBusy] = useState(false);
  const [requests, setRequests] = useState<DoctorAppointment[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    api.get<Overview>(`/zone-a/patients/${pid}/overview`).then(
      (o) => {
        setData(o);
        setError(null);
        setLoading(false);
      },
      () => (setError("Impossible de charger le résumé."), setLoading(false)),
    );
    // The patient's appointment requests (core agenda), so the doctor sees them next to the calendar.
    api.get<DoctorAppointment[]>("/core/appointments").then((all) => setRequests(all.filter((a) => a.patientId === pid && a.status === "requested")), () => undefined);
    api.get<{ entryId: string; submittedAt: string }[]>(`/zone-a/patients/${pid}/responses`).then((h) => setDates(new Map(h.map((x) => [x.entryId, x.submittedAt]))), () => undefined);
  }, [api, pid]);

  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
      if (e.type === "response" || e.type === "visit" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, pid, load]);

  async function save(path: "last-visit" | "next-visit", at: string | null, refused: string) {
    setBusy(true);
    try {
      await api.put(`/zone-a/patients/${pid}/${path}`, { at });
      setError(null);
      load();
    } catch {
      setError(refused);
    } finally {
      setBusy(false);
    }
  }
  /** Confirming a request also makes it the next appointment shown here; declining only answers the patient. */
  async function decide(r: DoctorAppointment, decision: "confirmed" | "declined") {
    setBusy(true);
    try {
      await api.post(`/core/appointments/${r.id}`, { decision });
      if (decision === "confirmed") await api.put(`/zone-a/patients/${pid}/next-visit`, { at: r.startsAt });
      setError(null);
    } catch {
      setError("La réponse à la demande n'a pas été enregistrée. Réessayez.");
    } finally {
      setBusy(false);
      load();
    }
  }
  const atMidnight = (key: string) => new Date(`${key}T00:00:00`).toISOString();
  const activity = useMemo(() => new Set([...dates.values()].map((d) => dayKey(new Date(d)))), [dates]);

  return (
    <div className="za-split">
      <div className="card">
        <h2>Depuis le dernier rendez-vous</h2>
        <p className="muted">
          {data?.lastVisitAt ? `Dernier rendez-vous : ${longDate(data.lastVisitAt)}.` : "Aucun rendez-vous enregistré : résumé des 30 derniers jours."}{" "}
          {data && `${data.count} réponse(s) depuis le ${longDate(data.since)}.`}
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
      <aside className="card za-cal-card" aria-label="Calendrier des rendez-vous">
        <VisitCalendar
          lastVisitAt={data?.lastVisitAt ?? null}
          nextVisitAt={data?.nextVisitAt ?? null}
          activity={activity}
          busy={busy}
          requests={requests}
          onDecide={decide}
          onSetLast={(k) => save("last-visit", k === dayKey(new Date()) ? new Date().toISOString() : atMidnight(k), "Date refusée : le dernier rendez-vous ne peut pas être dans le futur.")}
          onSetNext={(k) => save("next-visit", k && atMidnight(k), "Date refusée : le prochain rendez-vous ne peut pas être passé.")}
        />
      </aside>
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
