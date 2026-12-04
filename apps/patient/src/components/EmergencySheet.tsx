import { useEffect, useState } from "react";
import { Linking, Modal, Pressable, StyleSheet, View } from "react-native";
import type { CareTeam } from "@hk/contracts";
import { t } from "@hk/i18n";
import { color, radius, space } from "@hk/ui";
import { Button, Txt, type PatientUi } from "@hk/ui/native";

/**
 * Emergency sheet. Order is fixed by PRODUCT.md: SAMU 190 first and largest, then the doctor,
 * then the secretary, with the numbers the doctor saved (task K7). A number the doctor has not filled in
 * (or that could not be loaded) says so instead of calling a made-up number. SAMU never waits for the load.
 */
export function EmergencySheet({ ui, open, onClose, loadCareTeam }: { ui: PatientUi; open: boolean; onClose: () => void; loadCareTeam?: () => Promise<CareTeam> }) {
  const L = (k: Parameters<typeof t>[1]) => t(ui.locale, k);
  const [team, setTeam] = useState<CareTeam | null>(null);
  useEffect(() => {
    if (open && loadCareTeam) loadCareTeam().then(setTeam, () => setTeam(null));
  }, [open, loadCareTeam]);
  const numbers = { "emergency.doctor": team?.doctorPhone ?? null, "emergency.secretary": team?.secretaryPhone ?? null } as const;
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={L("emergency.close")} />
      <View style={styles.sheet} accessibilityViewIsModal>
        <Txt ui={ui} variant="h2">{L("emergency.title")}</Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={L("emergency.samu")}
          onPress={() => Linking.openURL("tel:190")}
          style={({ pressed }) => [styles.samu, { minHeight: Math.max(ui.minTouch, 72) }, pressed && { opacity: 0.9 }]}
        >
          <Txt ui={ui} variant="h2" tone="onPrimary" center>{L("emergency.samu")}</Txt>
        </Pressable>
        {(["emergency.doctor", "emergency.secretary"] as const).map((k) => {
          const number = numbers[k];
          return number ? (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityLabel={`${L(k)} ${number}`}
              onPress={() => Linking.openURL(`tel:${number.replace(/\s+/g, "")}`)}
              style={({ pressed }) => [styles.row, { minHeight: ui.minTouch, flexDirection: ui.rtl ? "row-reverse" : "row" }, pressed && { opacity: 0.85 }]}
            >
              <Txt ui={ui} variant="label" style={{ flex: 1 }}>{L(k)}</Txt>
              <Txt ui={ui} variant="label" tone="primary">{number}</Txt>
            </Pressable>
          ) : (
            <View key={k} style={[styles.row, { minHeight: ui.minTouch, flexDirection: ui.rtl ? "row-reverse" : "row" }]} accessible>
              <Txt ui={ui} variant="label" style={{ flex: 1 }}>{L(k)}</Txt>
              <Txt ui={ui} variant="small" tone="muted">{L("emergency.soon")}</Txt>
            </View>
          );
        })}
        <Button ui={ui} variant="secondary" label={L("emergency.close")} onPress={onClose} />
      </View>
    </Modal>
  );
}

/** The always-visible "Urgence" button: red outline, word, at least the band's touch size. */
export function EmergencyButton({ ui, onPress }: { ui: PatientUi; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.urgent, { minHeight: Math.max(44, ui.minTouch - 4) }, pressed && { backgroundColor: color.dangerSoft }]}
    >
      <Txt ui={ui} variant="label" tone="danger">{t(ui.locale, "emergency.open")}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(20, 30, 30, 0.45)" },
  sheet: {
    backgroundColor: color.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    padding: space.lg,
    paddingBottom: space.xl,
    gap: space.sm,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  samu: { backgroundColor: color.danger, borderRadius: radius.card, alignItems: "center", justifyContent: "center", padding: space.md, marginTop: space.xs },
  row: { alignItems: "center", gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.control, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  urgent: { borderWidth: 2, borderColor: color.danger, borderRadius: radius.pill, paddingHorizontal: space.md, justifyContent: "center", backgroundColor: color.surface },
});
