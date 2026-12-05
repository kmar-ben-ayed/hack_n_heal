import { useMemo, useState } from "react";
import type { DoctorAppointment } from "@hk/contracts";

/** Local calendar day as yyyy-mm-dd (dates are picked and shown in the doctor's own time zone). */
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromKey = (k: string) => new Date(`${k}T00:00:00`);
const WEEKDAYS = ["L", "M", "M", "J", "V", "S", "D"];
const monthTitle = (d: Date) => d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
const longDay = (k: string) => fromKey(k).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
/** An appointment request's slot, in Tunis time (the simulated agenda's time zone). */
const slotLabel = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

interface Props {
  lastVisitAt: string | null;
  nextVisitAt: string | null;
  /** Days the patient sent something (yyyy-mm-dd). */
  activity: Set<string>;
  onSetLast: (key: string) => void;
  onSetNext: (key: string | null) => void;
  busy?: boolean;
  /** This patient's appointment requests still waiting for the doctor (core agenda). */
  requests?: DoctorAppointment[];
  onDecide?: (request: DoctorAppointment, decision: "confirmed" | "declined") => void;
}

/**
 * The appointments on a month calendar: the last one (start of the summary), the next one planned, and
 * the days the patient sent answers. Clicking a day offers what fits it: a past day can become the last
 * appointment, a coming day the next one.
 */
export function VisitCalendar({ lastVisitAt, nextVisitAt, activity, onSetLast, onSetNext, busy, requests = [], onDecide }: Props) {
  const today = dayKey(new Date());
  const last = lastVisitAt ? dayKey(new Date(lastVisitAt)) : null;
  const next = nextVisitAt ? dayKey(new Date(nextVisitAt)) : null;
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [picked, setPicked] = useState<string | null>(null);

  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7; // Monday first
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    return [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => dayKey(new Date(month.getFullYear(), month.getMonth(), i + 1)))] as (string | null)[];
  }, [month]);
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  const requested = useMemo(() => new Set(requests.map((r) => dayKey(new Date(r.startsAt)))), [requests]);
  const daysTo = next ? Math.round((fromKey(next).getTime() - fromKey(today).getTime()) / 86_400_000) : null;

  return (
    <div className="za-cal">
      <div className="za-cal-next">
        <span className="za-cal-eyebrow">Prochain rendez-vous</span>
        {next ? (
          <>
            <strong>{longDay(next)}</strong>
            <span className="muted">{daysTo === 0 ? "aujourd'hui" : `dans ${daysTo} jour${daysTo! > 1 ? "s" : ""}`}</span>
          </>
        ) : (
          <span className="muted">Pas encore planifié : choisissez un jour.</span>
        )}
      </div>

      {requests.map((r) => (
        <div key={r.id} className="za-cal-req" role="group" aria-label="Demande de rendez-vous du patient">
          <span className="za-cal-eyebrow">Demande du patient</span>
          <strong>{slotLabel(r.startsAt)}</strong>
          {r.reason && <span className="muted">{r.reason}</span>}
          <div className="za-cal-req-actions">
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onDecide?.(r, "confirmed")}>
              Confirmer
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onDecide?.(r, "declined")}>
              Refuser
            </button>
          </div>
        </div>
      ))}

      <div className="za-cal-head">
        <button type="button" className="za-cal-nav" aria-label="Mois précédent" onClick={() => shift(-1)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <strong className="za-cal-title">{monthTitle(month)}</strong>
        <button type="button" className="za-cal-nav" aria-label="Mois suivant" onClick={() => shift(1)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        </button>
      </div>

      <div className="za-cal-grid" role="grid" aria-label={`Rendez-vous, ${monthTitle(month)}`}>
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="za-cal-wd" aria-hidden="true">{w}</span>
        ))}
        {cells.map((k, i) =>
          k === null ? (
            <span key={`e${i}`} />
          ) : (
            <button
              key={k}
              type="button"
              className="za-cal-day"
              data-last={k === last || undefined}
              data-next={k === next || undefined}
              data-today={k === today || undefined}
              data-request={requested.has(k) || undefined}
              aria-pressed={k === picked}
              aria-label={[longDay(k), k === last && "dernier rendez-vous", k === next && "prochain rendez-vous", requested.has(k) && "demande du patient", activity.has(k) && "réponses du patient"].filter(Boolean).join(", ")}
              onClick={() => setPicked(k === picked ? null : k)}
            >
              {Number(k.slice(8))}
              {activity.has(k) && <span className="za-cal-dot" aria-hidden="true" />}
            </button>
          ),
        )}
      </div>

      {picked && (
        <div className="za-cal-act">
          <strong>{longDay(picked)}</strong>
          {picked <= today && picked !== last && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => (onSetLast(picked), setPicked(null))}>
              Marquer comme dernier rendez-vous
            </button>
          )}
          {picked >= today && picked !== next && (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => (onSetNext(picked), setPicked(null))}>
              Planifier le prochain rendez-vous
            </button>
          )}
          {picked === next && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => (onSetNext(null), setPicked(null))}>
              Annuler ce rendez-vous
            </button>
          )}
          {picked === last && picked < today && <span className="muted">Dernier rendez-vous enregistré.</span>}
        </div>
      )}

      <ul className="za-cal-legend">
        <li><span className="za-key za-key-last" />Dernier RDV</li>
        <li><span className="za-key za-key-next" />Prochain RDV</li>
        {requests.length > 0 && <li><span className="za-key za-key-req" />Demande du patient</li>}
        <li><span className="za-key za-key-dot" />Réponses du patient</li>
      </ul>
    </div>
  );
}
