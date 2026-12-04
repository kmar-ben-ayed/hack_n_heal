import { useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import { InsulinRule, type InsulinView } from "../contracts.js";

type Field = Exclude<keyof InsulinRule, "insulin">;
const FIELDS: { key: Field; label: string; unit: string }[] = [
  { key: "carbRatioG", label: "Ratio glucidique : 1 unité pour", unit: "g de glucides" },
  { key: "correctionFactorMgDl", label: "Facteur de correction : 1 unité pour", unit: "mg/dL au-dessus de la cible" },
  { key: "targetMgDl", label: "Glycémie cible", unit: "mg/dL" },
  { key: "maxUnits", label: "Maximum par injection", unit: "unités" },
  { key: "floorMgDl", label: "Seuil bas", unit: "mg/dL" },
];
const time = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Africa/Tunis", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * Task B3: the doctor writes the insulin rule. The patient sees it written out beside their last glucose and
 * meal and types the dose they decided; the app never computes one. Over the maximum or under the floor, the
 * patient sees "contactez votre médecin" and you get an alert.
 */
export function InsulinRuleEditor({ patient, api }: ClinicPageProps) {
  const { id } = patient.patient;
  const [view, setView] = useState<InsulinView | null>(null);
  const [draft, setDraft] = useState<Record<keyof InsulinRule, string>>({ insulin: "", carbRatioG: "", correctionFactorMgDl: "", targetMgDl: "", maxUnits: "", floorMgDl: "" });
  const [notice, setNotice] = useState<"saved" | "error" | "invalid" | null>(null);

  const load = (v: InsulinView) => {
    setView(v);
    if (v.rule) setDraft({ insulin: v.rule.insulin, ...Object.fromEntries(FIELDS.map((f) => [f.key, String(v.rule![f.key])])) } as Record<keyof InsulinRule, string>);
  };
  useEffect(() => {
    api.get<InsulinView>(`/zone-b/patients/${id}/insulin`).then(load, () => setNotice("error"));
  }, [api, id]);

  async function save() {
    const parsed = InsulinRule.safeParse({ insulin: draft.insulin, ...Object.fromEntries(FIELDS.map((f) => [f.key, Number(draft[f.key].replace(",", "."))])) });
    if (!parsed.success) return setNotice("invalid");
    try {
      load(await api.put<InsulinView>(`/zone-b/patients/${id}/insulin`, parsed.data));
      setNotice("saved");
    } catch {
      setNotice("error");
    }
  }

  return (
    <div className="card stack">
      <h2>Règle d&apos;insuline</h2>
      <p className="muted">
        Le patient voit votre règle écrite à côté de sa dernière glycémie et de son dernier repas, puis note la dose qu&apos;il a décidée.
        L&apos;application ne calcule jamais de dose. Au-dessus du maximum ou sous le seuil bas, il voit « contactez votre médecin » et vous
        recevez une alerte. Sans glycémie récente, une note vous est ajoutée.
      </p>
      <label className="stack">Insuline<input className="input" maxLength={80} value={draft.insulin} onChange={(e) => setDraft({ ...draft, insulin: e.target.value })} /></label>
      {FIELDS.map((f) => (
        <label key={f.key} className="row" style={{ alignItems: "center" }}>
          <span style={{ minWidth: 260 }}>{f.label}</span>
          <input className="input" inputMode="decimal" style={{ width: 90 }} value={draft[f.key]} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
          <span className="muted">{f.unit}</span>
        </label>
      ))}
      <div className="row">
        <button type="button" className="btn" onClick={save}>Enregistrer la règle</button>
        {view?.rule && <span className="muted small">Règle du {time(view.rule.setAt)}</span>}
      </div>
      {notice === "saved" && <p role="status">Règle enregistrée. Le patient la voit à sa prochaine ouverture.</p>}
      {notice === "invalid" && <p role="alert" className="field-error">Vérifiez les valeurs : chaque champ est obligatoire et le seuil bas va de 40 à 150 mg/dL.</p>}
      {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
      {view && view.doses.length > 0 && (
        <table>
          <thead>
            <tr><th scope="col">Noté le</th><th scope="col">Unités notées par le patient</th><th scope="col">Glycémie notée</th><th scope="col">Glucides comptés</th></tr>
          </thead>
          <tbody>
            {view.doses.map((d) => (
              <tr key={d.at}>
                <td>{time(d.at)}</td>
                <td><strong>{d.units}</strong>{view.rule && d.units > view.rule.maxUnits ? " (au-dessus du maximum)" : ""}</td>
                <td>{d.glucoseMgDl ?? "non notée"}</td>
                <td>{d.carbsG ?? "non notés"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
