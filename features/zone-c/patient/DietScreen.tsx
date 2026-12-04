import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Card, Txt, type PatientUi } from "@hk/ui/native";
import type { ModuleId } from "@hk/contracts";
import type { ChecklistResponse, DoctorNote, WeekDay } from "../contracts.js";
import { dayOf } from "../domain/day.js";
import { tc } from "../i18n/index.js";
import { MealBoard } from "./MealBoard.js";
import { ErrorCard, formatDate, formatDay, goalLine, goalTitle, TickRow, useLoad, useUi, ZonePage } from "./parts.js";

type Panel = "goals" | "meals";

/** A day as "sam. 28/11", digits 0 to 9 in every language. */
const shortDay = (day: string, locale: PatientUi["locale"]) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN-u-nu-latn", { weekday: "short", day: "2-digit", month: "2-digit" });
/** Rows follow the reading direction; `direction` is pinned so the web page's dir=rtl does not flip them twice. */
const row = (ui: PatientUi) => ({ direction: "ltr" as const, flexDirection: ui.rtl ? ("row-reverse" as const) : ("row" as const) });

/** One count in a day box. Today's open what they count; filled means "something noted", never "good". */
function Pill({ ui, label, n, open, onPress }: { ui: PatientUi; label: string; n: number; open?: boolean; onPress?: () => void }) {
  const body = (
    <>
      <Txt ui={ui} variant="small" tone={n ? "ink" : "muted"} style={{ flex: 1 }}>{label}</Txt>
      <Txt ui={ui} variant="label" tone={n ? "ink" : "muted"} style={{ fontVariant: ["tabular-nums"] }}>{String(n)}</Txt>
      {onPress && <Txt ui={ui} variant="label" tone="primary">{ui.rtl ? "‹" : "›"}</Txt>}
    </>
  );
  const style = [row(ui), styles.pill, n > 0 && styles.pillOn, open && styles.pillOpen];
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: !!open }} accessibilityLabel={`${label} : ${n}`} onPress={onPress} style={({ pressed }) => [...style, { minHeight: ui.minTouch }, pressed && { opacity: 0.8 }]}>
      {body}
    </Pressable>
  ) : (
    <View style={style}>{body}</View>
  );
}

/**
 * The diet page: the week as seven boxes (goals ticked, meals noted), today's boxes opening the day's
 * goals and meals, and everything the doctor said about the diet as a log that stays.
 * Counts only: no nutrient, no score, no judging colour, no streak to lose.
 */
export function DietScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const on = (m: ModuleId) => ctx.enabledModules.includes(m);
  const week = useLoad<WeekDay[]>(api, "/zone-c/week");
  const notes = useLoad<DoctorNote[]>(api, "/zone-c/doctor-notes");
  const checklist = useLoad<ChecklistResponse>(api, on("c.nutrition-checklist") ? "/zone-c/checklist" : null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [tickFailed, setTickFailed] = useState(false);
  const today = dayOf(new Date().toISOString());
  const days = [...(week.data ?? [])].sort((a, b) => a.day.localeCompare(b.day));

  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? null : p));
  const tick = (goalId: string, done: boolean) => {
    setTickFailed(false);
    api.post("/zone-c/checklist", { goalId, day: checklist.data!.day, done }).then(() => {
      void checklist.reload();
      void week.reload();
    }, () => setTickFailed(true));
  };

  return (
    <ZonePage ctx={ctx} title="c.diet.title" ready={!!week.data || week.failed} failed={week.failed && !notes.data} onRetry={week.reload}>
      {week.data && (
        <Card>
          <Txt ui={ui} variant="h3" serif>{tc(locale, "c.week.title")}</Txt>
          <View style={[row(ui), styles.grid]}>
            {days.map((d) => {
              const isToday = d.day === today;
              return (
                <View key={d.day} style={[styles.day, isToday && styles.today, { minWidth: ui.fs(132) }]}>
                  <View accessible accessibilityLabel={formatDay(d.day, locale)}>
                    <Txt ui={ui} variant="label">{shortDay(d.day, locale)}</Txt>
                    {isToday && <Txt ui={ui} variant="small" tone="primary">{tc(locale, "c.diet.today")}</Txt>}
                  </View>
                  {on("c.nutrition-checklist") && (
                    <Pill ui={ui} label={tc(locale, "c.diet.goals")} n={d.goalsDone} open={isToday && panel === "goals"} onPress={isToday ? () => toggle("goals") : undefined} />
                  )}
                  {on("c.meal-log") && (
                    <Pill ui={ui} label={tc(locale, "c.diet.meals")} n={d.meals} open={isToday && panel === "meals"} onPress={isToday ? () => toggle("meals") : undefined} />
                  )}
                </View>
              );
            })}
          </View>
        </Card>
      )}

      {panel === "meals" && <MealBoard ctx={ctx} api={api} onSaved={() => void week.reload()} />}

      {panel === "goals" && checklist.data && (
        <Card>
          <Txt ui={ui} variant="h3" serif>{tc(locale, "c.diet.goals-today")}</Txt>
          {checklist.data.items.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.goals.empty")}</Txt>}
          {checklist.data.items.map(({ goal, done }) => (
            <TickRow key={goal.id} ui={ui} label={[goalTitle(goal, locale), goalLine(goal, locale)].filter(Boolean).join(" · ")} done={done} onPress={() => tick(goal.id, !done)} />
          ))}
          {tickFailed && <ErrorCard ui={ui} />}
        </Card>
      )}

      {notes.data && (
        <Card>
          <Txt ui={ui} variant="h3" serif>{tc(locale, "c.diet.notes")}</Txt>
          {notes.data.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.diet.notes-empty")}</Txt>}
          {notes.data.map((n, i) => (
            <View key={`${n.at}-${n.kind}`} style={[row(ui), styles.note]}>
              <View style={styles.rail}>
                <View style={[styles.dot, i === 0 && styles.dotNew]} />
                {i < notes.data!.length - 1 && <View style={styles.line} />}
              </View>
              <View style={styles.noteBody}>
                <Txt ui={ui} variant="small" tone="muted">{formatDate(n.at, locale)}</Txt>
                <Txt ui={ui} variant="label">{tc(locale, n.kind === "plan" ? "c.diet.plan" : `c.review.${n.kind}`)}</Txt>
                {n.message && <Txt ui={ui}>{`« ${n.message} »`}</Txt>}
              </View>
            </View>
          ))}
        </Card>
      )}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  grid: { flexWrap: "wrap", gap: space.sm },
  day: { flexGrow: 1, flexBasis: 0, gap: space.xs, padding: space.sm, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, backgroundColor: color.surface },
  today: { borderColor: color.primary, borderWidth: 2 },
  pill: { alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, paddingVertical: space.xxs, borderRadius: 999, borderWidth: 1, borderColor: color.line },
  pillOn: { backgroundColor: color.primarySoft, borderColor: color.primarySoft },
  pillOpen: { borderColor: color.primary },
  note: { alignItems: "stretch", gap: space.sm },
  rail: { width: 14, alignItems: "center" },
  dot: { width: 10, height: 10, marginTop: 5, borderRadius: 5, backgroundColor: color.line },
  dotNew: { backgroundColor: color.accent },
  line: { flex: 1, width: 2, backgroundColor: color.line },
  noteBody: { flex: 1, gap: space.xxs, paddingBottom: space.md },
});
