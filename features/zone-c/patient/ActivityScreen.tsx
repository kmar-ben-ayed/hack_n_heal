import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Txt, type PatientUi } from "@hk/ui/native";
import { SPORTS, type ActivityInput } from "../contracts.js";
import { dayBefore, dayOf } from "../domain/day.js";
import { tc } from "../i18n/index.js";
import { Chip, ErrorCard, formatDay, useLoad, useUi, ZonePage } from "./parts.js";

type Activity = ActivityInput & { entryId: string };

/** Days of history shown before "show more". */
const DAYS_SHOWN = 5;
/** 5 to 180 minutes, by 5. */
const MINUTES = Array.from({ length: 36 }, (_, i) => (i + 1) * 5);
const BAR_HEIGHT = 96;

/** Rows follow the reading direction; `direction` is pinned so the web page's dir=rtl does not flip them twice. */
const row = (ui: PatientUi) => ({ direction: "ltr" as const, flexDirection: ui.rtl ? ("row-reverse" as const) : ("row" as const) });
/** "lun.", digits 0 to 9 in every language. */
const weekday = (day: string, locale: PatientUi["locale"]) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN-u-nu-latn", { weekday: "short" });
const clockOf = (iso: string) => new Date(Date.parse(iso) + 3_600_000).toISOString().slice(11, 16);

/** The last seven days, minutes per day, one neutral colour: no target, no streak, no judging colour. */
function WeekBars({ ui, days }: { ui: PatientUi; days: { day: string; minutes: number }[] }) {
  const max = Math.max(30, ...days.map((d) => d.minutes));
  return (
    <View style={[row(ui), styles.bars]}>
      {days.map((d, i) => {
        const today = i === days.length - 1;
        return (
          <View key={d.day} style={styles.barCol} accessible accessibilityLabel={`${formatDay(d.day, ui.locale)} : ${d.minutes} ${tc(ui.locale, "c.unit.min")}`}>
            <Txt ui={ui} variant="small" tone={d.minutes ? "ink" : "muted"}>{d.minutes ? String(d.minutes) : "·"}</Txt>
            <View style={[styles.barTrack, { height: BAR_HEIGHT }]}>
              <View style={[styles.bar, { height: Math.max(3, (d.minutes / max) * BAR_HEIGHT) }, !d.minutes && styles.barEmpty]} />
            </View>
            <Txt ui={ui} variant="small" tone={today ? "primary" : "muted"} style={today ? { fontWeight: "700" } : undefined}>{weekday(d.day, ui.locale)}</Txt>
          </View>
        );
      })}
    </View>
  );
}

/**
 * The patient's physical activity: today's and the week's minutes as they noted them, a short form
 * to add today's (which sport, how long), and the history by day. Counts only.
 */
export function ActivityScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<Activity[]>(api, "/zone-c/activity");
  const [kind, setKind] = useState<ActivityInput["kind"]>("walk");
  const [minutes, setMinutes] = useState(20);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"saved" | "error" | null>(null);
  const [all, setAll] = useState(false);

  const today = dayOf(new Date().toISOString());
  const week = Array.from({ length: 7 }, (_, i) => {
    let d = today;
    for (let k = 0; k < 6 - i; k++) d = dayBefore(d);
    return { day: d, minutes: (data ?? []).filter((a) => dayOf(a.doneAt) === d).reduce((s, a) => s + a.minutes, 0) };
  });
  const todayMin = week[6]!.minutes;
  const weekMin = week.reduce((s, d) => s + d.minutes, 0);
  const allDays = [...new Set((data ?? []).map((a) => dayOf(a.doneAt)))].sort().reverse();
  const byDay = all ? allDays : allDays.slice(0, DAYS_SHOWN);
  const dayName = (d: string) => (d === today ? tc(locale, "c.activity.today") : d === dayBefore(today) ? tc(locale, "c.meal.yesterday") : formatDay(d, locale));
  const what = `${tc(locale, `c.activity.${kind}`)} · ${minutes} ${tc(locale, "c.unit.min")}`;

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      await api.post("/zone-c/activity", { doneAt: new Date().toISOString(), kind, minutes } satisfies ActivityInput);
      setNotice("saved");
      void reload();
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ZonePage ctx={ctx} title="c.activity.title" ready={!!data} failed={failed} onRetry={reload}>
      <Card>
        <View style={[row(ui), styles.totals]}>
          <View style={{ flex: 1 }}>
            <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.activity.today")}</Txt>
            <View style={[row(ui), styles.big]}>
              <Txt ui={ui} variant="display" style={{ fontVariant: ["tabular-nums"] }}>{String(todayMin)}</Txt>
              <Txt ui={ui} tone="inkSoft">{tc(locale, "c.unit.min")}</Txt>
            </View>
          </View>
          <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.activity.week-total", { n: weekMin })}</Txt>
        </View>
        {weekMin > 0 ? <WeekBars ui={ui} days={week} /> : <Txt ui={ui} tone="muted">{tc(locale, "c.activity.week-empty")}</Txt>}
      </Card>

      <Card>
        <Txt ui={ui} variant="h3">{tc(locale, "c.activity.add")}</Txt>
        <View style={[row(ui), styles.kinds]}>
          {SPORTS.map((k) => (
            <Pressable
              key={k}
              accessibilityRole="radio"
              accessibilityState={{ checked: kind === k }}
              onPress={() => setKind(k)}
              style={({ pressed }) => [styles.kind, { minHeight: ui.minTouch + 8, minWidth: ui.fs(110) }, kind === k && styles.kindOn, pressed && { opacity: 0.85 }]}
            >
              <Txt ui={ui} variant="label" tone={kind === k ? "onPrimary" : "ink"}>{tc(locale, `c.activity.${k}`)}</Txt>
            </Pressable>
          ))}
        </View>
        {/* The duration scrolls sideways, 5 to 180 minutes. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[row(ui), styles.minutes]} accessibilityRole="radiogroup">
          {MINUTES.map((m) => <Chip key={m} ui={ui} label={`${m} ${tc(locale, "c.unit.min")}`} on={minutes === m} onPress={() => setMinutes(m)} />)}
        </ScrollView>
        <Button ui={ui} label={`${tc(locale, "c.activity.save")} · ${what}`} onPress={save} busy={busy} />
        {notice === "saved" && <Txt ui={ui} accessibilityRole="alert">{tc(locale, "c.saved")}</Txt>}
        {notice === "error" && <ErrorCard ui={ui} />}
      </Card>

      {data?.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.activity.empty")}</Txt>}
      {byDay.map((d) => (
        <View key={d} style={{ gap: space.xs }}>
          <Txt ui={ui} variant="label" tone="muted">{dayName(d)}</Txt>
          <Card style={styles.dayList}>
            {(data ?? []).filter((a) => dayOf(a.doneAt) === d).map((a, i) => (
              <View key={a.entryId} style={[row(ui), styles.entry, i > 0 && styles.divider]}>
                <Txt ui={ui} style={{ flex: 1 }}>{tc(locale, `c.activity.${a.kind}`)}</Txt>
                <Txt ui={ui} variant="label" style={{ fontVariant: ["tabular-nums"] }}>{`${a.minutes} ${tc(locale, "c.unit.min")}`}</Txt>
                {d === today && <Txt ui={ui} variant="small" tone="muted">{clockOf(a.doneAt)}</Txt>}
              </View>
            ))}
          </Card>
        </View>
      ))}
      {allDays.length > byDay.length && <Button ui={ui} variant="ghost" label={tc(locale, "c.activity.more")} onPress={() => setAll(true)} />}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  totals: { alignItems: "flex-end", gap: space.md },
  big: { alignItems: "baseline", gap: space.xs },
  bars: { alignItems: "flex-end", justifyContent: "space-between", gap: space.xs, marginTop: space.sm },
  barCol: { flex: 1, alignItems: "center", gap: space.xxs },
  barTrack: { width: "100%", maxWidth: 36, justifyContent: "flex-end" },
  bar: { width: "100%", borderRadius: 6, backgroundColor: color.primary },
  barEmpty: { backgroundColor: color.line },
  kinds: { flexWrap: "wrap", gap: space.sm },
  minutes: { gap: space.sm, paddingVertical: space.xxs },
  kind: { flexGrow: 1, flexBasis: 0, alignItems: "center", justifyContent: "center", padding: space.sm, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, backgroundColor: color.surface },
  kindOn: { backgroundColor: color.primary, borderColor: color.primary },
  dayList: { paddingVertical: 0, gap: 0 },
  entry: { alignItems: "center", gap: space.md, paddingVertical: space.sm },
  divider: { borderTopWidth: 1, borderTopColor: color.line },
});
