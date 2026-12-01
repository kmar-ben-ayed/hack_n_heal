import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { PatientWithModules } from "@hk/contracts";
import { MODULE_LABELS_FR } from "@hk/i18n";
import { t } from "@hk/i18n";
import { AGE_THEMES, isRtl } from "@hk/ui";
import { homeSections } from "../lib/home";
import { zones } from "../zones";

/**
 * Lists only the modules the doctor switched on, sized for the patient's age band.
 * A tile opens its zone's screen (declared in the zone manifest's patientRoutes);
 * until a zone ships one, its modules show "coming soon".
 */
export function HomeScreen({
  ctx,
  onOpen,
  onLogout,
}: {
  ctx: PatientWithModules;
  onOpen: (path: string) => void;
  onLogout: () => void;
}) {
  const { locale, ageBand, displayName } = ctx.patient;
  const theme = AGE_THEMES[ageBand];
  const rtl = isRtl(locale);
  const fs = (n: number) => n * theme.fontScale;
  const sections = homeSections(zones, ctx.enabledModules);

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Text style={[styles.sim, rtl && styles.rtl]}>{t(locale, "common.simulated")}</Text>
      <Text style={[styles.title, { fontSize: fs(26) }, rtl && styles.rtl]}>{t(locale, "home.title")}</Text>
      <Text style={[styles.muted, { fontSize: fs(15) }, rtl && styles.rtl]}>{displayName}</Text>
      {sections.length === 0 && <Text style={[styles.muted, rtl && styles.rtl]}>{t(locale, "home.empty")}</Text>}
      {sections.map((s) => (
        <View key={s.zone} style={styles.section}>
          {s.modules.map((m) => (
            <Pressable
              key={m.moduleId}
              accessibilityRole="button"
              accessibilityState={{ disabled: !m.path }}
              disabled={!m.path}
              onPress={() => m.path && onOpen(m.path)}
              style={[styles.tile, { minHeight: theme.minTouch }, !m.path && styles.soon]}
            >
              {/* Module names are French for now; Arabic and Darija labels come with each zone's strings. */}
              <Text style={[styles.tileText, { fontSize: fs(17) }]}>{MODULE_LABELS_FR[m.moduleId]}</Text>
              {!m.path && <Text style={[styles.muted, { fontSize: fs(13) }]}>{t(locale, "home.soon")}</Text>}
            </Pressable>
          ))}
        </View>
      ))}
      <Pressable accessibilityRole="button" onPress={onLogout} style={[styles.logout, { minHeight: theme.minTouch }]}>
        <Text style={{ fontSize: fs(15), color: "#1f6feb" }}>{t(locale, "common.logout")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 20, gap: 10, maxWidth: 560, width: "100%", alignSelf: "center" },
  sim: { color: "#9a6700", fontSize: 13 },
  title: { fontWeight: "700" },
  muted: { color: "#5b6475" },
  rtl: { writingDirection: "rtl", textAlign: "right" },
  section: { gap: 8, marginTop: 8 },
  tile: { borderWidth: 1, borderColor: "#d9dde5", backgroundColor: "#fff", borderRadius: 10, padding: 14, justifyContent: "center" },
  soon: { opacity: 0.6 },
  tileText: { fontWeight: "600", color: "#1d2433" },
  logout: { alignItems: "center", justifyContent: "center", marginTop: 16 },
});
