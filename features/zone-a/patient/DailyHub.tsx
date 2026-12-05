import { useEffect, useState, type ReactElement } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./Text.js";
import { color, AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import { useScreen } from "@hk/ui/native";
import type { LocalizedText, TemplateId } from "../contracts.js";
import { pick, ta, type ZoneAStringKey } from "../i18n/index.js";
import { styles } from "./AnswerInput.js";
import { subscribeLive } from "../liveShared.js";
import { DailyCheckinScreen, Questionnaire, RaFlareScreen, RaHaqScreen, RaWeeklyScreen } from "./QuestionnaireScreen.js";

/** What GET /zone-a/questionnaires says this patient can fill in. */
interface Offered {
  id: TemplateId;
  version: number;
  module: string;
  weekly?: boolean;
  title?: LocalizedText;
  /** Weekly questionnaires: never filled in, or the last one is older than the interval of its data file. */
  due?: boolean;
}

type Tab = { key: string; label: string; render: () => ReactElement };

/**
 * The daily check-in module. Patients with rheumatoid arthritis (declared by the doctor) also get the weekly
 * questionnaire, the quarterly function questionnaire (HAQ) and "Mes douleurs ont augmenté" from the RA guide.
 * Patients whose disease has a weekly questionnaire in the med student's data (lupus, Behçet, Sjögren,
 * sarcoidosis, spondyloarthritis...) get it here too: the server decides which, from the data files.
 */
export function DailyHub(props: PatientScreenProps) {
  const { profiles, locale, ageBand } = props.ctx.patient;
  const screen = useScreen();
  const [view, setView] = useState("daily");
  const [offered, setOffered] = useState<Offered[]>([]);
  useEffect(() => {
    const load = () => props.api.get<Offered[]>("/zone-a/questionnaires").then(setOffered, () => undefined);
    void load();
    // A questionnaire sent (here or on another device) is no longer due.
    return subscribeLive(props.api, "/zone-a/events", (e) => {
      if (e.type === "response" || e.type === "reconnected") void load();
    });
  }, [props.api]);

  const label = (key: ZoneAStringKey) => ta(locale, key);
  const weekly = offered.filter((o) => o.weekly && o.module === "a.daily-checkin");
  const tabs: Tab[] = [
    ...(profiles.includes("rheumatoid-arthritis")
      ? [
          { key: "weekly", label: label("a.ra-weekly.open"), render: () => <RaWeeklyScreen {...props} /> },
          { key: "haq", label: label("a.ra-haq.open"), render: () => <RaHaqScreen {...props} /> },
          { key: "flare", label: label("a.ra-flare.open"), render: () => <RaFlareScreen {...props} /> },
        ]
      : []),
    ...weekly.map((o) => ({
      key: o.id,
      // Two weekly questionnaires (two diseases): their titles from the data tell them apart.
      label: `${weekly.length > 1 && o.title ? pick(o.title, locale) : label("a.weekly.open")}${o.due ? ` · ${label("a.weekly.due")}` : ""}`,
      render: () => <Questionnaire key={o.id} {...props} templateId={o.id} version={o.version} title={o.title} />,
    })),
  ];
  if (!tabs.length) return <DailyCheckinScreen {...props} />;

  const theme = AGE_THEMES[ageBand];
  const touch = { minHeight: theme.minTouch };
  const dir = isRtl(locale) ? styles.rtl : undefined;
  const chip = (key: string, text: string) => (
    <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: view === key }} onPress={() => setView(key)} style={[hub.chip, touch, view === key && hub.chipOn]}>
      <Text numberOfLines={1} style={[{ fontSize: 15 * theme.fontScale }, view === key ? styles.chipOnText : { color: color.primary }, dir]}>{text}</Text>
    </Pressable>
  );
  const current = tabs.find((t) => t.key === view);
  // One line of tabs that scrolls sideways, so the questionnaire starts near the top instead of under a stack
  // of buttons. Right to left: on the web the page already runs that way, on phones the row is reversed.
  const reversed = isRtl(locale) && Platform.OS !== "web";
  return (
    <View style={{ flex: 1 }}>
      <View style={[hub.bar, { maxWidth: Math.min(screen.maxWidth, 760) }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          contentContainerStyle={[hub.row, reversed && { flexDirection: "row-reverse" }]}
        >
          {chip("daily", label(profiles.includes("rheumatoid-arthritis") ? "a.ra-weekly.back" : "a.weekly.back"))}
          {tabs.map((t) => chip(t.key, t.label))}
        </ScrollView>
      </View>
      {current ? current.render() : <DailyCheckinScreen {...props} />}
    </View>
  );
}

const hub = StyleSheet.create({
  bar: { width: "100%", alignSelf: "center", paddingTop: 8 },
  row: { gap: 8, paddingHorizontal: 24, paddingVertical: 4 },
  chip: { justifyContent: "center", paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  chipOn: { backgroundColor: color.primary, borderColor: color.primary },
});
