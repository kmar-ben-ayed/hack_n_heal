import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Icon, Txt } from "@hk/ui/native";
import { ActivityKind, type ActivityInput, type ChecklistResponse, type GoalsResponse, type HygieneResponse } from "../contracts.js";
import { atTunisianHour, dayBefore, dayOf } from "../domain/day.js";
import { pick, tc } from "../i18n/index.js";
import { Chip, ErrorCard, formatDate, goalLine, goalTitle, ReviewCard, rowDirection, TickRow, useLoad, useUi, Wrap, ZonePage } from "./parts.js";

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
      <Txt ui={ui} variant="h3" serif>{tc(locale, "c.activity.mine")}</Txt>
      {data?.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.activity.empty")}</Txt>}
      {data?.map((a) => (
        <View key={a.entryId} style={[styles.logRow, { flexDirection: rowDirection(ui) }]}>
          <View style={styles.logIcon}>
            <Icon name="pulse" color={color.primary} size={18} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt ui={ui} variant="label">{tc(locale, `c.activity.${a.kind}`)}</Txt>
            <Txt ui={ui} variant="small" tone="muted">{formatDate(a.doneAt, locale)}</Txt>
          </View>
          <View style={styles.minutes}>
            <Txt ui={ui} variant="label" tone="onPrimary">{`${a.minutes} ${tc(ui.locale, "c.unit.min")}`}</Txt>
          </View>
        </View>
      ))}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  logRow: { alignItems: "center", gap: space.sm, padding: space.sm, borderRadius: radius.sheet - 4, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  logIcon: { width: 40, height: 40, borderRadius: radius.control, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft },
  minutes: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.primary },
});
