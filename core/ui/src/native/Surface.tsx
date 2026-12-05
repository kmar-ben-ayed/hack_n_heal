import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { color, radius, space } from "../tokens.js";
import { Txt } from "./Text.js";
import type { PatientUi } from "./ui.js";
import { useScreen } from "./screen.js";

/** White card with a soft 1 px border and the card radius. No shadow (DESIGN.md). */
export function Card({ children, style, tone = "surface" }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: "surface" | "primary" | "accent" }) {
  return (
    <View style={[styles.card, tone === "primary" && styles.cardPrimary, tone === "accent" && styles.cardAccent, style]}>{children}</View>
  );
}

/** "Démo · données simulées" label: always visible on any screen with demo data. */
export function SimLabel({ ui, text }: { ui: PatientUi; text: string }) {
  return (
    <View style={[styles.sim, { alignSelf: ui.rtl ? "flex-end" : "flex-start" }]}>
      <Txt ui={ui} variant="small" tone="warning">{text}</Txt>
    </View>
  );
}

/** A small neutral tag. Never used to judge a health value. */
export function Tag({ ui, text }: { ui: PatientUi; text: string }) {
  return (
    <View style={styles.tag}>
      <Txt ui={ui} variant="small" tone="inkSoft">{text}</Txt>
    </View>
  );
}

/**
 * Scrolling page column, centred. It fills a phone and widens on a tablet or a computer (see useScreen);
 * `maxWidth` caps it lower for short forms. `centered` vertically centres short forms.
 */
export function Page({ children, centered, maxWidth }: { children: ReactNode; centered?: boolean; maxWidth?: number }) {
  const screen = useScreen();
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[styles.page, { maxWidth: Math.min(maxWidth ?? screen.maxWidth, screen.maxWidth), padding: screen.pad }, centered && styles.centered]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: radius.sheet - 4, padding: space.md, gap: space.sm },
  cardPrimary: { backgroundColor: color.primary, borderColor: color.primary },
  cardAccent: { backgroundColor: color.accentSoft, borderColor: color.accentSoft },
  sim: { backgroundColor: color.warningSoft, borderRadius: radius.control, paddingHorizontal: 10, paddingVertical: 4 },
  tag: { backgroundColor: color.surfaceSunken, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 2 },
  page: { padding: space.lg, gap: space.md, width: "100%", alignSelf: "center", flexGrow: 1 },
  centered: { justifyContent: "center" },
});
