import { useEffect, useState, type CSSProperties } from "react";
import type { ClinicPageProps } from "@hk/ui";
import { MealClock, partOfDay, toMinutes } from "./MealClock.js";
import { GoalsSet, Governorate, SLOTS, type Goal, type GoalNutrient, type GoalUnit, type MealSlot, type MealTime, type Settings } from "../contracts.js";

/**
 * One fixed row per nutrient: the row says what it limits, so a limit can never change nutrient by
 * mistake. Fibre, sugars and sodium are not offered (advice about them goes in the general remarks).
 */
const ROWS: { nutrient: GoalNutrient; label: string; kind: "max" | "min"; units: GoalUnit[] }[] = [
  { nutrient: "carbs", label: "Glucides", kind: "max", units: ["g"] },
  { nutrient: "protein", label: "Protéines", kind: "min", units: ["g"] },
  { nutrient: "fat", label: "Lipides", kind: "max", units: ["g"] },
  { nutrient: "salt", label: "Sel", kind: "max", units: ["g", "tsp"] },
  { nutrient: "water", label: "Eau", kind: "min", units: ["L", "glass"] },
  { nutrient: "kcal", label: "Calories", kind: "max", units: ["kcal"] },
];
const UNIT_FR: Record<GoalUnit, string> = { g: "g", mg: "mg", kcal: "kcal", tsp: "cuillère(s) à café", L: "litre(s)", glass: "verre(s)" };
const SLOT_FR: Record<MealSlot, string> = { breakfast: "Petit-déjeuner", lunch: "Déjeuner", dinner: "Dîner", snack: "Collation", iftar: "Iftar", suhoor: "S’hour" };
const KIND_FR = { max: "Maximum", min: "Minimum" } as const;
const GOVERNORATE_FR: Record<Governorate, string> = {
  ariana: "Ariana", beja: "Béja", "ben-arous": "Ben Arous", bizerte: "Bizerte", gabes: "Gabès", gafsa: "Gafsa", jendouba: "Jendouba", kairouan: "Kairouan",
  kasserine: "Kasserine", kebili: "Kébili", "le-kef": "Le Kef", mahdia: "Mahdia", manouba: "Manouba", medenine: "Médenine", monastir: "Monastir", nabeul: "Nabeul",
  sfax: "Sfax", "sidi-bouzid": "Sidi Bouzid", siliana: "Siliana", sousse: "Sousse", tataouine: "Tataouine", tozeur: "Tozeur", tunis: "Tunis", zaghouan: "Zaghouan",
};
/** Where a clock starts when the doctor first touches it. Only a starting point. */
const USUAL_TIME: Record<MealSlot, string> = { breakfast: "07:00", lunch: "13:00", snack: "16:00", dinner: "20:00", iftar: "19:00", suhoor: "04:00" };

/** What the doctor is typing in one row: the amount stays text until it is saved. */
interface Row {
  id: string;
  on: boolean;
  kind: "max" | "min";
  amount: string;
  unit: GoalUnit;
}
type Rows = Record<string, Row>;

const isLimit = (g: Goal) => g.kind === "max" || g.kind === "min";
const emptyRows = (): Rows =>
  Object.fromEntries(ROWS.map((r) => [r.nutrient, { id: crypto.randomUUID(), on: false, kind: r.kind, amount: "", unit: r.units[0]! }]));

/**
 * Reads a saved plan into the screen. Older plans may hold limits this screen no longer offers (kept
 * as they are, the doctor can remove them) and advice in words (moved into the general remarks).
 */
function load(set: GoalsSet) {
  const rows = emptyRows();
  const older: Goal[] = [];
  const words: string[] = [];
  for (const g of set.goals) {
    const row = ROWS.find((r) => r.nutrient === g.nutrient);
    if (isLimit(g) && row && !rows[row.nutrient]!.on && row.units.includes(g.unit!)) {
      rows[row.nutrient] = { id: g.id, on: true, kind: g.kind as "max" | "min", amount: String(g.amount).replace(".", ","), unit: g.unit! };
    } else if (isLimit(g)) older.push(g);
    else words.push(`- ${g.text}`);
  }
  const remarks = [set.remarks ?? "", ...words].filter(Boolean).join("\n");
  const times = Object.fromEntries((set.mealTimes ?? []).map((m) => [m.slot, m.time])) as Partial<Record<MealSlot, string>>;
  return { rows, older, remarks, times };
}

const circle = (on: boolean): CSSProperties => ({
  flex: "none", width: 28, height: 28, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center",
  border: `2px solid ${on ? "var(--c-primary)" : "var(--c-line-strong)"}`, background: on ? "var(--c-primary)" : "var(--c-surface)", color: "var(--c-on-primary)",
});

/** The doctor's plan for this patient (limits, general remarks, meal times) and the zone's settings. */
export function GoalsEditor({ patient, api }: ClinicPageProps) {
  const { id, ageBand } = patient.patient;
  const [rows, setRows] = useState<Rows | null>(null);
  const [older, setOlder] = useState<Goal[]>([]);
  const [remarks, setRemarks] = useState("");
  const [times, setTimes] = useState<Partial<Record<MealSlot, string>>>({});
  const [settings, setSettings] = useState<Settings | null>(null);
  const [notice, setNotice] = useState<"saved" | "invalid" | "error" | null>(null);
  // Snacks have no set time: the patient adds them as they come.
  const slots = SLOTS[settings?.mealRhythm ?? "usual"].filter((s) => s !== "snack");

  useEffect(() => {
    api.get<GoalsSet>(`/zone-c/patients/${id}/goals`).then((set) => {
      const l = load(set);
      setRows(l.rows);
      setOlder(l.older);
      setRemarks(l.remarks);
      setTimes(l.times);
    }, () => setNotice("error"));
    api.get<Settings>(`/zone-c/patients/${id}/settings`).then(setSettings, () => setNotice("error"));
  }, [api, id]);

  const edit = (nutrient: GoalNutrient, patch: Partial<Row>) => {
    setNotice(null);
    setRows((r) => ({ ...r!, [nutrient]: { ...r![nutrient]!, ...patch } }));
  };

  async function save() {
    const goals: Goal[] = [
      ...ROWS.flatMap(({ nutrient, label }) => {
        const r = rows![nutrient]!;
        if (!r.on) return [];
        // The words are the row itself: the patient sees the nutrient in their own language.
        return [{ id: r.id, kind: r.kind, text: `${label} : ${KIND_FR[r.kind].toLowerCase()} par jour`, nutrient, amount: Number(r.amount.replace(",", ".")), unit: r.unit }];
      }),
      ...older,
    ];
    const mealTimes: MealTime[] = slots.flatMap((slot) => (times[slot] ? [{ slot, time: times[slot]! }] : []));
    const parsed = GoalsSet.safeParse({ goals, ...(remarks.trim() ? { remarks: remarks.trim() } : {}), ...(mealTimes.length ? { mealTimes } : {}) });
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
    <div className="card kit">
      <div className="kit-head">
        <div>
          <h2 className="kit-title">Objectifs d&apos;hygiène de vie</h2>
          <p className="muted small">Montrés au patient tels quels, dans sa langue.</p>
        </div>
      </div>
      {rows && (
        <>
          <section className="kit-section stack-sm" aria-labelledby="c-limits">
            <h3 id="c-limits">Limites par jour</h3>
            <p className="small muted">Touchez un rond pour fixer une limite. Une ligne vide n&apos;est pas envoyée.</p>
            {ROWS.map(({ nutrient, label, units }) => {
              const r = rows[nutrient]!;
              return (
                <div key={nutrient} className="row" style={{ minHeight: 44 }}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={r.on}
                    onClick={() => edit(nutrient, { on: !r.on })}
                    style={{ display: "inline-flex", alignItems: "center", gap: 12, minWidth: 150, background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer", color: "var(--c-ink)" }}
                  >
                    <span style={circle(r.on)} aria-hidden="true">{r.on ? "✓" : ""}</span>
                    <span style={{ fontWeight: r.on ? 600 : 400 }}>{label}</span>
                  </button>
                  {r.on && (
                    <>
                      <select className="input" style={{ width: 130 }} aria-label={`${label} : maximum ou minimum`} value={r.kind} onChange={(e) => edit(nutrient, { kind: e.target.value as Row["kind"] })}>
                        <option value="max">Maximum</option>
                        <option value="min">Minimum</option>
                      </select>
                      <input className="input" style={{ width: 90 }} aria-label={`${label} : quantité par jour`} inputMode="decimal" placeholder="?" value={r.amount} onChange={(e) => edit(nutrient, { amount: e.target.value })} />
                      {units.length > 1 ? (
                        <select className="input" style={{ width: 190 }} aria-label={`${label} : unité`} value={r.unit} onChange={(e) => edit(nutrient, { unit: e.target.value as GoalUnit })}>
                          {units.map((u) => <option key={u} value={u}>{UNIT_FR[u]}</option>)}
                        </select>
                      ) : (
                        <span>{UNIT_FR[r.unit]}</span>
                      )}
                      <span className="small muted">par jour</span>
                    </>
                  )}
                </div>
              );
            })}
            {rows.salt!.on && rows.salt!.unit === "tsp" && <p className="small muted">Une cuillère à café rase de sel ≈ 5 g (OMS). Valeur à valider par l&apos;équipe médicale.</p>}
            {older.length > 0 && (
              <div className="stack-sm">
                <p className="small muted">Limites d&apos;un ancien plan, plus proposées ici :</p>
                {older.map((g) => (
                  <div key={g.id} className="row">
                    <span className="chip">{`${g.text} · ${String(g.amount).replace(".", ",")} ${UNIT_FR[g.unit!]}`}</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNotice(null); setOlder(older.filter((x) => x.id !== g.id)); }}>Retirer</button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="kit-section stack-sm" aria-labelledby="c-remarks">
            <h3 id="c-remarks">Remarques générales</h3>
            <textarea
              id="c-remarks-text"
              className="input"
              rows={5}
              maxLength={1000}
              aria-labelledby="c-remarks"
              placeholder="Vos consignes en mots : légumes à chaque repas, boissons sucrées, protéines…"
              style={{ padding: 12, minHeight: 120, background: "var(--c-primary-soft)" }}
              value={remarks}
              onChange={(e) => { setNotice(null); setRemarks(e.target.value); }}
            />
            <span className="small muted">{remarks.length}/1000 · Le patient lit ce texte tel quel.</span>
          </section>

          <section className="kit-section stack-sm" aria-labelledby="c-times">
            <h3 id="c-times">Horaires des repas</h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
              {slots.map((slot) => {
                const t = times[slot] || null;
                const set = (time: string) => { setNotice(null); setTimes({ ...times, [slot]: time }); };
                return (
                  <div key={slot} className={`clock-card ${t ? "on" : ""}`}>
                    <span style={{ fontWeight: 600 }}>{SLOT_FR[slot]}</span>
                    <MealClock label={SLOT_FR[slot]} value={t} fallback={USUAL_TIME[slot]} onChange={set} />
                    <input className="input" type="time" aria-label={`${SLOT_FR[slot]} : heure exacte`} style={{ width: 120, textAlign: "center", fontVariantNumeric: "tabular-nums" }} value={t ?? ""} onChange={(e) => set(e.target.value)} />
                    <span className="small muted" aria-hidden="true">{t ? partOfDay(toMinutes(t)) : "pas d'heure"}</span>
                    {t && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNotice(null); setTimes({ ...times, [slot]: "" }); }}>Effacer</button>
                    )}
                  </div>
                );
              })}
            </div>
            <span className="small muted">Facultatif. Faites tourner la grande aiguille (l&apos;heure suit), utilisez les flèches du clavier, ou tapez l&apos;heure exacte. Les repas suivent le rythme choisi plus bas.</span>
          </section>

          <div className="kit-foot">
            <span className="spacer" />
            <button type="button" className="btn" onClick={save}>Enregistrer les objectifs</button>
          </div>
        </>
      )}
      {settings && (
        <div className="row kit-section">
          <label className="field">
            <span className="label">Région (météo)</span>
            <select className="input" value={settings.governorate ?? ""} onChange={(e) => saveSettings({ ...settings, governorate: (e.target.value || null) as Governorate | null })}>
              <option value="">Non indiquée</option>
              {Governorate.options.map((g) => <option key={g} value={g}>{GOVERNORATE_FR[g]}</option>)}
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
          <ThresholdField
            label="Carte soleil (lupus) : à partir d'un indice UV de"
            value={settings.uvIndexMax}
            min={1}
            max={15}
            onSave={(uvIndexMax) => saveSettings({ ...settings, uvIndexMax })}
          />
          <ThresholdField
            label="Carte chaleur (diabète) : à partir de (°C)"
            value={settings.heatMaxC}
            min={25}
            max={50}
            onSave={(heatMaxC) => saveSettings({ ...settings, heatMaxC })}
          />
          <span className="small muted">
            Seuils de ce patient, fixés par vous. Vides : la carte n&apos;apparaît pas tant que l&apos;équipe médicale n&apos;a pas fixé de seuil.
            Pour la démo, choisissez une valeur et dites qu&apos;elle reste à valider.
          </span>
          {(ageBand === "child" || ageBand === "teen") && (
            <label className="row">
              <input type="checkbox" checked={settings.showNumbersToMinor} onChange={(e) => saveSettings({ ...settings, showNumbersToMinor: e.target.checked })} />
              Montrer les calories et les quantités à ce jeune patient
            </label>
          )}
        </div>
      )}
      {notice === "saved" && <p role="status">Enregistré.</p>}
      {notice === "invalid" && <p role="alert" className="field-error">Chaque limite cochée a besoin d&apos;une quantité (un nombre plus grand que 0).</p>}
      {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
    </div>
  );
}

/** A whole number the doctor types; empty means "not set". Saved when the field loses focus. */
function ThresholdField({ label, value, min, max, onSave }: { label: string; value: number | null; min: number; max: number; onSave: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => setText(value === null ? "" : String(value)), [value]);
  const n = text.trim() === "" ? null : Number(text);
  const valid = n === null || (Number.isInteger(n) && n >= min && n <= max);
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" inputMode="numeric" value={text} aria-invalid={!valid} onChange={(e) => setText(e.target.value)}
        onBlur={() => valid && n !== value && onSave(n)} placeholder="Non fixé" />
      {!valid && <span className="small field-error">Un nombre entier entre {min} et {max}.</span>}
    </label>
  );
}
