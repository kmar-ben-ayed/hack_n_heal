import { Linking, Pressable, View } from "react-native";
import { Text } from "./Text.js";
import type { Locale } from "@hk/contracts";
import { color, type AgeTheme } from "@hk/ui";
import { ta } from "../i18n/index.js";
import { styles } from "./AnswerInput.js";

/**
 * What the patient sees right away, with fixed wording (core/safety ladder):
 * - "crisis": crisis wording detected (self-harm): support + 190
 * - level 3 from the doctor's threshold: call 190 now
 * - level 2 from the doctor's threshold: contact your doctor today
 * Level 1 shows nothing: it goes to the doctor's summary.
 */
export function SafetyPanel({ kind, locale, theme, rtl }: { kind: "crisis" | 2 | 3; locale: Locale; theme: AgeTheme; rtl: boolean }) {
  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const dir = rtl ? styles.rtl : undefined;
  const urgent = kind !== 2;
  const c = urgent ? { border: color.danger, bg: color.dangerSoft, text: color.danger } : { border: color.warning, bg: color.warningSoft, text: color.warning };
  const title = kind === "crisis" ? ta(locale, "a.crisis.title") : kind === 3 ? ta(locale, "a.safety.level3.title") : ta(locale, "a.safety.level2.title");
  const body = kind === "crisis" ? ta(locale, "a.crisis.body") : kind === 3 ? ta(locale, "a.safety.level3.body") : ta(locale, "a.safety.level2.body");
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: c.bg, borderColor: c.border, borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 }}>
      <Text style={[font, { fontWeight: "700", color: c.text }, dir]}>{title}</Text>
      <Text style={[font, { color: c.text }, dir]}>{body}</Text>
      {urgent && (
        <Pressable accessibilityRole="button" onPress={() => void Linking.openURL("tel:190")} style={[styles.primary, touch, { backgroundColor: c.border, marginTop: 4 }]}>
          <Text style={[font, styles.primaryText]}>{ta(locale, "a.crisis.call")}</Text>
        </Pressable>
      )}
    </View>
  );
}
