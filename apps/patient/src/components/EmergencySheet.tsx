import { Linking, Modal, Pressable, StyleSheet, View } from "react-native";
import { t } from "@hk/i18n";
import { color, radius, space } from "@hk/ui";
import { Button, Txt, type PatientUi } from "@hk/ui/native";

/**
 * Emergency sheet. Order is fixed by PRODUCT.md: SAMU 190 first and largest, then the doctor,
 * then the secretary. The doctor's and secretary's numbers are not in the data yet, so those two
 * rows say so instead of calling a made-up number.
 */
export function EmergencySheet({ ui, open, onClose }: { ui: PatientUi; open: boolean; onClose: () => void }) {
  const L = (k: Parameters<typeof t>[1]) => t(ui.locale, k);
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
        {(["emergency.doctor", "emergency.secretary"] as const).map((k) => (
          <View key={k} style={[styles.row, { minHeight: ui.minTouch, flexDirection: ui.rtl ? "row-reverse" : "row" }]} accessible>
            <Txt ui={ui} variant="label" style={{ flex: 1 }}>{L(k)}</Txt>
            <Txt ui={ui} variant="small" tone="muted">{L("emergency.soon")}</Txt>
          </View>
        ))}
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
