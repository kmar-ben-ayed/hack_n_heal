import type { PatientScreenProps } from "@hk/ui";
import { Card, Txt, type PatientUi } from "@hk/ui/native";
import { Nutrient, type Goal, type SaltSource, type TodayResponse, type Totals, type WeekDay } from "../contracts.js";
import { formatRange } from "../domain/totals.js";
import { goalAmount } from "../domain/units.js";
import { tc } from "../i18n/index.js";
import { formatDay, ReviewCard, useLoad, useUi, ZonePage } from "./parts.js";

const unit = (n: Nutrient) => (n === "kcal" ? "kcal" : "g");
const round = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** The last seven days as counts of what was noted: no nutrient, no score, no streak to lose. */
function WeekCard({ ui, week }: { ui: PatientUi; week: WeekDay[] }) {
  const { locale } = ui;
  return (
    <Card>
      <Txt ui={ui} variant="h3">{tc(locale, "c.week.title")}</Txt>
      {week.map((d) => {
        const parts = [
          ...(d.meals ? [tc(locale, "c.week.meals", { n: d.meals })] : []),
          ...(d.activityMinutes ? [tc(locale, "c.week.activity", { n: d.activityMinutes })] : []),
          ...(d.goalsDone ? [tc(locale, "c.week.goals", { n: d.goalsDone })] : []),
        ];
        return <Txt key={d.day} ui={ui} tone={parts.length ? "ink" : "muted"}>{`${formatDay(d.day, locale)} : ${parts.join(" · ") || tc(locale, "c.week.none")}`}</Txt>;
      })}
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
  if (totals.mealsLogged === 0) return null;
  const limits = goals.flatMap((g) => {
    const a = goalAmount(g);
    return a ? [{ ...a, kind: g.kind as "max" | "min" }] : [];
  });
  const sources = Object.entries(totals.saltSources) as [SaltSource, number][];
  return (
    <>
      <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.today.estimate")}</Txt>
      {/* Every nutrient together: calories are never shown alone. */}
      {Nutrient.options.map((n) => (
        <Txt key={n} ui={ui}>
          {[
            `${tc(locale, `c.nutrient.${n}`)} : ${formatRange(totals.nutrients[n])} ${unit(n)}`,
            ...(totals.incomplete.includes(n) ? [tc(locale, "c.today.incomplete")] : []),
            ...limits.filter((l) => l.nutrient === n).map((l) => `${tc(locale, "c.from-doctor")} : ${tc(locale, `c.goals.${l.kind}`)} ${round(l.amount)} ${unit(n)}`),
          ].join(" · ")}
        </Txt>
      ))}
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
