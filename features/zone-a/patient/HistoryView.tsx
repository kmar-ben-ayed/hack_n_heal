import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { Locale } from "@hk/contracts";
import type { AgeTheme, ZoneApi } from "@hk/ui";
import type { AnswerValue, Question, QuestionnaireResponse, TemplateId } from "../contracts.js";
import { pick, ta } from "../i18n/index.js";
import { styles } from "./AnswerInput.js";
import { formatMinutes } from "./flow.js";

interface HistoryItem {
  entryId: string;
  submittedAt: string;
  response: QuestionnaireResponse;
}

/** An answer as the patient reads it: option labels, body areas and durations in their language. */
export function showAnswer(q: Question, v: AnswerValue, locale: Locale): string {
  if (v === null) return ta(locale, "a.no-answer");
  const a = q.answer;
  if (typeof v === "boolean") return ta(locale, v ? "a.yes" : "a.no");
  if ((a.type === "single" || a.type === "multi") && (typeof v === "string" || Array.isArray(v)))
    return [v].flat().map((id) => pick(a.options.find((o) => o.id === id)?.label, locale) || id).join(", ");
  if (a.type === "body-area" && Array.isArray(v)) return v.map((id) => ta(locale, `a.body.${id}` as never)).join(", ");
  if (a.type === "duration" && typeof v === "number") {
    const { amount, unit } = formatMinutes(v);
    return `${amount} ${ta(locale, `a.${unit}`)}`;
  }
  if (a.type === "scale") return `${v} / ${a.max}`;
  if (a.type === "number") return `${v} ${a.unit}`;
  return String(v);
}

/** The patient's own submissions for one questionnaire, newest first. */
export function HistoryView({ api, templateId, locale, theme, rtl }: { api: ZoneApi; templateId: TemplateId; locale: Locale; theme: AgeTheme; rtl: boolean }) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api.get<HistoryItem[]>("/zone-a/responses").then(
      (all) => setItems(all.filter((h) => h.response.templateId === templateId)),
      () => setError(true),
    );
  }, [api, templateId]);

  const font = { fontSize: 16 * theme.fontScale };
  const dir = rtl ? styles.rtl : undefined;
  if (error) return <Text style={[font, dir]}>{ta(locale, "a.error")}</Text>;
  if (!items) return <Text style={[font, dir]}>{ta(locale, "a.loading")}</Text>;
  if (!items.length) return <Text style={[font, styles.muted, dir]}>{ta(locale, "a.empty-history")}</Text>;
  return (
    <ScrollView>
      {items.map((h) => (
        <View key={h.entryId} style={{ marginBottom: 18, padding: 12, borderRadius: 10, backgroundColor: "#f4f6f9" }}>
          <Text style={[font, { fontWeight: "600" }, dir]}>{new Date(h.submittedAt).toLocaleString(locale === "fr" ? "fr-TN" : "ar-TN")}</Text>
          {h.response.items.map((i) => (
            <View key={i.question.id} style={{ marginTop: 8 }}>
              <Text style={[font, styles.muted, dir]}>{pick(i.question.text, locale)}</Text>
              <Text style={[font, dir]}>{showAnswer(i.question, i.value, locale)}</Text>
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}
