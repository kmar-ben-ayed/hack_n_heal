import { useCallback, useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { Locale } from "@hk/contracts";
import { t } from "@hk/i18n";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Page, patientUi, SimLabel, Txt, type PatientUi } from "@hk/ui/native";
import type { AdherenceResponse, DayResponse, Dose, Medication, PlanResponse, UpcomingResponse } from "../contracts.js";
import { tb, type ZoneBStringKey } from "../i18n/index.js";

const useUi = (ctx: PatientScreenProps["ctx"]) => patientUi(ctx.patient.locale, ctx.patient.ageBand);

function useLoad<T>(api: PatientScreenProps["api"], path: string) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    setFailed(false);
    return api.get<T>(path).then(setData, () => setFailed(true));
  }, [api, path]);
  useEffect(() => void reload(), [reload]);
  return { data, setData, failed, reload };
}

function ZonePage({ ctx, title, ready, failed, onRetry, children }: { ctx: PatientScreenProps["ctx"]; title: ZoneBStringKey; ready: boolean; failed: boolean; onRetry: () => void; children?: ReactNode }) {
  const ui = useUi(ctx);
  return (
    <Page>
      {ctx.patient.simulated && <SimLabel ui={ui} text={t(ui.locale, "common.simulated")} />}
      <Txt ui={ui} variant="h1">{tb(ui.locale, title)}</Txt>
      {ready ? children : failed ? <ErrorCard ui={ui} onRetry={onRetry} /> : <Txt ui={ui} tone="muted">{tb(ui.locale, "b.loading")}</Txt>}
    </Page>
  );
}

function ErrorCard({ ui, onRetry }: { ui: PatientUi; onRetry?: () => void }) {
  return (
    <Card>
      <Txt ui={ui} tone="danger" accessibilityRole="alert">{tb(ui.locale, "b.error")}</Txt>
      {onRetry && <Button ui={ui} variant="secondary" label={tb(ui.locale, "b.retry")} onPress={onRetry} />}
    </Card>
  );
}

/** Digits stay 0 to 9 in every language (DESIGN.md). */
const dateLocale = (locale: Locale) => (locale === "fr" ? "fr-TN" : "ar-TN-u-nu-latn");
const formatDay = (day: string, locale: Locale) => new Date(`${day}T12:00:00Z`).toLocaleDateString(dateLocale(locale), { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const formatDate = (day: string, locale: Locale) => new Date(`${day}T12:00:00Z`).toLocaleDateString(dateLocale(locale), { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const weekdayName = (weekday: number, locale: Locale) => new Date(Date.UTC(2026, 10, 1 + weekday, 12)).toLocaleDateString(dateLocale(locale), { weekday: "long", timeZone: "UTC" }); // 1 Nov 2026 is a Sunday

const PILL_HEX: Record<NonNullable<Medication["color"]>, string> = {
  white: "#ffffff", yellow: "#f5d547", orange: "#f39c3d", pink: "#f4a7c0", red: "#d9473b", blue: "#4f8fdc", green: "#4caf6e", brown: "#8d6447",
};

/** A small drawing of the pill as the doctor described it (shape and colour), next to its name in words. */
function Pill({ shape, colour }: { shape?: Medication["shape"]; colour?: Medication["color"] }) {
  const fill = colour ? PILL_HEX[colour] : color.surface;
  const size =
    shape === "oval" ? { width: 34, height: 22, borderRadius: 11 } :
    shape === "capsule" ? { width: 40, height: 18, borderRadius: 9 } :
    shape === "round" || !shape ? { width: 28, height: 28, borderRadius: 14 } :
    { width: 26, height: 32, borderRadius: 6 };
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.pill, size, { backgroundColor: fill }]} />;
}

const looks = (locale: Locale, m: { shape?: Medication["shape"]; color?: Medication["color"] }) =>
  [m.shape && tb(locale, `b.shape.${m.shape}`), m.color && tb(locale, `b.color.${m.color}`)].filter(Boolean).join(" ");

function DrugHead({ ui, m }: { ui: PatientUi; m: { name: string; dose: string; shape?: Medication["shape"]; color?: Medication["color"] } }) {
  const look = looks(ui.locale, m);
  return (
    <View style={[styles.row, { flexDirection: ui.rtl ? "row-reverse" : "row" }]}>
      <Pill shape={m.shape} colour={m.color} />
      <View style={{ flex: 1 }}>
        <Txt ui={ui} variant="label">{`${m.name} · ${m.dose}`}</Txt>
        {look ? <Txt ui={ui} variant="small" tone="muted">{look}</Txt> : null}
      </View>
    </View>
  );
}

const STATUS_KEY = { taken: "b.dose.taken", "not-taken": "b.dose.not-taken", unrecorded: "b.dose.unrecorded" } as const;

/** One planned intake: time, drug, the doctor's note, and the patient's answer. Never advice on what to do next. */
function DoseCard({ ui, dose, onAnswer, busy }: { ui: PatientUi; dose: Dose; onAnswer?: (status: "taken" | "not-taken") => void; busy?: boolean }) {
  const answered = dose.status !== "unrecorded";
  return (
    <Card>
      <Txt ui={ui} variant="h3">{dose.slot.slice(11)}</Txt>
      <DrugHead ui={ui} m={dose} />
      {dose.note ? <Txt ui={ui} variant="small">{`${tb(ui.locale, "b.plan.note")} : ${dose.note}`}</Txt> : null}
      <Txt ui={ui} variant="label" tone={dose.status === "taken" ? "primary" : dose.status === "not-taken" ? "warning" : "muted"}>{tb(ui.locale, STATUS_KEY[dose.status])}</Txt>
      {onAnswer && (
        <>
          {answered && <Txt ui={ui} variant="small" tone="muted">{tb(ui.locale, "b.dose.change")}</Txt>}
          {dose.status !== "taken" && <Button ui={ui} variant={answered ? "secondary" : "primary"} busy={busy} label={tb(ui.locale, "b.dose.mark-taken")} onPress={() => onAnswer("taken")} />}
          {dose.status !== "not-taken" && <Button ui={ui} variant="secondary" busy={busy} label={tb(ui.locale, "b.dose.mark-not-taken")} onPress={() => onAnswer("not-taken")} />}
        </>
      )}
    </Card>
  );
}

/** The plan as the doctor wrote it. */
export function PlanScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<PlanResponse>(api, "/zone-b/plan");
  return (
    <ZonePage ctx={ctx} title="b.plan.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (data.medications.length === 0 ? (
        <Txt ui={ui} tone="muted">{tb(locale, "b.plan.empty")}</Txt>
      ) : (
        <>
          <Txt ui={ui} tone="muted">{`${tb(locale, "b.from-doctor")} ${data.updatedAt ? tb(locale, "b.plan.updated", { date: formatDate(data.updatedAt.slice(0, 10), locale) }) : ""}`}</Txt>
          {data.medications.map((m) => (
            <Card key={m.id}>
              <DrugHead ui={ui} m={m} />
              <Txt ui={ui}>
                {m.schedule.kind === "daily"
                  ? tb(locale, "b.plan.daily", { times: [...m.schedule.times].sort().join(", ") })
                  : tb(locale, "b.plan.weekly", { weekday: weekdayName(m.schedule.weekday, locale), time: m.schedule.time })}
              </Txt>
              <Txt ui={ui} variant="small" tone="muted">
                {[tb(locale, "b.plan.since", { date: formatDate(m.startDate, locale) }), m.endDate && tb(locale, "b.plan.until", { date: formatDate(m.endDate, locale) })].filter(Boolean).join(" ")}
              </Txt>
              {m.note ? <Txt ui={ui} variant="small">{`${tb(locale, "b.plan.note")} : ${m.note}`}</Txt> : null}
            </Card>
          ))}
          <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.plan.question")}</Txt>
        </>
      ))}
    </ZonePage>
  );
}

/** Today's intakes to answer "taken" or "not taken"; the two days before can still be answered. */
export function TodayScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const today = useLoad<DayResponse>(api, "/zone-b/today");
  const [late, setLate] = useState<DayResponse[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<"saved" | "error" | null>(null);

  const todayDay = today.data?.day;
  useEffect(() => {
    if (!todayDay) return;
    const d0 = Date.parse(`${todayDay}T12:00:00Z`);
    const days = [1, 2].map((n) => new Date(d0 - n * 86_400_000).toISOString().slice(0, 10));
    Promise.all(days.map((d) => api.get<DayResponse>(`/zone-b/today?day=${d}`))).then(setLate, () => undefined);
  }, [api, todayDay]);

  async function answer(dose: Dose, status: "taken" | "not-taken") {
    const key = `${dose.medicationId}|${dose.slot}`;
    setBusy(key);
    setNotice(null);
    try {
      const updated = await api.post<DayResponse>("/zone-b/doses", { medicationId: dose.medicationId, slot: dose.slot, status });
      if (today.data && updated.day === today.data.day) today.setData(updated);
      else setLate((l) => l.map((d) => (d.day === updated.day ? updated : d)));
      setNotice("saved");
    } catch {
      setNotice("error");
    } finally {
      setBusy(null);
    }
  }
  const lateDoses = late.flatMap((d) => d.doses.filter((x) => x.status === "unrecorded"));

  return (
    <ZonePage ctx={ctx} title="b.today.title" ready={!!today.data} failed={today.failed} onRetry={today.reload}>
      {today.data && (
        <>
          <Txt ui={ui} tone="muted">{formatDay(today.data.day, locale)}</Txt>
          {notice === "saved" && <Txt ui={ui} tone="primary" accessibilityRole="alert">{tb(locale, "b.dose.saved")}</Txt>}
          {notice === "error" && <ErrorCard ui={ui} />}
          {today.data.doses.length === 0 && <Txt ui={ui} tone="muted">{tb(locale, "b.today.empty")}</Txt>}
          {today.data.doses.map((d) => (
            <DoseCard key={`${d.medicationId}|${d.slot}`} ui={ui} dose={d} busy={busy === `${d.medicationId}|${d.slot}`} onAnswer={(s) => answer(d, s)} />
          ))}
          {lateDoses.length > 0 && <Txt ui={ui} variant="h2">{tb(locale, "b.today.late")}</Txt>}
          {lateDoses.map((d) => (
            <View key={`${d.medicationId}|${d.slot}`}>
              <Txt ui={ui} variant="small" tone="muted">{formatDay(d.slot.slice(0, 10), locale)}</Txt>
              <DoseCard ui={ui} dose={d} busy={busy === `${d.medicationId}|${d.slot}`} onAnswer={(s) => answer(d, s)} />
            </View>
          ))}
        </>
      )}
    </ZonePage>
  );
}

/** The next seven days of the plan: in-app reminders only. */
export function UpcomingScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<UpcomingResponse>(api, "/zone-b/upcoming");
  return (
    <ZonePage ctx={ctx} title="b.reminders.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <>
          <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.reminders.note")}</Txt>
          {data.days.map((d, i) => (
            <Card key={d.day}>
              <Txt ui={ui} variant="h3">{i === 0 ? `${tb(locale, "b.reminders.today")} · ${formatDay(d.day, locale)}` : formatDay(d.day, locale)}</Txt>
              {d.doses.length === 0 && <Txt ui={ui} tone="muted">{tb(locale, "b.reminders.none")}</Txt>}
              {d.doses.map((x) => (
                <View key={`${x.medicationId}|${x.slot}`} style={[styles.row, { flexDirection: ui.rtl ? "row-reverse" : "row" }]}>
                  <Txt ui={ui} variant="label">{x.slot.slice(11)}</Txt>
                  <View style={{ flex: 1 }}>
                    <DrugHead ui={ui} m={x} />
                  </View>
                  {x.status !== "unrecorded" && <Txt ui={ui} variant="small" tone="muted">{tb(locale, STATUS_KEY[x.status])}</Txt>}
                </View>
              ))}
            </Card>
          ))}
        </>
      )}
    </ZonePage>
  );
}

/** The patient's own record of the last 14 days: counts in words, then each past intake. */
export function HistoryScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<AdherenceResponse>(api, "/zone-b/history");
  return (
    <ZonePage ctx={ctx} title="b.history.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <>
          {data.lines.length === 0 && <Txt ui={ui} tone="muted">{tb(locale, "b.history.empty")}</Txt>}
          {data.lines.map((l) => (
            <Card key={l.medicationId}>
              <Txt ui={ui} variant="label">{`${l.name} · ${l.dose}`}</Txt>
              <Txt ui={ui}>{tb(locale, "b.history.line", { taken: l.taken, notTaken: l.notTaken, unrecorded: l.unrecorded, planned: l.planned })}</Txt>
            </Card>
          ))}
          {data.doses.map((d) => (
            <View key={`${d.medicationId}|${d.slot}`} style={[styles.row, styles.line, { flexDirection: ui.rtl ? "row-reverse" : "row" }]}>
              <Txt ui={ui} variant="small">{`${formatDay(d.slot.slice(0, 10), locale)} ${d.slot.slice(11)}`}</Txt>
              <View style={{ flex: 1 }}>
                <Txt ui={ui} variant="small">{d.name}</Txt>
              </View>
              <Txt ui={ui} variant="small" tone={d.status === "taken" ? "primary" : d.status === "not-taken" ? "warning" : "muted"}>{tb(locale, STATUS_KEY[d.status])}</Txt>
            </View>
          ))}
        </>
      )}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: space.sm },
  line: { paddingVertical: space.xs, borderBottomWidth: 1, borderColor: color.line },
  pill: { borderWidth: 1.5, borderColor: color.lineStrong, borderRadius: radius.pill },
});
