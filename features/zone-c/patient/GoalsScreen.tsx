import { StyleSheet, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Card, Tag, Txt, type PatientUi } from "@hk/ui/native";
import type { Goal, GoalsResponse, MealTime } from "../contracts.js";
import { dayOf } from "../domain/day.js";
import { tc } from "../i18n/index.js";
import { formatDay, goalTitle, ReviewCard, useLoad, useUi, Wrap, ZonePage } from "./parts.js";

const isLimit = (g: Goal) => g.kind === "max" || g.kind === "min";
const number = (n: number, ui: PatientUi) => (ui.locale === "fr" ? String(n).replace(".", ",") : String(n));
/** Rows follow the reading direction; `direction` is pinned so the web page's dir=rtl does not flip them twice. */
const row = (ui: PatientUi) => ({ direction: "ltr" as const, flexDirection: ui.rtl ? ("row-reverse" as const) : ("row" as const) });

/** One limit: the nutrient, the doctor's number in large, its unit and "maximum / minimum per day". No colour judges it. */
function LimitTile({ ui, goal }: { ui: PatientUi; goal: Goal }) {
  const { locale } = ui;
  const title = goalTitle(goal, locale);
  const kind = `${tc(locale, `c.goals.${goal.kind}`)} ${tc(locale, "c.goals.per-day")}`;
  const has = goal.amount !== undefined && !!goal.unit;
  const unit = has ? tc(locale, `c.unit.${goal.unit!}`) : "";
  return (
    <View
      accessible
      accessibilityLabel={has ? `${title} : ${kind}, ${number(goal.amount!, ui)} ${unit}` : `${title} : ${tc(locale, "c.goals.hidden")}`}
      style={[styles.tile, { minWidth: ui.fs(150) }]}
    >
      <View style={[row(ui), styles.tileHead]}>
        {/* ≤ for a maximum, ≥ for a minimum: the same sign in every language. */}
        <View style={[styles.badge, { width: ui.fs(36), height: ui.fs(36) }]}>
          <Txt ui={ui} variant="h3" serif>{goal.kind === "max" ? "≤" : "≥"}</Txt>
        </View>
        <Txt ui={ui} variant="label">{title}</Txt>
      </View>
      {has ? (
        <>
          <View style={[row(ui), styles.amount]}>
            <Txt ui={ui} variant="display">{number(goal.amount!, ui)}</Txt>
            <Txt ui={ui}>{unit}</Txt>
          </View>
          <Txt ui={ui} variant="small" tone="muted">{kind}</Txt>
        </>
      ) : (
        <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.goals.hidden")}</Txt>
      )}
    </View>
  );
}

/** The doctor's meal times as a day line, earliest first. */
function MealDay({ ui, times }: { ui: PatientUi; times: MealTime[] }) {
  const sorted = [...times].sort((a, b) => a.time.localeCompare(b.time));
  return (
    <Card>
      <Txt ui={ui} variant="h3" serif>{tc(ui.locale, "c.goals.meal-times")}</Txt>
      {sorted.map((m, i) => (
        <View key={m.slot} style={[row(ui), styles.step]} accessible accessibilityLabel={`${tc(ui.locale, `c.meal.${m.slot}`)} : ${m.time}`}>
          <Txt ui={ui} variant="h3" serif style={{ minWidth: ui.fs(64), fontVariant: ["tabular-nums"] }}>{m.time}</Txt>
          <View style={styles.rail}>
            <View style={styles.dot} />
            {i < sorted.length - 1 && <View style={styles.line} />}
          </View>
          <Txt ui={ui} variant="label" style={{ flex: 1 }}>{tc(ui.locale, `c.meal.${m.slot}`)}</Txt>
        </View>
      ))}
    </Card>
  );
}

/**
 * The doctor's plan, put forward: a summary card, the limits as tiles, the doctor's own words, the
 * meal times as a day line. Everything is the doctor's: the app adds nothing and judges nothing.
 */
export function GoalsScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<GoalsResponse>(api, "/zone-c/goals");
  const limits = data?.goals.filter(isLimit) ?? [];
  const advice = data?.goals.filter((g) => !isLimit(g)) ?? [];
  const empty = data && data.goals.length === 0 && !data.remarks && data.mealTimes.length === 0;
  const summary = [
    ...(limits.length ? [tc(locale, "c.goals.summary-limits", { n: limits.length })] : []),
    ...(data?.mealTimes.length ? [tc(locale, "c.goals.summary-times", { n: data.mealTimes.length })] : []),
  ].join(" · ");

  return (
    <ZonePage ctx={ctx} title="c.goals.title" ready={!!data} failed={failed} onRetry={reload}>
      {data?.lastReview && <ReviewCard ui={ui} review={data.lastReview} />}
      {empty && <Txt ui={ui} tone="muted">{tc(locale, "c.goals.empty")}</Txt>}
      {data && !empty && (
        <>
          <Card tone="primary">
            <Txt ui={ui} variant="h2" serif tone="onPrimary">{tc(locale, "c.goals.plan-title")}</Txt>
            {data.updatedAt && <Txt ui={ui} tone="onPrimary">{tc(locale, "c.goals.updated", { date: formatDay(dayOf(data.updatedAt), locale) })}</Txt>}
            {summary !== "" && <Txt ui={ui} variant="label" tone="onPrimary">{summary}</Txt>}
          </Card>

          {limits.length > 0 && (
            <>
              <Txt ui={ui} variant="h3" serif>{tc(locale, "c.goals.limits")}</Txt>
              <Wrap ui={ui}>{limits.map((g) => <LimitTile key={g.id} ui={ui} goal={g} />)}</Wrap>
            </>
          )}

          {data.remarks && (
            <Card tone="accent">
              <Txt ui={ui} variant="h3" serif>{tc(locale, "c.goals.remarks")}</Txt>
              <Txt ui={ui}>{`« ${data.remarks} »`}</Txt>
              {data.updatedAt && <Txt ui={ui} variant="small" tone="inkSoft">{`— ${tc(locale, "c.goals.updated", { date: formatDay(dayOf(data.updatedAt), locale) })}`}</Txt>}
            </Card>
          )}

          {advice.length > 0 && (
            <Card>
              <Txt ui={ui} variant="h3" serif>{tc(locale, "c.goals.advice")}</Txt>
              {advice.map((g) => (
                <View key={g.id} style={[row(ui), styles.advice]}>
                  <Tag ui={ui} text={tc(locale, `c.goals.${g.kind}`)} />
                  <Txt ui={ui} style={{ flex: 1 }}>{g.text}</Txt>
                </View>
              ))}
            </Card>
          )}

          {data.mealTimes.length > 0 && <MealDay ui={ui} times={data.mealTimes} />}

          <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.goals.question")}</Txt>
        </>
      )}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  tile: { flexGrow: 1, flexBasis: 0, gap: space.xs, padding: space.md, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, backgroundColor: color.surface },
  tileHead: { alignItems: "center", gap: space.sm },
  badge: { alignItems: "center", justifyContent: "center", borderRadius: 999, backgroundColor: color.accentSoft },
  amount: { alignItems: "baseline", gap: space.xs, flexWrap: "wrap" },
  advice: { alignItems: "center", gap: space.sm },
  step: { alignItems: "stretch", gap: space.sm, minHeight: 48 },
  rail: { width: 16, alignItems: "center" },
  dot: { width: 12, height: 12, marginTop: 8, borderRadius: 6, backgroundColor: color.accent },
  line: { flex: 1, width: 2, backgroundColor: color.line },
});
