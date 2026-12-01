import { useCallback, useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import type { ZoneAlert } from "../contracts.js";

const when = (iso: string) => new Date(iso).toLocaleString("fr-TN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const LEVEL: Record<number, string> = { 3: "Urgence (niveau 3)", 2: "À traiter aujourd'hui (niveau 2)", 1: "À noter (niveau 1)" };
const REASON: Record<string, string> = { "a.crisis-wording": "Propos évoquant un risque suicidaire ou d'automutilation" };

/**
 * Urgent alerts for this patient (e.g. crisis wording), above everything else in zone A. Live: an
 * alert shows up the moment the patient sends. The doctor acknowledges it; it then moves to the log.
 */
function Banner({ patient, api }: ClinicPageProps) {
  const pid = patient.patient.id;
  const [items, setItems] = useState<ZoneAlert[]>([]);
  const [showLog, setShowLog] = useState(false);
  const load = useCallback(() => {
    api.get<ZoneAlert[]>(`/zone-a/patients/${pid}/alerts`).then(setItems, () => undefined);
  }, [api, pid]);

  useEffect(() => {
    load();
    return api.events(`/zone-a/patients/${pid}/events`, (e) => {
      if (e.type === "alert" || e.type === "response" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, pid, load]);

  async function ack(a: ZoneAlert) {
    await api.put(`/zone-a/patients/${pid}/alerts/${a.id}/ack`, {});
    load();
  }

  const open = items.filter((a) => !a.acknowledgedAt);
  const done = items.filter((a) => a.acknowledgedAt);
  if (!items.length) return null;
  return (
    <>
      {open.map((a) => (
        <div key={a.id} className="card" role="alert" style={{ border: "2px solid #b42318", background: "#fdecea" }}>
          <h2 style={{ color: "#7a1a12", marginTop: 0 }}>⚠ {LEVEL[a.level] ?? `Niveau ${a.level}`}</h2>
          <p style={{ margin: "4px 0" }}>
            <strong>{REASON[a.ruleId] ?? a.ruleId}</strong> · réponse envoyée le {when(a.createdAt)}
          </p>
          <p style={{ margin: "4px 0" }}>
            Le patient a écrit : <strong>« {a.excerpt} »</strong>
          </p>
          <p className="muted" style={{ margin: "4px 0" }}>
            {a.shownToPatient
              ? "L'application a affiché au patient le numéro d'urgence 190 (SAMU)."
              : "Trouvé dans une réponse plus ancienne : le patient n'a pas vu de message d'urgence à ce moment-là."}{" "}
            Détection automatique par liste de mots (sans IA) : à confirmer en contactant le patient.
          </p>
          <button onClick={() => ack(a)}>J'ai pris en charge</button>
        </div>
      ))}
      {done.length > 0 && (
        <p className="muted">
          <button className="secondary" onClick={() => setShowLog((v) => !v)}>
            {showLog ? "Masquer" : "Voir"} les alertes traitées ({done.length})
          </button>
          {showLog &&
            done.map((a) => (
              <span key={a.id} style={{ display: "block" }}>
                {when(a.createdAt)} · {REASON[a.ruleId] ?? a.ruleId} · « {a.excerpt} » · traitée le {when(a.acknowledgedAt!)}
              </span>
            ))}
        </p>
      )}
    </>
  );
}

/** Shown once per patient page (same trick as the overview). */
export const AlertBanner = Banner;
export function AlertBannerIfNoCheckin(props: ClinicPageProps) {
  return props.patient.enabledModules.includes("a.daily-checkin") ? null : <Banner {...props} />;
}
