import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { routesFor, type ActivityItem, type CareTeam, type ModuleId, type PatientWithModules } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { color, createZoneApi, radius, space } from "@hk/ui";
import { DotRing, Icon, ListenButton, Meter, Page, Rings, SimLabel, Sprig, Txt, patientUi, useScreen, type IconName, type PatientUi } from "@hk/ui/native";
import { API_URL } from "../lib/config";
import { buildDashboard, type FeedItem } from "../lib/dashboard";
import { tokenStore } from "../lib/storage";
import { zones } from "../zones";
import { EmergencyButton, EmergencySheet } from "../components/EmergencySheet";
import { EasyButton, EasySheet, SpeakButton } from "../components/EasyMode";
import { ZONE_ICON } from "./ZoneTab";

/** Dates in the patient's language, with Western digits 0 to 9 in every language (PRODUCT.md). */
const loc = (locale: string) => (locale === "fr" ? "fr-FR" : "ar-TN-u-nu-latn");
const today = (locale: string) => new Date().toLocaleDateString(loc(locale), { weekday: "long", day: "numeric", month: "long" });

const FEED_ICON: Record<FeedItem["kind"], IconName> = { checkin: "list", weekly: "calendar", reply: "chat", doses: "capsule", glucose: "pulse", meals: "leaf", activity: "leaf" };

/**
 * Home, as a dashboard. "Aujourd'hui" reads like notifications: what is left to send today, news from
 * the doctor, then what is already sent. Then the next appointment and the week, drawn from what the
 * patient sent (counts only, never a judgement on a value). The modules themselves live in the zone tabs.
 */
export function HomeScreen({
  ctx,
  onOpen,
  onTab,
  onTodo,
  loadCareTeam,
  onEasy,
}: {
  ctx: PatientWithModules;
  onOpen: (path: string) => void;
  onTab: (zone: "a" | "b" | "c") => void;
  /** Reports what is left to do today, per zone, for the tab bar's counts. */
  onTodo?: (todo: Record<"a" | "b" | "c", number>) => void;
  /** The doctor's numbers for the emergency sheet. */
  loadCareTeam?: () => Promise<CareTeam>;
  /** Switches easy mode on this phone (the A+ button). */
  onEasy?: (on: boolean) => void;
}) {
  const { locale, ageBand, displayName } = ctx.patient;
  const ui = patientUi(locale, ageBand);
  const screen = useScreen();
  const L = (k: PatientStringKey, vars?: Record<string, number>) => t(locale, k, vars);
  const firstName = displayName.split(" ")[0] ?? displayName;
  const [sos, setSos] = useState(false);
  const [easySheet, setEasySheet] = useState(false);
  const row = ui.rtl ? "row-reverse" : "row";
  const api = useMemo(() => createZoneApi(API_URL, () => tokenStore.get()), []);
  const on = (m: ModuleId) => ctx.enabledModules.includes(m);

  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [weeklyDue, setWeeklyDue] = useState(false);
  const [newReplies, setNewReplies] = useState(0);
  const [nextVisit, setNextVisit] = useState<string | null>(null);
  useEffect(() => {
    api.get<ActivityItem[]>("/core/activity").then(setActivity, () => undefined);
    const zoneA = ctx.enabledModules.some((m) => m.startsWith("a."));
    if (zoneA) api.get<{ nextVisitAt: string | null }>("/zone-a/next-visit").then((v) => setNextVisit(v.nextVisitAt), () => undefined);
    if (on("a.daily-checkin")) api.get<{ weekly?: boolean; due?: boolean }[]>("/zone-a/questionnaires").then((q) => setWeeklyDue(q.some((x) => x.weekly && x.due)), () => undefined);
    if (on("a.doctor-question")) {
      const week = Date.now() - 7 * 86_400_000;
      api.get<{ reply: string | null; answeredAt: string | null }[]>("/zone-a/questions").then((q) => setNewReplies(q.filter((x) => x.reply && x.answeredAt && new Date(x.answeredAt).getTime() > week).length), () => undefined);
    }
  }, [api, ctx.enabledModules.join()]);

  const paths = useMemo(() => new Map(routesFor(zones, ctx.enabledModules, "patient").map((r) => [r.route.moduleId, `${r.zone}${r.route.path}`] as const)), [ctx.enabledModules.join()]);
  const dash = buildDashboard({ activity, enabled: ctx.enabledModules, paths, weeklyDue, newReplies });
  const tasks = dash.feed.filter((f) => f.state !== "info");
  const doneCount = tasks.filter((f) => f.state === "done").length;
  const zonesToday = (["a", "b", "c"] as const)
    .map((zone) => ({ zone, total: tasks.filter((f) => f.zone === zone).length, done: tasks.filter((f) => f.zone === zone && f.state === "done").length }))
    .filter((z) => z.total > 0);
  const todoKey = dash.feed.filter((f) => f.state !== "done").map((f) => f.zone).join();
  useEffect(() => {
    const todo = { a: 0, b: 0, c: 0 };
    for (const z of todoKey.split(",").filter(Boolean)) todo[z as "a" | "b" | "c"]++;
    onTodo?.(todo);
  }, [todoKey]);
  const daysTo = nextVisit ? Math.round((new Date(new Date(nextVisit).toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000) : null;

  return (
    <>
      <View style={[styles.top, { flexDirection: row, maxWidth: screen.maxWidth, paddingHorizontal: screen.pad }, ui.easy && { flexWrap: "wrap" }]}>
        <SimLabel ui={ui} text={L("common.simulated")} />
        <View style={[styles.topActions, { flexDirection: row }]}>
          {onEasy && <EasyButton ui={ui} onPress={() => setEasySheet(true)} />}
          <EmergencyButton ui={ui} onPress={() => setSos(true)} />
        </View>
      </View>
      <Page>
        {/* Greeting: a soft hello, the name large in the serif face, the avatar on the far side */}
        <View style={[styles.hello, { flexDirection: row }]}>
          <View style={{ flex: 1 }}>
            <Txt ui={ui} variant="h3" tone="inkSoft">{`${L("home.greeting")},`}</Txt>
            <Txt ui={ui} variant="display" serif>{firstName}</Txt>
            <Txt ui={ui} tone="muted">{`${today(locale)} · ${L("home.sub")}`}</Txt>
          </View>
          <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no">
            <Txt ui={ui} variant="h1" tone="onPrimary" serif>{firstName.slice(0, 1).toUpperCase()}</Txt>
          </View>
        </View>

        <ListenButton
          ui={ui}
          lines={[
            `${L("home.greeting")} ${firstName}`,
            today(locale),
            L("home.today"),
            ...(dash.feed.length === 0 ? [L("home.today-empty")] : dash.feed.filter((f) => f.state !== "done").slice(0, ui.showPictograms ? 1 : 3).map((f) => L(`feed.${f.kind}` as PatientStringKey))),
          ]}
        />

        {ui.easy && (
          <EasyBody
            ui={ui}
            L={L}
            todo={dash.feed.filter((f) => f.state !== "done")}
            zones={dash.perZone.map((z) => z.zone)}
            onOpen={onOpen}
            onTab={onTab}
          />
        )}
        {!ui.easy && (
          <>
          {/* My day: what is done today, as a ring of dots and one meter per zone */}
          {tasks.length > 0 && (
            <View style={styles.day}>
              <Sprig color={color.accent} size={170} corner={ui.rtl ? "topLeft" : "topRight"} opacity={0.32} tilt={ui.rtl ? 28 : -28} />
              <Rings color={color.surface} size={140} corner={ui.rtl ? "bottomRight" : "bottomLeft"} opacity={0.07} />
              <View style={[styles.dayRow, { flexDirection: row }]}>
                <DotRing done={doneCount} total={tasks.length} size={ui.fontScale > 1.2 ? 120 : 108} on={color.accent} off="rgba(255,255,255,0.18)">
                  <Txt ui={ui} variant="h1" tone="onPrimary" center>{`${doneCount}/${tasks.length}`}</Txt>
                </DotRing>
                <View style={{ flex: 1, gap: space.xs }}>
                  <Txt ui={ui} variant="h1" tone="onPrimary" serif>{L("day.title")}</Txt>
                  <Txt ui={ui} variant="small" tone="onPrimary" style={{ opacity: 0.85 }}>{t(locale, "day.done", { done: doneCount, total: tasks.length })}</Txt>
                  {zonesToday.map((z) => (
                    <View key={z.zone} style={{ gap: 4 }}>
                      <View style={[styles.meterHead, { flexDirection: row }]}>
                        <Txt ui={ui} variant="small" tone="onPrimary">{L(`tab.${z.zone}`)}</Txt>
                        <Txt ui={ui} variant="small" tone="onPrimary" style={{ opacity: 0.85 }}>{`${z.done}/${z.total}`}</Txt>
                      </View>
                      <Meter value={z.done} max={z.total} track="rgba(255,255,255,0.18)" fill={color.accent} height={7} />
                    </View>
                  ))}
                </View>
              </View>
            </View>
          )}

          {/* Next appointment */}
          {nextVisit && daysTo !== null && daysTo >= 0 && (
            <View style={[styles.visit, { flexDirection: row }]}>
              <Rings color={color.primary} size={160} corner="bottomRight" opacity={0.12} />
              <View style={styles.visitIcon}>
                <Icon name="calendar" color={color.primary} size={24} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt ui={ui} variant="small" tone="inkSoft">{L("visit.title")}</Txt>
                <Txt ui={ui} variant="h3" tone="primary">
                  {new Date(nextVisit).toLocaleDateString(loc(locale), { weekday: "long", day: "numeric", month: "long" })}
                </Txt>
              </View>
              <View style={styles.visitPill}>
                <Txt ui={ui} variant="small" tone="onPrimary">{daysTo === 0 ? L("visit.today") : L("visit.in", { n: daysTo })}</Txt>
              </View>
            </View>
          )}

          {/* The week as a strip of date pills: today dark, a dot under each day with something sent */}
          <View style={[styles.strip, { flexDirection: row }]}>
            {dash.week.map((w) => (
              <View
                key={w.key}
                style={[styles.datePill, w.today && styles.datePillToday]}
                accessible
                accessibilityLabel={`${w.date.toLocaleDateString(loc(locale), { weekday: "long", day: "numeric" })} : ${w.count}`}
              >
                <Txt ui={ui} variant="small" tone={w.today ? "onPrimary" : "muted"} center style={{ fontSize: ui.fs(12) }}>
                  {w.date.toLocaleDateString(loc(locale), { weekday: "short" }).replace(".", "")}
                </Txt>
                <Txt ui={ui} variant="h3" tone={w.today ? "onPrimary" : "ink"} center serif>{String(w.date.getDate()).padStart(2, "0")}</Txt>
                <View style={[styles.pillDot, w.count > 0 && { backgroundColor: w.today ? color.accent : color.primary }]} />
              </View>
            ))}
          </View>
          <View style={[styles.weekLine, { flexDirection: row }]}>
            <Txt ui={ui} variant="small" tone="muted" style={{ flex: 1 }}>{L("week.sub")}</Txt>
            <Txt ui={ui} variant="label" tone="primary">{`${dash.activeDays}/7 ${L("week.active")}`}</Txt>
          </View>

          {/* Today's plan: progress, then a timeline like a checklist (to-dos, news, then what is sent) */}
          <View style={styles.plan}>
            <View style={[styles.sectionHead, { flexDirection: row }]}>
              <View style={{ flex: 1 }}>
                <Txt ui={ui} variant="h2" serif>{L("home.today")}</Txt>
                {tasks.length > 0 && <Txt ui={ui} variant="small" tone="muted">{t(locale, "day.done", { done: doneCount, total: tasks.length })}</Txt>}
              </View>
              {dash.feed.some((f) => f.state === "todo") && (
                <View style={styles.countBadge}>
                  <Txt ui={ui} variant="small" tone="onPrimary">{dash.feed.filter((f) => f.state === "todo").length}</Txt>
                </View>
              )}
            </View>
            {tasks.length > 0 && (
              <View style={[styles.planBar, { flexDirection: row }]}>
                <View style={{ flex: 1 }}>
                  <Meter value={doneCount} max={tasks.length} track={color.surfaceSunken} fill={color.primary} height={10} />
                </View>
                <Txt ui={ui} variant="label" tone="primary">{`${Math.round((doneCount / tasks.length) * 100)} %`}</Txt>
              </View>
            )}
            {dash.feed.length === 0 ? (
              <Txt ui={ui} tone="inkSoft" center style={{ paddingVertical: space.md }}>{L("home.today-empty")}</Txt>
            ) : (
              <View accessibilityRole="list">
                {dash.feed.map((f, i) => (
                  <Step key={f.kind} ui={ui} item={f} L={L} onOpen={onOpen} last={i === dash.feed.length - 1} />
                ))}
              </View>
            )}
          </View>

          {/* One tile per zone the doctor switched on: opens its tab */}
          {dash.perZone.length > 0 && (
            <View style={[styles.tiles, { flexDirection: row }]}>
              {dash.perZone.map((z, i) => (
                <Pressable
                  key={z.zone}
                  accessibilityRole="button"
                  onPress={() => onTab(z.zone)}
                  style={({ pressed }) => [styles.tile, i === 0 && styles.tileLead, { minHeight: ui.minTouch * 2.4 }, pressed && { opacity: 0.88 }]}
                >
                  {i === 0 && <Rings color={color.accent} size={130} corner="bottomRight" opacity={0.25} />}
                  <View style={[styles.tileIcon, i === 0 && { backgroundColor: color.accent }]}>
                    <Icon name={ZONE_ICON[z.zone]} color={color.primary} />
                  </View>
                  <Txt ui={ui} variant="small" tone={i === 0 ? "onPrimary" : "inkSoft"}>{L(`tab.${z.zone}`)}</Txt>
                  <Txt ui={ui} variant="h1" tone={i === 0 ? "onPrimary" : "ink"}>{String(z.count)}</Txt>
                  <Txt ui={ui} variant="small" tone={i === 0 ? "onPrimary" : "muted"} style={i === 0 ? { opacity: 0.85 } : undefined}>{L("week.zone")}</Txt>
                </Pressable>
              ))}
            </View>
          )}

          {/* A quiet note on what the app is for (a fact, never a promise about health) */}
          <View style={[styles.note, { flexDirection: row }]}>
            <Sprig color={color.accent} size={120} corner={ui.rtl ? "bottomLeft" : "bottomRight"} opacity={0.35} tilt={ui.rtl ? -20 : 20} />
            <Txt ui={ui} variant="display" tone="primary" serif style={styles.quote}>{ui.rtl ? "”" : "“"}</Txt>
            <Txt ui={ui} variant="h3" tone="inkSoft" serif style={{ flex: 1, paddingTop: space.xs }}>{L("home.note")}</Txt>
          </View>
          </>
        )}
      </Page>
      <EmergencySheet ui={ui} open={sos} onClose={() => setSos(false)} loadCareTeam={loadCareTeam} />
      {onEasy && <EasySheet ui={ui} open={easySheet} onClose={() => setEasySheet(false)} onChange={onEasy} />}
    </>
  );
}

/**
 * Easy mode's home, for patients who read little: what is left today as big picture cards, then one big
 * button per zone. Every card has a speaker button that reads it, and opens with one tap.
 */
function EasyBody({
  ui,
  L,
  todo,
  zones: zoneList,
  onOpen,
  onTab,
}: {
  ui: PatientUi;
  L: (k: PatientStringKey, v?: Record<string, number>) => string;
  todo: FeedItem[];
  zones: ("a" | "b" | "c")[];
  onOpen: (path: string) => void;
  onTab: (zone: "a" | "b" | "c") => void;
}) {
  // Picture on the reading side, speaker at the end. The web page is already right to left for Arabic;
  // phones are mirrored here.
  const row = ui.rtl && Platform.OS !== "web" ? "row-reverse" : "row";
  return (
    <>
      <View style={[styles.easyHead, { flexDirection: row }]}>
        <Txt ui={ui} variant="h2" serif style={{ flex: 1 }}>{L("easy.todo")}</Txt>
        <SpeakButton ui={ui} text={[L("easy.todo"), ...(todo.length ? todo.map((f) => L(`feed.${f.kind}` as PatientStringKey)) : [L("easy.nothing")])].join(". ")} />
      </View>
      {todo.length === 0 ? (
        <View style={styles.easyEmpty}>
          <Icon name="check" color={color.primary} size={40} />
          <Txt ui={ui} variant="h3" tone="inkSoft" center>{L("easy.nothing")}</Txt>
        </View>
      ) : (
        todo.map((f) => {
          const title = L(`feed.${f.kind}` as PatientStringKey);
          const body = L(`feed.${f.kind}.${f.state}` as PatientStringKey, { n: f.count });
          return (
            <View key={f.kind} style={[styles.easyCard, { flexDirection: row, minHeight: ui.minTouch * 1.8 }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${title}. ${body}`}
                disabled={!f.path}
                onPress={() => f.path && onOpen(f.path)}
                style={({ pressed }) => [styles.easyMain, { flexDirection: row }, pressed && { opacity: 0.85 }]}
              >
                <View style={styles.easyIcon}>
                  <Icon name={FEED_ICON[f.kind]} color={color.onPrimary} size={36} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt ui={ui} variant="h3">{title}</Txt>
                  <Txt ui={ui} tone="inkSoft">{body}</Txt>
                </View>
              </Pressable>
              <SpeakButton ui={ui} text={`${title}. ${body}`} />
            </View>
          );
        })
      )}

      {zoneList.length > 0 && (
        <>
          <Txt ui={ui} variant="h2" serif style={{ marginTop: space.sm }}>{L("easy.zones")}</Txt>
          {zoneList.map((z) => (
            <View key={z} style={[styles.easyZone, { flexDirection: row, minHeight: ui.minTouch * 1.6 }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={L(`tab.${z}`)}
                onPress={() => onTab(z)}
                style={({ pressed }) => [styles.easyMain, { flexDirection: row }, pressed && { opacity: 0.85 }]}
              >
                <View style={styles.easyZoneIcon}>
                  <Icon name={ZONE_ICON[z]} color={color.primary} size={36} />
                </View>
                <Txt ui={ui} variant="h2" tone="onPrimary" style={{ flex: 1 }}>{L(`tab.${z}`)}</Txt>
              </Pressable>
              <SpeakButton ui={ui} text={L(`tab.${z}`)} light />
            </View>
          ))}
        </>
      )}
    </>
  );
}

/**
 * One line of today's timeline: a check circle on a thin rail (filled once something is sent, a dot for
 * news), the title and one fact, and a chevron when it opens a module.
 */
function Step({ ui, item, L, onOpen, last }: { ui: PatientUi; item: FeedItem; L: (k: PatientStringKey, v?: Record<string, number>) => string; onOpen: (path: string) => void; last: boolean }) {
  const row = ui.rtl ? "row-reverse" : "row";
  const body = L(`feed.${item.kind}.${item.state}` as PatientStringKey, { n: item.count });
  const done = item.state === "done";
  const info = item.state === "info";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${L(`feed.${item.kind}` as PatientStringKey)}. ${body} ${L(`feed.tag.${item.state}`)}`}
      disabled={!item.path}
      onPress={() => item.path && onOpen(item.path)}
      style={({ pressed }) => [styles.step, { minHeight: ui.minTouch + 16, flexDirection: row }, pressed && { backgroundColor: color.primarySoft }]}
    >
      <View style={styles.railCol}>
        <View style={[styles.check, done && styles.checkDone, info && styles.checkInfo]}>
          {done ? <Icon name="check" color={color.onPrimary} size={16} /> : info ? <View style={styles.infoDot} /> : null}
        </View>
        {!last && <View style={styles.rail} />}
      </View>
      <View style={{ flex: 1, gap: 2, paddingVertical: space.xs }}>
        <View style={[{ flexDirection: row, alignItems: "center", gap: 6 }]}>
          <Icon name={FEED_ICON[item.kind]} color={color.primary} size={16} />
          <Txt ui={ui} variant="label" tone={done ? "inkSoft" : "ink"} style={{ flexShrink: 1 }}>{L(`feed.${item.kind}` as PatientStringKey)}</Txt>
        </View>
        <Txt ui={ui} variant="small" tone="muted">{body}</Txt>
      </View>
      {item.state === "todo" ? (
        <View style={styles.tagTodo}>
          <Txt ui={ui} variant="small" tone="onPrimary">{L("feed.tag.todo")}</Txt>
        </View>
      ) : item.path ? (
        <Icon name={ui.rtl ? "back" : "next"} color={color.muted} size={16} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: "center", justifyContent: "space-between", rowGap: space.xs, paddingHorizontal: space.lg, paddingVertical: space.xs, width: "100%", maxWidth: 560, alignSelf: "center" },
  hello: { alignItems: "center", gap: space.sm },
  avatar: { width: 64, height: 64, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primary, borderWidth: 3, borderColor: color.surface },

  day: { padding: space.lg, borderRadius: radius.sheet + 4, backgroundColor: color.primary, overflow: "hidden" },
  dayRow: { alignItems: "center", gap: space.md },
  meterHead: { justifyContent: "space-between" },
  visit: { alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.accentSoft, overflow: "hidden" },
  visitIcon: { width: 48, height: 48, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  visitPill: { paddingHorizontal: space.sm, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.primary },

  sectionHead: { alignItems: "center", gap: space.xs },
  countBadge: { minWidth: 28, height: 28, paddingHorizontal: 8, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primary },

  strip: { gap: 6, marginTop: space.xs },
  datePill: { flex: 1, alignItems: "center", gap: 2, paddingVertical: space.xs, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  datePillToday: { backgroundColor: color.primary, borderColor: color.primary, transform: [{ scale: 1.06 }] },
  pillDot: { width: 6, height: 6, borderRadius: 3, marginTop: 2, backgroundColor: "transparent" },
  weekLine: { alignItems: "center", gap: space.xs, marginTop: -space.xs },

  plan: { gap: space.sm, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  planBar: { alignItems: "center", gap: space.sm },
  step: { alignItems: "stretch", gap: space.sm, borderRadius: radius.card, paddingHorizontal: 4 },
  railCol: { width: 26, alignItems: "center", paddingTop: space.sm },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: color.lineStrong, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" },
  checkDone: { backgroundColor: color.primary, borderColor: color.primary },
  checkInfo: { borderColor: color.primary },
  infoDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.primary },
  rail: { flex: 1, width: 2, marginTop: 4, backgroundColor: color.line },
  tagTodo: { alignSelf: "center", paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.primary },

  note: { gap: space.xs, padding: space.lg, paddingBottom: space.xl, overflow: "hidden", borderRadius: radius.sheet, backgroundColor: color.accentSoft },
  quote: { fontSize: 64, lineHeight: 64, marginTop: -8 },

  topActions: { alignItems: "center", gap: space.xs },
  easyHead: { alignItems: "center", gap: space.sm, marginTop: space.xs },
  easyEmpty: { alignItems: "center", gap: space.xs, padding: space.lg, borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  easyCard: { alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 2, borderColor: color.primary },
  easyMain: { flex: 1, alignItems: "center", gap: space.md, alignSelf: "stretch" },
  easyIcon: { width: 72, height: 72, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primary },
  easyZone: { alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.primary },
  easyZoneIcon: { width: 72, height: 72, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft },
  tiles: { gap: space.xs },
  tile: { flex: 1, gap: 4, padding: space.sm, overflow: "hidden", borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  tileLead: { backgroundColor: color.primary, borderColor: color.primary },
  tileIcon: { width: 40, height: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft, marginBottom: 4 },
});
