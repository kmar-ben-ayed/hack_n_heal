import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import { ta } from "../i18n/index.js";
import { styles } from "./AnswerInput.js";
import { DailyCheckinScreen, RaWeeklyScreen } from "./QuestionnaireScreen.js";

/**
 * The daily check-in module. Patients with rheumatoid arthritis (declared by the doctor) also get the
 * weekly questionnaire from the med student's monitoring guide.
 */
export function DailyHub(props: PatientScreenProps) {
  const { profiles, locale, ageBand } = props.ctx.patient;
  const [weekly, setWeekly] = useState(false);
  if (!profiles.includes("rheumatoid-arthritis")) return <DailyCheckinScreen {...props} />;
  const theme = AGE_THEMES[ageBand];
  const touch = { minHeight: theme.minTouch };
  const dir = isRtl(locale) ? styles.rtl : undefined;
  return (
    <View style={{ flex: 1 }}>
      <Pressable accessibilityRole="button" onPress={() => setWeekly((w) => !w)} style={[styles.chip, touch, { margin: 16, marginBottom: 0 }]}>
        <Text style={[{ fontSize: 17 * theme.fontScale, color: "#1f6feb" }, dir]}>{weekly ? ta(locale, "a.ra-weekly.back") : ta(locale, "a.ra-weekly.open")}</Text>
      </Pressable>
      {weekly ? <RaWeeklyScreen {...props} /> : <DailyCheckinScreen {...props} />}
    </View>
  );
}
