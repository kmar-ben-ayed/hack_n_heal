import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import type { InjectionSitesResponse, Proposal, SickDayResponse } from "../contracts.js";

const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Africa/Tunis", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const DECISION_FR = { pending: "En attente", added: "Ajouté au plan", dismissed: "Écarté" } as const;

/**
 * Task B8 (simulated reading): drugs the patient sent from a prescription photo. Nothing is in the plan until
 * you add it. A line with an unreadable field can't be added here: write it in the plan editor.
 */
export function ProposalsPanel({ patient, api }: ClinicPageProps) {
  const { id } = patient.patient;
  const [list, setList] = useState<Proposal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.get<Proposal[]>(`/zone-b/patients/${id}/proposals`).then(setList, () => setError("Connexion impossible. Réessayez.")), [api, id]);
  async function decide(p: Proposal, lineId: string, decision: "added" | "dismissed") {
    setError(null);
    try {
      setList(await api.post<Proposal[]>(`/zone-b/patients/${id}/proposals/${p.entryId}/lines/${lineId}`, { decision }));
    } catch {
      setError(decision === "added" ? "Ligne incomplète ou déjà dans le plan : complétez-la dans le plan de traitement." : "Connexion impossible. Réessayez.");
    }
  }
  return (
    <div className="card stack">
      <h2>Photo d&apos;ordonnance</h2>
      <p className="muted">
        Lignes lues sur la photo d&apos;une ordonnance (lecture automatique sur notre serveur), vérifiées et envoyées par le patient. Les heures
        viennent seulement de ce qui est écrit (une heure, ou matin, midi, soir, coucher) : vérifiez-les. Rien n&apos;entre dans le plan sans vous.
      </p>
      {error && <p role="alert" className="field-error">{error}</p>}
      {list?.length === 0 && <p className="muted">Aucune proposition.</p>}
      {list?.map((p) => (
        <div key={p.entryId} className="stack">
          <strong>Envoyé le {when(p.at)}</strong>
          {p.lines.map((l) => (
            <div key={l.id} className="row" style={{ alignItems: "center", justifyContent: "space-between" }}>
              <span>
                {l.name ?? "nom illisible"} · {l.dose ?? "dose illisible"} · « {l.scheduleText ?? "horaire illisible"} »
                {l.schedule?.kind === "daily" ? ` · heures proposées : ${l.schedule.times.join(", ")}` : " · heures à préciser"}
              </span>
              {l.decision === "pending" ? (
                <span className="row">
                  <button type="button" className="btn btn-sm" onClick={() => decide(p, l.id, "added")}>Ajouter au plan</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => decide(p, l.id, "dismissed")}>Écarter</button>
                </span>
              ) : (
                <span className="muted">{DECISION_FR[l.decision]}</span>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Task B7: the doctor's sick-day plan, shown as written when the patient taps a sign (and you get an alert). */
export function SickDayEditor({ patient, api }: ClinicPageProps) {
  const { id } = patient.patient;
  const [text, setText] = useState("");
  const [setAt, setSetAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<"saved" | "error" | null>(null);
  const load = (r: SickDayResponse) => {
    setText(r.plan?.text ?? "");
    setSetAt(r.plan?.setAt ?? null);
  };
  useEffect(() => void api.get<SickDayResponse>(`/zone-b/patients/${id}/sick-day-plan`).then(load, () => setNotice("error")), [api, id]);
  async function save() {
    try {
      load(await api.put<SickDayResponse>(`/zone-b/patients/${id}/sick-day-plan`, { text }));
      setNotice("saved");
    } catch {
      setNotice("error");
    }
  }
  return (
    <div className="card stack">
      <h2>Plan jour de maladie</h2>
      <p className="muted">
        Quand le patient signale fièvre, vomissements, diarrhée ou qu&apos;il ne peut pas manger, il voit ce texte tel quel et vous recevez une
        alerte de niveau 2. L&apos;application ne change jamais une dose. Sans texte, il voit « contactez votre médecin ».
      </p>
      <textarea className="input" rows={5} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row">
        <button type="button" className="btn" onClick={save} disabled={!text.trim()}>Enregistrer</button>
        {setAt && <span className="muted small">Texte du {when(setAt)}</span>}
      </div>
      {notice === "saved" && <p role="status">Enregistré.</p>}
      {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
    </div>
  );
}

const AREA_FR: Record<string, string> = {
  "abdomen-left": "Ventre gauche", "abdomen-right": "Ventre droit", "thigh-left": "Cuisse gauche", "thigh-right": "Cuisse droite",
  "arm-left": "Bras gauche", "arm-right": "Bras droit", "buttock-left": "Fesse gauche", "buttock-right": "Fesse droite",
};

/** Task B9: where the patient injected recently. */
export function InjectionSitesPanel({ patient, api }: ClinicPageProps) {
  const [data, setData] = useState<InjectionSitesResponse | null>(null);
  useEffect(() => void api.get<InjectionSitesResponse>(`/zone-b/patients/${patient.patient.id}/injection-sites`).then(setData, () => undefined), [api, patient.patient.id]);
  if (!data) return null;
  return (
    <div className="card stack">
      <h2>Sites d&apos;injection</h2>
      {data.sameAreaStreak && <p><strong>3 dernières injections au même endroit : {AREA_FR[data.sameAreaStreak]}.</strong></p>}
      {data.recent.length === 0 ? <p className="muted">Aucune injection notée.</p> : (
        <ul>{data.recent.map((r) => <li key={r.at + r.area}>{when(r.at)} · {AREA_FR[r.area]}</li>)}</ul>
      )}
    </div>
  );
}
