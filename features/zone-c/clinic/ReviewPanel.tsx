import { useCallback, useEffect, useState } from "react";
import type { ClinicPageProps } from "@hk/ui";
import type { MealSlot, ReviewAnswer, ReviewData, ReviewResponse } from "../contracts.js";
import { formatRange } from "../domain/totals.js";

const DAYS = [7, 14, 28];
const SLOT_FR: Record<MealSlot, string> = { breakfast: "Petit-déjeuner", lunch: "Déjeuner", dinner: "Dîner", snack: "Collation" };
const ANSWERS: { answer: Exclude<ReviewAnswer, "message">; label: string }[] = [
  { answer: "no-change", label: "Pas de changement" },
  { answer: "plan-updated", label: "Objectifs mis à jour" },
  { answer: "consult-requested", label: "Demander une consultation" },
];
const when = (iso: string) => new Date(iso).toLocaleString("fr-TN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** The period's meals and habits with the logging coverage, and the doctor's one-tap answer. Facts only. */
export function ReviewPanel({ patient, api }: ClinicPageProps) {
  const id = patient.patient.id;
  const [days, setDays] = useState(7);
  const [data, setData] = useState<ReviewData | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState<"sent" | "error" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const to = new Date();
    // `days` calendar days, today included.
    const from = new Date(to.getTime() - (days - 1) * 86_400_000);
    try {
      setData(await api.get<ReviewData>(`/zone-c/patients/${id}/review?from=${from.toISOString()}&to=${to.toISOString()}`));
    } catch {
      setNotice("error");
    }
  }, [api, id, days]);
  useEffect(() => void load(), [load]);

  async function answer(a: ReviewAnswer) {
    if (!data) return;
    setBusy(true);
    setNotice(null);
    const body: ReviewResponse = { from: data.from, to: data.to, answer: a, ...(message.trim() ? { message: message.trim() } : {}) };
    try {
      await api.post(`/zone-c/patients/${id}/review-response`, body);
      setMessage("");
      await load();
      setNotice("sent");
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack">
      <h2>Repas et hygiène de vie</h2>
      <div className="row">
        {DAYS.map((d) => (
          <button key={d} type="button" className={`btn btn-sm ${days === d ? "" : "btn-secondary"}`} aria-pressed={days === d} onClick={() => setDays(d)}>{d} jours</button>
        ))}
      </div>
      {data && data.mealsLogged === 0 && <p>Aucun repas noté sur cette période : les apports sont inconnus.</p>}
      {data && data.lines.length > 0 && (
        <ul>
          {data.lines.map((l) => (
            <li key={l.text}>
              {l.text}
              <details>
                <summary className="small muted">Sources ({l.sources.length})</summary>
                <span className="small muted">{l.sources.map((s) => when(s.at)).join(" · ")}</span>
              </details>
            </li>
          ))}
        </ul>
      )}
      {data && data.meals.length > 0 && (
        <details>
          <summary>Détail des repas ({data.meals.length})</summary>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Repas</th><th>Aliments notés</th><th>Glucides estimés</th></tr></thead>
              <tbody>
                {data.meals.map((m) => (
                  <tr key={m.entryId}>
                    <td>{when(m.at)}</td>
                    <td>{SLOT_FR[m.slot]}{m.sharedPlate && " (plat familial)"}</td>
                    <td>{m.foods.join(", ")}</td>
                    <td>{m.carbsComplete ? `${formatRange(m.carbs)} g` : "incomplet"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {data && data.glucose.length > 0 && (
        <p>Glycémies après repas (saisies par le patient) : {data.glucose.map((g) => `${when(g.at)} : ${g.valueMgDl} mg/dL`).join(" · ")}</p>
      )}
      <p className="muted small">Estimations à partir des portions déclarées. Elles ne servent jamais à calculer une dose.</p>

      <h3>Votre réponse</h3>
      <label className="field">
        <span className="label">Message au patient (facultatif)</span>
        <textarea className="input" rows={2} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
      </label>
      <div className="row">
        {ANSWERS.map(({ answer: a, label }) => (
          <button key={a} type="button" className="btn btn-secondary" disabled={busy || !data} onClick={() => answer(a)}>{label}</button>
        ))}
        <button type="button" className="btn" disabled={busy || !data || !message.trim()} onClick={() => answer("message")}>Envoyer le message</button>
      </div>
      {data?.lastReview && <p className="muted small">Dernière réponse : {ANSWERS.find((a) => a.answer === data.lastReview!.answer)?.label ?? "Message"} ({when(data.lastReview.at)})</p>}
      {notice === "sent" && <p role="status">Réponse envoyée.</p>}
      {notice === "error" && <p role="alert" className="field-error">Connexion impossible. Réessayez.</p>}
    </div>
  );
}
