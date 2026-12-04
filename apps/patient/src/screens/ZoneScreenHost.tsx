import { useEffect, useMemo, type ComponentType } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import type { PatientWithModules } from "@hk/contracts";
import { MODULE_LABELS, t } from "@hk/i18n";
import { createZoneApi, type PatientScreenProps } from "@hk/ui";
import { patientUi } from "@hk/ui/native";
import { ScreenHeader } from "../components/ScreenHeader";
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
      <ScreenHeader ui={ui} title={route.homeLabel?.[ui.locale] ?? MODULE_LABELS[ui.locale][route.moduleId]} backLabel={t(ui.locale, "common.back")} onBack={onBack} />
      <View style={styles.root}>
        <Screen ctx={ctx} onBack={onBack} api={api} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
