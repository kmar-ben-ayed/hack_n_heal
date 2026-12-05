import { Modal, Pressable, StyleSheet, View } from "react-native";
import { t } from "@hk/i18n";
import { color, radius, space } from "@hk/ui";
import { Button, ListenButton, Txt, type PatientUi } from "@hk/ui/native";
import { readAloudEngine, speechLanguage } from "@hk/voice";

/** Reads one short text aloud, for a patient who does not read it (easy mode's speaker buttons). */
export function speak(ui: PatientUi, text: string) {
  const engine = readAloudEngine();
  if (!engine || !text) return;
  engine.stop();
  engine.speak(text, speechLanguage(ui.locale), () => undefined);
}

/** A round speaker button that reads `text` aloud. Shown only where speech is available. */
export function SpeakButton({ ui, text, light }: { ui: PatientUi; text: string; light?: boolean }) {
  if (!readAloudEngine()) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t(ui.locale, "easy.hear")}: ${text}`}
      onPress={() => speak(ui, text)}
      hitSlop={8}
      style={({ pressed }) => [styles.speak, light && styles.speakLight, pressed && { opacity: 0.8 }]}
    >
      <Txt ui={ui} variant="h3" center>🔊</Txt>
    </Pressable>
  );
}

/** The "A+" button at the top of home: large, high contrast, opens the easy mode sheet. */
export function EasyButton({ ui, onPress }: { ui: PatientUi; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(ui.locale, "easy.open")}
      accessibilityState={{ selected: ui.easy }}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.aplus, ui.easy && styles.aplusOn, { minHeight: Math.max(44, ui.minTouch - 4), minWidth: Math.max(56, ui.minTouch) }, pressed && { opacity: 0.85 }]}
    >
      <Txt ui={ui} variant="h3" tone={ui.easy ? "onPrimary" : "primary"} center>A+</Txt>
    </Pressable>
  );
}

/**
 * The easy mode sheet: what it does, read aloud, and one big button to switch it on or off. Optional:
 * nothing changes for a patient who never opens it.
 */
export function EasySheet({ ui, open, onClose, onChange }: { ui: PatientUi; open: boolean; onClose: () => void; onChange: (on: boolean) => void }) {
  const L = (k: Parameters<typeof t>[1]) => t(ui.locale, k);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={L("easy.close")} />
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={[styles.head, { flexDirection: ui.rtl ? "row-reverse" : "row" }]}>
          <View style={styles.badge}>
            <Txt ui={ui} variant="h2" tone="onPrimary" center>A+</Txt>
          </View>
          <Txt ui={ui} variant="h2" style={{ flex: 1 }}>{L("easy.title")}</Txt>
        </View>
        <Txt ui={ui} tone="inkSoft">{L("easy.body")}</Txt>
        {/* Always offered here, even before easy mode is on: the patient may not read this sheet. */}
        <ListenButton ui={ui} lines={[L("easy.title"), L("easy.body")]} autoPlay={false} />
        <Button
          ui={ui}
          label={ui.easy ? L("easy.turn-off") : L("easy.turn-on")}
          variant={ui.easy ? "secondary" : "primary"}
          onPress={() => {
            onChange(!ui.easy);
            onClose();
          }}
        />
        <Button ui={ui} variant="ghost" label={L("easy.close")} onPress={onClose} />
      </View>
    </Modal>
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
  head: { alignItems: "center", gap: space.sm },
  badge: { width: 56, height: 56, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primary },
  aplus: { borderWidth: 2, borderColor: color.primary, borderRadius: radius.pill, paddingHorizontal: space.sm, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  aplusOn: { backgroundColor: color.primary },
  speak: { width: 52, height: 52, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primarySoft },
  speakLight: { backgroundColor: "rgba(255,255,255,0.92)" },
});
