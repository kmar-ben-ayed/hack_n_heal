import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Txt, type PatientUi } from "@hk/ui/native";
import { Nutrient, type Goal, type SaltSource, type TodayResponse, type Totals, type WeekDay } from "../contracts.js";
import { formatRange } from "../domain/totals.js";
import { goalAmount } from "../domain/units.js";
import { tc } from "../i18n/index.js";
import { formatDay, ReviewCard, useLoad, useUi, Wrap, ZonePage } from "./parts.js";

const unit = (n: Nutrient) => (n === "kcal" ? "kcal" : "g");
const ENERGY: Nutrient[] = ["kcal", "carbs", "protein", "fat"];
const round = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** A day as "lun. 30/11", digits 0 to 9 in every language. */
const shortDay = (day: string, locale: PatientUi["locale"]) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN-u-nu-latn", { weekday: "short", day: "2-digit", month: "2-digit" });

/**
 * The last seven days as seven small boxes, oldest first: counts of what was noted, in words.
 * No nutrient, no score, no colour, no streak to lose.
 */
function WeekCard({ ui, week }: { ui: PatientUi; week: WeekDay[] }) {
  const { locale } = ui;
  const days = [...week].sort((a, b) => a.day.localeCompare(b.day));
  return (
    <Card>
      <Txt ui={ui} variant="h3">{tc(locale, "c.week.title")}</Txt>
      <Wrap ui={ui}>
        {days.map((d) => {
          const short = [
            ...(d.meals ? [tc(locale, "c.week.box-meals", { n: d.meals })] : []),
            ...(d.activityMinutes ? [tc(locale, "c.week.box-activity", { n: d.activityMinutes })] : []),
            ...(d.goalsDone ? [tc(locale, "c.week.box-goals", { n: d.goalsDone })] : []),
          ];
          const long = [
            ...(d.meals ? [tc(locale, "c.week.meals", { n: d.meals })] : []),
            ...(d.activityMinutes ? [tc(locale, "c.week.activity", { n: d.activityMinutes })] : []),
            ...(d.goalsDone ? [tc(locale, "c.week.goals", { n: d.goalsDone })] : []),
          ];
          return (
            <View key={d.day} accessible accessibilityLabel={`${formatDay(d.day, locale)} : ${long.join(", ") || tc(locale, "c.week.none")}`} style={[styles.day, { minWidth: ui.fs(84) }]}>
              <Txt ui={ui} variant="label">{shortDay(d.day, locale)}</Txt>
              {short.length ? short.map((p) => <Txt key={p} ui={ui} variant="small">{p}</Txt>) : <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.week.box-none")}</Txt>}
            </View>
          );
        })}
      </Wrap>
    </Card>
  );
}

/** What was logged today beside the doctor's goals. Facts only: no colour or word judges a value. */
export function TodayScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<TodayResponse>(api, "/zone-c/today");
  const week = useLoad<WeekDay[]>(api, "/zone-c/week");
  return (
    <ZonePage ctx={ctx} title="c.today.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <>
          {data.lastReview && <ReviewCard ui={ui} review={data.lastReview} />}
          <Card>
            <Txt ui={ui} variant="h3">{tc(locale, "c.today.meals", { n: data.mealsLogged })}</Txt>
            {data.totals ? <Estimates ui={ui} totals={data.totals} goals={data.goals} /> : data.mealsLogged > 0 && <Txt ui={ui}>{tc(locale, "c.today.child")}</Txt>}
          </Card>
          {week.data && <WeekCard ui={ui} week={week.data} />}
        </>
      )}
    </ZonePage>
  );
}

function Estimates({ ui, totals, goals }: { ui: PatientUi; totals: Totals; goals: Goal[] }) {
  const { locale } = ui;
  const [all, setAll] = useState(false);
  if (totals.mealsLogged === 0) return null;
  const limits = goals.flatMap((g) => {
    const a = goalAmount(g);
    return a ? [{ ...a, kind: g.kind as "max" | "min" }] : [];
  });
  const sources = Object.entries(totals.saltSources) as [SaltSource, number][];
  const limited = Nutrient.options.filter((n) => limits.some((l) => l.nutrient === n));
  // What the doctor set a limit on comes first. Calories are never shown alone: with them come the
  // nutrients that make them up. With no limit set, everything is shown.
  const first = limited.length === 0 ? Nutrient.options : Nutrient.options.filter((n) => limited.includes(n) || (limited.includes("kcal") && ENERGY.includes(n)));
  const shown = all ? Nutrient.options : first;
  const hidden = Nutrient.options.length - first.length;
  return (
    <>
      <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.today.estimate")}</Txt>
      {shown.map((n) => (
        <Txt key={n} ui={ui}>
          {[
            `${tc(locale, `c.nutrient.${n}`)} : ${formatRange(totals.nutrients[n])} ${unit(n)}`,
            ...(totals.incomplete.includes(n) ? [tc(locale, "c.today.incomplete")] : []),
            ...limits.filter((l) => l.nutrient === n).map((l) => `${tc(locale, "c.from-doctor")} : ${tc(locale, `c.goals.${l.kind}`)} ${round(l.amount)} ${unit(n)}`),
          ].join(" · ")}
        </Txt>
      ))}
      {hidden > 0 && <Button ui={ui} variant="ghost" label={all ? tc(locale, "c.today.see-less") : tc(locale, "c.today.see-all", { n: hidden })} onPress={() => setAll((v) => !v)} />}
      {totals.unknownItems > 0 && <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.today.unknown")}</Txt>}
      <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.today.salt-note")}</Txt>
      {(sources.length > 0 || totals.saltAddedAtTable > 0) && (
        <>
          <Txt ui={ui} variant="label">{tc(locale, "c.today.salt-sources")}</Txt>
          {sources.map(([s, k]) => <Txt key={s} ui={ui}>{`${tc(locale, `c.salt.${s}`)} ${tc(locale, "c.today.times", { n: round(k) })}`}</Txt>)}
          {totals.saltAddedAtTable > 0 && <Txt ui={ui}>{`${tc(locale, "c.salt.table")} ${tc(locale, "c.today.times", { n: totals.saltAddedAtTable })}`}</Txt>}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  day: { gap: space.xxs, padding: space.sm, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, backgroundColor: color.surface },
});
