import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, StyleSheet, Switch, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Txt, type PatientUi } from "@hk/ui/native";
import type { AlarmsResponse, Reminder } from "../contracts.js";
import { tc } from "../i18n/index.js";
import { ErrorCard, useLoad, useUi, ZonePage } from "./parts.js";
import { loadSwitchedOff, saveSwitchedOff, startRingtone } from "./ringtone.js";

const SNOOZE_MS = 5 * 60_000;
const TEST_ID = "test";
const pad = (n: number) => String(n).padStart(2, "0");
/** The phone's clock, "07:30" (the patient's phone is on Tunisian time). */
const clockNow = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Rows follow the reading direction; `direction` is pinned so the web page's dir=rtl does not flip them twice. */
const row = (ui: PatientUi) => ({ direction: "ltr" as const, flexDirection: ui.rtl ? ("row-reverse" as const) : ("row" as const) });

/** "2 h 15 min", "15 min". */
const duration = (min: number, ui: PatientUi) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : "", m || !h ? `${m} ${tc(ui.locale, "c.unit.min")}` : ""].filter(Boolean).join(" ");
};

/** The alarm ringing, full screen: the time, the doctor's words, and three answers. */
function Ringing({ ui, reminder, onDone, onSnooze, onStop }: { ui: PatientUi; reminder: Reminder; onDone: () => void; onSnooze: () => void; onStop: () => void }) {
  const { locale } = ui;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    const stop = startRingtone();
    return () => {
      loop.stop();
      stop();
    };
  }, [pulse]);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] });
  return (
    <Modal visible animationType="fade" onRequestClose={onStop}>
      <View style={styles.ringing} accessibilityViewIsModal accessibilityLiveRegion="assertive">
        <Txt ui={ui} variant="label" tone="onPrimary">{tc(locale, "c.alarms.from")}</Txt>
        <View style={styles.bell}>
          <Animated.View style={[styles.wave, { transform: [{ scale }], opacity }]} />
          <View style={styles.face}>
            <Txt ui={ui} variant="display" tone="onPrimary" style={styles.bigTime}>{reminder.time}</Txt>
          </View>
        </View>
        <Txt ui={ui} variant="h2" serif tone="onPrimary" style={{ textAlign: "center" }}>{reminder.text}</Txt>
        <View style={styles.answers}>
          <Button ui={ui} variant="secondary" label={tc(locale, "c.alarms.did")} onPress={onDone} />
          <Pressable accessibilityRole="button" onPress={onSnooze} style={[styles.outline, { minHeight: ui.minTouch }]}>
            <Txt ui={ui} variant="label" tone="onPrimary">{tc(locale, "c.alarms.snooze")}</Txt>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onStop} style={[styles.plain, { minHeight: ui.minTouch }]}>
            <Txt ui={ui} variant="label" tone="onPrimary">{tc(locale, "c.alarms.stop")}</Txt>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/**
 * The doctor's reminders as a clock app's alarms: the time large, the doctor's words, a switch.
 * At the time, the alarm rings full screen until the patient answers; "done" is sent to the doctor.
 * The app rings while it is open: it has no background notification yet.
 */
export function AlarmsScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<AlarmsResponse>(api, "/zone-c/alarms");
  const [off, setOff] = useState<Set<string>>(loadSwitchedOff);
  const [now, setNow] = useState(clockNow);
  const [ringing, setRinging] = useState<Reminder | null>(null);
  const [error, setError] = useState(false);
  const rung = useRef(new Set<string>());
  const snoozed = useRef(new Map<string, number>());

  // Every few seconds: the clock moves, and an alarm due now (or back from a snooze) rings.
  useEffect(() => {
    const check = () => {
      const t = clockNow();
      setNow(t);
      if (!data || ringing) return;
      for (const { reminder, done } of data.reminders) {
        if (done || off.has(reminder.id)) continue;
        const key = `${data.day}-${reminder.id}`;
        const back = (snoozed.current.get(reminder.id) ?? Infinity) <= Date.now();
        if (back || (reminder.time === t && !rung.current.has(key))) {
          rung.current.add(key);
          snoozed.current.delete(reminder.id);
          setRinging(reminder);
          return;
        }
      }
    };
    check();
    const timer = setInterval(check, 5_000);
    return () => clearInterval(timer);
  }, [data, ringing, off]);

  const setDone = (reminderId: string, done: boolean) => {
    setError(false);
    api.post("/zone-c/alarms", { reminderId, day: data!.day, done }).then(reload, () => setError(true));
  };
  const toggle = (id: string, on: boolean) =>
    setOff((cur) => {
      const next = new Set(cur);
      if (on) next.delete(id);
      else next.add(id);
      saveSwitchedOff(next);
      return next;
    });

  const active = (data?.reminders ?? []).filter(({ reminder }) => !off.has(reminder.id));
  const waits = active.map(({ reminder, done }) => {
    const m = minutesOf(reminder.time) - minutesOf(now);
    // Done today, or already past: it rings again tomorrow.
    return done || m <= 0 ? m + 24 * 60 : m;
  });
  const next = waits.length ? Math.min(...waits) : null;

  return (
    <ZonePage ctx={ctx} title="c.alarms.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && data.reminders.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.alarms.empty")}</Txt>}
      {data && data.reminders.length > 0 && (
        <>
          <Txt ui={ui} variant="h3" serif>{next === null ? tc(locale, "c.alarms.none-on") : tc(locale, "c.alarms.next", { d: duration(next, ui) })}</Txt>
          <Card style={styles.list}>
            {data.reminders.map(({ reminder, done }, i) => {
              const on = !off.has(reminder.id);
              return (
                <View key={reminder.id} style={[row(ui), styles.alarm, i > 0 && styles.divider]}>
                  <View style={{ flex: 1, opacity: on ? 1 : 0.45 }}>
                    <Txt ui={ui} variant="display" style={styles.time}>{reminder.time}</Txt>
                    <Txt ui={ui} tone="inkSoft">{reminder.text}</Txt>
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: done }} onPress={() => setDone(reminder.id, !done)} hitSlop={8} style={{ minHeight: ui.minTouch, justifyContent: "center" }}>
                      <Txt ui={ui} variant="small" tone={done ? "primary" : "muted"}>{done ? `✓ ${tc(locale, "c.alarms.done")}` : tc(locale, "c.alarms.mark")}</Txt>
                    </Pressable>
                  </View>
                  {/* Left to right on its own: a right-to-left web page would push the knob out of the track. */}
                  <View {...({ dir: "ltr" } as object)}>
                    <Switch
                      value={on}
                      onValueChange={(v) => toggle(reminder.id, v)}
                      trackColor={{ true: color.primary, false: color.line }}
                      thumbColor={color.surface}
                      accessibilityLabel={`${reminder.time} · ${reminder.text}`}
                    />
                  </View>
                </View>
              );
            })}
          </Card>
          {error && <ErrorCard ui={ui} />}
          <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.alarms.open-note")}</Txt>
          <Button ui={ui} variant="ghost" label={tc(locale, "c.alarms.test")} onPress={() => setRinging({ id: TEST_ID, time: clockNow(), text: tc(locale, "c.alarms.test-text") })} />
        </>
      )}

      {ringing && (
        <Ringing
          ui={ui}
          reminder={ringing}
          onDone={() => {
            if (ringing.id !== TEST_ID) setDone(ringing.id, true);
            setRinging(null);
          }}
          onSnooze={() => {
            snoozed.current.set(ringing.id, Date.now() + SNOOZE_MS);
            setRinging(null);
          }}
          onStop={() => setRinging(null)}
        />
      )}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: 0, gap: 0 },
  alarm: { alignItems: "center", gap: space.md, paddingVertical: space.sm },
  divider: { borderTopWidth: 1, borderTopColor: color.line },
  time: { fontWeight: "300", fontVariant: ["tabular-nums"], letterSpacing: 1 },
  ringing: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.lg, padding: space.xl, backgroundColor: color.primary },
  bell: { width: 220, height: 220, alignItems: "center", justifyContent: "center" },
  wave: { position: "absolute", width: 220, height: 220, borderRadius: 110, backgroundColor: color.surface },
  face: { width: 180, height: 180, borderRadius: 90, borderWidth: 3, borderColor: color.surface, alignItems: "center", justifyContent: "center" },
  bigTime: { fontSize: 48, lineHeight: 56, fontVariant: ["tabular-nums"] },
  answers: { alignSelf: "stretch", maxWidth: 420, width: "100%", gap: space.sm, marginTop: space.md },
  outline: { alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: color.surface, borderRadius: radius.control },
  plain: { alignItems: "center", justifyContent: "center" },
});
