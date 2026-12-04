import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { Text } from "./Text.js";
import type { Locale } from "@hk/contracts";
import { color, type AgeTheme, type ZoneApi } from "@hk/ui";
import type { QuestionnaireResponse, TemplateId } from "../contracts.js";
import { pick, ta } from "../i18n/index.js";
export { showAnswer } from "./format.js";
import { styles } from "./AnswerInput.js";
import { showAnswer } from "./format.js";
import { loadJson, phoneStore, saveJson } from "./storage.js";

interface HistoryItem {
  entryId: string;
  submittedAt: string;
  response: QuestionnaireResponse;
}

interface Props {
  api: ZoneApi;
  patientId: string;
  templateId: TemplateId;
  locale: Locale;
  theme: AgeTheme;
  rtl: boolean;
  /** Changes when a live event says there is something new. */
  refreshKey?: number;
}

/**
 * The patient's own submissions for one questionnaire, newest first. Shows the copy kept on the phone
 * at once (works offline), then refreshes it from the server.
 */
export function HistoryView({ api, patientId, templateId, locale, theme, rtl, refreshKey = 0 }: Props) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [error, setError] = useState(false);
  const cacheKey = `hk.zone-a.history.${patientId}`;
  const [access, setAccess] = useState<{ what: string; at: string }[] | null>(null);
  useEffect(() => {
    api.get<{ what: string; at: string }[]>("/zone-a/access-log").then(setAccess, () => undefined);
  }, [api, refreshKey]);
  useEffect(() => {
    let live = true;
    const mine = (all: HistoryItem[]) => all.filter((h) => h.response.templateId === templateId);
    void loadJson(phoneStore, cacheKey).then((cached) => {
      if (live && Array.isArray(cached)) setItems((cur) => cur ?? mine(cached as HistoryItem[]));
    });
    api.get<HistoryItem[]>("/zone-a/responses").then(
      (all) => {
        void saveJson(phoneStore, cacheKey, all);
        if (live) {
          setItems(mine(all));
          setError(false);
        }
      },
      () => live && setError(true),
    );
    return () => void (live = false);
  }, [api, templateId, cacheKey, refreshKey]);

  const font = { fontSize: 16 * theme.fontScale };
  const dir = rtl ? styles.rtl : undefined;
  if (error && !items) return <Text style={[font, dir]}>{ta(locale, "a.error")}</Text>;
  if (!items) return <Text style={[font, dir]}>{ta(locale, "a.loading")}</Text>;
  if (!items.length) return <Text style={[font, styles.muted, dir]}>{ta(locale, "a.empty-history")}</Text>;
  const accessBlock = access && (
    <View style={{ marginTop: 8, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: color.line }}>
      <Text style={[font, { fontWeight: "600" }, dir]}>{ta(locale, "a.access.title")}</Text>
      {access.length === 0 && <Text style={[styles.muted, dir]}>{ta(locale, "a.access.none")}</Text>}
      {access.slice(0, 10).map((a, i) => (
        <Text key={i} style={[styles.muted, dir]}>
          {new Date(a.at).toLocaleString(locale === "fr" ? "fr-TN" : "ar-TN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · {ta(locale, "a.access.doctor")} · {a.what}
        </Text>
      ))}
    </View>
  );
  return (
    <ScrollView>
      {accessBlock}
      {items.map((h) => (
        <View key={h.entryId} style={{ marginBottom: 18, padding: 12, borderRadius: 16, backgroundColor: color.surfaceSunken }}>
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
