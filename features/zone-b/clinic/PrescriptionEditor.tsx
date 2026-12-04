import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import { PILL_COLORS, PILL_SHAPES, PrescriptionSet, type Medication, type PlanResponse } from "../contracts.js";

const SHAPE_FR: Record<(typeof PILL_SHAPES)[number], string> = { round: "Comprimé rond", oval: "Comprimé ovale", capsule: "Gélule", injection: "Injection", sachet: "Sachet", drops: "Gouttes" };
const COLOR_FR: Record<(typeof PILL_COLORS)[number], string> = { white: "Blanc", yellow: "Jaune", orange: "Orange", pink: "Rose", red: "Rouge", blue: "Bleu", green: "Vert", brown: "Marron" };
const WEEKDAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const today = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);

const PILL_HEX: Record<(typeof PILL_COLORS)[number], string> = { white: "#ffffff", yellow: "#f5d547", orange: "#f39c3d", pink: "#f4a7c0", red: "#d9473b", blue: "#4f8fdc", green: "#4caf6e", brown: "#8d6447" };
/** Quick picks for the usual moments of the day; any other time can be typed. */
const PRESETS = [
  { label: "Matin", time: "08:00" },
  { label: "Midi", time: "12:00" },
  { label: "Soir", time: "20:00" },
  { label: "Coucher", time: "22:00" },
];
const MAX_TIMES = 6;

/** Editable form of a medication: daily times as a list of chips. */
interface Draft {
  id: string;
  name: string;
  dose: string;
  kind: "daily" | "weekly";
  times: string[];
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
  times: m.schedule.kind === "daily" ? [...m.schedule.times].sort() : ["08:00"],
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
  schedule: d.kind === "daily" ? { kind: "daily", times: [...new Set(d.times)].sort() } : { kind: "weekly", weekday: d.weekday, time: d.time },
  ...(d.shape && { shape: d.shape }),
  ...(d.color && { color: d.color }),
  ...(d.note.trim() && { note: d.note }),
  startDate: d.startDate,
  ...(d.endDate && { endDate: d.endDate }),
});
const blank = (): Draft => ({ id: crypto.randomUUID(), name: "", dose: "", kind: "daily", times: ["08:00"], weekday: 0, time: "08:00", shape: "", color: "", note: "", startDate: today(), endDate: "" });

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
    <div className="card kit">
      <div className="kit-head">
        <div>
          <h2 className="kit-title">Plan de traitement</h2>
          <p className="muted small">
            Montré au patient tel quel. L&apos;application ne modifie ni ne propose aucune dose.
            {updatedAt && ` Dernier enregistrement : ${new Date(updatedAt).toLocaleString("fr-TN", { timeZone: "Africa/Tunis" })}.`}
          </p>
        </div>
        {list && <span className="badge badge-primary">{list.length} médicament{list.length > 1 ? "s" : ""}</span>}
      </div>
      {!list && notice !== "error" && <span className="skeleton" style={{ width: 260 }} />}
      {list && (
        <>
          {list.length === 0 && <div className="kit-empty">Aucun médicament saisi. Ajoutez le premier ci-dessous.</div>}
          {list.map((d) => (
            <MedCard key={d.id} d={d} edit={(patch) => edit(d.id, patch)} remove={() => { setNotice(null); setList(list.filter((x) => x.id !== d.id)); }} />
          ))}
          <div className="kit-foot">
            <button type="button" className="btn btn-secondary" disabled={list.length >= 20} onClick={() => { setNotice(null); setList([...list, blank()]); }}>+ Ajouter un médicament</button>
            <span className="spacer" />
            {notice === "saved" && <span role="status" className="badge badge-success">✓ Plan enregistré. Le patient le voit maintenant.</span>}
            <button type="button" className="btn" onClick={save}>Enregistrer le plan</button>
          </div>
        </>
      )}
      {notice === "invalid" && <p role="alert" className="field-error">Chaque médicament a besoin d&apos;un nom, d&apos;une dose, d&apos;au moins une heure et d&apos;une date de début avant la date de fin.</p>}
      {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
    </div>
  );
}

/** One drug: what it is and how it looks, when it is taken (one or several times a day, or weekly), and the doctor's note. */
function MedCard({ d, edit, remove }: { d: Draft; edit: (patch: Partial<Draft>) => void; remove: () => void }) {
  const [time, setTime] = useState("13:00");
  const addTime = (t: string) => t && !d.times.includes(t) && d.times.length < MAX_TIMES && edit({ times: [...d.times, t].sort() });
  const shapeCls = d.shape === "capsule" ? "pv-capsule" : d.shape === "oval" ? "pv-oval" : d.shape && d.shape !== "round" ? "pv-other" : "pv-round";
  return (
    <fieldset className="med-card">
      <legend className="sr-only">{d.name || "Nouveau médicament"}</legend>
      <div className="med-card-head">
        <span className={`pill-preview ${shapeCls}`} style={{ background: d.color ? PILL_HEX[d.color] : "var(--c-surface)" }} aria-hidden="true" />
        <div className="med-card-title">
          <strong>{d.name || "Nouveau médicament"}</strong>
          <span className="muted small">
            {d.dose || "dose à préciser"} · {d.kind === "daily" ? `${d.times.length} prise${d.times.length > 1 ? "s" : ""} par jour` : `chaque ${WEEKDAYS[d.weekday]!.toLowerCase()}`}
          </span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={remove}>Retirer</button>
      </div>

      <div className="form-grid">
        <label className="field span-2">Médicament<input className="input" maxLength={80} value={d.name} onChange={(e) => edit({ name: e.target.value })} /></label>
        <label className="field">Dose (vos mots)<input className="input" maxLength={60} placeholder="ex. 15 mg" value={d.dose} onChange={(e) => edit({ dose: e.target.value })} /></label>
      </div>

      <div className="field">
        <span className="label">Rythme</span>
        <div className="segmented" role="group" aria-label="Rythme">
          <button type="button" aria-pressed={d.kind === "daily"} onClick={() => edit({ kind: "daily" })}>Chaque jour</button>
          <button type="button" aria-pressed={d.kind === "weekly"} onClick={() => edit({ kind: "weekly" })}>Une fois par semaine</button>
        </div>
      </div>

      {d.kind === "daily" ? (
        <div className="field">
          <span className="label">Heures de prise <span className="muted small">({d.times.length}/{MAX_TIMES})</span></span>
          <div className="chips">
            {d.times.map((t) => (
              <span key={t} className="time-chip">
                🕒 {t}
                <button type="button" aria-label={`Retirer ${t}`} disabled={d.times.length <= 1} onClick={() => edit({ times: d.times.filter((x) => x !== t) })}>×</button>
              </span>
            ))}
          </div>
          <div className="row">
            {PRESETS.map((p) => (
              <button key={p.time} type="button" className="btn btn-secondary btn-sm" disabled={d.times.includes(p.time) || d.times.length >= MAX_TIMES} onClick={() => addTime(p.time)}>+ {p.label} {p.time}</button>
            ))}
            <span className="add-time">
              <input className="input" type="time" aria-label="Autre heure" value={time} onChange={(e) => setTime(e.target.value)} />
              <button type="button" className="btn btn-secondary btn-sm" disabled={d.times.includes(time) || d.times.length >= MAX_TIMES} onClick={() => addTime(time)}>Ajouter</button>
            </span>
          </div>
        </div>
      ) : (
        <div className="form-grid">
          <div className="field span-2">
            <span className="label">Jour</span>
            <div className="chips">
              {WEEKDAYS.map((w, i) => (
                <button key={w} type="button" className={`day-chip ${d.weekday === i ? "on" : ""}`} aria-pressed={d.weekday === i} onClick={() => edit({ weekday: i })}>{w.slice(0, 3)}</button>
              ))}
            </div>
          </div>
          <label className="field">Heure<input className="input" type="time" value={d.time} onChange={(e) => edit({ time: e.target.value })} /></label>
        </div>
      )}

      <div className="form-grid">
        <div className="field">
          <span className="label">Forme</span>
          <select className="input" value={d.shape} onChange={(e) => edit({ shape: e.target.value as Draft["shape"] })}>
            <option value="">Non précisée</option>
            {PILL_SHAPES.map((x) => <option key={x} value={x}>{SHAPE_FR[x]}</option>)}
          </select>
        </div>
        <div className="field span-2">
          <span className="label">Couleur</span>
          <div className="swatches" role="radiogroup" aria-label="Couleur">
            <button type="button" role="radio" aria-checked={!d.color} className={`swatch-btn ${!d.color ? "on" : ""}`} onClick={() => edit({ color: "" })}>—</button>
            {PILL_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={d.color === c} title={COLOR_FR[c]} aria-label={COLOR_FR[c]} className={`swatch-btn ${d.color === c ? "on" : ""}`} style={{ background: PILL_HEX[c] }} onClick={() => edit({ color: c })} />
            ))}
          </div>
        </div>
      </div>

      <div className="form-grid">
        <label className="field">Début<input className="input" type="date" value={d.startDate} onChange={(e) => edit({ startDate: e.target.value })} /></label>
        <label className="field">Fin (facultatif)<input className="input" type="date" value={d.endDate} onChange={(e) => edit({ endDate: e.target.value })} /></label>
      </div>
      <label className="field">Consigne pour le patient (facultatif, montrée telle quelle)<input className="input" maxLength={200} placeholder="ex. pendant le repas" value={d.note} onChange={(e) => edit({ note: e.target.value })} /></label>
    </fieldset>
  );
}

/** The plan drives every other zone B module: reachable even when only "dose du jour" or "rappels" is on. */
export function PrescriptionEditorIfNoPlanModule(props: ClinicPageProps) {
  const on = props.patient.enabledModules;
  return on.includes("b.prescription") || !(["b.dose-of-day", "b.reminders", "b.adherence"] as const).some((m) => on.includes(m)) ? null : <PrescriptionEditor {...props} />;
}
