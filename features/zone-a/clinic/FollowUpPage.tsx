import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { ClinicPageProps } from "@hk/ui";
import { AnswerSpec, Topic, isWeeklyTemplate, type StaticTemplateId, type DoctorQuestion, type DoctorQuestionInput, type DoctorSummary, type SideEffectSet, type TemplateId } from "../contracts.js";
import { showAnswer } from "../patient/format.js";
import { SummaryView } from "./SummaryView.js";
import { ThresholdsEditor } from "./ThresholdsEditor.js";
import { staticMetric, type MetricInfo, type ThresholdMetric } from "../thresholds.js";
import { subscribeLive } from "../liveShared.js";
import type { PhotoData } from "../photos.js";

const SCALE_METRICS: Record<StaticTemplateId, ThresholdMetric[]> = {
  "daily-checkin": ["a.daily-checkin.fatigue", "a.daily-checkin.douleur"],
  "symptom-report": ["a.symptom-report.intensite"],
  "ra-weekly": ["a.ra-weekly.ra-douleur", "a.ra-weekly.ra-globale", "a.ra-weekly.ra-fatigue"],
  "ra-haq": [],
  "ra-flare": [],
};

interface HistoryItem {
  entryId: string;
  submittedAt: string;
  response: { templateId: TemplateId; items: { question: import("../contracts.js").Question; value: import("../contracts.js").AnswerValue }[] };
  /** The summary of this submission; null while it is being written. */
  summary?: DoctorSummary | null;
}

const TITLES: Record<StaticTemplateId, string> = {
  "daily-checkin": "Suivi quotidien",
  "symptom-report": "Symptômes signalés",
  "ra-weekly": "Questionnaire hebdomadaire PR",
  "ra-haq": "Questionnaire trimestriel de fonction (HAQ simplifié)",
  "ra-flare": "Douleurs augmentées (signalements PR)",
};
const ORIGIN: Record<string, string> = { static: "Questionnaire", doctor: "Votre question", ai: "Assistant IA" };
const ANSWER_TYPES = {
  "yes-no": "Oui / non",
  scale: "Échelle 0 à 10",
  duration: "Durée",
  text: "Texte libre",
  single: "Un choix",
  multi: "Plusieurs choix",
} as const;
type EditableType = keyof typeof ANSWER_TYPES;

/** Builds the answer spec from the doctor's form. Options: one per line. */
function specOf(type: EditableType, options: string): AnswerSpec {
  if (type === "single" || type === "multi") {
    const labels = options.split("\n").map((s) => s.trim()).filter(Boolean);
    return AnswerSpec.parse({
      type,
      options: labels.map((label, i) => ({ id: `option-${i + 1}`, label: { fr: label } })),
    });
  }
  return AnswerSpec.parse(type === "scale" ? { type, min: 0, max: 10 } : { type });
}

/**
 * Doctor's view of one questionnaire for one patient: every submission with each question as it was
 * asked (and why, for AI questions), and the doctor's own questions for this patient.
 */
export function makeFollowUpPage(templateId: TemplateId, title?: string, weeklyMetrics: MetricInfo[] = []) {
  const metrics = isWeeklyTemplate(templateId) ? weeklyMetrics : SCALE_METRICS[templateId].map(staticMetric);
  return function FollowUpPage({ patient, api }: ClinicPageProps) {
    const pid = patient.patient.id;
    const [history, setHistory] = useState<HistoryItem[] | null>(null);
    const [questions, setQuestions] = useState<DoctorQuestion[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [text, setText] = useState("");
    const [type, setType] = useState<EditableType>("yes-no");
    const [options, setOptions] = useState("");
    const [once, setOnce] = useState(false);
    const [summary, setSummary] = useState<string[] | null>(null);

    const [catalog, setCatalog] = useState<SideEffectSet[]>([]);
    const [treatment, setTreatment] = useState("");
    const [picked, setPicked] = useState<string[]>([]);
    const sideEffectsOn = patient.enabledModules.includes("a.side-effect-questions");
    const [live, setLive] = useState(false);
    const [fresh, setFresh] = useState<string | null>(null);

    const loadAnswers = useCallback(() => {
      api.get<HistoryItem[]>(`/zone-a/patients/${pid}/responses`).then((all) => setHistory(all.filter((h) => h.response.templateId === templateId)), () => setError("Impossible de charger l'historique."));
      api.get<{ linesFr: string[] }>(`/zone-a/patients/${pid}/summary?template=${templateId}`).then((s) => setSummary(s.linesFr), () => undefined);
    }, [api, pid]);
    const loadQuestions = useCallback(() => {
      api.get<DoctorQuestion[]>(`/zone-a/patients/${pid}/questions`).then((all) => setQuestions(all.filter((q) => q.target === templateId)), () => undefined);
    }, [api, pid]);

    useEffect(() => {
      api.get<SideEffectSet[]>("/zone-a/side-effect-catalog").then(setCatalog, () => undefined);
    }, [api]);

    async function addFromCatalog() {
      setError(null);
      try {
        await api.post(`/zone-a/patients/${pid}/questions/from-catalog`, { catalogIds: picked, target: templateId, once: false });
        setPicked([]);
        loadQuestions();
      } catch {
        setError("Ajout refusé.");
      }
    }

    useEffect(() => {
      loadAnswers();
      loadQuestions();
      // Live: new answers and question changes show up without reloading the page.
      return subscribeLive(api, `/zone-a/patients/${pid}/events`, (e) => {
        const forThisPage = (e.data as { templateId?: string } | undefined)?.templateId === templateId;
        if (e.type === "response" && forThisPage) {
          loadAnswers();
          setFresh((e.data as { entryId: string }).entryId);
        }
        if (e.type === "questions" && forThisPage) loadQuestions();
        if (e.type === "summary" && forThisPage) loadAnswers();
        if (e.type === "reconnected" || e.type === "poll") (loadAnswers(), loadQuestions());
        setLive(e.type !== "poll");
      });
    }, [api, pid, loadAnswers, loadQuestions]);

    async function add(e: FormEvent) {
      e.preventDefault();
      setError(null);
      try {
        const input: DoctorQuestionInput = { target: templateId, once, active: true, question: { topic: Topic.enum.autres, text: { fr: text.trim() }, machineTranslated: false, answer: specOf(type, options) } };
        const created = await api.post<DoctorQuestion>(`/zone-a/patients/${pid}/questions`, input);
        setQuestions((qs) => [...qs, created]);
        setText("");
        setOptions("");
      } catch {
        setError("Question refusée : vérifiez le texte et les choix (au moins deux).");
      }
    }

    async function toggle(q: DoctorQuestion) {
      const updated = await api.put<DoctorQuestion>(`/zone-a/patients/${pid}/questions/${q.id}`, { target: q.target, once: q.once, question: q.question, active: !q.active });
      setQuestions((qs) => qs.map((x) => (x.id === q.id ? updated : x)));
    }

    return (
      <div className="card">
        <h2>
          {title ?? (isWeeklyTemplate(templateId) ? templateId : TITLES[templateId])} {live && <span className="muted" title="Mise à jour automatique">· en direct</span>}
        </h2>

        <h3>Chiffres des 30 derniers jours</h3>
        {summary?.length === 0 && <p className="muted">Rien à résumer sur cette période.</p>}
        <ul>{summary?.map((line, i) => <li key={i}>{line}</li>)}</ul>

        {metrics.length > 0 && <ThresholdsEditor api={api} patientId={pid} metrics={metrics} />}

        <h3>Vos questions pour ce patient</h3>
        {questions.length === 0 && <p className="muted">Aucune question ajoutée.</p>}
        <ul>
          {questions.map((q) => (
            <li key={q.id}>
              {q.question.text.fr} <span className="muted">({ANSWER_TYPES[q.question.answer.type as EditableType] ?? q.question.answer.type}{q.once ? ", une seule fois" : ""}{q.active ? "" : ", désactivée"}{q.catalogId ? ", liste des effets indésirables" : ""})</span>{" "}
              <button className="btn btn-secondary btn-sm" onClick={() => toggle(q)}>{q.active ? "Désactiver" : "Réactiver"}</button>
            </li>
          ))}
        </ul>
        <h3>Ajouter depuis la liste des effets indésirables</h3>
        {!sideEffectsOn && (
          <p className="muted">Module « Questions sur les effets indésirables » désactivé pour ce patient : ces questions ne seront pas posées tant qu'il est désactivé.</p>
        )}
        <select className="input" style={{ width: "auto" }} value={treatment} onChange={(e) => (setTreatment(e.target.value), setPicked([]))}>
          <option value="">Choisir un traitement…</option>
          {catalog.map((set) => <option key={set.id} value={set.id}>{set.treatment_fr}</option>)}
        </select>
        {catalog.find((set) => set.id === treatment)?.questions.map((q) => {
          const has = questions.some((d) => d.catalogId === q.id && d.active);
          return (
            <label key={q.id} style={{ display: "block" }}>
              <input type="checkbox" disabled={has} checked={has || picked.includes(q.id)} onChange={() => setPicked((cur) => (cur.includes(q.id) ? cur.filter((x) => x !== q.id) : [...cur, q.id]))} /> {q.text_fr}
              {has && <span className="muted"> · déjà ajoutée</span>}
            </label>
          );
        })}
        {treatment && <p><button className="btn btn-sm" disabled={!picked.length} onClick={addFromCatalog}>Ajouter {picked.length || ""} question(s)</button></p>}

        <form onSubmit={add}>
          <label htmlFor={`q-${templateId}`}>Nouvelle question</label>
          <input className="input" id={`q-${templateId}`} value={text} onChange={(e) => setText(e.target.value)} required maxLength={300} placeholder="Ex. : Avez-vous pu faire votre prise de sang ?" />
          <label htmlFor={`t-${templateId}`}>Type de réponse</label>
          <select className="input" style={{ width: "auto" }} id={`t-${templateId}`} value={type} onChange={(e) => setType(e.target.value as EditableType)}>
            {(Object.keys(ANSWER_TYPES) as EditableType[]).map((t) => <option key={t} value={t}>{ANSWER_TYPES[t]}</option>)}
          </select>
          {(type === "single" || type === "multi") && (
            <>
              <label htmlFor={`o-${templateId}`}>Choix (un par ligne)</label>
              <textarea className="input" id={`o-${templateId}`} value={options} onChange={(e) => setOptions(e.target.value)} rows={4} />
            </>
          )}
          <label><input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)} /> Poser une seule fois</label>
          <p><button className="btn btn-sm" type="submit">Ajouter</button></p>
        </form>

        <h3>Réponses du patient</h3>
        {error && <p className="field-error">{error}</p>}
        {!history && !error && <p className="muted">Chargement…</p>}
        {history?.length === 0 && <p className="muted">Pas encore de réponse.</p>}
        {history?.map((h) => (
          <details key={h.entryId} open={h.entryId === fresh}>
            <summary>
              {new Date(h.submittedAt).toLocaleString("fr-TN")} {h.entryId === fresh && <strong>· nouveau</strong>}
            </summary>
            <SummaryView summary={h.summary} />
            <table className="table">
              <tbody>
                {h.response.items.map((i) => (
                  <tr key={i.question.id}>
                    <td>{i.question.text.fr}</td>
                    <td>
                      {i.question.answer.type === "photo" && typeof i.value === "string" ? (
                        <PhotoView api={api} patientId={pid} photoId={i.value} />
                      ) : (
                        <strong>{showAnswer(i.question, i.value, "fr")}</strong>
                      )}
                    </td>
                    <td className="muted">
                      {ORIGIN[i.question.origin]}
                      {i.question.origin === "ai" && ` · source : ${i.question.ai.passageIds.join(", ")} · ${i.question.ai.reason}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
        <p className="muted">Les questions de l'assistant IA sont générées à partir de la documentation de la maladie ; elles ne contiennent ni diagnostic ni interprétation.</p>
      </div>
    );
  };
}

export const DailyCheckinFollowUp = makeFollowUpPage("daily-checkin");
export const SymptomReportFollowUp = makeFollowUpPage("symptom-report");
const RaWeeklyPage = makeFollowUpPage("ra-weekly");
/** The weekly RA questionnaire page, for patients with rheumatoid arthritis only. */
export function RaWeeklyFollowUp(props: import("@hk/ui").ClinicPageProps) {
  return props.patient.patient.profiles.includes("rheumatoid-arthritis") ? <RaWeeklyPage {...props} /> : null;
}
const RaHaqPage = makeFollowUpPage("ra-haq");
/** The quarterly function questionnaire (simplified HAQ), RA patients only. */
export function RaHaqFollowUp(props: import("@hk/ui").ClinicPageProps) {
  return props.patient.patient.profiles.includes("rheumatoid-arthritis") ? <RaHaqPage {...props} /> : null;
}
const RaFlarePage = makeFollowUpPage("ra-flare");
/** "Mes douleurs ont augmenté" reports (on-demand flare questionnaire), RA patients only. */
export function RaFlareFollowUp(props: import("@hk/ui").ClinicPageProps) {
  return props.patient.patient.profiles.includes("rheumatoid-arthritis") ? <RaFlarePage {...props} /> : null;
}

/**
 * A photo the patient sent with an answer. Loaded only when the doctor asks for it (each view is written to
 * the access log the patient can read). Not read or evaluated by the app or the AI.
 */
function PhotoView({ api, patientId, photoId }: { api: import("@hk/ui").ZoneApi; patientId: string; photoId: string }) {
  const [photo, setPhoto] = useState<PhotoData | null>(null);
  const [error, setError] = useState(false);
  if (photo) return <img src={`data:${photo.mime};base64,${photo.dataBase64}`} alt="Photo envoyée par le patient" style={{ maxWidth: 360, maxHeight: 360, borderRadius: 6, display: "block" }} />;
  return (
    <span>
      <strong>Photo jointe</strong>{" "}
      <button className="btn btn-secondary btn-sm" onClick={() => api.get<PhotoData>(`/zone-a/patients/${patientId}/photos/${photoId}`).then(setPhoto, () => setError(true))}>Voir la photo</button>
      {error && <span className="field-error"> Photo indisponible.</span>}
    </span>
  );
}

interface WeeklyOffered {
  id: TemplateId;
  title_fr: string;
  metrics: MetricInfo[];
}

/**
 * The weekly questionnaires built from the med student's data that this patient is offered (lupus, Behçet,
 * Sjögren, sarcoidosis, spondyloarthritis...): one page each, from the server's list. Nothing when none.
 */
export function WeeklyFollowUp(props: ClinicPageProps) {
  const [list, setList] = useState<WeeklyOffered[]>([]);
  const pid = props.patient.patient.id;
  useEffect(() => {
    props.api.get<WeeklyOffered[]>(`/zone-a/patients/${pid}/weekly`).then(setList, () => undefined);
  }, [props.api, pid]);
  const pages = useMemo(() => list.map((w) => ({ id: w.id, Page: makeFollowUpPage(w.id, w.title_fr, w.metrics) })), [list]);
  return <>{pages.map(({ id, Page }) => <Page key={id} {...props} />)}</>;
}
