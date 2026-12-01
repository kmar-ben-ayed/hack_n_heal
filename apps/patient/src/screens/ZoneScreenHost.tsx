import { useEffect, type ComponentType } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import type { PatientWithModules } from "@hk/contracts";
import { t } from "@hk/i18n";
import { AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import { findPatientRoute } from "../lib/home";
import { zones } from "../zones";

/** Shows one zone screen under a back bar. The zone component gets the patient context (PatientScreenProps). */
export function ZoneScreenHost({ ctx, path, onBack }: { ctx: PatientWithModules; path: string; onBack: () => void }) {
  const route = findPatientRoute(zones, ctx.enabledModules, path);
  const { locale, ageBand } = ctx.patient;
  const theme = AGE_THEMES[ageBand];

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (onBack(), true));
    return () => sub.remove();
  }, [onBack]);
  // The doctor may have switched the module off since the home screen loaded.
  useEffect(() => {
    if (!route) onBack();
  }, [route, onBack]);
  if (!route) return null;

  const Screen = route.component as ComponentType<PatientScreenProps>;
  return (
    <View style={styles.root}>
      <Pressable accessibilityRole="button" onPress={onBack} style={[styles.back, { minHeight: theme.minTouch }]}>
        <Text style={[styles.backText, { fontSize: 16 * theme.fontScale }, isRtl(locale) && styles.rtl]}>
          {isRtl(locale) ? "→" : "←"} {t(locale, "common.back")}
        </Text>
      </Pressable>
      <View style={styles.root}>
        <Screen ctx={ctx} onBack={onBack} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  back: { justifyContent: "center", paddingHorizontal: 16, borderBottomWidth: 1, borderColor: "#e3e6ec" },
  backText: { color: "#1f6feb" },
  rtl: { writingDirection: "rtl", textAlign: "right" },
});
