import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import type { Locale } from "@hk/contracts";
import { t } from "@hk/i18n";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Hero, Icon, Page, patientUi, SimLabel, Txt, type HeroArt, type PatientUi } from "@hk/ui/native";
import type { Goal, LastReview } from "../contracts.js";
import { tc, type ZoneCStringKey } from "../i18n/index.js";

export const useUi = (ctx: PatientScreenProps["ctx"]) => patientUi(ctx.patient.locale, ctx.patient.ageBand);

/**
 * A row in reading order. On the web the page itself is dir="rtl" in Arabic, so a plain row already starts on
 * the right; on phones nothing mirrors it, so the row is reversed there.
 */
export const rowDirection = (ui: PatientUi) => (ui.rtl && Platform.OS !== "web" ? "row-reverse" : "row");

/** Loads `path` once, with a way to load it again. `failed` is true after an error. */
/** Loads `path` as the patient. A null path loads nothing (e.g. a section whose module is off). */
export function useLoad<T>(api: PatientScreenProps["api"], path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    setFailed(false);
    if (!path) return Promise.resolve();
    return api.get<T>(path).then(setData, () => setFailed(true));
  }, [api, path]);
  useEffect(() => void reload(), [reload]);
  return { data, failed, reload };
}

/** The picture in each page's banner. */
const ART: Partial<Record<ZoneCStringKey, HeroArt>> = { "c.diet.title": "plate", "c.goals.title": "plate", "c.activity.title": "pulse" };

/** Page with the simulated label and the zone banner; shows loading or an error with a retry until `ready`. */
export function ZonePage({ ctx, title, sub, ready = true, failed, onRetry, children }: {
  ctx: PatientScreenProps["ctx"];
  title: ZoneCStringKey;
  sub?: string;
  ready?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const ui = useUi(ctx);
  return (
    <Page>
      {ctx.patient.simulated && <SimLabel ui={ui} text={t(ui.locale, "common.simulated")} />}
      <Hero ui={ui} title={tc(ui.locale, title)} sub={sub} art={ART[title] ?? "sprig"} />
      {ready ? children : failed ? <ErrorCard ui={ui} onRetry={onRetry} /> : <Txt ui={ui} tone="muted">{tc(ui.locale, "c.loading")}</Txt>}
    </Page>
  );
}

export function ErrorCard({ ui, onRetry }: { ui: PatientUi; onRetry?: () => void }) {
  return (
    <Card>
      <Txt ui={ui} tone="danger" accessibilityRole="alert">{tc(ui.locale, "c.error")}</Txt>
      {onRetry && <Button ui={ui} variant="secondary" label={tc(ui.locale, "c.retry")} onPress={onRetry} />}
    </Card>
  );
}

/** A choice. Selected is shown by fill, border and the accessibility state. */
export function Chip({ ui, label, on, onPress, role = "radio" }: { ui: PatientUi; label: string; on: boolean; onPress: () => void; role?: "radio" | "checkbox" | "button" }) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === "button" ? undefined : { checked: on }}
      onPress={onPress}
      style={[styles.chip, { minHeight: ui.minTouch }, on && styles.chipOn]}
    >
      <Txt ui={ui} variant="label" tone={on ? "onPrimary" : "ink"}>{label}</Txt>
    </Pressable>
  );
}

export function Wrap({ ui, children }: { ui: PatientUi; children: ReactNode }) {
  return <View style={[styles.wrap, { flexDirection: rowDirection(ui) }]}>{children}</View>;
}

/** A line to tick: the whole row is the button, a round check on the side. Says "done" in words, not by colour alone. */
export function TickRow({ ui, label, done, onPress }: { ui: PatientUi; label: string; done: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.tick, { minHeight: ui.minTouch + 8, flexDirection: rowDirection(ui) }, done && styles.tickOn, pressed && { opacity: 0.85 }]}
    >
      <View style={[styles.check, done && styles.checkOn]}>{done && <Icon name="check" color={color.onPrimary} size={14} />}</View>
      <View style={{ flex: 1 }}>
        <Txt ui={ui} variant="label" tone={done ? "inkSoft" : "ink"}>{label}</Txt>
      </View>
      <Txt ui={ui} variant="small" tone={done ? "primary" : "muted"}>{tc(ui.locale, done ? "c.done" : "c.not-done")}</Txt>
    </Pressable>
  );
}

/** A heading for a block of the page, in the serif face, with an optional count on the far side. */
export function SectionTitle({ ui, text, count }: { ui: PatientUi; text: string; count?: number }) {
  return (
    <View style={[styles.section, { flexDirection: rowDirection(ui) }]}>
      <Txt ui={ui} variant="h2" serif style={{ flex: 1 }}>{text}</Txt>
      {count !== undefined && (
        <View style={styles.count}>
          <Txt ui={ui} variant="small" tone="onPrimary">{String(count)}</Txt>
        </View>
      )}
    </View>
  );
}

export function ReviewCard({ ui, review }: { ui: PatientUi; review: LastReview }) {
  return (
    <View style={styles.review}>
      <View style={[styles.reviewHead, { flexDirection: rowDirection(ui) }]}>
        <View style={styles.reviewIcon}>
          <Icon name="chat" color={color.onPrimary} size={18} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt ui={ui} variant="h3" serif>{tc(ui.locale, "c.review.title")}</Txt>
          <Txt ui={ui} variant="small" tone="muted">{formatDate(review.at, ui.locale)}</Txt>
        </View>
      </View>
      <Txt ui={ui}>{tc(ui.locale, `c.review.${review.answer}`)}</Txt>
      {review.message && (
        <View style={styles.quote}>
          <Txt ui={ui} variant="label" serif>{`« ${review.message} »`}</Txt>
        </View>
      )}
    </View>
  );
}

/** A goal's name in the patient's language: the nutrient for a limit, else the doctor's words. */
export const goalTitle = (g: Goal, locale: Locale) => ((g.kind === "max" || g.kind === "min") && g.nutrient ? tc(locale, `c.nutrient.${g.nutrient}`) : g.text);

/** "Maximum : 1 cuillère(s) à café par jour", in the doctor's own unit. Null without an amount (hidden from a child). */
export const goalLine = (g: Goal, locale: Locale) =>
  g.amount === undefined || !g.unit
    ? null
    : `${tc(locale, `c.goals.${g.kind}`)} : ${locale === "fr" ? String(g.amount).replace(".", ",") : g.amount} ${tc(locale, `c.unit.${g.unit}`)} ${tc(locale, "c.goals.per-day")}`;

/** Digits stay 0 to 9 in every language (DESIGN.md). */
export const formatDate = (iso: string, locale: Locale) =>
  new Date(iso).toLocaleString(locale === "fr" ? "fr-TN" : "ar-TN-u-nu-latn", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** A calendar day ("2026-12-02") with its weekday. */
export const formatDay = (day: string, locale: Locale) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN-u-nu-latn", { weekday: "long", day: "2-digit", month: "2-digit" });

const styles = StyleSheet.create({
  wrap: { flexWrap: "wrap", gap: space.xs },
  chip: { justifyContent: "center", paddingHorizontal: space.md, borderWidth: 1.5, borderColor: color.lineStrong, borderRadius: radius.pill, backgroundColor: color.surface },
  chipOn: { backgroundColor: color.primary, borderColor: color.primary },
  tick: { alignItems: "center", gap: space.sm, padding: space.sm, paddingHorizontal: space.md, borderWidth: 1, borderColor: color.line, borderRadius: radius.sheet, backgroundColor: color.surface },
  tickOn: { borderColor: color.surfaceSunken, backgroundColor: color.surfaceSunken },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: color.lineStrong, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  checkOn: { backgroundColor: color.primary, borderColor: color.primary },
  section: { alignItems: "center", gap: space.xs, marginTop: space.xs },
  count: { minWidth: 28, height: 28, paddingHorizontal: 8, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primary },
  review: { gap: space.sm, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.accentSoft },
  reviewHead: { alignItems: "center", gap: space.sm },
  reviewIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: color.primary },
  quote: { padding: space.sm, borderRadius: radius.control, backgroundColor: color.surface, borderLeftWidth: 3, borderLeftColor: color.primary },
});
