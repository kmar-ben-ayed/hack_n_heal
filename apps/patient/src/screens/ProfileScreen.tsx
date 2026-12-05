import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { PatientWithModules } from "@hk/contracts";
import { t } from "@hk/i18n";
import { color, radius, space } from "@hk/ui";
import { Hills, Icon, Page, Txt, patientUi, type IconName, type PatientUi } from "@hk/ui/native";
import { EasySheet } from "../components/EasyMode";

/**
 * The patient's profile: name, three figure tiles (language, age band, modules), then grouped rows.
 * Language and modules are set by the doctor, so they are shown, not edited here.
 */
export function ProfileScreen({
  ctx,
  onEmergency,
  onLogout,
  onPrivacy,
  onAppointments,
  onEasy,
}: {
  ctx: PatientWithModules;
  onEmergency: () => void;
  onLogout: () => void;
  /** Relatives who see the follow-up, and who opened the record. */
  onPrivacy?: () => void;
  onAppointments?: () => void;
  /** Easy mode on this phone (big pictures, everything read aloud). */
  onEasy?: (on: boolean) => void;
}) {
  const { locale, ageBand, displayName } = ctx.patient;
  const ui = patientUi(locale, ageBand);
  const L = (k: Parameters<typeof t>[1]) => t(locale, k);
  const row = ui.rtl ? "row-reverse" : "row";
  const [easySheet, setEasySheet] = useState(false);

  return (
    <Page>
      <Txt ui={ui} variant="display" center serif>{L("profile.title")}</Txt>

      <View style={styles.card}>
        <Hills colors={["#BDC9B8", "#92AA97", "#6D8C73", "#4C6B55"]} sun={color.accentSoft} height={120} />
        <View style={[styles.who, { flexDirection: row }]}>
          <View style={styles.avatar}>
            <Txt ui={ui} variant="h2" tone="primary">{displayName.slice(0, 1).toUpperCase()}</Txt>
          </View>
          <View style={{ flex: 1 }}>
            <Txt ui={ui} variant="h1" serif>{displayName}</Txt>
            <Txt ui={ui} variant="small" tone="muted">{L("profile.settings-by-doctor")}</Txt>
          </View>
        </View>
        <View style={[styles.tiles, { flexDirection: row }]}>
          <Tile ui={ui} label={L("profile.language")} value={L(`profile.lang.${locale}`)} />
          <Tile ui={ui} label={L("profile.age")} value={L(`profile.band.${ageBand}`)} />
          <Tile ui={ui} label={L("profile.modules")} value={String(ctx.enabledModules.length)} />
        </View>
        <View style={{ height: 84 }} />
      </View>

      {(onAppointments || onPrivacy) && (
        <View style={styles.group}>
          {onAppointments && <Row ui={ui} icon="calendar" label={L("rdv.open")} onPress={onAppointments} />}
          {onPrivacy && <Row ui={ui} icon="user" label={L("privacy.open")} onPress={onPrivacy} />}
        </View>
      )}

      <Txt ui={ui} variant="h3" style={{ marginTop: space.xs }}>{L("profile.section.help")}</Txt>
      <View style={styles.group}>
        {onEasy && (
          <Row
            ui={ui}
            icon="plus"
            label={L("easy.setting")}
            onPress={() => setEasySheet(true)}
            right={<Txt ui={ui} variant="label" tone="primary">{ui.easy ? "✓" : "A+"}</Txt>}
          />
        )}
        <Row ui={ui} icon="help" label={L("emergency.open")} onPress={onEmergency} danger />
      </View>
      {onEasy && <EasySheet ui={ui} open={easySheet} onClose={() => setEasySheet(false)} onChange={onEasy} />}

      <Txt ui={ui} variant="h3" style={{ marginTop: space.xs }}>{L("profile.section.account")}</Txt>
      <View style={styles.group}>
        <Row ui={ui} icon="logout" label={L("common.logout")} onPress={onLogout} />
      </View>
    </Page>
  );
}

function Tile({ ui, label, value }: { ui: PatientUi; label: string; value: string }) {
  return (
    <View style={styles.tile}>
      <Txt ui={ui} variant="small" tone="muted" center>{label}</Txt>
      <Txt ui={ui} variant="label" center>{value}</Txt>
    </View>
  );
}

function Row({ ui, icon, label, onPress, danger, right }: { ui: PatientUi; icon: IconName; label: string; onPress: () => void; danger?: boolean; right?: ReactNode }) {
  const row = ui.rtl ? "row-reverse" : "row";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, { minHeight: ui.minTouch + 8, flexDirection: row }, pressed && { backgroundColor: color.primarySoft }]}
    >
      <View style={[styles.rowIcon, danger && { backgroundColor: color.dangerSoft }]}>
        <Icon name={icon} color={danger ? color.danger : color.primary} />
      </View>
      <Txt ui={ui} variant="label" tone={danger ? "danger" : "ink"} style={{ flex: 1 }}>{label}</Txt>
      {right ?? <Icon name={ui.rtl ? "back" : "next"} color={color.muted} size={16} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md, padding: space.md, overflow: "hidden", borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  who: { alignItems: "center", gap: space.sm },
  avatar: { width: 64, height: 64, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft },
  tiles: { gap: space.xs },
  tile: { flex: 1, gap: 2, paddingVertical: space.sm, paddingHorizontal: space.xs, borderRadius: radius.card, backgroundColor: color.bg, borderWidth: 1, borderColor: color.line },
  group: { gap: space.xs },
  row: { alignItems: "center", gap: space.sm, paddingHorizontal: space.sm, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  rowIcon: { width: 40, height: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primarySoft },
});
