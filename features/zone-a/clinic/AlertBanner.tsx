import { useCallback, useEffect, useState } from "react";
import { color, type ClinicPageProps } from "@hk/ui";
import type { ZoneAlert } from "../contracts.js";
import { subscribeLive } from "../liveShared.js";

const when = (iso: string) => new Date(iso).toLocaleString("fr-TN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const LEVEL: Record<number, string> = { 3: "Urgence (niveau 3)", 2: "À traiter aujourd'hui (niveau 2)", 1: "À noter (niveau 1)" };
const REASON: Record<string, string> = {
  "a.crisis-wording": "Propos évoquant un risque suicidaire ou d'automutilation",
  "a.ra-red-flags": "Signes d'alerte du cahier de surveillance PR déclarés par le patient",
  "a.ra-flare": "Alerte poussée (PR) : critères du cahier remplis",
};
/** Rules from the med student's RA guide (not a threshold the doctor set). */
const GUIDE_RULES = new Set(["a.ra-red-flags", "a.ra-flare"]);
const reason = (ruleId: string) => REASON[ruleId] ?? "Seuil fixé par le médecin dépassé";
const COLORS: Record<number, { border: string; bg: string; text: string }> = {
  3: { border: color.danger, bg: color.dangerSoft, text: color.danger },
  2: { border: color.warning, bg: color.warningSoft, text: color.warning },
  1: { border: color.primary, bg: color.primarySoft, text: color.primaryHover },
};

/**
 * Urgent alerts for this patient (e.g. crisis wording), above everything else in zone A. Live: an
 * alert shows up the moment the patient sends. The doctor acknowledges it; it then moves to the log.
 */
function Banner({ patient, api }: ClinicPageProps) {
  const pid = patient.patient.id;
  const [items, setItems] = useState<ZoneAlert[]>([]);
  const load = useCallback(() => {
    api.get<ZoneAlert[]>(`/zone-a/patients/${pid}/alerts`).then(setItems, () => undefined);
  }, [api, pid]);

  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
      if (e.type === "alert" || e.type === "response" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, pid, load]);

  async function ack(a: ZoneAlert) {
    await api.put(`/zone-a/patients/${pid}/alerts/${a.id}/ack`, {});
    load();
  }

  const open = items.filter((a) => !a.acknowledgedAt);
  if (!open.length) return null;
  return (
    <>
      {open.map((a) => (
        <div key={a.id} className="card" role="alert" style={{ display: "flex", gap: 16, alignItems: "flex-start", padding: "14px 18px", borderLeft: `4px solid ${(COLORS[a.level] ?? COLORS[1]!).border}`, borderColor: (COLORS[a.level] ?? COLORS[1]!).border, background: (COLORS[a.level] ?? COLORS[1]!).bg }}>
          <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ color: (COLORS[a.level] ?? COLORS[1]!).text, marginTop: 0, display: "flex", alignItems: "center", gap: 8, fontSize: 17 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></svg>
            {LEVEL[a.level] ?? `Niveau ${a.level}`}
          </h2>
          <p style={{ margin: "4px 0" }}>
            <strong>{reason(a.ruleId)}</strong> · envoyé le {when(a.createdAt)}
          </p>
          {a.ruleId === "a.crisis-wording" ? (
            <>
              <p style={{ margin: "4px 0" }}>
                Le patient a écrit : <strong>« {a.excerpt} »</strong>
              </p>
              <p className="muted" style={{ margin: "4px 0" }}>
                {a.shownToPatient
                  ? "L'application a affiché au patient le numéro d'urgence 190 (SAMU)."
                  : "Trouvé dans une réponse plus ancienne : le patient n'a pas vu de message d'urgence à ce moment-là."}{" "}
                Détection automatique par liste de mots (sans IA) : à confirmer en contactant le patient.
              </p>
            </>
          ) : a.ruleId === "a.ra-flare" ? (
            <>
              {/* The flare card of the DAS28 module PDF (step 4): one line per part, facts as the patient entered them. */}
              <dl style={{ margin: "4px 0", display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 12, rowGap: 4 }}>
                {a.excerpt.split("\n").map((line, i) => {
                  const at = line.indexOf(" : ");
                  return at < 0 ? (
                    <dd key={i} style={{ gridColumn: "1 / -1", margin: 0 }}>{line}</dd>
                  ) : (
                    <div key={i} style={{ display: "contents" }}>
                      <dt style={{ fontWeight: 600 }}>{line.slice(0, at)}</dt>
                      <dd style={{ margin: 0 }}>{line.slice(at + 3)}</dd>
                    </div>
                  );
                })}
              </dl>
              <p className="muted" style={{ margin: "4px 0" }}>
                Selon le cahier PR. Aucun message montré au patient : à vous de le contacter.
              </p>
            </>
          ) : (
            <>
              <p style={{ margin: "4px 0" }}><strong>{a.excerpt}</strong></p>
              <p className="muted" style={{ margin: "4px 0" }}>
                {a.level >= 3 ? "Le patient a vu : appelez le 190 (SAMU) maintenant." : a.level === 2 ? "Le patient a vu : contactez votre médecin aujourd'hui." : "Ajouté au résumé, sans message au patient."} {GUIDE_RULES.has(a.ruleId) ? "Selon le cahier PR." : "Selon votre seuil."}
              </p>
            </>
          )}
          </div>
          <button className="btn btn-sm" style={{ flex: "none" }} onClick={() => ack(a)}>J'ai pris en charge</button>
        </div>
      ))}
    </>
  );
}

/**
 * The alerts the doctor already handled, newest first: their own section of the workspace, so the open
 * alerts on top stay alone there.
 */
export function HandledAlerts({ patient, api }: ClinicPageProps) {
  const pid = patient.patient.id;
  const [items, setItems] = useState<ZoneAlert[] | null>(null);
  const load = useCallback(() => {
    api.get<ZoneAlert[]>(`/zone-a/patients/${pid}/alerts`).then((a) => setItems(a.filter((x) => x.acknowledgedAt).reverse()), () => setItems([]));
  }, [api, pid]);
  useEffect(() => {
    load();
    return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
      if (e.type === "alert" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, pid, load]);

  return (
    <div className="card">
      <h2>Alertes traitées</h2>
      <p className="muted">Les alertes que vous avez prises en charge. Les alertes ouvertes restent toujours en haut de la page.</p>
      {items === null ? (
        <p className="muted">Chargement…</p>
      ) : items.length === 0 ? (
        <div className="za-empty">Aucune alerte traitée pour l'instant.</div>
      ) : (
        <ul className="za-alog">
          {items.map((a) => {
            const c = COLORS[a.level] ?? COLORS[1]!;
            return (
              <li key={a.id}>
                <span className="za-alog-level" style={{ background: c.bg, color: c.text, borderColor: c.border }}>Niv. {a.level}</span>
                <div className="za-alog-body">
                  <strong>{reason(a.ruleId)}</strong>
                  <span>{a.ruleId === "a.ra-flare" ? (a.excerpt.split("\n")[1] ?? a.excerpt) : a.excerpt}</span>
                  <span className="muted">Envoyée le {when(a.createdAt)} · traitée le {when(a.acknowledgedAt!)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Shown once per patient page (same trick as the overview). */
export const AlertBanner = Banner;
export function AlertBannerIfNoCheckin(props: ClinicPageProps) {
  return props.patient.enabledModules.includes("a.daily-checkin") ? null : <Banner {...props} />;
}
