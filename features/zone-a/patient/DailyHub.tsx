import { useEffect, useState, type ReactElement } from "react";
import { Pressable, View } from "react-native";
import { Text } from "./Text.js";
import { color, AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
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
    <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: view === key }} onPress={() => setView(key)} style={[styles.chip, touch, view === key && styles.chipOn]}>
      <Text style={[{ fontSize: 16 * theme.fontScale }, view === key ? styles.chipOnText : { color: color.primary }, dir]}>{text}</Text>
    </Pressable>
  );
  const current = tabs.find((t) => t.key === view);
  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.wrap, { paddingHorizontal: 24, paddingTop: 16, width: "100%", maxWidth: 560, alignSelf: "center" }]}>
        {chip("daily", label(profiles.includes("rheumatoid-arthritis") ? "a.ra-weekly.back" : "a.weekly.back"))}
        {tabs.map((t) => chip(t.key, t.label))}
      </View>
      {current ? current.render() : <DailyCheckinScreen {...props} />}
    </View>
  );
}
