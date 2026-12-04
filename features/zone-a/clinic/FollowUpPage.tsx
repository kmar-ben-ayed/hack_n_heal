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
    const [view, setView] = useState<View>("answers");
    const [adding, setAdding] = useState<null | "own" | "catalog">(null);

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

    const name = title ?? (isWeeklyTemplate(templateId) ? templateId : TITLES[templateId]);
    const active = questions.filter((q) => q.active).length;
    const views: { id: View; label: string; count?: number }[] = [
      { id: "answers", label: "Réponses", count: history?.length },
      { id: "numbers", label: "Chiffres (30 j)" },
      ...(metrics.length ? [{ id: "thresholds" as const, label: "Seuils d'alerte" }] : []),
      { id: "questions", label: "Vos questions", count: active },
    ];

    return (
      <div className="card">
        <div className="za-page-head">
          <h2>{name}</h2>
          {live && <span className="za-live">en direct</span>}
        </div>
        <div className="segmented za-views" role="tablist" aria-label={`${name} : affichage`}>
          {views.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
              {v.count !== undefined && <span className="count">{v.count}</span>}
            </button>
          ))}
        </div>
        {error && <p className="field-error">{error}</p>}

        {view === "answers" && (
          <div role="tabpanel" className="za-log">
            {!history && !error && <p className="muted">Chargement…</p>}
            {history?.length === 0 && <p className="za-empty">Pas encore de réponse à ce questionnaire.</p>}
            {history?.map((h, i) => (
              <AnswerEntry key={h.entryId} item={h} open={h.entryId === fresh || (!fresh && i === 0)} fresh={h.entryId === fresh} api={api} patientId={pid} />
            ))}
          </div>
        )}

        {view === "numbers" && (
          <div role="tabpanel">
            {summary?.length === 0 && <p className="za-empty">Rien à résumer sur cette période.</p>}
            <ul className="za-lines">{summary?.map((line, i) => <li key={i}>{line}</li>)}</ul>
          </div>
        )}

        {view === "thresholds" && (
          <div role="tabpanel">
            <ThresholdsEditor api={api} patientId={pid} metrics={metrics} inline />
          </div>
        )}

        {view === "questions" && (
          <div role="tabpanel" className="za-questions">
            {questions.length === 0 ? (
              <p className="za-empty">Aucune question ajoutée pour ce patient.</p>
            ) : (
              <ul className="za-qlist">
                {questions.map((q) => (
                  <li key={q.id} className={q.active ? undefined : "off"}>
                    <div>
                      <p className="za-q">{q.question.text.fr}</p>
                      <p className="za-tags">
                        <span className="chip">{ANSWER_TYPES[q.question.answer.type as EditableType] ?? q.question.answer.type}</span>
                        {q.once && <span className="chip">une seule fois</span>}
                        {q.catalogId && <span className="chip">effets indésirables</span>}
                        {!q.active && <span className="chip">désactivée</span>}
                      </p>
                    </div>
                    <button className="btn btn-ghost btn-sm" onClick={() => toggle(q)}>{q.active ? "Désactiver" : "Réactiver"}</button>
                  </li>
                ))}
              </ul>
            )}

            {adding === null && (
              <div className="row">
                <button className="btn btn-sm" onClick={() => setAdding("own")}>Ajouter une question</button>
                <button className="btn btn-secondary btn-sm" onClick={() => setAdding("catalog")}>Depuis la liste des effets indésirables</button>
              </div>
            )}

            {adding === "catalog" && (
              <div className="za-panel">
                <h4>Effets indésirables d'un traitement</h4>
                {!sideEffectsOn && <p className="muted">Le module « Questions sur les effets indésirables » est désactivé : ces questions ne seront pas posées.</p>}
                <select className="input" style={{ width: "auto" }} value={treatment} onChange={(e) => (setTreatment(e.target.value), setPicked([]))}>
                  <option value="">Choisir un traitement…</option>
                  {catalog.map((set) => <option key={set.id} value={set.id}>{set.treatment_fr}</option>)}
                </select>
                <div className="za-checks">
                  {catalog.find((set) => set.id === treatment)?.questions.map((q) => {
                    const has = questions.some((d) => d.catalogId === q.id && d.active);
                    return (
                      <label key={q.id}>
                        <input type="checkbox" disabled={has} checked={has || picked.includes(q.id)} onChange={() => setPicked((cur) => (cur.includes(q.id) ? cur.filter((x) => x !== q.id) : [...cur, q.id]))} />
                        <span>{q.text_fr}{has && <span className="muted"> · déjà ajoutée</span>}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="row">
                  <button className="btn btn-sm" disabled={!picked.length} onClick={() => void addFromCatalog().then(() => setAdding(null))}>Ajouter {picked.length || ""} question(s)</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setAdding(null)}>Annuler</button>
                </div>
              </div>
            )}

            {adding === "own" && (
              <form className="za-panel" onSubmit={(e) => void add(e).then(() => setAdding(null))}>
                <h4>Nouvelle question</h4>
                <div className="field">
                  <label className="label" htmlFor={`q-${templateId}`}>Question posée au patient</label>
                  <input className="input" id={`q-${templateId}`} value={text} onChange={(e) => setText(e.target.value)} required maxLength={300} placeholder="Ex. : Avez-vous pu faire votre prise de sang ?" />
                </div>
                <div className="row">
                  <div className="field">
                    <label className="label" htmlFor={`t-${templateId}`}>Type de réponse</label>
                    <select className="input" style={{ width: "auto" }} id={`t-${templateId}`} value={type} onChange={(e) => setType(e.target.value as EditableType)}>
                      {(Object.keys(ANSWER_TYPES) as EditableType[]).map((t) => <option key={t} value={t}>{ANSWER_TYPES[t]}</option>)}
                    </select>
                  </div>
                  <label style={{ alignSelf: "flex-end", minHeight: 44, display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)} /> Poser une seule fois
                  </label>
                </div>
                {(type === "single" || type === "multi") && (
                  <div className="field">
                    <label className="label" htmlFor={`o-${templateId}`}>Choix (un par ligne)</label>
                    <textarea className="input" id={`o-${templateId}`} value={options} onChange={(e) => setOptions(e.target.value)} rows={4} />
                  </div>
                )}
                <div className="row">
                  <button className="btn btn-sm" type="submit">Ajouter</button>
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAdding(null)}>Annuler</button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    );
  };
}

type View = "answers" | "numbers" | "thresholds" | "questions";
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", timeZone: "Africa/Tunis" });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

/**
 * One submission in the answers timeline: date, time and what it holds on one line; opens to the questions
 * and answers side by side. The latest (or the one that just arrived) is open.
 */
function AnswerEntry({ item, open, fresh, api, patientId }: { item: HistoryItem; open: boolean; fresh: boolean; api: import("@hk/ui").ZoneApi; patientId: string }) {
  const [shown, setShown] = useState(open);
  useEffect(() => setShown(open), [open]);
  const items = item.response.items;
  const answered = items.filter((i) => i.value !== null).length;
  const photos = items.filter((i) => i.question.answer.type === "photo" && typeof i.value === "string").length;
  const ai = items.filter((i) => i.question.origin === "ai").length;
  return (
    <section className={`za-entry${shown ? " open" : ""}`}>
      <button type="button" className="za-entry-head" aria-expanded={shown} onClick={() => setShown((v) => !v)}>
        <span className="za-date">
          <strong>{dayLabel(item.submittedAt)}</strong>
          <span>{timeLabel(item.submittedAt)}</span>
        </span>
        <span className="za-entry-meta">
          <strong>{answered} réponse{answered > 1 ? "s" : ""}</strong>
          <span className="muted">
            {[items.length - answered > 0 && `${items.length - answered} sans réponse`, photos > 0 && `${photos} photo${photos > 1 ? "s" : ""}`, ai > 0 && `${ai} question${ai > 1 ? "s" : ""} de l'IA`].filter(Boolean).join(" · ") || "Questionnaire complet"}
          </span>
        </span>
        {fresh && <span className="badge badge-primary">nouveau</span>}
        <svg className="za-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {shown && (
        <div className="za-entry-body">
          <SummaryView summary={item.summary} />
          <dl className="za-qa">
            {items.map((i) => (
              <div key={i.question.id} className="za-qa-row">
                <dt>
                  {i.question.text.fr}
                  {i.question.origin !== "static" && (
                    <span className="za-origin" title={i.question.origin === "ai" ? `${i.question.ai.reason} · source : ${i.question.ai.passageIds.join(", ")}` : undefined}>
                      {ORIGIN[i.question.origin]}
                    </span>
                  )}
                </dt>
                <dd>
                  {i.question.answer.type === "photo" && typeof i.value === "string" ? (
                    <PhotoView api={api} patientId={patientId} photoId={i.value} />
                  ) : i.value === null ? (
                    <span className="muted">sans réponse</span>
                  ) : (
                    showAnswer(i.question, i.value, "fr")
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {ai > 0 && <p className="muted small">Questions de l'IA : tirées de la documentation de la maladie, sans diagnostic. Survolez « Assistant IA » pour la raison.</p>}
        </div>
      )}
    </section>
  );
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
