import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import { PILL_COLORS, PILL_SHAPES, PrescriptionSet, type Medication, type PlanResponse } from "../contracts.js";
import { addDays } from "../domain/schedule.js";
import { ordonnanceHtml } from "./ordonnance.js";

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
  /** Taper (task B1): steps the doctor writes, days kept as text while typing. */
  taper: boolean;
  steps: { dose: string; days: string }[];
  /** Missed-dose rule (task B2), numbers kept as text while typing. Empty count = no rule. */
  missedCount: string;
  missedDays: string;
  missedLevel: 1 | 2 | 3;
  dontStop: string;
  /** On the patient's corticosteroid card (B6). */
  steroidCard: boolean;
  /** Side effects to report (B4), one per line while typing. */
  watchEffects: string;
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
  taper: !!m.taper,
  steps: m.taper ? m.taper.steps.map((s) => ({ dose: s.dose, days: String(s.days) })) : [{ dose: "", days: "7" }],
  missedCount: m.missedRule ? String(m.missedRule.count) : "",
  missedDays: m.missedRule ? String(m.missedRule.windowDays) : "3",
  missedLevel: m.missedRule?.level ?? 2,
  dontStop: m.dontStop ?? "",
  steroidCard: !!m.steroidCard,
  watchEffects: (m.watchEffects ?? []).join("\n"),
});
const fromDraft = (d: Draft) => ({
  id: d.id,
  name: d.name,
  // With a taper, the plan's dose line is the first step's dose (the patient sees each day's step dose).
  dose: d.taper ? (d.steps[0]?.dose ?? "") : d.dose,
  schedule: d.kind === "daily" ? { kind: "daily", times: [...new Set(d.times)].sort() } : { kind: "weekly", weekday: d.weekday, time: d.time },
  ...(d.shape && { shape: d.shape }),
  ...(d.color && { color: d.color }),
  ...(d.note.trim() && { note: d.note }),
  startDate: d.startDate,
  ...(d.taper
    ? { taper: { steps: d.steps.map((s) => ({ dose: s.dose, days: Number(s.days) })) } }
    : d.endDate && { endDate: d.endDate }),
  ...(d.missedCount.trim() && { missedRule: { count: Number(d.missedCount), windowDays: Number(d.missedDays), level: d.missedLevel } }),
  ...(d.dontStop.trim() && { dontStop: d.dontStop }),
  ...(d.steroidCard && { steroidCard: true }),
  ...(effectsOf(d).length && { watchEffects: effectsOf(d) }),
});
const effectsOf = (d: Draft) => d.watchEffects.split("\n").map((x) => x.trim()).filter(Boolean);
const blank = (): Draft => ({ id: crypto.randomUUID(), name: "", dose: "", kind: "daily", times: ["08:00"], weekday: 0, time: "08:00", shape: "", color: "", note: "", startDate: today(), endDate: "", taper: false, steps: [{ dose: "", days: "7" }], missedCount: "", missedDays: "3", missedLevel: 2, dontStop: "", steroidCard: false, watchEffects: "" });

const LEVEL_FR = { 1: "Niveau 1 · note dans le résumé", 2: "Niveau 2 · le patient vous contacte aujourd'hui", 3: "Niveau 3 · urgence, appel du 190" } as const;

/** The doctor's missed-dose rule and "don't stop" explanation (task B2). Without a rule, no alert is sent. */
function SafetyFields({ d, edit }: { d: Draft; edit: (patch: Partial<Draft>) => void }) {
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label className="stack" style={{ width: 130 }}>Prises manquées<input className="input" type="number" min={1} max={50} placeholder="aucune règle" value={d.missedCount} onChange={(e) => edit({ missedCount: e.target.value })} /></label>
        <label className="stack" style={{ width: 130 }}>sur (jours)<input className="input" type="number" min={1} max={14} value={d.missedDays} onChange={(e) => edit({ missedDays: e.target.value })} /></label>
        <label className="stack">donnent
          <select className="input" value={d.missedLevel} onChange={(e) => edit({ missedLevel: Number(e.target.value) as Draft["missedLevel"] })}>
            {([1, 2, 3] as const).map((l) => <option key={l} value={l}>{LEVEL_FR[l]}</option>)}
          </select>
        </label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        {d.missedCount.trim()
          ? `Une prise « pas prise » ou sans réponse compte comme manquée. Dès ${d.missedCount} sur ${d.missedDays || "?"} jour(s), vous recevez une alerte et le patient voit le message du niveau choisi.`
          : "Aucune règle : aucune alerte n'est envoyée pour les prises manquées de ce médicament."}
      </p>
      <label className="stack">« N&apos;arrêtez pas de vous-même » : votre explication (facultatif, montrée telle quelle)
        <textarea className="input" rows={2} maxLength={500} placeholder="ex. Votre corps a besoin de temps pour refaire sa propre cortisone : la dose baisse lentement." value={d.dontStop} onChange={(e) => edit({ dontStop: e.target.value })} />
      </label>
      <label className="row" style={{ alignItems: "center" }}>
        <input type="checkbox" checked={d.steroidCard} onChange={(e) => edit({ steroidCard: e.target.checked })} />
        Afficher sur la carte corticoïdes du patient (avec la dose du jour)
      </label>
      <label className="stack">Effets à signaler par le patient (un par ligne, 8 au plus, vos mots)
        <textarea className="input" rows={2} placeholder={"ex. Troubles de la vue\nNausées"} value={d.watchEffects} onChange={(e) => edit({ watchEffects: e.target.value })} />
      </label>
    </div>
  );
}

const shortDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-TN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

/** Dates of each step as the patient will see them; null for a step whose days are not a whole number yet. */
function stepDates(d: Draft): ({ from: string; to: string } | null)[] {
  let from: string | null = /^\d{4}-\d{2}-\d{2}$/.test(d.startDate) ? d.startDate : null;
  return d.steps.map((s) => {
    const n = Number(s.days);
    if (!from || !Number.isInteger(n) || n < 1) return (from = null);
    const range = { from, to: addDays(from, n - 1) };
    from = addDays(from, n);
    return range;
  });
}

/** The taper steps, in order. The app shows each step's dose on its days and nothing after the last one. */
function TaperSteps({ d, edit }: { d: Draft; edit: (patch: Partial<Draft>) => void }) {
  const dates = stepDates(d);
  const setStep = (i: number, patch: Partial<Draft["steps"][number]>) => edit({ steps: d.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const last = dates[dates.length - 1];
  return (
    <div className="stack">
      <p className="muted small" style={{ margin: 0 }}>
        Paliers dans l&apos;ordre, le premier commence à la date de début. Le patient voit la dose de chaque jour telle que vous l&apos;écrivez.
        Après le dernier palier, aucune dose n&apos;est montrée : le patient est invité à vous demander la suite.
      </p>
      {d.steps.map((s, i) => (
        <div key={i} className="row" style={{ alignItems: "flex-end" }}>
          <span style={{ minWidth: 70, fontWeight: 600 }}>Palier {i + 1}</span>
          <label className="stack" style={{ flex: 1, minWidth: 120 }}>Dose (vos mots)<input className="input" maxLength={60} placeholder="ex. 20 mg" value={s.dose} onChange={(e) => setStep(i, { dose: e.target.value })} /></label>
          <label className="stack" style={{ width: 110 }}>Nombre de jours<input className="input" type="number" min={1} max={366} value={s.days} onChange={(e) => setStep(i, { days: e.target.value })} /></label>
          <span className="muted small" style={{ minWidth: 170 }}>{dates[i] ? `du ${shortDate(dates[i]!.from)} au ${shortDate(dates[i]!.to)}` : "dates à compléter"}</span>
          <button type="button" className="btn btn-ghost btn-sm" disabled={d.steps.length <= 1} onClick={() => edit({ steps: d.steps.filter((_, j) => j !== i) })}>Retirer</button>
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn btn-secondary btn-sm" disabled={d.steps.length >= 30} onClick={() => edit({ steps: [...d.steps, { dose: "", days: "7" }] })}>+ Ajouter un palier</button>
        {last && <span className="muted small">Dernier jour de dose écrite : {shortDate(last.to)}</span>}
      </div>
    </div>
  );
}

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

  /** Opens the printable prescription of the plan as typed (the print dialog saves it as PDF). */
  async function ordonnance() {
    const parsed = PrescriptionSet.safeParse({ medications: list!.map(fromDraft) });
    if (!parsed.success || parsed.data.medications.length === 0) return setNotice("invalid");
    const w = window.open("", "_blank");
    if (!w) return setNotice("error");
    const doctor = await api.get<{ displayName: string; phone: string | null }>("/core/doctor/profile").catch(() => null);
    w.document.write(ordonnanceHtml(parsed.data.medications, { patientName: patient.patient.displayName, simulated: !!patient.patient.simulated, doctorName: doctor?.displayName ?? null, doctorPhone: doctor?.phone ?? null }, today()));
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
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
            <button type="button" className="btn btn-secondary" disabled={list.length === 0} onClick={ordonnance}>Générer l&apos;ordonnance (PDF)</button>
            <button type="button" className="btn" onClick={save}>Enregistrer le plan</button>
          </div>
        </>
      )}
      {notice === "invalid" && <p role="alert" className="field-error">Chaque médicament a besoin d&apos;un nom, d&apos;une dose, d&apos;au moins une heure et d&apos;une date de début avant la date de fin. Pour une décroissance : chaque palier a une dose et un nombre de jours (1 à 366). Règle de prises manquées : 1 à 50 prises sur 1 à 14 jours.</p>}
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
            {d.taper ? "décroissance par paliers" : d.dose || "dose à préciser"} · {d.kind === "daily" ? `${d.times.length} prise${d.times.length > 1 ? "s" : ""} par jour` : `chaque ${WEEKDAYS[d.weekday]!.toLowerCase()}`}
          </span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={remove}>Retirer</button>
      </div>

      <div className="form-grid">
        <label className="field span-2">Médicament<input className="input" maxLength={80} value={d.name} onChange={(e) => edit({ name: e.target.value })} /></label>
        {!d.taper && <label className="field">Dose (vos mots)<input className="input" maxLength={60} placeholder="ex. 15 mg" value={d.dose} onChange={(e) => edit({ dose: e.target.value })} /></label>}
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
        {!d.taper && <label className="field">Fin (facultatif)<input className="input" type="date" value={d.endDate} onChange={(e) => edit({ endDate: e.target.value })} /></label>}
      </div>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={d.taper} onChange={(e) => edit({ taper: e.target.checked })} />
        Décroissance par paliers (dose qui change selon les jours)
      </label>
      {d.taper && <TaperSteps d={d} edit={edit} />}
      <details className="kit-details" open={!!(d.missedCount || d.dontStop || d.steroidCard || d.watchEffects)}>
        <summary>Prises manquées, consignes et effets à signaler</summary>
        <SafetyFields d={d} edit={edit} />
      </details>
      <label className="field">Consigne pour le patient (facultatif, montrée telle quelle)<input className="input" maxLength={200} placeholder="ex. pendant le repas" value={d.note} onChange={(e) => edit({ note: e.target.value })} /></label>
    </fieldset>
  );
}

/** The plan drives every other zone B module: reachable even when only "dose du jour" or "rappels" is on. */
export function PrescriptionEditorIfNoPlanModule(props: ClinicPageProps) {
  const on = props.patient.enabledModules;
  return on.includes("b.prescription") || !(["b.dose-of-day", "b.reminders", "b.adherence"] as const).some((m) => on.includes(m)) ? null : <PrescriptionEditor {...props} />;
}
