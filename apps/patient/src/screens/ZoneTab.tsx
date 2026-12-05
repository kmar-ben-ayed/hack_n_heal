import { Platform, Pressable, StyleSheet, View } from "react-native";
import type { PatientWithModules } from "@hk/contracts";
import { MODULE_LABELS, t } from "@hk/i18n";
import { color, radius, space } from "@hk/ui";
import { CapsulesArt, DotRing, Icon, Page, PlateArt, PulseArt, Rings, Tag, Txt, patientUi, tileWidth, useScreen, type IconName } from "@hk/ui/native";
import { homeSections, type HomeTile } from "../lib/home";
import { zones } from "../zones";

const ART = 124;

/** The picture in a zone's banner: a heartbeat trace for follow-up, capsules for treatment, a plate for lifestyle. */
function ZoneArt({ zone, side }: { zone: "a" | "b" | "c"; side: "left" | "right" }) {
  const props = { color: color.accent, soft: "rgba(255,255,255,0.10)", size: ART, side, opacity: 0.8 };
  // Top corner, above the title: the title keeps the card's full width.
  return (
    <View style={{ position: "absolute", top: space.xs, [side]: space.lg, width: ART, height: ART }} pointerEvents="none">
      {zone === "a" ? <PulseArt {...props} /> : zone === "b" ? <CapsulesArt {...props} /> : <PlateArt {...props} />}
    </View>
  );
}

export const ZONE_ICON: Record<"a" | "b" | "c", IconName> = { a: "pulse", b: "capsule", c: "leaf" };

/** One zone's tab: its title, one line on what it is for, and a large card per module the doctor switched on. */
export function ZoneTab({ ctx, zone, onOpen }: { ctx: PatientWithModules; zone: "a" | "b" | "c"; onOpen: (path: string) => void }) {
  const { locale, ageBand } = ctx.patient;
  const ui = patientUi(locale, ageBand);
  const modules = homeSections(zones, ctx.enabledModules).find((s) => s.zone === zone)?.modules ?? [];
  const row = ui.rtl ? "row-reverse" : "row";
  // Cards side by side when they fit: more on a wide screen, fewer when the patient's text is large.
  const screen = useScreen();
  const columns = Math.max(1, ui.fontScale >= 1.2 ? screen.columns - 1 : screen.columns);
  const ready = modules.filter((m) => m.path).length;
  /** The tile's own name when it stands for several modules (Darija falls back to Arabic), else the module's. */
  const nameOf = (m: HomeTile) => (m.label ? (m.label[locale] ?? (locale === "ar-TN" ? m.label.ar : undefined) ?? m.label.fr) : MODULE_LABELS[locale][m.moduleId]);

  return (
    <Page>
      {/* The badge starts the line on the reading side, away from the picture. On the web the page is already
          right to left for Arabic (flex-start is then the right edge); on phones it is mirrored here. */}
      <View style={[styles.head, { alignItems: ui.rtl && Platform.OS !== "web" ? "flex-end" : "flex-start" }]}>
        <ZoneArt zone={zone} side={ui.rtl ? "left" : "right"} />
        <Rings color={color.surface} size={130} corner={ui.rtl ? "bottomRight" : "bottomLeft"} opacity={0.07} />
        <DotRing done={ready} total={modules.length} size={76} dots={16} on={color.accent} off="rgba(255,255,255,0.2)">
          <View style={styles.badge}>
            <Icon name={ZONE_ICON[zone]} color={color.primary} size={24} />
          </View>
        </DotRing>
        <View style={{ gap: 2, alignSelf: "stretch" }}>
          <Txt ui={ui} variant="display" tone="onPrimary" serif>{t(locale, `home.zone.${zone}`)}</Txt>
          <Txt ui={ui} tone="onPrimary" style={{ opacity: 0.85 }}>{t(locale, `zone.intro.${zone}`)}</Txt>
        </View>
      </View>

      {modules.length === 0 ? (
        <View style={styles.empty}>
          <Txt ui={ui} tone="inkSoft" center>{t(locale, "zone.empty")}</Txt>
        </View>
      ) : (
        <View style={[styles.grid, { flexDirection: row }]} accessibilityRole="list">
          {modules.map((m, i) => (
            <Pressable
              key={m.moduleId}
              accessibilityRole="button"
              accessibilityState={{ disabled: !m.path }}
              accessibilityHint={m.path ? undefined : t(locale, "home.soon")}
              disabled={!m.path}
              onPress={() => m.path && onOpen(m.path)}
              style={({ pressed }) => [
                styles.card,
                { width: tileWidth(columns), minHeight: ui.minTouch * 2.6 },
                i === 0 && m.path && styles.cardLead,
                !m.path && styles.cardOff,
                pressed && { opacity: 0.9 },
              ]}
            >
              {i === 0 && m.path && <Rings color={color.accent} size={150} corner="bottomRight" opacity={0.25} />}
              <View style={[styles.cardIcon, i === 0 && m.path && { backgroundColor: color.accent }]}>
                <Icon name={ZONE_ICON[zone]} color={color.primary} />
              </View>
              <Txt ui={ui} variant="label" tone={i === 0 && m.path ? "onPrimary" : m.path ? "ink" : "inkSoft"}>
                {nameOf(m)}
              </Txt>
              <View style={[styles.foot, { flexDirection: row }]}>
                {m.path ? (
                  <View style={[styles.go, i === 0 && { backgroundColor: color.surface }]}>
                    <Icon name={ui.rtl ? "back" : "next"} color={color.primary} size={18} />
                  </View>
                ) : (
                  <Tag ui={ui} text={t(locale, "home.soon")} />
                )}
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: "center", gap: space.sm, marginBottom: space.xs, padding: space.lg, paddingTop: space.lg, paddingBottom: space.xl, borderRadius: radius.sheet + 4, backgroundColor: color.primary, overflow: "hidden" },
  badge: { width: 52, height: 52, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft },
  grid: { flexWrap: "wrap", justifyContent: "space-between", rowGap: space.sm },
  card: { justifyContent: "space-between", gap: space.sm, padding: space.md, overflow: "hidden", borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  cardLead: { backgroundColor: color.primary, borderColor: color.primary },
  cardOff: { backgroundColor: color.surfaceSunken, borderColor: color.surfaceSunken },
  cardIcon: { width: 44, height: 44, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft },
  foot: { justifyContent: "flex-end" },
  go: { width: 40, height: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primarySoft },
  empty: { padding: space.xl, borderRadius: radius.sheet, backgroundColor: color.surfaceSunken },
});
