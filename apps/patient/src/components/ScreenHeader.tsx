import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { color, radius, space } from "@hk/ui";
import { Icon, Txt, useScreen, type PatientUi } from "@hk/ui/native";

/**
 * Top of an inner screen: a round back button, the title in the middle, an optional slot on the
 * other side. The back button keeps its visible word for the senior band and screen readers.
 */
export function ScreenHeader({ ui, title, backLabel, onBack, right }: { ui: PatientUi; title: string; backLabel: string; onBack?: () => void; right?: ReactNode }) {
  const screen = useScreen();
  const size = Math.max(44, ui.minTouch - 4);
  return (
    <View style={[styles.bar, { flexDirection: ui.rtl ? "row-reverse" : "row", maxWidth: screen.maxWidth, paddingHorizontal: screen.pad - space.xs }]}>
      <View style={[styles.side, { width: size }]}>
        {onBack && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            onPress={onBack}
            style={({ pressed }) => [styles.round, { width: size, height: size }, pressed && { backgroundColor: color.primarySoft }]}
          >
            <Icon name={ui.rtl ? "next" : "back"} color={color.ink} />
          </Pressable>
        )}
      </View>
      <View style={styles.title}>
        <Txt ui={ui} variant="h3" center>{title}</Txt>
      </View>
      <View style={[styles.side, { width: size }]}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { alignItems: "center", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.xs, width: "100%", maxWidth: 560, alignSelf: "center" },
  side: { alignItems: "center" },
  title: { flex: 1 },
  round: { alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
});
