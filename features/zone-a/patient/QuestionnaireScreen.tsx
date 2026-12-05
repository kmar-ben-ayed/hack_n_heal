import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "./Text.js";
import { Hero, patientUi } from "@hk/ui/native";
import { color, AGE_THEMES, isRtl, ZoneApiError, type PatientScreenProps } from "@hk/ui";
import { isWeeklyTemplate, type AnswerValue, type LocalizedText, type NextQuestionResponse, type Question, type QuestionnaireDraft, type StaticTemplateId, type TemplateId } from "../contracts.js";
import { pick, ta } from "../i18n/index.js";
import { TEMPLATE_VERSIONS } from "../versions.js";
import { AnswerInput, styles } from "./AnswerInput.js";
import { draftKey, draftStore } from "./draftStore.js";
import { answer, newDraft, resumable, toResponse, withPending } from "./flow.js";
import { HistoryView, showAnswer } from "./HistoryView.js";
import { enqueue, flushOutbox, type Pending } from "./outbox.js";
import { findCrisisPhrase } from "../safety/crisis.js";
import { prefetchCandidates } from "./prefetch.js";
import { phoneStore } from "./storage.js";
import { SafetyPanel } from "./SafetyPanel.js";
import { LabForm } from "./LabScreen.js";
import { LAB_MODULE } from "../ra.js";
import { subscribeLive } from "../liveShared.js";
import { useFormWidth } from "./formWidth.js";

type View_ = "loading" | "question" | "review" | "sent" | "queued" | "history";

/**
 * Runs one questionnaire: asks the server for the next question (prefetching likely ones), keeps the
 * unfinished session on the phone (resumed for 24 h, even after closing the app), sends the completed
 * answers, and queues them on the phone when there is no network. Updates live from the server.
 */
export function makeQuestionnaireScreen(templateId: StaticTemplateId, opts: { afterSent?: ComponentType<PatientScreenProps> } = {}) {
  return function QuestionnaireScreen(props: PatientScreenProps) {
    return <Questionnaire {...props} templateId={templateId} version={TEMPLATE_VERSIONS[templateId]} afterSent={opts.afterSent} />;
  };
}

const TITLE_KEY = { "daily-checkin": "a.daily-checkin.title", "symptom-report": "a.symptom-form.title", "ra-weekly": "a.ra-weekly.title", "ra-haq": "a.ra-haq.title", "ra-flare": "a.ra-flare.title" } as const;

interface QuestionnaireProps extends PatientScreenProps {
  templateId: TemplateId;
  /** Version of the questionnaire (code: TEMPLATE_VERSIONS; data: GET /questionnaires). */
  version: number;
  /** Title from the data file (weekly questionnaires); code templates use their i18n key. */
  title?: LocalizedText;
  afterSent?: ComponentType<PatientScreenProps>;
}

/** One questionnaire, written in code or built from the med student's data. */
export function Questionnaire({ templateId, version, title, afterSent, ...props }: QuestionnaireProps) {
  const { ctx, api } = props;
  const { patient } = ctx;
  const After = afterSent;
  const locale = patient.locale;
  const theme = AGE_THEMES[patient.ageBand];
  const rtl = isRtl(locale);
  const key = draftKey(patient.id, templateId);
  const nextPath = `/zone-a/questionnaires/${templateId}/next`;

  const [draft, setDraft] = useState<QuestionnaireDraft | null>(null);
  const [resumed, setResumed] = useState(false);
  const [view, setView] = useState<View_>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  /** Crisis wording seen (on the phone, or confirmed by the server): 190 stays on screen. */
  const [crisis, setCrisis] = useState(false);
  /** Level from the doctor's thresholds (2 or 3) after sending. */
  const [level, setLevel] = useState<0 | 2 | 3>(0);
  const mounted = useRef(true);
  useEffect(() => () => void (mounted.current = false), []);

  const store = (d: QuestionnaireDraft) => {
    void draftStore.save(key, d);
    setDraft(d);
  };

  /** Asks the server, in the background, for the next question after each likely answer to `q`. */
  const prefetch = useCallback(
    (d: QuestionnaireDraft, q: Question) => {
      const at = new Date().toISOString();
      for (const value of prefetchCandidates(q))
        api.post(nextPath, { sessionId: d.sessionId, items: [...d.items, { question: q, value, answeredAt: at }] }).catch(() => undefined);
    },
    [api, nextPath],
  );

  const fetchNext = useCallback(
    async (d: QuestionnaireDraft) => {
      setBusy(true);
      setError(false);
      try {
        const next = await api.post<NextQuestionResponse>(nextPath, { sessionId: d.sessionId, items: d.items });
        if (!mounted.current) return;
        if (next.done) {
          store(d);
          setView("review");
        } else {
          store(withPending(d, next.question, new Date()));
          setView("question");
          prefetch(d, next.question);
        }
      } catch {
        setError(true);
      } finally {
        setBusy(false);
      }
    },
    [api, nextPath, prefetch],
  );

  const start = useCallback(
    async (fresh: boolean) => {
      const saved = fresh ? null : resumable(await draftStore.load(key), patient.id, templateId, version, new Date());
      if (!mounted.current) return;
      setResumed(!!saved && saved.items.length > 0);
      if (saved?.items.some((i) => typeof i.value === "string" && findCrisisPhrase(i.value))) setCrisis(true);
      const d = saved ?? newDraft(patient.id, templateId, version, new Date(), () => globalThis.crypto.randomUUID());
      if (d.pending) {
        store(d);
        setView("question");
        prefetch(d, d.pending);
      } else void fetchNext(d);
    },
    [fetchNext, key, prefetch],
  );

  /** Sends answers that waited on the phone; refreshes the history if some went through. */
  const flush = useCallback(async () => {
    const post = (p: Pending) => api.post(`/zone-a/questionnaires/${p.templateId}/responses`, p.response);
    const { sent } = await flushOutbox(phoneStore, patient.id, post);
    if (sent && mounted.current) setHistoryVersion((v) => v + 1);
  }, [api, patient.id]);

  useEffect(() => {
    void start(false);
    void flush();
    // Live: refresh the history when a response lands (also from another device); retry the outbox
    // when the connection comes back (or on each poll tick where streaming is not available).
    return subscribeLive(api, "/zone-a/events", (e) => {
      if (e.type === "response") setHistoryVersion((v) => v + 1);
      if (e.type === "reconnected" || e.type === "poll") void flush();
    });
  }, [api, start, flush]);

  const uploadPhoto = (photo: { mime: string; dataBase64: string }) => api.post<{ id: string }>("/zone-a/photos", photo).then((r) => r.id);

  const onAnswer = (q: Question, value: AnswerValue) => {
    if (!draft) return;
    setResumed(false);
    // Checked on the phone at once, before anything is sent: no waiting for the server.
    if (typeof value === "string" && findCrisisPhrase(value)) setCrisis(true);
    void fetchNext(answer(draft, q, value, new Date()));
  };

  async function send() {
    if (!draft) return;
    setBusy(true);
    setError(false);
    const response = toResponse(draft, new Date());
    try {
      const sent = await api.post<{ safety?: { level: number } }>(`/zone-a/questionnaires/${templateId}/responses`, response);
      const got = sent.safety?.level ?? 0;
      if (got >= 2) setLevel(got >= 3 ? 3 : 2);
      void draftStore.clear(key);
      setView("sent");
    } catch (e) {
      if (e instanceof ZoneApiError && e.status === 0) {
        // No network: keep it on the phone and send it automatically later.
        await enqueue(phoneStore, patient.id, { templateId, response });
        void draftStore.clear(key);
        setView("queued");
      } else setError(true);
    } finally {
      setBusy(false);
    }
  }

  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const dir = rtl ? styles.rtl : undefined;
  const q = draft?.pending;

  return (
    <ScrollView contentContainerStyle={[styles.page, useFormWidth()]}>
      <Hero ui={patientUi(locale, patient.ageBand)} title={title ? pick(title, locale) : ta(locale, isWeeklyTemplate(templateId) ? "a.weekly.open" : TITLE_KEY[templateId])} art="pulse">
        <Pressable
          accessibilityRole="button"
          onPress={() => setView(view === "history" ? (draft?.pending ? "question" : "loading") : "history")}
          style={[touch, { alignSelf: rtl ? "flex-end" : "flex-start", justifyContent: "center", paddingHorizontal: 16, borderRadius: 999, backgroundColor: color.surface }]}
        >
          <Text style={[font, styles.link]}>{view === "history" ? `← ${ta(locale, "a.back-to-questions")}` : ta(locale, "a.history")}</Text>
        </Pressable>
      </Hero>

      {crisis && <SafetyPanel kind="crisis" locale={locale} theme={theme} rtl={rtl} />}
      {!crisis && level > 0 && <SafetyPanel kind={level as 2 | 3} locale={locale} theme={theme} rtl={rtl} />}

      {view === "history" && (
        <HistoryView api={api} patientId={patient.id} templateId={templateId} locale={locale} theme={theme} rtl={rtl} refreshKey={historyVersion} />
      )}

      {(view === "loading" || view === "question") && (
        <>
          {resumed && (
            <View style={[styles.between, rtl && styles.rowReverse]}>
              <Text style={[styles.muted, dir, { flex: 1 }]}>{ta(locale, "a.resume")}</Text>
              <Pressable onPress={() => void draftStore.clear(key).then(() => start(true))}>
                <Text style={styles.link}>{ta(locale, "a.restart")}</Text>
              </Pressable>
            </View>
          )}
          {view === "question" && q && (
            <View key={q.id} style={styles.card}>
              <Text style={[font, { fontSize: 21 * theme.fontScale, fontWeight: "600" }, dir]}>{pick(q.text, locale)}</Text>
              {(q.origin === "ai" || q.machineTranslated) && (
                <Text style={[styles.muted, dir]}>
                  {[q.origin === "ai" && ta(locale, "a.ai-question"), q.machineTranslated && ta(locale, "a.machine-translated")].filter(Boolean).join(" · ")}
                </Text>
              )}
              <AnswerInput spec={q.answer} locale={locale} theme={theme} rtl={rtl} onAnswer={(v) => onAnswer(q, v)} uploadPhoto={uploadPhoto} />
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => onAnswer(q, null)} style={[touch, { justifyContent: "center", alignItems: "center" }]}>
                <Text style={[font, styles.link]}>{ta(locale, "a.skip")}</Text>
              </Pressable>
            </View>
          )}
          {busy && <Text style={[styles.muted, dir]}>{ta(locale, "a.loading")}</Text>}
        </>
      )}

      {view === "review" && draft && (
        <View style={styles.card}>
          <Text style={[font, { fontWeight: "600" }, dir]}>{ta(locale, "a.review")}</Text>
          {draft.items.map((i) => (
            <View key={i.question.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: color.line }}>
              <Text style={[styles.muted, dir]}>{pick(i.question.text, locale)}</Text>
              <Text style={[font, dir]}>{showAnswer(i.question, i.value, locale)}</Text>
            </View>
          ))}
          <Pressable accessibilityRole="button" disabled={busy} onPress={send} style={[styles.primary, touch, busy && styles.disabled]}>
            <Text style={[font, styles.primaryText]}>{ta(locale, "a.send")}</Text>
          </Pressable>
        </View>
      )}

      {view === "sent" && <Text style={[font, dir]}>{ta(locale, "a.sent")}</Text>}
      {view === "queued" && <Text style={[font, dir]}>{ta(locale, "a.queued")}</Text>}
      {/* A next step after sending (the flare flow: the lab form for the CRP or VS). The safety panel above stays. */}
      {(view === "sent" || view === "queued") && After && (
        <View style={{ marginTop: 8 }}>
          <After {...props} />
        </View>
      )}

      {error && (
        <Pressable onPress={() => (view === "review" ? send() : draft && fetchNext(draft))}>
          <Text style={[{ color: color.danger }, dir]}>{ta(locale, "a.error")}</Text>
        </Pressable>
      )}
      <Text style={[styles.muted, dir, { marginTop: 24 }]}>{ta(locale, "a.emergency")}</Text>
    </ScrollView>
  );
}

export const DailyCheckinScreen = makeQuestionnaireScreen("daily-checkin");
export const SymptomReportScreen = makeQuestionnaireScreen("symptom-report");
export const RaWeeklyScreen = makeQuestionnaireScreen("ra-weekly");
export const RaHaqScreen = makeQuestionnaireScreen("ra-haq");
/** "Mes douleurs ont augmenté": the flare questions, then the lab form so the DAS28 gets a recent CRP or VS. */
export const RaFlareScreen = makeQuestionnaireScreen("ra-flare", { afterSent: FlareLabStep });

/** After a flare report: the lab form, when the doctor switched lab entry on for this patient. */
function FlareLabStep(props: PatientScreenProps) {
  if (!props.ctx.enabledModules.includes(LAB_MODULE as never)) return null;
  const rtl = isRtl(props.ctx.patient.locale);
  return (
    <View style={{ gap: 8 }}>
      <Text style={[styles.muted, rtl && styles.rtl]}>{ta(props.ctx.patient.locale, "a.ra-flare.labs")}</Text>
      <LabForm {...props} />
    </View>
  );
}
