import { Platform, Pressable, StyleSheet, View } from "react-native";
import { color, radius, space } from "@hk/ui";
import { Icon, Txt, useScreen, type IconName, type PatientUi } from "@hk/ui/native";

export interface TabItem {
  key: string;
  label: string;
  icon: IconName;
  /** Things left to do behind this tab; a small count on the icon when above 0. */
  badge?: number;
}

/**
 * The app's bottom bar: one wide floating card, every tab with its icon and its name (no guessing what an
 * icon means), the open tab on a dark green tile. A count on a tab says how
 * many things are left to do there. It sits below the content, never over a screen's last button.
 */
export function TabBar({ ui, tabs, active, onChange, label }: { ui: PatientUi; tabs: TabItem[]; active: string; onChange: (key: string) => void; label: string }) {
  const screen = useScreen();
  const tall = Math.max(64, ui.minTouch + 12);
  return (
    <View style={styles.dock} accessibilityRole="tablist" accessibilityLabel={label}>
      <View style={[styles.bar, { flexDirection: ui.rtl ? "row-reverse" : "row", maxWidth: Math.min(screen.maxWidth - 2 * space.sm, 720) }]}>
        {tabs.map((t) => {
          const on = t.key === active;
          return (
            <Pressable
              key={t.key}
              accessibilityRole="tab"
              accessibilityLabel={t.badge ? `${t.label}, ${t.badge}` : t.label}
              accessibilityState={{ selected: on }}
              onPress={() => onChange(t.key)}
              style={({ pressed }) => [styles.tab, { minHeight: tall }, on && styles.tabOn, pressed && { transform: [{ scale: 0.95 }] }, pressed && !on && { backgroundColor: color.primarySoft }]}
            >
              <View style={[styles.iconWrap, on && styles.iconWrapOn]}>
                <Icon name={t.icon} color={on ? color.onPrimary : color.ink} size={24} />
                {!!t.badge && (
                  <View style={[styles.badge, on && { borderColor: color.primary }]}>
                    <Txt ui={ui} variant="small" tone="ink" style={styles.badgeText}>{t.badge > 9 ? "9+" : String(t.badge)}</Txt>
                  </View>
                )}
              </View>
              <Txt ui={ui} variant="small" tone={on ? "onPrimary" : "inkSoft"} center style={[styles.label, { fontSize: Math.min(ui.fs(12.5), 14), lineHeight: Math.min(ui.fs(16), 18) }, on && styles.labelOn]}>
                {t.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const shadow =
  Platform.OS === "web"
    ? { boxShadow: "0 10px 30px rgba(19, 36, 27, 0.14), 0 2px 6px rgba(19, 36, 27, 0.06)" }
    : { shadowColor: "#13241B", shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 };

const styles = StyleSheet.create({
  dock: { paddingHorizontal: space.sm, paddingTop: space.xs, paddingBottom: space.sm, alignItems: "center" },
  bar: { width: "100%", maxWidth: 560, gap: 4, padding: 6, borderRadius: radius.sheet + 4, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, ...shadow },
  tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 6, paddingHorizontal: 2, borderRadius: radius.sheet },
  tabOn: { backgroundColor: color.primary },
  iconWrap: { width: 40, height: 32, alignItems: "center", justifyContent: "center" },
  iconWrapOn: {},
  badge: { position: "absolute", top: -4, right: -2, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: color.accent, borderWidth: 2, borderColor: color.surface },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: "700" },
  // Capped: five tabs share the width, larger labels would run into each other (the icons carry the meaning).
  label: { fontSize: 12.5, lineHeight: 16 },
  labelOn: { fontWeight: "700" },
});
