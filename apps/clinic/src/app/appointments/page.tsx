"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { DoctorAppointment } from "@hk/contracts";
import { api } from "@/lib/api";
import { useDoctor } from "@/lib/useDoctor";
import { Icon } from "@/components/Icon";
import { EmptyState, ErrorState, FieldError } from "@/components/States";

const STATUS: Record<DoctorAppointment["status"], { label: string; cls: string; icon: "clock" | "checkCircle" | "x" }> = {
  requested: { label: "À confirmer", cls: "badge-warning", icon: "clock" },
  confirmed: { label: "Confirmé", cls: "badge-success", icon: "checkCircle" },
  declined: { label: "Refusé", cls: "", icon: "x" },
  cancelled: { label: "Annulé par le patient", cls: "", icon: "x" },
};

const day = (iso: string) => {
  const d = new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Tunis" });
  return d.charAt(0).toUpperCase() + d.slice(1);
};
const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

/**
 * Appointment requests from the doctor's patients. The agenda is SIMULATED for the demo (a fixed week of
 * 30-minute slots, not the doctor's real calendar), which the page says.
 */
export default function Appointments() {
  const ready = useDoctor();
  const [rows, setRows] = useState<DoctorAppointment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    api.appointments().then(setRows, () => setFailed(true));
  }, []);
  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  async function decide(a: DoctorAppointment, decision: "confirmed" | "declined") {
    setBusy(a.id);
    setError(null);
    try {
      await api.decideAppointment(a.id, decision);
      load();
    } catch {
      setError(`La réponse à ${a.patientName} n'a pas été enregistrée. Réessayez.`);
    } finally {
      setBusy(null);
    }
  }

  if (!ready) return null;
  const pending = rows?.filter((r) => r.status === "requested") ?? [];
  const others = rows?.filter((r) => r.status !== "requested") ?? [];
  const byDay = (list: DoctorAppointment[]) =>
    list.reduce<[string, DoctorAppointment[]][]>((acc, r) => {
      const d = day(r.startsAt);
      const last = acc[acc.length - 1];
      if (last && last[0] === d) last[1].push(r);
      else acc.push([d, [r]]);
      return acc;
    }, []);

  const list = (items: DoctorAppointment[], actions: boolean) =>
    byDay(items).map(([d, rs]) => (
      <div key={d} className="stack-sm" style={{ marginTop: "var(--s-md)" }}>
        <h3 style={{ fontSize: "var(--t-body)" }}>{d}</h3>
        {rs.map((r) => (
          <div key={r.id} className="row" style={{ padding: "var(--s-sm) 0", borderTop: "1px solid var(--c-line)" }}>
            <span className="badge badge-primary" style={{ fontFamily: "var(--f-mono)" }}>{time(r.startsAt)}</span>
            <span style={{ flex: "1 1 220px", minWidth: 0 }}>
              <Link href={`/patients/${r.patientId}`} style={{ fontWeight: 600 }}>{r.patientName}</Link>
              {r.reason && <span className="muted" style={{ display: "block", fontSize: "var(--t-small)" }}>Motif : « {r.reason} »</span>}
            </span>
            <span className={`badge ${STATUS[r.status].cls}`}><Icon name={STATUS[r.status].icon} size={14} />{STATUS[r.status].label}</span>
            {actions && (
              <span className="row">
                <button type="button" className="btn btn-sm" disabled={busy === r.id} onClick={() => decide(r, "confirmed")}>
                  <Icon name="check" size={14} /> Confirmer
                </button>
                <button type="button" className="btn btn-sm btn-secondary" disabled={busy === r.id} onClick={() => decide(r, "declined")}>
                  Refuser
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
    ));

  return (
    <div style={{ maxWidth: 860 }}>
      <div className="page-head">
        <div>
          <h1>Rendez-vous</h1>
          <p>Les demandes de vos patients. Une fois confirmé, le rendez-vous sonne sur le téléphone du patient deux heures avant.</p>
        </div>
      </div>
      <p className="sim-label" style={{ whiteSpace: "normal", marginBottom: "var(--s-md)" }}>
        <Icon name="info" size={14} /> Agenda simulé pour la démo : une semaine type (lundi au vendredi, 9 h-12 h et 14 h-17 h), pas votre agenda réel. Aucun SMS n'est envoyé.
      </p>
      {error && <div style={{ marginBottom: "var(--s-md)" }}><FieldError>{error}</FieldError></div>}
      {failed ? (
        <ErrorState message="Les rendez-vous n'ont pas pu être chargés." onRetry={load} />
      ) : !rows ? (
        <div className="card"><span className="skeleton" style={{ width: "60%" }} /></div>
      ) : rows.length === 0 ? (
        <div className="card">
          <EmptyState title="Aucune demande de rendez-vous" art={<Icon name="calendar" size={40} />}>
            Vos patients demandent un créneau depuis leur application. Les demandes apparaissent ici.
          </EmptyState>
        </div>
      ) : (
        <>
          <section className="card" aria-labelledby="pending-h">
            <div className="card-head"><h2 id="pending-h">À confirmer</h2><span className="muted">{pending.length}</span></div>
            {pending.length ? list(pending, true) : <p className="muted">Aucune demande en attente.</p>}
          </section>
          {others.length > 0 && (
            <section className="card" aria-labelledby="others-h">
              <div className="card-head"><h2 id="others-h">Déjà traités</h2></div>
              {list(others, false)}
            </section>
          )}
        </>
      )}
    </div>
  );
}
