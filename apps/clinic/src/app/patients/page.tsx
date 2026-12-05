"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DoctorAppointment, PatientAlertSummary, PatientWithModules } from "@hk/contracts";
import { api } from "@/lib/api";
import { AGE_LABELS, LOCALE_LABELS, PROFILE_LABELS } from "@/lib/labels";
import { useDoctor } from "@/lib/useDoctor";
import { Icon } from "@/components/Icon";
import { ClipboardArt, EmptyState, ErrorState } from "@/components/States";
import { AccountBadge } from "@/components/AccountBadge";
import { AlertBadge } from "@/components/AlertBadge";

type Filter = "all" | "active" | "pending";
const FILTERS: { id: Filter; label: string; test: (p: PatientWithModules) => boolean }[] = [
  { id: "all", label: "Tous", test: () => true },
  { id: "active", label: "Compte actif", test: (p) => !!p.hasAccount },
  { id: "pending", label: "Code en attente", test: (p) => !p.hasAccount },
];

/** Normalises for search: case and accents do not matter ("leila" finds "Leïla"). */
const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export default function Patients() {
  const ready = useDoctor();
  const [rows, setRows] = useState<PatientWithModules[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** Open alerts by patient id. Null while loading or if they could not be read (the list still shows). */
  const [alerts, setAlerts] = useState<Map<string, PatientAlertSummary> | null>(null);
  const [alertsFailed, setAlertsFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const [visits, setVisits] = useState<Map<string, DoctorAppointment> | null>(null);
  const load = useCallback(() => {
    setFailed(false);
    setRows(null);
    setAlerts(null);
    setAlertsFailed(false);
    api.listPatients().then(setRows).catch(() => setFailed(true));
    api
      .alertSummaries()
      .then((list) => setAlerts(new Map(list.map((a) => [a.patientId, a]))))
      .catch(() => setAlertsFailed(true));
    // Next appointment per patient: the soonest confirmed one still ahead, else the soonest request.
    api
      .appointments()
      .then((list) => {
        const m = new Map<string, DoctorAppointment>();
        const ahead = list.filter((a) => (a.status === "confirmed" || a.status === "requested") && new Date(a.startsAt).getTime() > Date.now());
        for (const a of ahead.filter((x) => x.status === "confirmed").concat(ahead.filter((x) => x.status === "requested")))
          if (!m.has(a.patientId)) m.set(a.patientId, a);
        setVisits(m);
      })
      .catch(() => setVisits(new Map()));
  }, []);
  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const shown = useMemo(() => {
    if (!rows) return [];
    const q = fold(query.trim());
    const test = FILTERS.find((f) => f.id === filter)!.test;
    return rows
      .filter((r) => test(r) && (!q || fold(r.patient.displayName).includes(q)))
      // Highest open alert level first, then by name.
      .sort(
        (a, b) =>
          (alerts?.get(b.patient.id)?.highestOpenLevel ?? 0) - (alerts?.get(a.patient.id)?.highestOpenLevel ?? 0) ||
          a.patient.displayName.localeCompare(b.patient.displayName, "fr"),
      );
  }, [rows, query, filter, alerts]);

  if (!ready) return null;
  const pending = rows?.filter((r) => !r.hasAccount).length ?? 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Mes patients</h1>
          <p aria-live="polite">
            {rows === null
              ? " "
              : rows.length === 0
                ? "Aucun patient pour l'instant"
                : `${rows.length} patient${rows.length > 1 ? "s" : ""}${pending ? ` · ${pending} en attente d'activation` : ""}`}
          </p>
        </div>
        <Link className="btn" href="/patients/new">
          <Icon name="userPlus" /> Nouveau patient
        </Link>
      </div>

      {failed ? (
        <div className="table-wrap"><ErrorState message="Impossible de charger vos patients." onRetry={load} /></div>
      ) : rows !== null && rows.length === 0 ? (
        <div className="table-wrap">
          <EmptyState
            art={<ClipboardArt />}
            title="Créez votre premier patient"
            action={<Link className="btn" href="/patients/new"><Icon name="userPlus" /> Nouveau patient</Link>}
          >
            Vous déclarez son profil de maladie et sa tranche d'âge, puis vous lui remettez un code
            d'activation pour l'application patient.
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <label className="input-icon">
              <span className="sr-only">Rechercher un patient</span>
              <Icon name="search" />
              <input className="input" type="search" placeholder="Rechercher par nom" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="segmented" role="group" aria-label="Filtrer par compte">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                  {f.label}
                  {rows && <span className="count">{rows.filter(f.test).length}</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Mes patients</caption>
              <thead>
                <tr>
                  <th scope="col">Patient</th>
                  <th scope="col">Profil déclaré</th>
                  <th scope="col">Tranche d'âge</th>
                  <th scope="col">Alertes</th>
                  <th scope="col">Prochain rendez-vous</th>
                  <th scope="col">Compte</th>
                  <th scope="col"><span className="sr-only">Ouvrir</span></th>
                </tr>
              </thead>
              <tbody aria-busy={rows === null}>
                {rows === null
                  ? [0, 1, 2, 3].map((i) => (
                      <tr key={i}>
                        <td><span className="skeleton" style={{ width: 160 }} /><span className="skeleton" style={{ width: 70, marginTop: 8 }} /></td>
                        <td><span className="skeleton" style={{ width: 140 }} /></td>
                        <td><span className="skeleton" style={{ width: 60 }} /></td>
                        <td><span className="skeleton" style={{ width: 90 }} /></td>
                        <td><span className="skeleton" style={{ width: 100 }} /></td>
                        <td><span className="skeleton" style={{ width: 110 }} /></td>
                        <td />
                      </tr>
                    ))
                  : shown.map(({ patient, hasAccount }) => (
                      <tr key={patient.id}>
                        <td data-col="name">
                          <Link className="row-link" href={`/patients/${patient.id}`}>{patient.displayName}</Link>
                          <div className="muted small">{LOCALE_LABELS[patient.locale]}</div>
                        </td>
                        <td data-col="profile">
                          <div className="chips">
                            {patient.profiles.map((p) => <span key={p} className="chip">{PROFILE_LABELS[p]}</span>)}
                          </div>
                        </td>
                        <td data-col="age" className="nowrap">{AGE_LABELS[patient.ageBand]}</td>
                        <td data-col="alerts" className="nowrap">
                          <AlertCell summary={alerts?.get(patient.id)} loading={alerts === null && !alertsFailed} failed={alertsFailed} />
                        </td>
                        <td data-col="visit" className="nowrap"><VisitCell a={visits?.get(patient.id)} loading={visits === null} /></td>
                        <td data-col="status"><AccountBadge active={!!hasAccount} /></td>
                        <td className="chev"><Icon name="chevronRight" /></td>
                      </tr>
                    ))}
              </tbody>
            </table>
            {rows !== null && shown.length === 0 && (
              <EmptyState
                title={query ? `Aucun patient ne correspond à « ${query} »` : "Aucun patient dans ce filtre"}
                action={
                  <button type="button" className="btn btn-secondary" onClick={() => { setQuery(""); setFilter("all"); }}>
                    Afficher tous les patients
                  </button>
                }
              />
            )}
          </div>
        </>
      )}
    </>
  );
}

/** Open alerts of one patient. A failed read says so: it never looks like "no alert". */
function AlertCell({ summary, loading, failed }: { summary?: PatientAlertSummary; loading: boolean; failed: boolean }) {
  if (failed) return <span className="muted small">Alertes indisponibles</span>;
  if (loading) return <span className="skeleton" style={{ width: 90 }} />;
  if (!summary?.highestOpenLevel) return <span className="muted small">Aucune nouvelle</span>;
  return <AlertBadge level={summary.highestOpenLevel} count={summary.openCount} />;
}

const visitWhen = (iso: string) =>
  new Date(iso).toLocaleString("fr-TN", { timeZone: "Africa/Tunis", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** The patient's next appointment, or their pending request, from the (simulated) agenda. */
function VisitCell({ a, loading }: { a?: DoctorAppointment; loading: boolean }) {
  if (loading) return <span className="skeleton" style={{ width: 100 }} />;
  if (!a) return <span className="muted small">Aucun</span>;
  return (
    <span className="stack" style={{ gap: 2 }}>
      <span>{visitWhen(a.startsAt)}</span>
      {a.status === "requested" && <span className="badge badge-warning" style={{ alignSelf: "flex-start" }}>Demande à confirmer</span>}
    </span>
  );
}
