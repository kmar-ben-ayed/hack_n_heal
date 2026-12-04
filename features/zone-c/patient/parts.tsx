import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import type { Locale } from "@hk/contracts";
import { t } from "@hk/i18n";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Page, patientUi, SimLabel, Txt, type PatientUi } from "@hk/ui/native";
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

/** Page with the simulated label and title; shows loading or an error with a retry until `ready`. */
export function ZonePage({ ctx, title, ready = true, failed, onRetry, children }: {
  ctx: PatientScreenProps["ctx"];
  title: ZoneCStringKey;
  ready?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const ui = useUi(ctx);
  return (
    <Page>
      {ctx.patient.simulated && <SimLabel ui={ui} text={t(ui.locale, "common.simulated")} />}
      <Txt ui={ui} variant="h1">{tc(ui.locale, title)}</Txt>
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

/** A line to tick: the whole row is the button. Says "done" in words, not by colour alone. */
export function TickRow({ ui, label, done, onPress }: { ui: PatientUi; label: string; done: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.tick, { minHeight: ui.minTouch, flexDirection: rowDirection(ui) }, done && styles.tickOn]}
    >
      <View style={{ flex: 1 }}>
        <Txt ui={ui} variant="label">{label}</Txt>
      </View>
      <Txt ui={ui} variant="small" tone={done ? "primary" : "muted"}>{tc(ui.locale, done ? "c.done" : "c.not-done")}</Txt>
    </Pressable>
  );
}

export function ReviewCard({ ui, review }: { ui: PatientUi; review: LastReview }) {
  return (
    <Card>
      <Txt ui={ui} variant="h3">{tc(ui.locale, "c.review.title")}</Txt>
      <Txt ui={ui}>{tc(ui.locale, `c.review.${review.answer}`)}</Txt>
      {review.message && <Txt ui={ui} variant="label">{`« ${review.message} »`}</Txt>}
      <Txt ui={ui} variant="small" tone="muted">{formatDate(review.at, ui.locale)}</Txt>
    </Card>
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
  chip: { justifyContent: "center", paddingHorizontal: space.md, borderWidth: 1.5, borderColor: color.lineStrong, borderRadius: radius.control, backgroundColor: color.surface },
  chipOn: { backgroundColor: color.primary, borderColor: color.primary },
  tick: { alignItems: "center", gap: space.sm, padding: space.md, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, backgroundColor: color.surface },
  tickOn: { borderColor: color.primary, backgroundColor: color.primarySoft },
});
