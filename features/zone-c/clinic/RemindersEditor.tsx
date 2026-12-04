import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import { RemindersSet, type Reminder } from "../contracts.js";

/** The doctor's reminders, shown to the patient as written, in time order. */
export function RemindersEditor({ patient, api }: ClinicPageProps) {
  const { id } = patient.patient;
  const [list, setList] = useState<Reminder[] | null>(null);
  const [notice, setNotice] = useState<"saved" | "invalid" | "error" | null>(null);

  useEffect(() => {
    api.get<RemindersSet>(`/zone-c/patients/${id}/reminders`).then((r) => setList(r.reminders), () => setNotice("error"));
  }, [api, id]);

  const edit = (reminderId: string, patch: Partial<Reminder>) => {
    setNotice(null);
    setList((l) => l!.map((r) => (r.id === reminderId ? { ...r, ...patch } : r)));
  };

  async function save() {
    const parsed = RemindersSet.safeParse({ reminders: list });
    if (!parsed.success) return setNotice("invalid");
    try {
      await api.put(`/zone-c/patients/${id}/reminders`, parsed.data);
      setNotice("saved");
    } catch {
      setNotice("error");
    }
  }

  return (
    <div className="card kit">
      <div className="kit-head">
        <div>
          <h2 className="kit-title">Rappels du patient</h2>
          <p className="muted small">Affichés dans l&apos;application, à cocher chaque jour, sans notification sur le téléphone. Pas de dose ici : elle reste dans le plan de traitement.</p>
        </div>
        {list && <span className="badge badge-primary">{list.length} rappel{list.length > 1 ? "s" : ""}</span>}
      </div>
      {list && (
        <>
          {list.length === 0 && <div className="kit-empty">Aucun rappel. Ajoutez le premier ci-dessous.</div>}
          {list.map((r) => (
            <fieldset key={r.id} className="row kit-row">
              <legend className="sr-only">Rappel</legend>
              <input className="input" type="time" style={{ width: 120 }} aria-label="Heure" value={r.time} onChange={(e) => edit(r.id, { time: e.target.value })} />
              <input className="input" style={{ flex: 1, minWidth: 180 }} aria-label="Rappel" maxLength={120} value={r.text} onChange={(e) => edit(r.id, { text: e.target.value })} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNotice(null); setList(list.filter((x) => x.id !== r.id)); }}>Retirer</button>
            </fieldset>
          ))}
          <div className="kit-foot">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={list.length >= 12}
              onClick={() => { setNotice(null); setList([...list, { id: crypto.randomUUID(), time: "", text: "" }]); }}
            >
              + Ajouter un rappel
            </button>
            <span className="spacer" />
            <button type="button" className="btn" onClick={save}>Enregistrer les rappels</button>
          </div>
        </>
      )}
      {notice === "saved" && <p role="status">Rappels enregistrés.</p>}
      {notice === "invalid" && <p role="alert" className="field-error">Chaque rappel a besoin d&apos;une heure et d&apos;un texte.</p>}
      {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
    </div>
  );
}
