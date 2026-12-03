import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import { ta } from "../i18n/index.js";
import { styles } from "./AnswerInput.js";
import { DailyCheckinScreen, RaFlareScreen, RaHaqScreen, RaWeeklyScreen } from "./QuestionnaireScreen.js";

type View_ = "daily" | "weekly" | "haq" | "flare";

/**
 * The daily check-in module. Patients with rheumatoid arthritis (declared by the doctor) also get the
 * weekly questionnaire and the quarterly function questionnaire (HAQ) from the med student's guide, and
 * "Mes douleurs ont augmenté" (flare questions, then the lab form) whenever their pain gets worse.
 */
export function DailyHub(props: PatientScreenProps) {
  const { profiles, locale, ageBand } = props.ctx.patient;
  const [view, setView] = useState<View_>("daily");
  if (!profiles.includes("rheumatoid-arthritis")) return <DailyCheckinScreen {...props} />;
  const theme = AGE_THEMES[ageBand];
  const touch = { minHeight: theme.minTouch };
  const dir = isRtl(locale) ? styles.rtl : undefined;
  const tab = (v: View_, key: "a.ra-weekly.back" | "a.ra-weekly.open" | "a.ra-haq.open" | "a.ra-flare.open") => (
    <Pressable key={v} accessibilityRole="button" accessibilityState={{ selected: view === v }} onPress={() => setView(v)} style={[styles.chip, touch, view === v && styles.chipOn]}>
      <Text style={[{ fontSize: 16 * theme.fontScale }, view === v ? styles.chipOnText : { color: "#1f6feb" }, dir]}>{ta(locale, key)}</Text>
    </Pressable>
  );
  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.wrap, { margin: 16, marginBottom: 0 }]}>
        {tab("daily", "a.ra-weekly.back")}
        {tab("weekly", "a.ra-weekly.open")}
        {tab("haq", "a.ra-haq.open")}
        {tab("flare", "a.ra-flare.open")}
      </View>
      {view === "weekly" ? <RaWeeklyScreen {...props} /> : view === "haq" ? <RaHaqScreen {...props} /> : view === "flare" ? <RaFlareScreen {...props} /> : <DailyCheckinScreen {...props} />}
    </View>
  );
}
