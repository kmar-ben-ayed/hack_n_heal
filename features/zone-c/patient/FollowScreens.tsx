import { useState } from "react";
import { type PatientScreenProps } from "@hk/ui";
import { Button, Card, Tag, Txt } from "@hk/ui/native";
import { ActivityKind, type ActivityInput, type FoodList, type ChecklistResponse, type Goal, type HygieneResponse, type LastReview, type LocalText, type WeatherResponse } from "../contracts.js";
import { atTunisianHour, dayBefore, dayOf } from "../domain/day.js";
import { formatRange } from "../domain/totals.js";
import { pick, tc } from "../i18n/index.js";
import { Chip, ErrorCard, formatDate, ReviewCard, TickRow, useLoad, useUi, Wrap, ZonePage } from "./parts.js";

/** The doctor's goals, as written. Read-only. */
export function GoalsScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { data, failed, reload } = useLoad<{ goals: Goal[]; lastReview: LastReview | null }>(api, "/zone-c/goals");
  return (
    <ZonePage ctx={ctx} title="c.goals.title" ready={!!data} failed={failed} onRetry={reload}>
      {data?.lastReview && <ReviewCard ui={ui} review={data.lastReview} />}
      {data?.goals.length === 0 && <Txt ui={ui} tone="muted">{tc(ui.locale, "c.goals.empty")}</Txt>}
      {data?.goals.map((g) => (
        <Card key={g.id}>
          <Tag ui={ui} text={tc(ui.locale, `c.goals.${g.kind}`)} />
          <Txt ui={ui} variant="label">{g.text}</Txt>
          {g.amount !== undefined && g.nutrient && (
            <Txt ui={ui}>{`${tc(ui.locale, `c.nutrient.${g.nutrient}`)} : ${String(g.amount).replace(".", ",")} ${g.unit} ${tc(ui.locale, "c.goals.per-day")}`}</Txt>
          )}
          <Txt ui={ui} variant="small" tone="muted">{tc(ui.locale, "c.from-doctor")}</Txt>
        </Card>
      ))}
    </ZonePage>
  );
}

/** One line per doctor's goal, nothing else. */
export function ChecklistScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { data, failed, reload } = useLoad<ChecklistResponse>(api, "/zone-c/checklist");
  const [error, setError] = useState(false);
  const tick = (goalId: string, done: boolean) => {
    setError(false);
    api.post("/zone-c/checklist", { goalId, day: data!.day, done }).then(reload, () => setError(true));
  };
  return (
    <ZonePage ctx={ctx} title="c.checklist.title" ready={!!data} failed={failed} onRetry={reload}>
      <Txt ui={ui} tone="muted">{tc(ui.locale, data?.items.length ? "c.from-doctor" : "c.goals.empty")}</Txt>
      {data?.items.map(({ goal, done }) => <TickRow key={goal.id} ui={ui} label={goal.text} done={done} onPress={() => tick(goal.id, !done)} />)}
      {error && <ErrorCard ui={ui} />}
    </ZonePage>
  );
}

export function HygieneScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { data, failed, reload } = useLoad<HygieneResponse>(api, "/zone-c/hygiene");
  const [error, setError] = useState(false);
  const tick = (itemId: string, done: boolean) => {
    setError(false);
    api.post("/zone-c/hygiene", { itemId, day: data!.day, done }).then(reload, () => setError(true));
  };
  return (
    <ZonePage ctx={ctx} title="c.hygiene.title" ready={!!data} failed={failed} onRetry={reload}>
      {data?.items.map((i) => <TickRow key={i.id} ui={ui} label={pick(i.name, ui.locale)} done={i.done} onPress={() => tick(i.id, !i.done)} />)}
      {error && <ErrorCard ui={ui} />}
    </ZonePage>
  );
}

const MINUTES = [10, 20, 30, 45, 60];
const HOURS_AGO = [0, 1, 2, 4];
/** "Yesterday": dated at 18:00, Tunisian time. Only the day matters to the doctor's day-by-day view. */
const YESTERDAY = -1;
const doneAt = (hoursAgo: number) =>
  hoursAgo === YESTERDAY ? atTunisianHour(dayBefore(dayOf(new Date().toISOString())), 18) : new Date(Date.now() - hoursAgo * 3_600_000).toISOString();

export function ActivityScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<(ActivityInput & { entryId: string })[]>(api, "/zone-c/activity");
  const [kind, setKind] = useState<ActivityInput["kind"]>("walk");
  const [minutes, setMinutes] = useState(20);
  const [hoursAgo, setHoursAgo] = useState(0);
  const young = ctx.patient.ageBand === "child" || ctx.patient.ageBand === "teen";
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"saved" | "error" | null>(null);

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      await api.post("/zone-c/activity", { doneAt: doneAt(hoursAgo), kind, minutes } satisfies ActivityInput);
      setNotice("saved");
      setHoursAgo(0);
      void reload();
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ZonePage ctx={ctx} title="c.activity.title" ready={!!data} failed={failed} onRetry={reload}>
      <Wrap ui={ui}>{ActivityKind.options.map((k) => <Chip key={k} ui={ui} label={tc(locale, `c.activity.${k}`)} on={kind === k} onPress={() => setKind(k)} />)}</Wrap>
      <Txt ui={ui} variant="label">{tc(locale, "c.activity.minutes")}</Txt>
      <Wrap ui={ui}>{MINUTES.map((m) => <Chip key={m} ui={ui} label={`${m} ${tc(locale, "c.unit.min")}`} on={minutes === m} onPress={() => setMinutes(m)} />)}</Wrap>
      {!young && (
        <>
          <Txt ui={ui} variant="label">{tc(locale, "c.meal.eaten-at")}</Txt>
          <Wrap ui={ui}>
            {[...HOURS_AGO, YESTERDAY].map((h) => (
              <Chip key={h} ui={ui} label={h === YESTERDAY ? tc(locale, "c.meal.yesterday") : h ? tc(locale, "c.meal.ago", { h }) : tc(locale, "c.meal.now")} on={hoursAgo === h} onPress={() => setHoursAgo(h)} />
            ))}
          </Wrap>
        </>
      )}
      <Button ui={ui} label={tc(locale, "c.save")} onPress={save} busy={busy} />
      {notice === "saved" && <Txt ui={ui} accessibilityRole="alert">{tc(locale, "c.saved")}</Txt>}
      {notice === "error" && <ErrorCard ui={ui} />}
      <Txt ui={ui} variant="h3">{tc(locale, "c.activity.mine")}</Txt>
      {data?.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.activity.empty")}</Txt>}
      {data?.map((a) => <Txt key={a.entryId} ui={ui}>{`${formatDate(a.doneAt, locale)} · ${tc(locale, `c.activity.${a.kind}`)} · ${a.minutes} ${tc(ui.locale, "c.unit.min")}`}</Txt>)}
    </ZonePage>
  );
}

/** Tips about the doctor's goals, then the same goals as Tunisian foods from the food table. */
export function TipsScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<LocalText[]>(api, "/zone-c/tips");
  const lists = useLoad<FoodList[]>(api, "/zone-c/food-lists");
  return (
    <ZonePage ctx={ctx} title="c.tips.title" ready={!!data} failed={failed} onRetry={reload}>
      {data?.length === 0 && !lists.data?.length && <Txt ui={ui} tone="muted">{tc(locale, "c.tips.empty")}</Txt>}
      {data?.map((tip) => <Card key={tip.fr}><Txt ui={ui}>{pick(tip, locale)}</Txt></Card>)}
      {!!lists.data?.length && <Txt ui={ui} variant="h3">{tc(locale, "c.lists.title")}</Txt>}
      {lists.data?.map((l) => (
        <Card key={l.nutrient}>
          <Txt ui={ui} variant="label">{tc(locale, "c.lists.nutrient", { nutrient: tc(locale, `c.nutrient.${l.nutrient}`) })}</Txt>
          {l.foods.map((f) => (
            <Txt key={f.id} ui={ui}>
              {f.amount ? `${pick(f.name, locale)} · 1 ${tc(locale, `c.measure.${f.measure}`)} : ${formatRange(f.amount)} g` : pick(f.name, locale)}
            </Txt>
          ))}
        </Card>
      ))}
      {!!lists.data?.length && <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.lists.note")}</Txt>}
    </ZonePage>
  );
}

/** At most one card a day, for the reminders the doctor switched on. */
export function WeatherScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { data, failed, reload } = useLoad<WeatherResponse>(api, "/zone-c/weather");
  return (
    <ZonePage ctx={ctx} title="c.weather.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <Card>
          {data.status === "card" ? (
            <>
              {data.kinds.map((k) => <Txt key={k} ui={ui} variant="h3">{tc(ui.locale, `c.weather.${k}`)}</Txt>)}
              {data.advice.map((a) => <Txt key={a.fr} ui={ui}>{pick(a, ui.locale)}</Txt>)}
            </>
          ) : (
            <Txt ui={ui} tone="muted">{tc(ui.locale, `c.weather.${data.status}`)}</Txt>
          )}
        </Card>
      )}
    </ZonePage>
  );
}
