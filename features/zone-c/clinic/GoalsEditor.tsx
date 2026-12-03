import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import { GoalNutrient, GoalsSet, Governorate, type Goal, type Settings } from "../contracts.js";

const KIND_FR: Record<Goal["kind"], string> = { max: "Maximum par jour", min: "Minimum par jour", avoid: "À éviter", prefer: "À préférer", timing: "Horaires" };
const NUTRIENT_FR: Record<GoalNutrient, string> = {
  kcal: "Calories", carbs: "Glucides", protein: "Protéines", fat: "Lipides", fibre: "Fibres", sugars: "Sucres", salt: "Sel", sodium: "Sodium",
};

/** Starting points: no amount is ever pre-filled, and nothing is saved until the doctor saves. */
const TEMPLATES: { label: string; kind: Goal["kind"]; nutrient?: GoalNutrient; unit?: "g" | "mg" | "kcal"; text: string }[] = [
  { label: "Limite de sel", kind: "max", nutrient: "salt", unit: "g", text: "Limiter le sel" },
  { label: "Limite de glucides", kind: "max", nutrient: "carbs", unit: "g", text: "Limiter les glucides" },
  { label: "Protéines minimum", kind: "min", nutrient: "protein", unit: "g", text: "Manger assez de protéines" },
  { label: "Calories", kind: "max", nutrient: "kcal", unit: "kcal", text: "Besoin en calories" },
  { label: "Boissons sucrées", kind: "avoid", nutrient: "sugars", text: "Éviter les boissons sucrées" },
  { label: "Légumes", kind: "prefer", text: "Des légumes à chaque repas" },
  { label: "Repas réguliers", kind: "timing", text: "Manger à heures régulières" },
];

/** What the doctor is typing: the amount stays text until it is saved. */
interface Draft extends Omit<Goal, "amount"> {
  amount: string;
}
const toDraft = (g: Goal): Draft => ({ ...g, amount: g.amount === undefined ? "" : String(g.amount).replace(".", ",") });
const isLimit = (d: Draft) => d.kind === "max" || d.kind === "min";
const toGoal = (d: Draft) => ({
  id: d.id,
  kind: d.kind,
  text: d.text,
  ...(d.nutrient ? { nutrient: d.nutrient } : {}),
  ...(isLimit(d) ? { amount: Number(d.amount.replace(",", ".")), unit: d.unit } : {}),
});

/** The doctor's goals for this patient, and the zone's settings (region, numbers for minors). */
export function GoalsEditor({ patient, api }: ClinicPageProps) {
  const { id, ageBand } = patient.patient;
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [notice, setNotice] = useState<"saved" | "invalid" | "error" | null>(null);

  useEffect(() => {
    api.get<GoalsSet>(`/zone-c/patients/${id}/goals`).then((g) => setDrafts(g.goals.map(toDraft)), () => setNotice("error"));
    api.get<Settings>(`/zone-c/patients/${id}/settings`).then(setSettings, () => setNotice("error"));
  }, [api, id]);

  const edit = (goalId: string, patch: Partial<Draft>) => {
    setNotice(null);
    setDrafts((list) => list!.map((d) => (d.id === goalId ? { ...d, ...patch } : d)));
  };
  const setNutrient = (d: Draft, nutrient: GoalNutrient) =>
    edit(d.id, { nutrient, unit: nutrient === "kcal" ? "kcal" : d.unit === "kcal" || !d.unit ? "g" : d.unit });

  async function save() {
    const parsed = GoalsSet.safeParse({ goals: drafts!.map(toGoal) });
    if (!parsed.success) return setNotice("invalid");
    try {
      await api.put(`/zone-c/patients/${id}/goals`, parsed.data);
      setNotice("saved");
    } catch {
      setNotice("error");
    }
  }
  async function saveSettings(next: Settings) {
    try {
      setSettings(await api.put<Settings>(`/zone-c/patients/${id}/settings`, next));
      setNotice("saved");
    } catch {
      setNotice("error");
    }
  }

  return (
    <div className="card stack">
      <h2>Objectifs d&apos;hygiène de vie</h2>
      <p className="muted">Le patient voit vos objectifs tels que vous les écrivez. Rien n&apos;est ajouté par l&apos;application.</p>
      {drafts && (
        <>
          <div className="row">
            {TEMPLATES.map(({ label, ...t }) => (
              <button
                key={label}
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={drafts.length >= 20}
                onClick={() => { setNotice(null); setDrafts([...drafts, { ...t, id: crypto.randomUUID(), amount: "" }]); }}
              >
                + {label}
              </button>
            ))}
          </div>
          {drafts.length === 0 && <p className="muted">Aucun objectif.</p>}
          {drafts.map((d) => (
            <fieldset key={d.id} className="row" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="sr-only">{KIND_FR[d.kind]}</legend>
              <span className="chip">{KIND_FR[d.kind]}</span>
              <input className="input" style={{ flex: 2, minWidth: 180 }} aria-label="Consigne" maxLength={200} value={d.text} onChange={(e) => edit(d.id, { text: e.target.value })} />
              {isLimit(d) && (
                <>
                  <select className="input" style={{ width: 130 }} aria-label="Nutriment" value={d.nutrient} onChange={(e) => setNutrient(d, e.target.value as GoalNutrient)}>
                    {GoalNutrient.options.map((n) => <option key={n} value={n}>{NUTRIENT_FR[n]}</option>)}
                  </select>
                  <input className="input" style={{ width: 90 }} aria-label="Quantité par jour" inputMode="decimal" placeholder="?" value={d.amount} onChange={(e) => edit(d.id, { amount: e.target.value })} />
                  <select className="input" style={{ width: 90 }} aria-label="Unité" value={d.unit} disabled={d.nutrient === "kcal"} onChange={(e) => edit(d.id, { unit: e.target.value as "g" | "mg" })}>
                    {d.nutrient === "kcal" ? <option value="kcal">kcal</option> : ["g", "mg"].map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </>
              )}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNotice(null); setDrafts(drafts.filter((x) => x.id !== d.id)); }}>Retirer</button>
            </fieldset>
          ))}
          <button type="button" className="btn" onClick={save}>Enregistrer les objectifs</button>
        </>
      )}
      {settings && (
        <div className="row">
          <label className="field">
            <span className="label">Région (météo)</span>
            <select className="input" value={settings.governorate ?? ""} onChange={(e) => saveSettings({ ...settings, governorate: (e.target.value || null) as Governorate | null })}>
              <option value="">Non indiquée</option>
              {Governorate.options.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="label">Rythme des repas</span>
            <select className="input" value={settings.mealRhythm} onChange={(e) => saveSettings({ ...settings, mealRhythm: e.target.value as Settings["mealRhythm"] })}>
              <option value="usual">Habituel</option>
              <option value="ramadan">Ramadan (iftar, s&apos;hour)</option>
            </select>
            <span className="small muted">Change seulement le nom des repas. Ce n&apos;est pas un avis sur le jeûne.</span>
          </label>
          {(ageBand === "child" || ageBand === "teen") && (
            <label className="row">
              <input type="checkbox" checked={settings.showNumbersToMinor} onChange={(e) => saveSettings({ ...settings, showNumbersToMinor: e.target.checked })} />
              Montrer les calories et les quantités à ce jeune patient
            </label>
          )}
        </div>
      )}
      {notice === "saved" && <p role="status">Enregistré.</p>}
      {notice === "invalid" && <p role="alert" className="field-error">Chaque limite a besoin d&apos;une consigne, d&apos;une quantité et d&apos;une unité.</p>}
      {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
    </div>
  );
}
