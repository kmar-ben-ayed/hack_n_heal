import { useState } from "react";
import type { PatientScreenProps } from "@hk/ui";
import { Card, Txt } from "@hk/ui/native";
import type { AlarmsResponse } from "../contracts.js";
import { formatRange } from "../domain/totals.js";
import { goalAmount } from "../domain/units.js";
import { tc } from "../i18n/index.js";
import { ErrorCard, TickRow, useLoad, useUi, ZonePage } from "./parts.js";

/**
 * The doctor's reminders of the day to tick, then the doctor's limits beside what was logged.
 * Facts side by side: the app does not compare them, colour them or judge them.
 */
export function AlarmsScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<AlarmsResponse>(api, "/zone-c/alarms");
  const [error, setError] = useState(false);
  const tick = (reminderId: string, done: boolean) => {
    setError(false);
    api.post("/zone-c/alarms", { reminderId, day: data!.day, done }).then(reload, () => setError(true));
  };
  return (
    <ZonePage ctx={ctx} title="c.alarms.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <>
          <Txt ui={ui} tone="muted">{tc(locale, data.reminders.length ? "c.from-doctor" : "c.alarms.empty")}</Txt>
          {data.reminders.map(({ reminder, done }) => (
            <TickRow key={reminder.id} ui={ui} label={`${reminder.time} · ${reminder.text}`} done={done} onPress={() => tick(reminder.id, !done)} />
          ))}
          {error && <ErrorCard ui={ui} />}
          {data.limits.length > 0 && <Txt ui={ui} variant="h3">{tc(locale, "c.alarms.limits")}</Txt>}
          {data.limits.map((g) => {
            const a = goalAmount(g);
            const unit = a?.nutrient === "kcal" ? "kcal" : "g";
            return (
              <Card key={g.id}>
                <Txt ui={ui} variant="label">{g.text}</Txt>
                {a && <Txt ui={ui}>{`${tc(locale, `c.goals.${g.kind}`)} : ${String(Math.round(a.amount * 10) / 10).replace(".", ",")} ${unit} ${tc(locale, "c.goals.per-day")}`}</Txt>}
                {/* Calories are never shown alone: their total stays on the day's page, beside the other needs. */}
                {a && a.nutrient !== "kcal" && data.totals && data.totals.mealsLogged > 0 && (
                  <Txt ui={ui}>
                    {[
                      `${tc(locale, "c.alarms.logged")} : ${tc(locale, `c.nutrient.${a.nutrient}`)} ${formatRange(data.totals.nutrients[a.nutrient])} ${unit}`,
                      ...(data.totals.incomplete.includes(a.nutrient) ? [tc(locale, "c.today.incomplete")] : []),
                      ...(a.nutrient === "salt" ? [tc(locale, "c.today.salt-note")] : []),
                    ].join(" · ")}
                  </Txt>
                )}
              </Card>
            );
          })}
          {data.limits.length > 0 && <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.alarms.question")}</Txt>}
        </>
      )}
    </ZonePage>
  );
}
