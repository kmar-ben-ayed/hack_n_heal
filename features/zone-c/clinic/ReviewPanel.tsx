import { useCallback, useEffect, useState } from "react";
import type { ClinicPageProps, ZoneApi } from "@hk/ui";
import type { EnergyInput, GlucosePoint, MealPhoto, MealSlot, ReviewAnswer, ReviewData, ReviewDay, ReviewResponse } from "../contracts.js";
import { dayOf, periodStart } from "../domain/day.js";
import { formatRange } from "../domain/totals.js";

const DAYS = [7, 14, 28];
const SLOT_FR: Record<MealSlot, string> = { breakfast: "Petit-déjeuner", lunch: "Déjeuner", dinner: "Dîner", suhoor: "S’hour", iftar: "Iftar", snack: "Collation" };
const ENERGY_FR: Record<EnergyInput["energy"], string> = { low: "peu", medium: "moyenne", high: "beaucoup" };
const SLEEP_FR: Record<EnergyInput["sleep"], string> = { poor: "mal", fair: "moyennement", well: "bien" };
const ANSWERS: { answer: Exclude<ReviewAnswer, "message">; label: string }[] = [
  { answer: "no-change", label: "Pas de changement" },
  { answer: "plan-updated", label: "Objectifs mis à jour" },
  { answer: "consult-requested", label: "Demander une consultation" },
];
const when = (iso: string) => new Date(iso).toLocaleString("fr-TN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const hour = (iso: string) => new Date(iso).toLocaleTimeString("fr-TN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Africa/Tunis" });

/** "· 90 min après le déjeuner (20–35 g)": the delay as the patient gave it, and the meal logged at that time. */
const afterMeal = (g: GlucosePoint) =>
  g.minutesAfterMeal === null ? "" : ` · ${g.minutesAfterMeal} min après ${g.meal ? `${SLOT_FR[g.meal.slot].toLowerCase()} (${g.meal.carbsComplete ? `${formatRange(g.meal.carbs)} g` : "incomplet"})` : "un repas non noté"}`;

const dayLabel = (day: string) => day.split("-").reverse().slice(0, 2).join("/");

/** The days a line's sources were noted on, latest first. */
const sourceDays = (sources: { at: string }[]) => [...new Set(sources.map((s) => dayOf(s.at)))].sort().reverse();

/** One row per day: what the patient noted, side by side. No comparison, no colour. */
/** A questionnaire item in a word or two ("fatigue", "douleur"); the full question stays in the tooltip. */
export function symptomLabel(text: string): string {
  const t = text.replace(/^sur \d+\s*,\s*/i, "").trim();
  const m =
    t.match(/niveau d(?:e |'|’)\s*([\p{L}-]+)/iu) ??
    t.match(/intensité d(?:e la |e l'|e l’|u |e )\s*([\p{L}-]+)/iu) ??
    t.match(/votre ([\p{L}-]+)/iu) ??
    t.match(/^(?:la |le |l'|l’)\s*([\p{L}-]+)\s*\?$/iu) ??
    t.match(/(intensité)/iu);
  if (m) return m[1]!.toLowerCase();
  return t.length > 24 ? `${t.slice(0, 22).trimEnd()}…` : t;
}

function DayTable({ days, focus }: { days: ReviewDay[]; focus: string | null }) {
  return (
    <div className="table-wrap" style={{ overflowX: "auto" }}>
      <table className="table">
        <thead><tr><th>Jour</th><th>Repas</th><th>Glycémie</th><th>Activité</th><th>Énergie</th><th>Symptômes</th><th>Coché</th></tr></thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.day} id={`c-day-${d.day}`} aria-current={focus === d.day ? "true" : undefined} style={focus === d.day ? { outline: "2px solid var(--c-primary)", outlineOffset: -2 } : undefined}>
              <td className="nowrap">{d.day.split("-").reverse().join("/")}</td>
              <td>{d.meals.map((m) => <div key={m.entryId} className="nowrap">{hour(m.at)} {SLOT_FR[m.slot]} ({m.carbsComplete ? `${formatRange(m.carbs)} g` : "incomplet"})</div>)}</td>
              <td>{d.glucose.map((g) => <div key={g.entryId}>{hour(g.at)} : {g.valueMgDl} mg/dL{afterMeal(g)}</div>)}</td>
              <td>{d.activityMinutes > 0 && `${d.activityMinutes} min`}</td>
              <td>{d.energy && `${ENERGY_FR[d.energy.energy]}, dormi ${SLEEP_FR[d.energy.sleep]}`}</td>
              <td>{d.symptoms.map((s, i) => <div key={i} title={s.text} className="nowrap">{symptomLabel(s.text)} {s.value}{s.max !== null && `/${s.max}`}</div>)}</td>
              <td>{[d.goalsAnswered > 0 && `objectifs ${d.goalsDone}/${d.goalsAnswered}`, d.remindersDone > 0 && `rappels ${d.remindersDone}`, d.hygieneDone > 0 && `hygiène ${d.hygieneDone}`].filter(Boolean).join(" · ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The period's meals and habits with the logging coverage, and the doctor's one-tap answer. Facts only. */
export function ReviewPanel({ patient, api }: ClinicPageProps) {
  const id = patient.patient.id;
  const [days, setDays] = useState(7);
  const [data, setData] = useState<ReviewData | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState<"sent" | "error" | null>(null);
  const [busy, setBusy] = useState(false);
  const [daysOpen, setDaysOpen] = useState(true);
  const [focus, setFocus] = useState<string | null>(null);

  /** A source date opens the day-by-day table on that day. */
  const goTo = (day: string) => {
    setDaysOpen(true);
    setFocus(day);
    requestAnimationFrame(() => document.getElementById(`c-day-${day}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };
  const tableDays = new Set(data?.days.map((d) => d.day));

  const load = useCallback(async () => {
    const to = new Date();
    // `days` whole Tunisian days, today included.
    const from = periodStart(to, days);
    try {
      setData(await api.get<ReviewData>(`/zone-c/patients/${id}/review?from=${from}&to=${to.toISOString()}`));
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
    <div className="card kit">
      <div className="kit-head">
        <div>
          <h2 className="kit-title">Repas et hygiène de vie</h2>
          <p className="muted small">Ce que le patient a noté : repas, activité, glycémies après repas. Des estimations, jamais un calcul de dose.</p>
        </div>
        <div className="segmented" role="group" aria-label="Période">
          {DAYS.map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d} jours</button>
          ))}
        </div>
      </div>
      {data && (
        <div className="kpis">
          <div className="kpi kpi-lead"><span className="kpi-n">{data.mealsLogged}</span><span className="kpi-l">repas notés</span></div>
          <div className="kpi"><span className="kpi-n">{data.days.length}</span><span className="kpi-l">jours avec une saisie</span></div>
          <div className="kpi"><span className="kpi-n">{data.lines.length}</span><span className="kpi-l">points relevés</span></div>
        </div>
      )}
      {data && data.mealsLogged === 0 && <div className="kit-empty">Aucun repas noté sur cette période : les apports sont inconnus.</div>}
      {data && data.days.length > 0 && (
        <details className="kit-details" open={daysOpen} onToggle={(e) => setDaysOpen(e.currentTarget.open)}>
          <summary>Jour par jour ({data.days.length})</summary>
          <p className="small muted">Saisies du patient, côte à côte. Glucides estimés par repas, glycémies après repas. Une case vide veut dire : rien de noté.</p>
          <DayTable days={data.days} focus={focus} />
        </details>
      )}
      {data && data.lines.length > 0 && (
        <ul className="kit-points">
          {data.lines.map((l) => (
            <li key={l.text}>
              {l.text}
              <div className="chips" style={{ marginTop: 4 }}>
                <span className="small muted">Sources ({l.sources.length}) :</span>
                {sourceDays(l.sources).map((day) =>
                  tableDays.has(day) ? (
                    <button key={day} type="button" className="chip" style={{ cursor: "pointer" }} title="Voir ce jour" onClick={() => goTo(day)}>{dayLabel(day)}</button>
                  ) : (
                    <span key={day} className="chip">{dayLabel(day)}</span>
                  ),
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && data.meals.length > 0 && (
        <details className="kit-details">
          <summary>Détail des repas ({data.meals.length})</summary>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Repas</th><th>Ce que le patient a noté</th><th>Glucides estimés</th></tr></thead>
              <tbody>
                {data.meals.map((m) => (
                  <tr key={m.entryId}>
                    <td>{when(m.at)}</td>
                    <td>{SLOT_FR[m.slot]}{m.sharedPlate && " (plat familial)"}</td>
                    <td>
                      {m.foods.join(", ")}
                      {m.aiAssisted && <span className="chip" style={{ marginInlineStart: 8 }} title="Le patient a d'abord fait nommer les aliments par l'IA à partir de la photo, puis a vérifié le texte.">aidé par l'IA</span>}
                      {m.photoId && <PhotoView api={api} patientId={id} photoId={m.photoId} />}
                    </td>
                    <td>{m.carbsComplete ? `${formatRange(m.carbs)} g` : "incomplet"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {data && data.glucose.length > 0 && (
        <p>Glycémies après repas (saisies par le patient) : {data.glucose.map((g) => `${when(g.at)} : ${g.valueMgDl} mg/dL${afterMeal(g)}`).join(" · ")}</p>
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

/** A meal photo, loaded only when the doctor asks for it. */
function PhotoView({ api, patientId, photoId }: { api: ZoneApi; patientId: string; photoId: string }) {
  const [photo, setPhoto] = useState<MealPhoto | null>(null);
  const [failed, setFailed] = useState(false);
  if (photo) return <img src={`data:${photo.mime};base64,${photo.dataBase64}`} alt="Photo du repas envoyée par le patient" style={{ display: "block", maxWidth: 320, maxHeight: 320, marginTop: 6, borderRadius: 6 }} />;
  return (
    <div>
      <button className="btn btn-secondary btn-sm" onClick={() => api.get<MealPhoto>(`/zone-c/patients/${patientId}/meal-photos/${photoId}`).then(setPhoto, () => setFailed(true))}>Voir la photo</button>
      {failed && <span className="small muted"> Photo indisponible.</span>}
    </div>
  );
}
