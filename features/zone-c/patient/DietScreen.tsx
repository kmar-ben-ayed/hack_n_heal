import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Card, Txt, type PatientUi } from "@hk/ui/native";
import type { ModuleId } from "@hk/contracts";
import type { ChecklistResponse, DoctorNote, WeekDay } from "../contracts.js";
import { dayOf } from "../domain/day.js";
import { tc } from "../i18n/index.js";
import { MealBoard } from "./MealBoard.js";
import { ErrorCard, formatDate, formatDay, goalLine, goalTitle, rowDirection, TickRow, useLoad, useUi, ZonePage } from "./parts.js";

/** "lun", digits 0 to 9 in every language. */
const weekday = (day: string, locale: PatientUi["locale"]) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN-u-nu-latn", { weekday: "short" }).replace(".", "");

/**
 * The diet page: the doctor's goals for today at the top, the week as a strip of dates (a dot under each
 * day with a meal noted), today's meals, and everything the doctor said about the diet as a log that stays.
 * Counts only: no nutrient, no score, no judging colour, no streak to lose.
 */
export function DietScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const on = (m: ModuleId) => ctx.enabledModules.includes(m);
  const week = useLoad<WeekDay[]>(api, "/zone-c/week");
  const notes = useLoad<DoctorNote[]>(api, "/zone-c/doctor-notes");
  const checklist = useLoad<ChecklistResponse>(api, on("c.nutrition-checklist") ? "/zone-c/checklist" : null);
  const [tickFailed, setTickFailed] = useState(false);
  const today = dayOf(new Date().toISOString());
  const days = [...(week.data ?? [])].sort((a, b) => a.day.localeCompare(b.day));
  const row = { flexDirection: rowDirection(ui) } as const;
  const goals = checklist.data?.items ?? [];
  const goalsDone = goals.filter((g) => g.done).length;

  const tick = (goalId: string, done: boolean) => {
    setTickFailed(false);
    api.post("/zone-c/checklist", { goalId, day: checklist.data!.day, done }).then(() => void checklist.reload(), () => setTickFailed(true));
  };

  return (
    <ZonePage ctx={ctx} title="c.diet.title" ready={!!week.data || week.failed} failed={week.failed && !notes.data} onRetry={week.reload}>
      {checklist.data && (
        <Card style={styles.goals}>
          <View style={[row, styles.goalsHead]}>
            <Txt ui={ui} variant="h2" serif style={{ flex: 1 }}>{tc(locale, "c.diet.goals-today")}</Txt>
            {goals.length > 0 && (
              <Txt ui={ui} variant="label" tone={goalsDone ? "primary" : "muted"} style={{ fontVariant: ["tabular-nums"] }}>{`${goalsDone}/${goals.length}`}</Txt>
            )}
          </View>
          {goals.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.goals.empty")}</Txt>}
          {goals.map(({ goal, done }) => (
            <TickRow key={goal.id} ui={ui} label={[goalTitle(goal, locale), goalLine(goal, locale)].filter(Boolean).join(" · ")} done={done} onPress={() => tick(goal.id, !done)} />
          ))}
          {tickFailed && <ErrorCard ui={ui} />}
        </Card>
      )}

      {week.data && (
        <View style={{ gap: space.sm }}>
          <Txt ui={ui} variant="h3" serif>{tc(locale, "c.week.title")}</Txt>
          {/* Seven date pills, today dark, a dot under each day with a meal noted. */}
          <View style={[row, styles.strip]}>
            {days.map((d) => {
              const isToday = d.day === today;
              return (
                <View
                  key={d.day}
                  style={[styles.pill, isToday && styles.pillToday]}
                  accessible
                  accessibilityLabel={`${formatDay(d.day, locale)} : ${d.meals} ${tc(locale, "c.diet.meals")}`}
                >
                  <Txt ui={ui} variant="small" tone={isToday ? "onPrimary" : "muted"} center style={{ fontSize: ui.fs(12) }}>{weekday(d.day, locale)}</Txt>
                  <Txt ui={ui} variant="h3" tone={isToday ? "onPrimary" : "ink"} center serif>{d.day.slice(8, 10)}</Txt>
                  <View style={[styles.dot, d.meals > 0 && { backgroundColor: isToday ? color.accent : color.primary }]} />
                </View>
              );
            })}
          </View>
        </View>
      )}

      {on("c.meal-log") && <MealBoard ctx={ctx} api={api} onSaved={() => void week.reload()} />}

      {notes.data && (
        <Card>
          <Txt ui={ui} variant="h3" serif>{tc(locale, "c.diet.notes")}</Txt>
          {notes.data.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.diet.notes-empty")}</Txt>}
          {notes.data.map((n, i) => (
            <View key={`${n.at}-${n.kind}`} style={[row, styles.note]}>
              <View style={styles.rail}>
                <View style={[styles.noteDot, i === 0 && styles.noteDotNew]} />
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
  goals: { borderWidth: 2, borderColor: color.primary },
  goalsHead: { alignItems: "center", gap: space.sm },
  strip: { gap: 6 },
  pill: { flex: 1, alignItems: "center", gap: 2, paddingVertical: space.sm, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  pillToday: { backgroundColor: color.primary, borderColor: color.primary, transform: [{ scale: 1.06 }] },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 2, backgroundColor: "transparent" },
  note: { alignItems: "stretch", gap: space.sm },
  rail: { width: 14, alignItems: "center" },
  noteDot: { width: 10, height: 10, marginTop: 5, borderRadius: 5, backgroundColor: color.line },
  noteDotNew: { backgroundColor: color.accent },
  line: { flex: 1, width: 2, backgroundColor: color.line },
  noteBody: { flex: 1, gap: space.xxs, paddingBottom: space.md },
});
