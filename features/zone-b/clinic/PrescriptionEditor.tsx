import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import { PILL_COLORS, PILL_SHAPES, PrescriptionSet, type Medication, type PlanResponse } from "../contracts.js";

const SHAPE_FR: Record<(typeof PILL_SHAPES)[number], string> = { round: "Comprimé rond", oval: "Comprimé ovale", capsule: "Gélule", injection: "Injection", sachet: "Sachet", drops: "Gouttes" };
const COLOR_FR: Record<(typeof PILL_COLORS)[number], string> = { white: "Blanc", yellow: "Jaune", orange: "Orange", pink: "Rose", red: "Rouge", blue: "Bleu", green: "Vert", brown: "Marron" };
const WEEKDAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const today = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);

/** Editable form of a medication: times kept as one text field ("08:00, 20:00") while typing. */
interface Draft {
  id: string;
  name: string;
  dose: string;
  kind: "daily" | "weekly";
  times: string;
  weekday: number;
  time: string;
  shape: Medication["shape"] | "";
  color: Medication["color"] | "";
  note: string;
  startDate: string;
  endDate: string;
}
const toDraft = (m: Medication): Draft => ({
  id: m.id,
  name: m.name,
  dose: m.dose,
  kind: m.schedule.kind,
  times: m.schedule.kind === "daily" ? m.schedule.times.join(", ") : "08:00",
  weekday: m.schedule.kind === "weekly" ? m.schedule.weekday : 0,
  time: m.schedule.kind === "weekly" ? m.schedule.time : "08:00",
  shape: m.shape ?? "",
  color: m.color ?? "",
  note: m.note ?? "",
  startDate: m.startDate,
  endDate: m.endDate ?? "",
});
const fromDraft = (d: Draft) => ({
  id: d.id,
  name: d.name,
  dose: d.dose,
  schedule: d.kind === "daily" ? { kind: "daily", times: d.times.split(/[,;\s]+/).filter(Boolean) } : { kind: "weekly", weekday: d.weekday, time: d.time },
  ...(d.shape && { shape: d.shape }),
  ...(d.color && { color: d.color }),
  ...(d.note.trim() && { note: d.note }),
  startDate: d.startDate,
  ...(d.endDate && { endDate: d.endDate }),
});
const blank = (): Draft => ({ id: crypto.randomUUID(), name: "", dose: "", kind: "daily", times: "08:00", weekday: 0, time: "08:00", shape: "", color: "", note: "", startDate: today(), endDate: "" });

/**
 * The treatment plan, written by the doctor. The patient sees it as written and answers "taken" or
 * "not taken" for each intake. The app computes the schedule from it and never changes a dose.
 */
export function PrescriptionEditor({ patient, api }: ClinicPageProps) {
  const { id } = patient.patient;
  const [list, setList] = useState<Draft[] | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<"saved" | "invalid" | "error" | null>(null);

  useEffect(() => {
    api.get<PlanResponse>(`/zone-b/patients/${id}/plan`).then((r) => (setList(r.medications.map(toDraft)), setUpdatedAt(r.updatedAt)), () => setNotice("error"));
  }, [api, id]);

  const edit = (mid: string, patch: Partial<Draft>) => {
    setNotice(null);
    setList((l) => l!.map((d) => (d.id === mid ? { ...d, ...patch } : d)));
  };

  async function save() {
    const parsed = PrescriptionSet.safeParse({ medications: list!.map(fromDraft) });
    if (!parsed.success) return setNotice("invalid");
    try {
      const r = await api.put<PlanResponse>(`/zone-b/patients/${id}/plan`, parsed.data);
      setUpdatedAt(r.updatedAt);
      setNotice("saved");
    } catch {
      setNotice("error");
    }
  }

  return (
    <div className="card stack">
      <h2>Plan de traitement</h2>
      <p className="muted">
        Saisi par vous, montré au patient tel quel. Le patient répond « pris » ou « pas pris » à chaque prise ; l&apos;application
        ne modifie, ne propose et n&apos;interprète aucune dose. Rappels dans l&apos;application seulement, sans notification sur le téléphone.
        {updatedAt && ` Dernier enregistrement : ${new Date(updatedAt).toLocaleString("fr-TN", { timeZone: "Africa/Tunis" })}.`}
      </p>
      {list && (
        <>
          {list.length === 0 && <p className="muted">Aucun médicament saisi.</p>}
          {list.map((d) => (
            <fieldset key={d.id} className="stack" style={{ border: "1px solid #d0d7de", borderRadius: 10, padding: 12, margin: 0 }}>
              <legend style={{ fontWeight: 600 }}>{d.name || "Nouveau médicament"}</legend>
              <div className="row">
                <label className="stack" style={{ flex: 2, minWidth: 180 }}>Médicament<input className="input" maxLength={80} value={d.name} onChange={(e) => edit(d.id, { name: e.target.value })} /></label>
                <label className="stack" style={{ flex: 1, minWidth: 140 }}>Dose (vos mots)<input className="input" maxLength={60} placeholder="ex. 15 mg" value={d.dose} onChange={(e) => edit(d.id, { dose: e.target.value })} /></label>
              </div>
              <div className="row">
                <label className="stack">Rythme
                  <select className="input" value={d.kind} onChange={(e) => edit(d.id, { kind: e.target.value as Draft["kind"] })}>
                    <option value="daily">Chaque jour</option>
                    <option value="weekly">Une fois par semaine</option>
                  </select>
                </label>
                {d.kind === "daily" ? (
                  <label className="stack" style={{ flex: 1, minWidth: 160 }}>Heures (HH:MM, séparées par des virgules)<input className="input" value={d.times} onChange={(e) => edit(d.id, { times: e.target.value })} /></label>
                ) : (
                  <>
                    <label className="stack">Jour
                      <select className="input" value={d.weekday} onChange={(e) => edit(d.id, { weekday: Number(e.target.value) })}>
                        {WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}
                      </select>
                    </label>
                    <label className="stack">Heure<input className="input" type="time" value={d.time} onChange={(e) => edit(d.id, { time: e.target.value })} /></label>
                  </>
                )}
              </div>
              <div className="row">
                <label className="stack">Forme
                  <select className="input" value={d.shape} onChange={(e) => edit(d.id, { shape: e.target.value as Draft["shape"] })}>
                    <option value="">Non précisée</option>
                    {PILL_SHAPES.map((s) => <option key={s} value={s}>{SHAPE_FR[s]}</option>)}
                  </select>
                </label>
                <label className="stack">Couleur
                  <select className="input" value={d.color} onChange={(e) => edit(d.id, { color: e.target.value as Draft["color"] })}>
                    <option value="">Non précisée</option>
                    {PILL_COLORS.map((c) => <option key={c} value={c}>{COLOR_FR[c]}</option>)}
                  </select>
                </label>
                <label className="stack">Début<input className="input" type="date" value={d.startDate} onChange={(e) => edit(d.id, { startDate: e.target.value })} /></label>
                <label className="stack">Fin (facultatif)<input className="input" type="date" value={d.endDate} onChange={(e) => edit(d.id, { endDate: e.target.value })} /></label>
              </div>
              <label className="stack">Consigne pour le patient (facultatif, montrée telle quelle)<input className="input" maxLength={200} placeholder="ex. pendant le repas" value={d.note} onChange={(e) => edit(d.id, { note: e.target.value })} /></label>
              <div className="row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNotice(null); setList(list.filter((x) => x.id !== d.id)); }}>Retirer ce médicament</button>
              </div>
            </fieldset>
          ))}
          <div className="row">
            <button type="button" className="btn btn-secondary" disabled={list.length >= 20} onClick={() => { setNotice(null); setList([...list, blank()]); }}>+ Ajouter un médicament</button>
            <button type="button" className="btn" onClick={save}>Enregistrer le plan</button>
          </div>
        </>
      )}
      {notice === "saved" && <p role="status">Plan enregistré. Le patient le voit maintenant.</p>}
      {notice === "invalid" && <p role="alert" className="field-error">Chaque médicament a besoin d&apos;un nom, d&apos;une dose, d&apos;heures valides (HH:MM) et d&apos;une date de début avant la date de fin.</p>}
      {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
    </div>
  );
}

/** The plan drives every other zone B module: reachable even when only "dose du jour" or "rappels" is on. */
export function PrescriptionEditorIfNoPlanModule(props: ClinicPageProps) {
  const on = props.patient.enabledModules;
  return on.includes("b.prescription") || !(["b.dose-of-day", "b.reminders", "b.adherence"] as const).some((m) => on.includes(m)) ? null : <PrescriptionEditor {...props} />;
}
