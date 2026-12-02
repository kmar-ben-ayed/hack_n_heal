import { useEffect, useMemo, type ComponentType } from "react";
import { BackHandler, Pressable, StyleSheet, View } from "react-native";
import type { PatientWithModules } from "@hk/contracts";
import { t } from "@hk/i18n";
import { color, createZoneApi, space, type PatientScreenProps } from "@hk/ui";
import { Txt, patientUi } from "@hk/ui/native";
import { API_URL } from "../lib/config";
import { tokenStore } from "../lib/storage";
import { findPatientRoute } from "../lib/home";
import { zones } from "../zones";

/** Shows one zone screen under a back bar. The zone component gets the patient context and the zone API (PatientScreenProps). */
export function ZoneScreenHost({ ctx, path, onBack }: { ctx: PatientWithModules; path: string; onBack: () => void }) {
  const route = findPatientRoute(zones, ctx.enabledModules, path);
  const ui = patientUi(ctx.patient.locale, ctx.patient.ageBand);
  const api = useMemo(() => createZoneApi(API_URL, () => tokenStore.get()), []);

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
      <Pressable
        accessibilityRole="button"
        onPress={onBack}
        style={({ pressed }) => [styles.back, { minHeight: ui.minTouch, flexDirection: ui.rtl ? "row-reverse" : "row" }, pressed && { backgroundColor: color.primarySoft }]}
      >
        <Txt ui={ui} variant="label" tone="primary">{`${ui.rtl ? "→" : "←"}  ${t(ui.locale, "common.back")}`}</Txt>
      </Pressable>
      <View style={styles.root}>
        <Screen ctx={ctx} onBack={onBack} api={api} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  back: { alignItems: "center", paddingHorizontal: space.md, borderBottomWidth: 1, borderColor: color.line, backgroundColor: color.surface },
});
