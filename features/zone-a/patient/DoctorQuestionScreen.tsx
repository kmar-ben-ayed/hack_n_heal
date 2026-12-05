import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, TextInput, View } from "react-native";
import { Text } from "./Text.js";
import { Hero, patientUi } from "@hk/ui/native";
import { color, AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import type { PatientQuestion } from "../contracts.js";
import { ta } from "../i18n/index.js";
import { findCrisisPhrase } from "../safety/crisis.js";
import { styles } from "./AnswerInput.js";
import { subscribeLive } from "../liveShared.js";
import { useFormWidth } from "./formWidth.js";

/**
 * "Question pour mon médecin": the patient writes a question; the doctor answers in writing or at the
 * appointment. Updates live. Crisis wording shows 190 at once (and alerts the doctor on sending).
 */
export function DoctorQuestionScreen({ ctx, api }: PatientScreenProps) {
  const { locale, ageBand } = ctx.patient;
  const theme = AGE_THEMES[ageBand];
  const rtl = isRtl(locale);
  const [text, setText] = useState("");
  const [items, setItems] = useState<PatientQuestion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"sent" | "error" | null>(null);
  const [crisis, setCrisis] = useState(false);

  const load = useCallback(() => {
    api.get<PatientQuestion[]>("/zone-a/questions").then(setItems, () => undefined);
  }, [api]);

  useEffect(() => {
    load();
    return subscribeLive(api, "/zone-a/events", (e) => {
      if (e.type === "patient-question" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, load]);

  async function send() {
    const q = text.trim();
    if (!q) return;
    if (findCrisisPhrase(q)) setCrisis(true);
    setBusy(true);
    setNotice(null);
    try {
      const r = await api.post<{ safety?: { level: number } }>("/zone-a/questions", { text: q });
      if ((r.safety?.level ?? 0) >= 3) setCrisis(true);
      setText("");
      setNotice("sent");
      load();
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const dir = rtl ? styles.rtl : undefined;
  const when = (iso: string) => new Date(iso).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN");

  return (
    <ScrollView contentContainerStyle={[styles.page, useFormWidth()]}>
      <Hero ui={patientUi(locale, ageBand)} title={ta(locale, "a.doctor-question.title")} art="sprig" />

      {crisis && (
        <View accessibilityRole="alert" style={{ backgroundColor: color.dangerSoft, borderColor: color.danger, borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 }}>
          <Text style={[font, { fontWeight: "700", color: color.danger }, dir]}>{ta(locale, "a.crisis.title")}</Text>
          <Text style={[font, { color: color.danger }, dir]}>{ta(locale, "a.crisis.body")}</Text>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL("tel:190")} style={[styles.primary, touch, { backgroundColor: color.danger, marginTop: 4 }]}>
            <Text style={[font, styles.primaryText]}>{ta(locale, "a.crisis.call")}</Text>
          </Pressable>
        </View>
      )}

      <TextInput
        multiline
        maxLength={1000}
        value={text}
        onChangeText={(t) => {
          setText(t);
          if (findCrisisPhrase(t)) setCrisis(true);
        }}
        placeholder={ta(locale, "a.doctor-question.placeholder")}
        style={[styles.input, styles.multiline, font, dir]}
      />
      <Pressable accessibilityRole="button" disabled={busy || !text.trim()} onPress={send} style={[styles.primary, touch, (busy || !text.trim()) && styles.disabled]}>
        <Text style={[font, styles.primaryText]}>{ta(locale, "a.doctor-question.send")}</Text>
      </Pressable>
      {notice === "sent" && <Text style={[font, dir]}>{ta(locale, "a.doctor-question.sent")}</Text>}
      {notice === "error" && <Text style={[{ color: color.danger }, dir]}>{ta(locale, "a.error")}</Text>}
      <Text style={[styles.muted, dir]}>{ta(locale, "a.doctor-question.not-urgent")}</Text>

      <Text style={[font, { fontWeight: "700", marginTop: 12 }, dir]}>{ta(locale, "a.doctor-question.mine")}</Text>
      {items?.length === 0 && <Text style={[styles.muted, dir]}>{ta(locale, "a.empty-history")}</Text>}
      {items?.map((q) => (
        <View key={q.entryId} style={{ padding: 12, borderRadius: 16, backgroundColor: color.surfaceSunken, gap: 4 }}>
          <Text style={[styles.muted, dir]}>{when(q.askedAt)}</Text>
          <Text style={[font, dir]}>{q.text}</Text>
          {!q.answeredAt && <Text style={[styles.muted, dir]}>{ta(locale, "a.doctor-question.waiting")}</Text>}
          {q.answeredAt && !q.reply && <Text style={[styles.muted, dir]}>{ta(locale, "a.doctor-question.handled")}</Text>}
          {q.reply && (
            <View style={{ marginTop: 4 }}>
              <Text style={[styles.muted, dir]}>{ta(locale, "a.doctor-question.reply")}</Text>
              <Text style={[font, dir]}>{q.reply}</Text>
            </View>
          )}
        </View>
      ))}
    </ScrollView>
  );
}
