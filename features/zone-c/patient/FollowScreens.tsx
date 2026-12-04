import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { color, space, type PatientScreenProps } from "@hk/ui";
import { Card, Icon, Txt, type PatientUi } from "@hk/ui/native";
import type { HygieneResponse } from "../contracts.js";
import { dayBefore } from "../domain/day.js";
import { pick, tc } from "../i18n/index.js";
import { ErrorCard, formatDay, rowDirection, TickRow, useLoad, useUi, ZonePage } from "./parts.js";

/** "l", "m", "m"…: the weekday's first letter, digits 0 to 9 in every language. */
const initial = (day: string, locale: PatientUi["locale"]) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN-u-nu-latn", { weekday: "narrow" });

/** One day of one item in the week grid: a tick when done, an empty ring when not. Never a judging colour. */
function Dot({ done }: { done: boolean }) {
  return <View style={[styles.dot, done && styles.dotOn]}>{done && <Icon name="check" color={color.onPrimary} size={12} />}</View>;
}

/**
 * The patient's daily care: today's items to tick, and the last seven days as a grid, one row per item.
 * Ticks only: no score, no streak to lose, nothing sent as a reproach.
 */
export function HygieneScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<HygieneResponse>(api, "/zone-c/hygiene");
  const [error, setError] = useState(false);
  const tick = (itemId: string, done: boolean) => {
    setError(false);
    api.post("/zone-c/hygiene", { itemId, day: data!.day, done }).then(reload, () => setError(true));
  };

  const days = data ? [data.day] : [];
  while (data && days.length < 7) days.unshift(dayBefore(days[0]!));
  const doneToday = (data?.items ?? []).filter((i) => i.done).length;
  const row = { flexDirection: rowDirection(ui) } as const;

  return (
    <ZonePage ctx={ctx} title="c.hygiene.title" sub={tc(locale, "c.hygiene.sub")} ready={!!data} failed={failed} onRetry={reload}>
      {data?.items.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.hygiene.empty")}</Txt>}
      {data && data.items.length > 0 && (
        <>
          <Card>
            <View style={[row, styles.head]}>
              <Txt ui={ui} variant="h3" style={{ flex: 1 }}>{tc(locale, "c.activity.today")}</Txt>
              <Txt ui={ui} variant="label" tone={doneToday ? "primary" : "muted"} style={{ fontVariant: ["tabular-nums"] }}>
                {tc(locale, "c.hygiene.count", { n: doneToday, total: data.items.length })}
              </Txt>
            </View>
            {data.items.map((i) => <TickRow key={i.id} ui={ui} label={pick(i.name, locale)} done={i.done} onPress={() => tick(i.id, !i.done)} />)}
            {error && <ErrorCard ui={ui} />}
          </Card>

          <Card>
            <Txt ui={ui} variant="h3">{tc(locale, "c.hygiene.week")}</Txt>
            <View style={[row, styles.gridRow]}>
              <View style={styles.name} />
              {days.map((d) => (
                <View key={d} style={styles.cell}>
                  <Txt ui={ui} variant="small" tone={d === data.day ? "primary" : "muted"} style={d === data.day ? { fontWeight: "700" } : undefined}>{initial(d, locale)}</Txt>
                </View>
              ))}
            </View>
            {data.items.map((i) => (
              <View
                key={i.id}
                style={[row, styles.gridRow, styles.divider]}
                accessible
                accessibilityLabel={`${pick(i.name, locale)} : ${tc(locale, "c.hygiene.days", { n: i.week.length })}. ${i.week.map((d) => formatDay(d, locale)).join(", ")}`}
              >
                <Txt ui={ui} variant="small" style={styles.name}>{pick(i.name, locale)}</Txt>
                {days.map((d) => (
                  <View key={d} style={styles.cell}>
                    <Dot done={i.week.includes(d)} />
                  </View>
                ))}
              </View>
            ))}
          </Card>
        </>
      )}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: "center", gap: space.sm },
  gridRow: { alignItems: "center", paddingVertical: space.xs },
  divider: { borderTopWidth: 1, borderTopColor: color.line },
  name: { flex: 2.4, paddingEnd: space.xs },
  cell: { flex: 1, alignItems: "center" },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.line, alignItems: "center", justifyContent: "center" },
  dotOn: { backgroundColor: color.primary, borderColor: color.primary },
});
