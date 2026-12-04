import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { Locale } from "@hk/contracts";
import { t } from "@hk/i18n";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Hero, Icon, Meter, Page, patientUi, SimLabel, Txt, type IconName, type PatientUi } from "@hk/ui/native";
import type { AdherenceResponse, DayResponse, Dose, DoseStatus, Medication, PlanResponse, UpcomingResponse } from "../contracts.js";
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

function ZonePage({ ctx, title, sub, ready, failed, onRetry, top, children }: { ctx: PatientScreenProps["ctx"]; title: ZoneBStringKey; sub?: string; ready: boolean; failed: boolean; onRetry: () => void; top?: ReactNode; children?: ReactNode }) {
  const ui = useUi(ctx);
  return (
    <Page>
      {ctx.patient.simulated && <SimLabel ui={ui} text={t(ui.locale, "common.simulated")} />}
      <Hero ui={ui} title={tb(ui.locale, title)} sub={sub} art="capsules">{top}</Hero>
      {ready ? children : failed ? <ErrorCard ui={ui} onRetry={onRetry} /> : <Txt ui={ui} tone="muted">{tb(ui.locale, "b.loading")}</Txt>}
    </Page>
  );
}

function ErrorCard({ ui, onRetry, text }: { ui: PatientUi; onRetry?: () => void; text?: string }) {
  return (
    <Card>
      <Txt ui={ui} tone="danger" accessibilityRole="alert">{text ?? tb(ui.locale, "b.error")}</Txt>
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
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.pillWell}>
      {/* Turned, with a groove (tablets) or two halves (capsules), so it reads as a pill, never as an empty tick box. */}
      <View style={[styles.pill, size, { backgroundColor: fill, transform: [{ rotate: "-35deg" }] }, shape === "capsule" && { flexDirection: "row", overflow: "hidden" }]}>
        {shape === "capsule" ? (
          <View style={{ flex: 1, backgroundColor: color.primary, opacity: 0.85 }} />
        ) : shape === "round" || shape === "oval" || !shape ? (
          <View style={styles.groove} />
        ) : null}
      </View>
    </View>
  );
}

const looks = (locale: Locale, m: { shape?: Medication["shape"]; color?: Medication["color"] }) =>
  [m.shape && tb(locale, `b.shape.${m.shape}`), m.color && tb(locale, `b.color.${m.color}`)].filter(Boolean).join(" ");

function DrugHead({ ui, m }: { ui: PatientUi; m: { name: string; dose: string; shape?: Medication["shape"]; color?: Medication["color"] } }) {
  const look = looks(ui.locale, m);
  return (
    <View style={[styles.row, { flexDirection: ui.rtl ? "row-reverse" : "row" }]}>
      <Pill shape={m.shape} colour={m.color} />
      <View style={{ flex: 1 }}>
        <Txt ui={ui} variant="label">{m.name}</Txt>
        <Txt ui={ui} variant="small" tone="inkSoft">{m.dose}</Txt>
        {look ? <Txt ui={ui} variant="small" tone="muted">{look}</Txt> : null}
      </View>
    </View>
  );
}

const STATUS_KEY = { taken: "b.dose.taken", "not-taken": "b.dose.not-taken", unsure: "b.dose.unsure", unrecorded: "b.dose.unrecorded" } as const;
const STATUS_ICON: Record<DoseStatus, IconName> = { taken: "check", "not-taken": "close", unsure: "question", unrecorded: "clock" };
type Answer = "taken" | "not-taken" | "unsure";
const CHOICES: { status: Answer; key: ZoneBStringKey }[] = [
  { status: "taken", key: "b.dose.mark-taken" },
  { status: "not-taken", key: "b.dose.mark-not-taken" },
  { status: "unsure", key: "b.dose.mark-unsure" },
];

/** The answer as a pill: icon + word. Same look for every answer: no colour says good or bad. */
function StatusPill({ ui, status }: { ui: PatientUi; status: DoseStatus }) {
  const answered = status !== "unrecorded";
  return (
    <View style={[styles.status, { flexDirection: ui.rtl ? "row-reverse" : "row" }, answered && styles.statusOn]}>
      <Icon name={STATUS_ICON[status]} color={answered ? color.onPrimary : color.muted} size={14} />
      <Txt ui={ui} variant="small" tone={answered ? "onPrimary" : "muted"}>{tb(ui.locale, STATUS_KEY[status])}</Txt>
    </View>
  );
}

const hhmm = (iso: string, locale: Locale) => new Date(iso).toLocaleTimeString(dateLocale(locale), { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

/**
 * One planned intake: the drug, the doctor's note, then the answer. The patient picks one of three answers
 * and sends it once; after that the card only shows what was sent. Never advice on what to do next.
 */
function DoseCard({ ui, dose, onAnswer, busy }: { ui: PatientUi; dose: Dose; onAnswer?: (status: Answer) => void; busy?: boolean }) {
  const [pick, setPick] = useState<Answer | null>(null);
  const answered = dose.status !== "unrecorded";
  const row = ui.rtl ? "row-reverse" : "row";
  return (
    <View style={[styles.dose, answered && styles.doseDone]}>
      <View style={[styles.doseHead, { flexDirection: row }]}>
        <View style={{ flex: 1 }}>
          <DrugHead ui={ui} m={dose} />
        </View>
        {answered && <StatusPill ui={ui} status={dose.status} />}
      </View>
      {dose.note ? (
        <View style={[styles.noteBox, { flexDirection: row }]}>
          <Icon name="chat" color={color.primary} size={16} />
          <Txt ui={ui} variant="small" tone="inkSoft" style={{ flex: 1 }}>{`${tb(ui.locale, "b.plan.note")} : ${dose.note}`}</Txt>
        </View>
      ) : null}
      {answered ? (
        <Txt ui={ui} variant="small" tone="muted">
          {dose.recordedAt ? `${tb(ui.locale, "b.dose.locked")} ${hhmm(dose.recordedAt, ui.locale)}` : tb(ui.locale, "b.dose.locked")}
        </Txt>
      ) : onAnswer ? (
        <>
          <Txt ui={ui} variant="label">{tb(ui.locale, "b.dose.question")}</Txt>
          <View style={{ gap: space.xs }} accessibilityRole="radiogroup">
            {CHOICES.map((c) => {
              const on = pick === c.status;
              return (
                <Pressable
                  key={c.status}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, disabled: busy }}
                  disabled={busy}
                  onPress={() => setPick(c.status)}
                  style={({ pressed }) => [styles.choice, { minHeight: ui.minTouch, flexDirection: row }, on && styles.choiceOn, pressed && !on && { backgroundColor: color.primarySoft }]}
                >
                  <View style={[styles.radio, on && styles.radioOn]}>
                    <Icon name={STATUS_ICON[c.status]} color={on ? color.primary : color.muted} size={14} />
                  </View>
                  <Txt ui={ui} variant="label" tone={on ? "onPrimary" : "ink"} style={{ flex: 1 }}>{tb(ui.locale, c.key)}</Txt>
                </Pressable>
              );
            })}
          </View>
          <Button ui={ui} label={tb(ui.locale, "b.dose.send")} busy={busy} disabled={!pick} onPress={() => pick && onAnswer(pick)} />
        </>
      ) : null}
    </View>
  );
}

/** Intakes grouped by time on a thin rail, like a day planner: several drugs at 08:00 share one stop. */
function Timeline({ ui, doses, render }: { ui: PatientUi; doses: Dose[]; render: (d: Dose) => ReactNode }) {
  const groups = [...doses.reduce((m, d) => m.set(d.slot, [...(m.get(d.slot) ?? []), d]), new Map<string, Dose[]>())];
  const row = ui.rtl ? "row-reverse" : "row";
  return (
    <View>
      {groups.map(([slot, list], i) => {
        const done = list.every((d) => d.status !== "unrecorded");
        return (
          <View key={slot} style={[styles.stop, { flexDirection: row }]}>
            <View style={styles.rail}>
              <View style={[styles.knot, done && styles.knotDone]}>{done && <Icon name="check" color={color.onPrimary} size={12} />}</View>
              {i < groups.length - 1 && <View style={styles.railLine} />}
            </View>
            <View style={{ flex: 1, gap: space.xs, paddingBottom: space.md }}>
              <Txt ui={ui} variant="h2" serif>{slot.slice(11)}</Txt>
              {list.map(render)}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const timesOf = (m: Medication) => (m.schedule.kind === "daily" ? [...m.schedule.times].sort() : [m.schedule.time]);

/** The plan as the doctor wrote it: one card per drug, its times as chips. */
export function PlanScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const row = ui.rtl ? "row-reverse" : "row";
  const { data, failed, reload } = useLoad<PlanResponse>(api, "/zone-b/plan");
  const sub = data?.updatedAt ? `${tb(locale, "b.from-doctor")} ${tb(locale, "b.plan.updated", { date: formatDate(data.updatedAt.slice(0, 10), locale) })}` : tb(locale, "b.from-doctor");
  return (
    <ZonePage ctx={ctx} title="b.plan.title" sub={sub} ready={!!data} failed={failed} onRetry={reload}>
      {data && (data.medications.length === 0 ? (
        <Empty ui={ui} text={tb(locale, "b.plan.empty")} />
      ) : (
        <>
          {data.medications.map((m) => (
            <View key={m.id} style={styles.dose}>
              <DrugHead ui={ui} m={m} />
              <View style={[styles.chips, { flexDirection: row }]}>
                <View style={styles.rhythm}>
                  <Txt ui={ui} variant="small" tone="onPrimary">
                    {m.schedule.kind === "daily" ? tb(locale, "b.plan.times", { n: m.schedule.times.length }) : `${tb(locale, "b.plan.weekly-short")} · ${weekdayName(m.schedule.weekday, locale)}`}
                  </Txt>
                </View>
                {timesOf(m).map((time) => (
                  <View key={time} style={[styles.timeChip, { flexDirection: row }]}>
                    <Icon name="clock" color={color.primary} size={14} />
                    <Txt ui={ui} variant="small" tone="primary">{time}</Txt>
                  </View>
                ))}
              </View>
              <Txt ui={ui} variant="small" tone="muted">
                {[tb(locale, "b.plan.since", { date: formatDate(m.startDate, locale) }), m.endDate && tb(locale, "b.plan.until", { date: formatDate(m.endDate, locale) })].filter(Boolean).join(" ")}
              </Txt>
              {m.note ? (
                <View style={[styles.noteBox, { flexDirection: row }]}>
                  <Icon name="chat" color={color.primary} size={16} />
                  <Txt ui={ui} variant="small" tone="inkSoft" style={{ flex: 1 }}>{`${tb(locale, "b.plan.note")} : ${m.note}`}</Txt>
                </View>
              ) : null}
            </View>
          ))}
          <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.plan.question")}</Txt>
        </>
      ))}
    </ZonePage>
  );
}

function Empty({ ui, text }: { ui: PatientUi; text: string }) {
  return (
    <View style={styles.empty}>
      <Txt ui={ui} tone="inkSoft" center>{text}</Txt>
    </View>
  );
}

/** Today's intakes on a timeline, each answered once; the two days before can still be answered. */
export function TodayScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const today = useLoad<DayResponse>(api, "/zone-b/today");
  const [late, setLate] = useState<DayResponse[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<"saved" | "error" | "already" | null>(null);

  const todayDay = today.data?.day;
  const loadLate = useCallback(() => {
    if (!todayDay) return;
    const d0 = Date.parse(`${todayDay}T12:00:00Z`);
    const days = [1, 2].map((n) => new Date(d0 - n * 86_400_000).toISOString().slice(0, 10));
    Promise.all(days.map((d) => api.get<DayResponse>(`/zone-b/today?day=${d}`))).then(setLate, () => undefined);
  }, [api, todayDay]);
  useEffect(loadLate, [loadLate]);

  async function answer(dose: Dose, status: Answer) {
    const key = `${dose.medicationId}|${dose.slot}`;
    if (busy) return; // one send at a time: a double tap never sends twice
    setBusy(key);
    setNotice(null);
    try {
      const updated = await api.post<DayResponse>("/zone-b/doses", { medicationId: dose.medicationId, slot: dose.slot, status });
      if (today.data && updated.day === today.data.day) today.setData(updated);
      else setLate((l) => l.map((d) => (d.day === updated.day ? updated : d)));
      setNotice("saved");
    } catch (e) {
      const already = (e as { status?: number }).status === 409;
      setNotice(already ? "already" : "error");
      if (already) void today.reload().then(loadLate);
    } finally {
      setBusy(null);
    }
  }
  const doses = today.data?.doses ?? [];
  const answered = doses.filter((d) => d.status !== "unrecorded").length;
  const lateDoses = late.flatMap((d) => d.doses.filter((x) => x.status === "unrecorded"));
  const card = (d: Dose) => <DoseCard key={`${d.medicationId}|${d.slot}`} ui={ui} dose={d} busy={busy === `${d.medicationId}|${d.slot}`} onAnswer={(s) => answer(d, s)} />;

  return (
    <ZonePage
      ctx={ctx}
      title="b.today.title"
      sub={today.data ? formatDay(today.data.day, locale) : undefined}
      ready={!!today.data}
      failed={today.failed}
      onRetry={today.reload}
      top={doses.length > 0 ? (
        <>
          <Meter value={answered} max={doses.length} track="rgba(255,255,255,0.18)" fill={color.accent} height={8} />
          <Txt ui={ui} variant="small" tone="onPrimary">{tb(locale, "b.today.progress", { done: answered, total: doses.length })}</Txt>
        </>
      ) : undefined}
    >
      {today.data && (
        <>
          {notice === "saved" && <Banner ui={ui} text={tb(locale, "b.dose.saved")} />}
          {notice === "already" && <Banner ui={ui} text={tb(locale, "b.dose.already")} />}
          {notice === "error" && <ErrorCard ui={ui} />}
          {doses.length === 0 ? (
            <Empty ui={ui} text={tb(locale, "b.today.empty")} />
          ) : (
            <>
              {answered < doses.length ? <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.today.sub")}</Txt> : <Banner ui={ui} text={tb(locale, "b.today.done-all")} />}
              <Timeline ui={ui} doses={doses} render={card} />
            </>
          )}
          {lateDoses.length > 0 && (
            <>
              <Txt ui={ui} variant="h2" serif>{tb(locale, "b.today.late")}</Txt>
              {[...new Set(lateDoses.map((d) => d.slot.slice(0, 10)))].map((day) => (
                <View key={day} style={{ gap: space.xs }}>
                  <Txt ui={ui} variant="label" tone="inkSoft">{formatDay(day, locale)}</Txt>
                  <Timeline ui={ui} doses={lateDoses.filter((d) => d.slot.startsWith(day))} render={card} />
                </View>
              ))}
            </>
          )}
        </>
      )}
    </ZonePage>
  );
}

function Banner({ ui, text }: { ui: PatientUi; text: string }) {
  return (
    <View style={[styles.banner, { flexDirection: ui.rtl ? "row-reverse" : "row" }]} accessibilityRole="alert">
      <View style={styles.bannerIcon}>
        <Icon name="check" color={color.onPrimary} size={14} />
      </View>
      <Txt ui={ui} variant="small" tone="inkSoft" style={{ flex: 1 }}>{text}</Txt>
    </View>
  );
}

/** The next seven days of the plan: in-app reminders only. */
export function UpcomingScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const row = ui.rtl ? "row-reverse" : "row";
  const { data, failed, reload } = useLoad<UpcomingResponse>(api, "/zone-b/upcoming");
  return (
    <ZonePage ctx={ctx} title="b.reminders.title" sub={tb(locale, "b.reminders.note")} ready={!!data} failed={failed} onRetry={reload}>
      {data && data.days.map((d, i) => (
        <View key={d.day} style={[styles.dayCard, i === 0 && styles.dayCardToday]}>
          <View style={[styles.dayHead, { flexDirection: row }]}>
            <View style={[styles.dayBadge, i === 0 && { backgroundColor: color.primary }]}>
              <Txt ui={ui} variant="h3" serif tone={i === 0 ? "onPrimary" : "primary"} center>{d.day.slice(8)}</Txt>
            </View>
            <Txt ui={ui} variant="label" style={{ flex: 1 }}>{i === 0 ? `${tb(locale, "b.reminders.today")} · ${formatDay(d.day, locale)}` : formatDay(d.day, locale)}</Txt>
            <Txt ui={ui} variant="small" tone="muted">{String(d.doses.length)}</Txt>
          </View>
          {d.doses.length === 0 && <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.reminders.none")}</Txt>}
          {d.doses.map((x) => (
            <View key={`${x.medicationId}|${x.slot}`} style={[styles.upRow, { flexDirection: row }]}>
              <View style={[styles.timeChip, { flexDirection: row }]}>
                <Icon name="clock" color={color.primary} size={14} />
                <Txt ui={ui} variant="small" tone="primary">{x.slot.slice(11)}</Txt>
              </View>
              <View style={{ flex: 1 }}>
                <Txt ui={ui} variant="label">{x.name}</Txt>
                <Txt ui={ui} variant="small" tone="muted">{x.dose}</Txt>
              </View>
              {x.status !== "unrecorded" && <StatusPill ui={ui} status={x.status} />}
            </View>
          ))}
        </View>
      ))}
    </ZonePage>
  );
}

/** Bar split by answer, with the words under it (counts only, never a score). */
function SplitBar({ ui, l }: { ui: PatientUi; l: { planned: number; taken: number; notTaken: number; unsure: number; unrecorded: number } }) {
  const parts: { n: number; fill: string; key: ZoneBStringKey }[] = [
    { n: l.taken, fill: color.primary, key: "b.dose.taken" },
    { n: l.notTaken, fill: color.lineStrong, key: "b.dose.not-taken" },
    { n: l.unsure, fill: color.accent, key: "b.dose.unsure" },
    { n: l.unrecorded, fill: color.surfaceSunken, key: "b.dose.unrecorded" },
  ];
  const row = ui.rtl ? "row-reverse" : "row";
  return (
    <View style={{ gap: space.xs }}>
      <View style={[styles.split, { flexDirection: row }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {parts.filter((p) => p.n > 0).map((p) => <View key={p.key} style={{ flex: p.n, backgroundColor: p.fill }} />)}
      </View>
      <View style={[styles.legend, { flexDirection: row }]}>
        {parts.map((p) => (
          <View key={p.key} style={[styles.legendItem, { flexDirection: row }]}>
            <View style={[styles.swatch, { backgroundColor: p.fill }]} />
            <Txt ui={ui} variant="small" tone="inkSoft">{`${p.n} ${tb(ui.locale, p.key).toLowerCase()}`}</Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

/** The patient's own record of the last 14 days: one bar per drug, then each past intake by day. */
export function HistoryScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const row = ui.rtl ? "row-reverse" : "row";
  const { data, failed, reload } = useLoad<AdherenceResponse>(api, "/zone-b/history");
  const days = data ? [...new Set(data.doses.map((d) => d.slot.slice(0, 10)))] : [];
  return (
    <ZonePage ctx={ctx} title="b.history.title" sub={tb(locale, "b.history.days")} ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <>
          {data.lines.length === 0 && <Empty ui={ui} text={tb(locale, "b.history.empty")} />}
          {data.lines.map((l) => (
            <View key={l.medicationId} style={styles.dose}>
              <View style={[styles.doseHead, { flexDirection: row }]}>
                <View style={{ flex: 1 }}>
                  <Txt ui={ui} variant="label">{l.name}</Txt>
                  <Txt ui={ui} variant="small" tone="muted">{l.dose}</Txt>
                </View>
                <Txt ui={ui} variant="h2" serif tone="primary">{`${l.taken + l.notTaken + l.unsure}/${l.planned}`}</Txt>
              </View>
              <SplitBar ui={ui} l={l} />
            </View>
          ))}
          {days.map((day) => (
            <View key={day} style={styles.dayCard}>
              <Txt ui={ui} variant="label" tone="inkSoft">{formatDay(day, locale)}</Txt>
              {data.doses.filter((d) => d.slot.startsWith(day)).map((d) => (
                <View key={`${d.medicationId}|${d.slot}`} style={[styles.upRow, { flexDirection: row }]}>
                  <Txt ui={ui} variant="small" tone="primary" style={{ minWidth: 48 }}>{d.slot.slice(11)}</Txt>
                  <Txt ui={ui} variant="small" style={{ flex: 1 }}>{d.name}</Txt>
                  <StatusPill ui={ui} status={d.status} />
                </View>
              ))}
            </View>
          ))}
        </>
      )}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: space.sm },
  pillWell: { width: 52, height: 52, borderRadius: radius.control, alignItems: "center", justifyContent: "center", backgroundColor: color.primarySoft },
  pill: { borderWidth: 1.5, borderColor: color.lineStrong, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  groove: { width: "70%", height: 2, borderRadius: 1, backgroundColor: color.lineStrong },

  dose: { gap: space.sm, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  doseDone: { backgroundColor: color.surfaceSunken, borderColor: color.surfaceSunken },
  doseHead: { alignItems: "center", gap: space.sm },
  noteBox: { alignItems: "flex-start", gap: space.xs, padding: space.sm, borderRadius: radius.control, backgroundColor: color.accentSoft },

  choice: { alignItems: "center", gap: space.sm, paddingHorizontal: space.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: color.lineStrong, backgroundColor: color.surface },
  choiceOn: { backgroundColor: color.primary, borderColor: color.primary },
  radio: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: color.surfaceSunken },
  radioOn: { backgroundColor: color.surface },

  status: { alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.surfaceSunken },
  statusOn: { backgroundColor: color.primary },

  stop: { gap: space.sm },
  rail: { width: 24, alignItems: "center", paddingTop: 8 },
  knot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.primary, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" },
  knotDone: { backgroundColor: color.primary },
  railLine: { flex: 1, width: 2, marginTop: 4, backgroundColor: color.line },

  chips: { flexWrap: "wrap", gap: 6, alignItems: "center" },
  rhythm: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.primary },
  timeChip: { alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.primarySoft },

  banner: { alignItems: "center", gap: space.sm, padding: space.sm, borderRadius: radius.card, backgroundColor: color.accentSoft },
  bannerIcon: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: color.primary },
  empty: { padding: space.lg, borderRadius: radius.sheet, backgroundColor: color.surfaceSunken },

  dayCard: { gap: space.xs, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  dayCardToday: { borderColor: color.primary, borderWidth: 1.5 },
  dayHead: { alignItems: "center", gap: space.sm, marginBottom: 4 },
  dayBadge: { width: 44, height: 44, borderRadius: radius.control, alignItems: "center", justifyContent: "center", backgroundColor: color.primarySoft },
  upRow: { alignItems: "center", gap: space.sm, paddingVertical: 6, borderTopWidth: 1, borderColor: color.line },

  split: { height: 12, borderRadius: radius.pill, overflow: "hidden", backgroundColor: color.surfaceSunken },
  legend: { flexWrap: "wrap", gap: space.sm },
  legendItem: { alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: color.line },
});
