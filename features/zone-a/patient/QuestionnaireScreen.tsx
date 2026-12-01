import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import type { AnswerValue, NextQuestionResponse, Question, QuestionnaireDraft, TemplateId } from "../contracts.js";
import { pick, ta } from "../i18n/index.js";
import { TEMPLATE_VERSIONS } from "../versions.js";
import { AnswerInput, styles } from "./AnswerInput.js";
import { draftKey, draftStore } from "./draftStore.js";
import { answer, newDraft, resumable, toResponse, withPending } from "./flow.js";
import { HistoryView, showAnswer } from "./HistoryView.js";

type View_ = "question" | "review" | "sent" | "history";

/**
 * Runs one questionnaire: asks the server for the next question, keeps the unfinished session on
 * the phone (resumed for 24 h), then sends the completed answers to the doctor.
 */
export function makeQuestionnaireScreen(templateId: TemplateId) {
  return function QuestionnaireScreen({ ctx, api }: PatientScreenProps) {
    const { patient } = ctx;
    const locale = patient.locale;
    const theme = AGE_THEMES[patient.ageBand];
    const rtl = isRtl(locale);
    const key = draftKey(patient.id, templateId);
    const version = TEMPLATE_VERSIONS[templateId];

    const [draft, setDraft] = useState<QuestionnaireDraft | null>(null);
    const [resumed, setResumed] = useState(false);
    const [view, setView] = useState<View_>("question");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);

    const store = (d: QuestionnaireDraft) => (draftStore.save(key, d), setDraft(d));

    const fetchNext = useCallback(
      async (d: QuestionnaireDraft) => {
        setBusy(true);
        setError(false);
        try {
          const next = await api.post<NextQuestionResponse>(`/zone-a/questionnaires/${templateId}/next`, { sessionId: d.sessionId, items: d.items });
          if (next.done) {
            store(d);
            setView("review");
          } else store(withPending(d, next.question, new Date()));
        } catch {
          setError(true);
        } finally {
          setBusy(false);
        }
      },
      [api],
    );

    const start = useCallback(
      (fresh: boolean) => {
        const saved = fresh ? null : resumable(draftStore.load(key), patient.id, templateId, version, new Date());
        setResumed(!!saved && saved.items.length > 0);
        const d = saved ?? newDraft(patient.id, templateId, version, new Date(), () => globalThis.crypto.randomUUID());
        setView("question");
        if (d.pending) store(d);
        else void fetchNext(d);
      },
      [fetchNext, key],
    );

    useEffect(() => start(false), [start]);

    const onAnswer = (q: Question, value: AnswerValue) => {
      if (!draft) return;
      setResumed(false);
      void fetchNext(answer(draft, q, value, new Date()));
    };

    async function send() {
      if (!draft) return;
      setBusy(true);
      setError(false);
      try {
        await api.post(`/zone-a/questionnaires/${templateId}/responses`, toResponse(draft, new Date()));
        draftStore.clear(key);
        setView("sent");
      } catch {
        setError(true);
      } finally {
        setBusy(false);
      }
    }

    const font = { fontSize: 18 * theme.fontScale };
    const touch = { minHeight: theme.minTouch };
    const dir = rtl ? styles.rtl : undefined;
    const q = draft?.pending;

    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <View style={[styles.between, rtl && styles.rowReverse]}>
          <Text style={[font, { fontWeight: "700" }, dir]}>{ta(locale, `${templateId === "daily-checkin" ? "a.daily-checkin" : "a.symptom-form"}.title`)}</Text>
          <Pressable accessibilityRole="button" onPress={() => setView(view === "history" ? "question" : "history")}>
            <Text style={[font, { color: "#1f6feb" }]}>{view === "history" ? "←" : ta(locale, "a.history")}</Text>
          </Pressable>
        </View>

        {view === "history" && <HistoryView api={api} templateId={templateId} locale={locale} theme={theme} rtl={rtl} />}

        {view === "question" && (
          <>
            {resumed && (
              <View style={[styles.between, rtl && styles.rowReverse]}>
                <Text style={[styles.muted, dir, { flex: 1 }]}>{ta(locale, "a.resume")}</Text>
                <Pressable onPress={() => (draftStore.clear(key), start(true))}>
                  <Text style={{ color: "#1f6feb" }}>{ta(locale, "a.restart")}</Text>
                </Pressable>
              </View>
            )}
            {q && (
              <View key={q.id} style={{ gap: 12 }}>
                <Text style={[font, { fontSize: 22 * theme.fontScale }, dir]}>{pick(q.text, locale)}</Text>
                {(q.origin === "ai" || q.machineTranslated) && (
                  <Text style={[styles.muted, dir]}>
                    {[q.origin === "ai" && ta(locale, "a.ai-question"), q.machineTranslated && ta(locale, "a.machine-translated")].filter(Boolean).join(" · ")}
                  </Text>
                )}
                <AnswerInput spec={q.answer} locale={locale} theme={theme} rtl={rtl} onAnswer={(v) => onAnswer(q, v)} />
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => onAnswer(q, null)} style={[touch, { justifyContent: "center" }]}>
                  <Text style={[styles.muted, dir]}>{ta(locale, "a.skip")}</Text>
                </Pressable>
              </View>
            )}
            {busy && <Text style={[styles.muted, dir]}>{ta(locale, "a.loading")}</Text>}
          </>
        )}

        {view === "review" && draft && (
          <View style={{ gap: 10 }}>
            <Text style={[font, dir]}>{ta(locale, "a.review")}</Text>
            {draft.items.map((i) => (
              <View key={i.question.id}>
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

        {error && (
          <Pressable onPress={() => (view === "review" ? send() : draft && fetchNext(draft))}>
            <Text style={[{ color: "#b42318" }, dir]}>{ta(locale, "a.error")}</Text>
          </Pressable>
        )}
        <Text style={[styles.muted, dir, { marginTop: 24 }]}>{ta(locale, "a.emergency")}</Text>
      </ScrollView>
    );
  };
}

export const DailyCheckinScreen = makeQuestionnaireScreen("daily-checkin");
export const SymptomReportScreen = makeQuestionnaireScreen("symptom-report");
