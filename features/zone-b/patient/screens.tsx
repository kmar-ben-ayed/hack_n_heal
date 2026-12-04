import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import type { CareTeam, Locale } from "@hk/contracts";
import { t } from "@hk/i18n";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Hero, Icon, ListenButton, Meter, Page, patientUi, phoneNotifier, SimLabel, TextField, Txt, type IconName, type PatientUi } from "@hk/ui/native";
import { AvatarInput, INJECTION_AREAS, SICK_DAY_SIGNS, type EmergencyCardResponse, type InjectionArea, type InjectionSitesResponse, type PhotoReading, type Proposal, type SickDayReportResponse, type SickDayResponse, type SideEffectsResponse } from "../contracts.js";
import type { AdherenceResponse, DayResponse, DontStopResponse, Dose, DoseStatus, InsulinDoseResponse, InsulinView, Medication, MissedStatus, PlanResponse, TaperResponse, TaperView, UpcomingResponse } from "../contracts.js";
import { taperSteps } from "../domain/schedule.js";
import { tb, type ZoneBStringKey } from "../i18n/index.js";
import { DEFAULT_AVATAR, type AvatarParams, type AvatarSex } from "../domain/avatar.js";
import { BodyMap, viewOf, type BodyView } from "./BodyMap.js";
import { Body3D } from "./body3d/Body3D.js";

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
      {dose.taper ? <Txt ui={ui} variant="small" tone="muted">{tb(ui.locale, "b.dose.taper-step", dose.taper)}</Txt> : null}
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
          <ListenButton
            ui={ui}
            lines={data.medications.flatMap((m) => [
              `${m.name}, ${m.dose}`,
              m.schedule.kind === "daily"
                ? tb(locale, "b.plan.daily", { times: [...m.schedule.times].sort().join(", ") })
                : tb(locale, "b.plan.weekly", { weekday: weekdayName(m.schedule.weekday, locale), time: m.schedule.time }),
              m.note && `${tb(locale, "b.plan.note")} : ${m.note}`,
            ])}
          />
          {data.medications.map((m) => (
            <View key={m.id} style={styles.dose}>
              <DrugHead ui={ui} m={m} />
              {m.taper ? <TaperSummary ui={ui} m={m} /> : null}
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
          <ListenButton
            ui={ui}
            lines={[
              tb(locale, "b.today.title"),
              formatDay(today.data.day, locale),
              ...(today.data.safety ?? []).flatMap((i) => [tb(locale, `b.safety.${i.level}`), tb(locale, "b.safety.missed", { name: i.name, missed: i.missed, days: i.rule.windowDays })]),
              ...(today.data.doses.length === 0 ? [tb(locale, "b.today.empty")] : []),
              ...today.data.doses.flatMap((d) => [
                `${d.slot.slice(11)}, ${d.name}, ${d.dose}`,
                d.note && `${tb(locale, "b.plan.note")} : ${d.note}`,
                tb(locale, STATUS_KEY[d.status]),
              ]),
            ]}
          />
          {today.data.safety?.length ? <MissedBanner ui={ui} items={today.data.safety} /> : null}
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
    <ZonePage ctx={ctx} title="b.reminders.title" sub={tb(locale, phoneNotifier() ? "b.reminders.note" : "b.reminders.note-web")} ready={!!data} failed={failed} onRetry={reload}>
      {data && <PhoneOff ui={ui} />}
      {data && (
        <ListenButton
          ui={ui}
          lines={data.days.flatMap((d, i) => [
            i === 0 ? `${tb(locale, "b.reminders.today")}, ${formatDay(d.day, locale)}` : formatDay(d.day, locale),
            ...(d.doses.length === 0 ? [tb(locale, "b.reminders.none")] : d.doses.map((x) => `${x.slot.slice(11)}, ${x.name}, ${x.dose}`)),
          ])}
        />
      )}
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
          <ListenButton
            ui={ui}
            lines={
              data.lines.length === 0
                ? [tb(locale, "b.history.empty")]
                : data.lines.flatMap((l) => [`${l.name}, ${l.dose}`, tb(locale, "b.history.line", { taken: l.taken, notTaken: l.notTaken, unsure: l.unsure, unrecorded: l.unrecorded, planned: l.planned })])
            }
          />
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

function TaperSummary({ ui, m }: { ui: PatientUi; m: Medication }) {
  const steps = taperSteps(m);
  return (
    <Txt ui={ui}>
      {tb(ui.locale, "b.plan.taper", { n: steps.length, from: formatDate(steps[0]!.from, ui.locale), to: formatDate(steps[steps.length - 1]!.to, ui.locale) })}
    </Txt>
  );
}

/**
 * The taper calendar (task B1): today's dose as the doctor wrote it, the doctor's steps with their dates,
 * and the coming days. Before the start or after the last step there is no dose, only "ask your doctor".
 */
export function TaperScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { data, failed, reload } = useLoad<TaperResponse>(api, "/zone-b/taper");
  return (
    <ZonePage ctx={ctx} title="b.taper.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (data.tapers.length === 0 ? (
        <Txt ui={ui} tone="muted">{tb(ui.locale, "b.taper.empty")}</Txt>
      ) : (
        <>
          <Txt ui={ui} tone="muted">{tb(ui.locale, "b.from-doctor")}</Txt>
          <ListenButton ui={ui} lines={[...data.tapers.flatMap((t) => taperLines(ui.locale, t)), tb(ui.locale, "b.taper.dont-change")]} />
          {data.tapers.map((t) => <TaperCard key={t.medicationId} ui={ui} t={t} />)}
          <Txt ui={ui} variant="small" tone="muted">{tb(ui.locale, "b.taper.dont-change")}</Txt>
        </>
      ))}
    </ZonePage>
  );
}

/** What the listen button reads for one taper: the drug, today's dose or why there is none, and the steps. */
function taperLines(locale: Locale, t: TaperView): string[] {
  const today = t.today;
  return [
    t.name,
    today.kind === "step"
      ? tb(locale, "b.taper.today", { dose: today.dose })
      : today.kind === "before"
        ? tb(locale, "b.taper.before", { date: formatDate(today.startDate, locale) })
        : tb(locale, "b.taper.ended", { date: formatDate(today.lastDay, locale) }),
    ...t.steps.map((s) => tb(locale, "b.taper.step-line", { from: formatDate(s.from, locale), to: formatDate(s.to, locale), dose: s.dose })),
  ];
}

function TaperCard({ ui, t }: { ui: PatientUi; t: TaperView }) {
  const { locale } = ui;
  const today = t.today;
  const current = today.kind === "step" ? today.step - 1 : -1;
  const times = t.schedule.kind === "daily"
    ? tb(locale, "b.plan.daily", { times: [...t.schedule.times].sort().join(", ") })
    : tb(locale, "b.plan.weekly", { weekday: weekdayName(t.schedule.weekday, locale), time: t.schedule.time });
  return (
    <>
      <Card tone={today.kind === "step" ? "primary" : "surface"}>
        <DrugHead ui={ui} m={{ name: t.name, dose: today.kind === "step" ? today.dose : "—", shape: t.shape, color: t.color }} />
        {today.kind === "step" ? (
          <>
            <Txt ui={ui} variant="h2">{tb(locale, "b.taper.today", { dose: today.dose })}</Txt>
            <Txt ui={ui}>{times}</Txt>
            <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.taper.step", { step: today.step, steps: today.steps, day: today.dayInStep, days: today.stepDays })}</Txt>
          </>
        ) : today.kind === "before" ? (
          <Txt ui={ui}>{tb(locale, "b.taper.before", { date: formatDate(today.startDate, locale) })}</Txt>
        ) : (
          <Txt ui={ui} tone="warning" accessibilityRole="alert">{tb(locale, "b.taper.ended", { date: formatDate(today.lastDay, locale) })}</Txt>
        )}
        {t.note ? <Txt ui={ui} variant="small">{`${tb(locale, "b.plan.note")} : ${t.note}`}</Txt> : null}
      </Card>

      <Card>
        <Txt ui={ui} variant="h3">{tb(locale, "b.taper.steps")}</Txt>
        {t.steps.map((s, i) => (
          <View key={s.from} style={[styles.row, styles.line, { flexDirection: ui.rtl ? "row-reverse" : "row" }]}>
            <View style={{ flex: 1 }}>
              <Txt ui={ui} variant={i === current ? "label" : "body"}>
                {tb(locale, "b.taper.step-line", { from: formatDate(s.from, locale), to: formatDate(s.to, locale), dose: s.dose })}
              </Txt>
            </View>
            {i === current && <Txt ui={ui} variant="small" tone="primary">{tb(locale, "b.taper.current")}</Txt>}
          </View>
        ))}
      </Card>

      {today.kind !== "ended" && (
        <Card>
          <Txt ui={ui} variant="h3">{tb(locale, "b.taper.next")}</Txt>
          {t.next.map((d) => (
            <View key={d.day} style={[styles.row, styles.line, { flexDirection: ui.rtl ? "row-reverse" : "row" }]}>
              <View style={{ flex: 1 }}>
                <Txt ui={ui} variant="small">{formatDay(d.day, locale)}</Txt>
              </View>
              <Txt ui={ui} variant={d.dose ? "label" : "small"} tone={d.dose ? "ink" : "muted"}>{d.dose ?? tb(locale, "b.taper.no-dose")}</Txt>
            </View>
          ))}
        </Card>
      )}
    </>
  );
}

/**
 * A missed-dose rule of the doctor is met (task B2): the fixed message of the level, what was counted, and
 * that the doctor was told. Never advice on the dose.
 */
function MissedBanner({ ui, items }: { ui: PatientUi; items: MissedStatus[] }) {
  const level = Math.max(...items.map((i) => i.level)) as 1 | 2 | 3;
  return (
    <Card tone={level >= 2 ? "accent" : "surface"}>
      <Txt ui={ui} variant="h3" tone={level === 3 ? "danger" : level === 2 ? "warning" : "ink"} accessibilityRole="alert">{tb(ui.locale, `b.safety.${level}`)}</Txt>
      {items.map((i) => (
        <Txt key={i.medicationId} ui={ui}>{tb(ui.locale, "b.safety.missed", { name: i.name, missed: i.missed, days: i.rule.windowDays })}</Txt>
      ))}
      {level === 3 && <Button ui={ui} variant="danger" label={tb(ui.locale, "b.safety.call")} onPress={() => void Linking.openURL("tel:190")} />}
    </Card>
  );
}

/** "Don't stop on your own" (task B2): a fixed rule, then each drug with the doctor's explanation as written. */
export function DontStopScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<DontStopResponse>(api, "/zone-b/dont-stop");
  return (
    <ZonePage ctx={ctx} title="b.dont-stop.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <>
          <ListenButton
            ui={ui}
            lines={[
              tb(locale, "b.dont-stop.rule"),
              ...data.medications.flatMap((m) => [`${m.name}, ${m.dose}`, m.note ?? tb(locale, "b.dont-stop.none"), m.taper ? tb(locale, "b.dont-stop.taper") : null]),
            ]}
          />
          <Card tone="accent">
            <Txt ui={ui} variant="label">{tb(locale, "b.dont-stop.rule")}</Txt>
          </Card>
          {data.medications.length === 0 && <Txt ui={ui} tone="muted">{tb(locale, "b.plan.empty")}</Txt>}
          {data.medications.map((m) => (
            <Card key={m.medicationId}>
              <Txt ui={ui} variant="label">{`${m.name} · ${m.dose}`}</Txt>
              {m.note ? (
                <>
                  <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.dont-stop.doctor")}</Txt>
                  <Txt ui={ui}>{m.note}</Txt>
                </>
              ) : (
                <Txt ui={ui} tone="muted">{tb(locale, "b.dont-stop.none")}</Txt>
              )}
              {m.taper && <Txt ui={ui} variant="small">{tb(locale, "b.dont-stop.taper")}</Txt>}
            </Card>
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
  line: { paddingVertical: space.xs, borderBottomWidth: 1, borderColor: color.line },
  areaCard: { flexBasis: "47%", flexGrow: 1, minHeight: 72, gap: 2, padding: space.sm, borderRadius: 16, backgroundColor: "#ffffff", borderWidth: 1 },
  areaDot: { position: "absolute", top: space.sm + 4, width: 12, height: 12, borderRadius: 6 },
});

const clock = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { timeZone: "Africa/Tunis", hour: "2-digit", minute: "2-digit" });
const num = (v: string) => (v.trim() ? Number(v.replace(",", ".")) : null);

/**
 * Task B3: the doctor's insulin rule written out next to the last glucose and meal the patient logged.
 * The patient types the dose THEY decided. The app shows no computed number, ever. Over the doctor's
 * maximum or under the floor: "contact your doctor" (the doctor gets an alert).
 */
export function InsulinScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, setData, failed, reload } = useLoad<InsulinView>(api, "/zone-b/insulin");
  const [units, setUnits] = useState("");
  const [glucose, setGlucose] = useState("");
  const [carbs, setCarbs] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<InsulinDoseResponse["safety"] | "error" | null>(null);

  async function save() {
    const u = num(units);
    if (!u || u <= 0) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await api.post<InsulinDoseResponse>("/zone-b/insulin", { units: u, glucoseMgDl: num(glucose), carbsG: num(carbs) });
      setData(r.view);
      setResult(r.safety);
      setUnits("");
      setGlucose("");
      setCarbs("");
    } catch {
      setResult("error");
    } finally {
      setBusy(false);
    }
  }

  const rule = data?.rule;
  const ruleLines = rule
    ? [
        `${rule.insulin}`,
        tb(locale, "b.insulin.carb", { g: rule.carbRatioG }),
        tb(locale, "b.insulin.correction", { f: rule.correctionFactorMgDl, t: rule.targetMgDl }),
        tb(locale, "b.insulin.max", { n: rule.maxUnits }),
        tb(locale, "b.insulin.floor", { n: rule.floorMgDl }),
      ]
    : [];
  const glucoseLine = data && (data.lastGlucose ? tb(locale, "b.insulin.last-glucose", { v: data.lastGlucose.valueMgDl, time: clock(data.lastGlucose.at) }) : tb(locale, "b.insulin.no-glucose"));
  const mealLine = data?.lastMeal ? tb(locale, "b.insulin.last-meal", { time: clock(data.lastMeal.at) }) : null;

  return (
    <ZonePage ctx={ctx} title="b.insulin.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && !rule && <Txt ui={ui} tone="muted">{tb(locale, "b.insulin.no-rule")}</Txt>}
      {data && rule && (
        <>
          <ListenButton ui={ui} lines={[tb(locale, "b.insulin.rule"), ...ruleLines, glucoseLine, mealLine, tb(locale, "b.insulin.decide")]} />
          <Card tone="primary" style={{ gap: space.xs }}>
            <Txt ui={ui} variant="h3" tone="onPrimary">{tb(locale, "b.insulin.rule")}</Txt>
            {ruleLines.map((l, i) => (
              <Txt key={i} ui={ui} tone="onPrimary" variant={i === 0 ? "label" : "body"}>{l}</Txt>
            ))}
          </Card>
          <Card style={{ gap: space.xs }}>
            <Txt ui={ui}>{glucoseLine}</Txt>
            {mealLine && <Txt ui={ui}>{mealLine}</Txt>}
          </Card>
          <Txt ui={ui} variant="label">{tb(locale, "b.insulin.decide")}</Txt>
          {result && result !== "error" && (
            <Card tone={result.level >= 2 ? "accent" : "surface"} style={{ gap: space.xs }}>
              <Txt ui={ui} variant="h3" tone={result.level >= 2 ? "warning" : "primary"} accessibilityRole="alert">
                {result.level >= 2 ? tb(locale, "b.safety.2") : tb(locale, "b.insulin.saved")}
              </Txt>
              {result.reasons.includes("over-max") && <Txt ui={ui}>{tb(locale, "b.insulin.over-max")}</Txt>}
              {result.reasons.includes("under-floor") && <Txt ui={ui}>{tb(locale, "b.insulin.under-floor")}</Txt>}
              {result.reasons.includes("no-glucose") && <Txt ui={ui} tone="muted">{tb(locale, "b.insulin.no-glucose-note")}</Txt>}
            </Card>
          )}
          {result === "error" && <ErrorCard ui={ui} />}
          <Card style={{ gap: space.sm }}>
            <TextField ui={ui} label={tb(locale, "b.insulin.units")} value={units} onChangeText={setUnits} keyboardType="decimal-pad" maxLength={5} />
            <TextField ui={ui} label={tb(locale, "b.insulin.glucose")} value={glucose} onChangeText={setGlucose} keyboardType="number-pad" maxLength={3} />
            <TextField ui={ui} label={tb(locale, "b.insulin.carbs")} value={carbs} onChangeText={setCarbs} keyboardType="decimal-pad" maxLength={5} />
            <Button ui={ui} label={tb(locale, "b.insulin.save")} onPress={save} busy={busy} disabled={!num(units)} />
          </Card>
          {data.doses.length > 0 && (
            <>
              <Txt ui={ui} variant="h2">{tb(locale, "b.insulin.history")}</Txt>
              <Card style={{ gap: space.xxs }}>
                {data.doses.map((d) => (
                  <Txt key={d.at} ui={ui}>{tb(locale, "b.insulin.history-line", { time: `${formatDay(d.at.slice(0, 10), locale)} ${clock(d.at)}`, units: d.units })}</Txt>
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </ZonePage>
  );
}

/** A note when this phone blocks notifications (reminders and the lock-screen card cannot show). */
function PhoneOff({ ui }: { ui: PatientUi }) {
  const [off, setOff] = useState(false);
  useEffect(() => {
    const n = phoneNotifier();
    if (n) void n.allowed().then((ok) => setOff(!ok), () => undefined);
  }, []);
  return off ? <Txt ui={ui} variant="small" tone="warning">{tb(ui.locale, "b.phone.off")}</Txt> : null;
}

/**
 * Task B6: the corticosteroid card, in Arabic and French, with today's dose from the doctor's plan. On a phone
 * the patient can keep it on the lock screen (a pinned notification the app refreshes when it opens).
 */
export function EmergencyCardScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { data, setData, failed, reload } = useLoad<EmergencyCardResponse>(api, "/zone-b/emergency-card");
  const [team, setTeam] = useState<CareTeam | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => void api.get<CareTeam>("/core/me/care-team").then(setTeam, () => undefined), [api]);
  const fr = patientUi("fr", ctx.patient.ageBand);
  const ar = patientUi("ar", ctx.patient.ageBand);
  const phone = phoneNotifier();
  const lines = (l: Locale) =>
    data?.medications.map((m) => (m.dose ? tb(l, "b.card.dose", { name: m.name, dose: m.dose }) : tb(l, "b.card.no-dose", { name: m.name }))) ?? [];
  async function lockScreen(on: boolean) {
    setBusy(true);
    setError(false);
    try {
      setData(await api.post<EmergencyCardResponse>("/zone-b/emergency-card/lock-screen", { on }));
      await phone?.refresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ZonePage ctx={ctx} title="b.card.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <>
          {data.medications.length === 0 ? (
            <Txt ui={ui} tone="muted">{tb(ui.locale, "b.card.empty")}</Txt>
          ) : (
            <>
              <ListenButton ui={ui} autoPlay={false} lines={[tb(ui.locale, "b.card.heading"), tb(ui.locale, "b.card.dont-stop"), ...lines(ui.locale)]} />
              <Card tone="accent" style={{ gap: space.xs, borderWidth: 2, borderColor: color.danger }}>
                <Txt ui={fr} variant="h2" tone="danger">{tb("fr", "b.card.heading")}</Txt>
                <Txt ui={fr} variant="label">{tb("fr", "b.card.dont-stop")}</Txt>
                {lines("fr").map((l, i) => <Txt key={`fr${i}`} ui={fr}>{l}</Txt>)}
                <View style={{ height: 1, backgroundColor: color.line, marginVertical: space.xs }} />
                <Txt ui={ar} variant="h2" tone="danger">{tb("ar", "b.card.heading")}</Txt>
                <Txt ui={ar} variant="label">{tb("ar", "b.card.dont-stop")}</Txt>
                {lines("ar").map((l, i) => <Txt key={`ar${i}`} ui={ar}>{l}</Txt>)}
                {team?.doctorPhone && <Txt ui={fr} variant="label">{tb("fr", "b.card.doctor", { name: team.doctorName, phone: team.doctorPhone })}</Txt>}
              </Card>
              {phone ? (
                <Card style={{ gap: space.xs }}>
                  {data.lockScreen && <Txt ui={ui} tone="primary">{tb(ui.locale, "b.card.lock-on")}</Txt>}
                  <PhoneOff ui={ui} />
                  <Button ui={ui} variant={data.lockScreen ? "secondary" : "primary"} busy={busy} label={tb(ui.locale, data.lockScreen ? "b.card.lock-off" : "b.card.lock")} onPress={() => lockScreen(!data.lockScreen)} />
                </Card>
              ) : (
                <Txt ui={ui} variant="small" tone="muted">{tb(ui.locale, "b.card.web")}</Txt>
              )}
              {error && <ErrorCard ui={ui} />}
            </>
          )}
        </>
      )}
    </ZonePage>
  );
}

/** Task B7: the patient taps a sign; the app shows only the doctor's text and the doctor is told. */
export function SickDayScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<SickDayResponse>(api, "/zone-b/sick-day");
  const [sent, setSent] = useState<SickDayReportResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  async function report(sign: (typeof SICK_DAY_SIGNS)[number]) {
    setBusy(sign);
    setError(false);
    try {
      setSent(await api.post<SickDayReportResponse>("/zone-b/sick-day", { sign }));
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }
  return (
    <ZonePage ctx={ctx} title="b.sick.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && !sent && (
        <>
          <Txt ui={ui} variant="h2">{tb(locale, "b.sick.ask")}</Txt>
          <ListenButton ui={ui} lines={[tb(locale, "b.sick.ask"), ...SICK_DAY_SIGNS.map((sg) => tb(locale, `b.sick.sign.${sg}`))]} />
          {SICK_DAY_SIGNS.map((sg) => (
            <Button key={sg} ui={ui} variant="secondary" busy={busy === sg} label={tb(locale, `b.sick.sign.${sg}`)} onPress={() => report(sg)} />
          ))}
          {error && <ErrorCard ui={ui} />}
        </>
      )}
      {sent && (
        <>
          <Card tone="accent" style={{ gap: space.xs }}>
            <Txt ui={ui} variant="h3" tone="warning" accessibilityRole="alert">{tb(locale, "b.safety.2")}</Txt>
            <Txt ui={ui}>{tb(locale, "b.sick.sent")}</Txt>
            <Txt ui={ui} variant="label">{tb(locale, "b.sick.no-change")}</Txt>
          </Card>
          <Card style={{ gap: space.xs }}>
            {sent.plan ? (
              <>
                <Txt ui={ui} variant="label">{tb(locale, "b.sick.plan")}</Txt>
                <Txt ui={ui}>{sent.plan.text}</Txt>
              </>
            ) : (
              <Txt ui={ui}>{tb(locale, "b.sick.no-plan")}</Txt>
            )}
          </Card>
          <ListenButton ui={ui} autoPlay={false} lines={[tb(locale, "b.safety.2"), tb(locale, "b.sick.sent"), tb(locale, "b.sick.no-change"), sent.plan ? sent.plan.text : tb(locale, "b.sick.no-plan")]} />
        </>
      )}
    </ZonePage>
  );
}

/** Task B4: the effects the doctor asked to watch, per drug; one tap reports one. */
export function SideEffectsScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, setData, failed, reload } = useLoad<SideEffectsResponse>(api, "/zone-b/side-effects");
  const [notice, setNotice] = useState<"saved" | "error" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  async function report(medicationId: string, effect: string) {
    setBusy(`${medicationId}|${effect}`);
    setNotice(null);
    try {
      setData(await api.post<SideEffectsResponse>("/zone-b/side-effects", { medicationId, effect }));
      setNotice("saved");
    } catch {
      setNotice("error");
    } finally {
      setBusy(null);
    }
  }
  return (
    <ZonePage ctx={ctx} title="b.effects.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (data.medications.length === 0 ? (
        <Txt ui={ui} tone="muted">{tb(locale, "b.effects.empty")}</Txt>
      ) : (
        <>
          <Txt ui={ui} tone="inkSoft">{tb(locale, "b.effects.intro")}</Txt>
          <ListenButton ui={ui} lines={[tb(locale, "b.effects.intro"), ...data.medications.flatMap((m) => [m.name, ...m.effects.map((e) => e.effect)])]} />
          {notice === "saved" && <Txt ui={ui} tone="primary" accessibilityRole="alert">{tb(locale, "b.effects.saved")}</Txt>}
          {notice === "error" && <ErrorCard ui={ui} />}
          {data.medications.map((m) => (
            <Card key={m.medicationId} style={{ gap: space.sm }}>
              <Txt ui={ui} variant="h3">{m.name}</Txt>
              {m.effects.map((e) => (
                <View key={e.effect} style={{ gap: space.xxs }}>
                  <Button ui={ui} variant="secondary" busy={busy === `${m.medicationId}|${e.effect}`} label={e.effect} onPress={() => report(m.medicationId, e.effect)} />
                  {e.reportsLast7Days > 0 && <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.effects.count", { n: e.reportsLast7Days })}</Txt>}
                </View>
              ))}
            </Card>
          ))}
        </>
      ))}
    </ZonePage>
  );
}

const PROPOSAL_KEY = { pending: "b.photo.pending", added: "b.photo.added", dismissed: "b.photo.dismissed" } as const;
const LINE_KEY = { "in-plan": "b.photo.in-plan", new: "b.photo.new", unclear: "b.photo.unclear" } as const;

type PickSource = "camera" | "gallery";
const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.5, base64: true, exif: false };

/** The chosen photo as base64, or null (cancelled, or the camera is not allowed: "no-camera"). */
async function pickPhoto(source: PickSource): Promise<{ mime: string; data: string } | "no-camera" | null> {
  if (source === "camera" && Platform.OS !== "web" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return "no-camera";
  const r = source === "camera" ? await ImagePicker.launchCameraAsync(PICKER_OPTIONS) : await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  let data = a.base64 ?? null;
  let mime = a.mimeType ?? "image/jpeg";
  if (!data && a.uri.startsWith("data:")) {
    const comma = a.uri.indexOf(",");
    mime = a.uri.slice(5, a.uri.indexOf(";"));
    data = a.uri.slice(comma + 1);
  }
  if (!data) return null;
  if (mime === "image/jpg") mime = "image/jpeg";
  return { mime: ["image/jpeg", "image/png", "image/webp"].includes(mime) ? mime : "image/jpeg", data };
}

/**
 * Task B8: the patient photographs the prescription; our server reads it (or the demo button gives a fixed
 * example, labelled). The patient checks each line and removes what is wrong; nothing changes in the plan
 * before the doctor adds it.
 */
export function PhotoScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const sent = useLoad<Proposal[]>(api, "/zone-b/prescription-photo");
  const [reading, setReading] = useState<PhotoReading | null>(null);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<"read" | "send" | null>(null);
  const [notice, setNotice] = useState<"sent" | "error" | "no-camera" | null>(null);
  const toSend = reading?.lines.filter((l) => l.status !== "in-plan" && !excluded.has(l.id)) ?? [];
  async function read(image?: { mime: string; data: string }) {
    setBusy("read");
    setNotice(null);
    setExcluded(new Set());
    try {
      setReading(await api.post<PhotoReading>("/zone-b/prescription-photo/read", image ? { image } : {}));
    } catch {
      setNotice("error");
    } finally {
      setBusy(null);
    }
  }
  async function photo(source: PickSource) {
    setNotice(null);
    try {
      const p = await pickPhoto(source);
      if (p === "no-camera") setNotice("no-camera");
      else if (p) await read(p);
    } catch {
      setNotice("error");
    }
  }
  async function send() {
    if (!reading) return;
    setBusy("send");
    try {
      const body = reading.simulated ? { lineIds: toSend.map((l) => l.id) } : { lines: toSend.map(({ status: _status, ...l }) => l) };
      sent.setData(await api.post<Proposal[]>("/zone-b/prescription-photo/confirm", body));
      setReading(null);
      setNotice("sent");
    } catch {
      setNotice("error");
    } finally {
      setBusy(null);
    }
  }
  const toggle = (id: string) => setExcluded((x) => (x.has(id) ? new Set([...x].filter((y) => y !== id)) : new Set([...x, id])));
  const unreadable = tb(locale, "b.photo.unreadable");
  const lineText = (l: PhotoReading["lines"][number]) => `${l.name ?? unreadable} · ${l.dose ?? unreadable}`;
  return (
    <ZonePage ctx={ctx} title="b.photo.title" ready={!!sent.data} failed={sent.failed} onRetry={sent.reload}>
      <ListenButton
        ui={ui}
        lines={
          reading
            ? [reading.unreadable ? tb(locale, "b.photo.not-read") : tb(locale, "b.photo.check"), ...reading.lines.flatMap((l) => [lineText(l), l.scheduleText, tb(locale, LINE_KEY[l.status])])]
            : [tb(locale, "b.photo.intro")]
        }
      />
      {!reading && (
        <>
          <Txt ui={ui} tone="inkSoft">{tb(locale, "b.photo.intro")}</Txt>
          <Button ui={ui} label={tb(locale, "b.photo.camera")} onPress={() => photo("camera")} busy={busy === "read"} />
          <Button ui={ui} variant="secondary" label={tb(locale, "b.photo.gallery")} onPress={() => photo("gallery")} disabled={busy !== null} />
          <Button ui={ui} variant="ghost" label={tb(locale, "b.photo.take")} onPress={() => read()} disabled={busy !== null} />
        </>
      )}
      {busy === "read" && <Txt ui={ui} tone="muted">{tb(locale, "b.photo.reading")}</Txt>}
      {notice === "sent" && <Txt ui={ui} tone="primary" accessibilityRole="alert">{tb(locale, "b.photo.sent")}</Txt>}
      {notice === "no-camera" && <Txt ui={ui} tone="warning" accessibilityRole="alert">{tb(locale, "b.photo.no-camera")}</Txt>}
      {notice === "error" && <ErrorCard ui={ui} />}
      {reading && (
        <>
          {reading.simulated && <Txt ui={ui} variant="small" tone="warning">{tb(locale, "b.photo.simulated")}</Txt>}
          {reading.unreadable ? (
            <Txt ui={ui} tone="warning" accessibilityRole="alert">{tb(locale, "b.photo.not-read")}</Txt>
          ) : (
            <Txt ui={ui} variant="label">{tb(locale, "b.photo.check")}</Txt>
          )}
          {reading.lines.map((l) => {
            const off = excluded.has(l.id);
            return (
              <Card key={l.id} style={{ gap: space.xxs, opacity: off ? 0.6 : 1 }}>
                <Txt ui={ui} variant="label">{lineText(l)}</Txt>
                <Txt ui={ui} variant="small">{l.scheduleText ?? unreadable}</Txt>
                {l.schedule?.kind === "daily" && <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.photo.times", { times: l.schedule.times.join(", ") })}</Txt>}
                <Txt ui={ui} variant="small" tone={off ? "muted" : l.status === "unclear" ? "warning" : l.status === "new" ? "primary" : "muted"}>
                  {off ? tb(locale, "b.photo.excluded") : tb(locale, LINE_KEY[l.status])}
                </Txt>
                {l.status !== "in-plan" && (
                  <Button ui={ui} variant="ghost" label={tb(locale, off ? "b.photo.include" : "b.photo.exclude")} onPress={() => toggle(l.id)} />
                )}
              </Card>
            );
          })}
          {toSend.length > 0 && <Button ui={ui} label={tb(locale, "b.photo.send")} onPress={send} busy={busy === "send"} />}
          <Button ui={ui} variant="secondary" label={tb(locale, "b.photo.again")} onPress={() => setReading(null)} disabled={busy !== null} />
        </>
      )}
      {sent.data?.map((p) => (
        <Card key={p.entryId} style={{ gap: space.xxs }}>
          <Txt ui={ui} variant="small" tone="muted">{formatDay(p.at.slice(0, 10), locale)}</Txt>
          {p.lines.map((l) => (
            <Txt key={l.id} ui={ui}>{`${l.name ?? unreadable} · ${tb(locale, PROPOSAL_KEY[l.decision])}`}</Txt>
          ))}
        </Card>
      ))}
    </ZonePage>
  );
}

/** Task B9: tap where you injected on a body in relief (front and back); after 3 times on the same area, the screen asks to change area. */
/**
 * The avatar form on the injection screen: height, weight, and the body shape only when the doctor
 * has not filled in the patient's sex. The drawing follows the form as the patient types.
 */
function AvatarForm({
  ui,
  initial,
  askSex,
  onDraft,
  onSaved,
  onClose,
  api,
}: {
  ui: PatientUi;
  initial: AvatarParams;
  askSex: boolean;
  onDraft: (a: AvatarParams | null) => void;
  onSaved: (r: InjectionSitesResponse) => void;
  onClose: (() => void) | null;
  api: PatientScreenProps["api"];
}) {
  const { locale } = ui;
  const [height, setHeight] = useState(String(initial.heightCm));
  const [weight, setWeight] = useState(String(initial.weightKg));
  const [sex, setSex] = useState<AvatarSex>(initial.sex);
  // The 3D body is silver-blue for everyone; the skin tone saved before is kept for the simple drawing.
  const skin = initial.skin;
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState(false);
  const parsed = AvatarInput.safeParse({ heightCm: Number(height), weightKg: Number(weight), sex: askSex ? sex : undefined, skin });
  // The drawing follows valid values only, so it never jumps while a number is half typed.
  useEffect(() => {
    onDraft(parsed.success ? { heightCm: parsed.data.heightCm, weightKg: parsed.data.weightKg, sex, skin } : null);
  }, [height, weight, sex]);
  async function save() {
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setError(false);
    setBusy(true);
    try {
      onSaved(await api.post<InjectionSitesResponse>("/zone-b/avatar", parsed.data));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const row = { flexDirection: ui.rtl ? ("row-reverse" as const) : ("row" as const), gap: space.xs };
  return (
    <Card style={{ gap: space.sm }}>
      <Txt ui={ui} variant="h3">{tb(locale, "b.avatar.title")}</Txt>
      <Txt ui={ui} tone="inkSoft">{tb(locale, "b.avatar.intro")}</Txt>
      <View style={row}>
        <View style={{ flex: 1 }}>
          <TextField ui={ui} label={tb(locale, "b.avatar.height")} value={height} onChangeText={setHeight} keyboardType="number-pad" maxLength={3} />
        </View>
        <View style={{ flex: 1 }}>
          <TextField ui={ui} label={tb(locale, "b.avatar.weight")} value={weight} onChangeText={setWeight} keyboardType="number-pad" maxLength={3} />
        </View>
      </View>
      {askSex && (
        <>
          <Txt ui={ui} variant="label">{tb(locale, "b.avatar.shape")}</Txt>
          <View style={row}>
            {(["female", "male"] as const).map((x) => (
              <View key={x} style={{ flex: 1 }}>
                <Button ui={ui} variant={sex === x ? "primary" : "secondary"} label={tb(locale, `b.avatar.${x}`)} onPress={() => setSex(x)} />
              </View>
            ))}
          </View>
        </>
      )}
      {invalid && <Txt ui={ui} variant="small" tone="danger" accessibilityRole="alert">{tb(locale, "b.avatar.invalid")}</Txt>}
      {error && <ErrorCard ui={ui} />}
      <Button ui={ui} label={tb(locale, "b.avatar.save")} busy={busy} onPress={save} />
      {onClose && <Button ui={ui} variant="ghost" label={tb(locale, "b.avatar.cancel")} onPress={onClose} />}
      <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.avatar.privacy")}</Txt>
    </Card>
  );
}

export function InjectionScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, setData, failed, reload } = useLoad<InjectionSitesResponse>(api, "/zone-b/injection-sites");
  const [busy, setBusy] = useState<InjectionArea | null>(null);
  const [error, setError] = useState(false);
  const [view, setView] = useState<BodyView>("front");
  const [editing, setEditing] = useState(false);
  // The 3D body by default; the 2D drawing if the patient prefers it or the phone cannot draw 3D.
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const [no3d, setNo3d] = useState(false);
  const [draft, setDraft] = useState<AvatarParams | null>(null);
  const saved: AvatarParams | null = data?.avatar
    ? { heightCm: data.avatar.heightCm, weightKg: data.avatar.weightKg, skin: data.avatar.skin, sex: data.avatar.sex ?? DEFAULT_AVATAR.sex }
    : null;
  const base: AvatarParams = saved ?? { ...DEFAULT_AVATAR, sex: data?.recordSex ?? DEFAULT_AVATAR.sex };
  const formOpen = !!data && (editing || !data.avatar);
  const avatar = formOpen && draft ? draft : base;
  // Open on the side of the last injection.
  const last = data?.recent[0]?.area;
  useEffect(() => {
    if (last) setView(viewOf(last));
  }, [last]);
  async function pick(area: InjectionArea) {
    setBusy(area);
    setError(false);
    try {
      setData(await api.post<InjectionSitesResponse>("/zone-b/injection-sites", { area }));
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }
  const area = (a: InjectionArea) => tb(locale, `b.inject.area.${a}`);
  const recent3 = data?.recent.slice(0, 3).map((r) => r.area) ?? [];
  return (
    <ZonePage ctx={ctx} title="b.inject.title" ready={!!data} failed={failed} onRetry={reload}>
      {data && (
        <>
          {data.sameAreaStreak && (
            <Card tone="accent">
              <Txt ui={ui} variant="label" tone="warning" accessibilityRole="alert">{tb(locale, "b.inject.change")}</Txt>
            </Card>
          )}
          <ListenButton
            ui={ui}
            lines={[
              data.sameAreaStreak ? tb(locale, "b.inject.change") : null,
              tb(locale, "b.inject.ask"),
              tb(locale, "b.inject.lumps"),
              ...data.recent.slice(0, 3).map((r) => `${formatDay(r.at.slice(0, 10), locale)}, ${area(r.area)}`),
            ]}
          />
          <Txt ui={ui} variant="h2">{tb(locale, "b.inject.ask")}</Txt>
          {formOpen && (
            <AvatarForm
              ui={ui}
              initial={base}
              askSex={!data.recordSex}
              onDraft={setDraft}
              onSaved={(r) => {
                setData(r);
                setEditing(false);
                setDraft(null);
              }}
              onClose={data.avatar ? () => { setEditing(false); setDraft(null); } : null}
              api={api}
            />
          )}
          {mode === "3d" ? (
            <Body3D
              ui={ui}
              avatar={avatar}
              recentAreas={recent3}
              streak={data.sameAreaStreak}
              busy={busy}
              onPick={pick}
              onFail={() => {
                setNo3d(true);
                setMode("2d");
              }}
              card={
                data.sameAreaStreak
                  ? { title: tb(locale, "b.inject.streak"), line: `${area(data.sameAreaStreak)} · ${tb(locale, "b.inject.avoid")}`, count: 3, warning: true }
                  : data.recent[0]
                    ? {
                        title: tb(locale, "b.inject.last"),
                        line: `${area(data.recent[0].area)} · ${formatDay(data.recent[0].at.slice(0, 10), locale)}`,
                        count: null,
                        warning: false,
                        // The two injections before, so the card sums up the last three.
                        details: data.recent.slice(1, 3).map((r) => `${formatDay(r.at.slice(0, 10), locale)} · ${area(r.area)}`),
                      }
                    : null
              }
              labels={{
                front: tb(locale, "b.inject.front"),
                side: tb(locale, "b.inject.side"),
                back: tb(locale, "b.inject.back"),
                theirRight: tb(locale, "b.inject.their-right"),
                theirLeft: tb(locale, "b.inject.their-left"),
                hint: tb(locale, "b.inject.drag"),
                loading: tb(locale, "b.inject.loading"),
                zoomIn: tb(locale, "b.inject.zoom-in"),
                zoomOut: tb(locale, "b.inject.zoom-out"),
                fit: tb(locale, "b.inject.fit"),
              }}
            />
          ) : (
            <BodyMap
              ui={ui}
              avatar={avatar}
              view={view}
              onTurn={setView}
              recentAreas={recent3}
              streak={data.sameAreaStreak}
              busy={busy}
              onPick={pick}
              labels={{
                area,
                front: tb(locale, "b.inject.front"),
                back: tb(locale, "b.inject.back"),
                turn: tb(locale, "b.inject.turn"),
                theirRight: tb(locale, "b.inject.their-right"),
                theirLeft: tb(locale, "b.inject.their-left"),
                hint: tb(locale, "b.inject.tap"),
              }}
            />
          )}
          {/* The areas as cards, two by two: what the body shows, for anyone who prefers a list. */}
          <Txt ui={ui} variant="h3">{tb(locale, "b.inject.areas")}</Txt>
          <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.inject.areas-hint")}</Txt>
          <View style={{ flexDirection: ui.rtl ? "row-reverse" : "row", flexWrap: "wrap", gap: space.xs }}>
            {INJECTION_AREAS.map((a) => {
              const n = recent3.filter((r) => r === a).length;
              const warn = data.sameAreaStreak === a;
              const tint = warn ? color.warning : n > 0 ? color.primary : "#4f9fe3";
              return (
                <Pressable
                  key={a}
                  onPress={() => pick(a)}
                  disabled={busy !== null}
                  accessibilityRole="button"
                  accessibilityState={{ busy: busy === a }}
                  accessibilityLabel={`${area(a)}. ${warn ? tb(locale, "b.inject.avoid") : n > 0 ? tb(locale, "b.inject.used", { n }) : tb(locale, "b.inject.free")}`}
                  style={({ pressed }) => [
                    styles.areaCard,
                    { borderColor: warn ? color.warning : color.line, opacity: pressed || busy === a ? 0.6 : 1 },
                  ]}
                >
                  <View style={[styles.areaDot, { backgroundColor: tint }, ui.rtl ? { left: space.sm } : { right: space.sm }]} />
                  <Txt ui={ui} variant="label" style={ui.rtl ? { paddingLeft: 20 } : { paddingRight: 20 }}>{area(a)}</Txt>
                  <Txt ui={ui} variant="small" tone={warn ? "warning" : "muted"}>
                    {warn ? tb(locale, "b.inject.avoid") : n > 0 ? tb(locale, "b.inject.used", { n }) : tb(locale, "b.inject.free")}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
          {error && <ErrorCard ui={ui} />}
          <Txt ui={ui} tone="inkSoft">{tb(locale, "b.inject.lumps")}</Txt>
          {data.recent.length > 0 && (
            <Card style={{ gap: space.xxs }}>
              <Txt ui={ui} variant="label">{tb(locale, "b.inject.recent")}</Txt>
              {data.recent.slice(0, 5).map((r) => (
                <Txt key={r.at + r.area} ui={ui} variant="small">{`${formatDay(r.at.slice(0, 10), locale)} · ${area(r.area)}`}</Txt>
              ))}
            </Card>
          )}
          {no3d ? (
            <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.inject.no3d")}</Txt>
          ) : (
            <Button ui={ui} variant="ghost" label={tb(locale, mode === "3d" ? "b.inject.view-2d" : "b.inject.view-3d")} onPress={() => setMode(mode === "3d" ? "2d" : "3d")} />
          )}
          {!formOpen && <Button ui={ui} variant="ghost" label={tb(locale, "b.avatar.edit")} onPress={() => setEditing(true)} />}
          <Txt ui={ui} variant="small" tone="muted">{tb(locale, "b.inject.simulated")}</Txt>
        </>
      )}
    </ZonePage>
  );
}
