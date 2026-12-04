import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { ActivityItem, ModuleId, PatientWithModules } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { color, createZoneApi, radius, space } from "@hk/ui";
import { DotRing, Icon, Meter, Page, Rings, SimLabel, Txt, patientUi, type IconName, type PatientUi } from "@hk/ui/native";
import { API_URL } from "../lib/config";
import { buildDashboard, type FeedItem } from "../lib/dashboard";
import { homeSections } from "../lib/home";
import { tokenStore } from "../lib/storage";
import { zones } from "../zones";
import { EmergencyButton, EmergencySheet } from "../components/EmergencySheet";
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
}: {
  ctx: PatientWithModules;
  onOpen: (path: string) => void;
  onTab: (zone: "a" | "b" | "c") => void;
  /** Reports what is left to do today, per zone, for the tab bar's counts. */
  onTodo?: (todo: Record<"a" | "b" | "c", number>) => void;
}) {
  const { locale, ageBand, displayName } = ctx.patient;
  const ui = patientUi(locale, ageBand);
  const L = (k: PatientStringKey, vars?: Record<string, number>) => t(locale, k, vars);
  const firstName = displayName.split(" ")[0] ?? displayName;
  const [sos, setSos] = useState(false);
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

  const paths = useMemo(() => new Map(homeSections(zones, ctx.enabledModules).flatMap((s) => s.modules.filter((m) => m.path).map((m) => [m.moduleId, m.path!] as const))), [ctx.enabledModules.join()]);
  const dash = buildDashboard({ activity, enabled: ctx.enabledModules, paths, weeklyDue, newReplies });
  const max = Math.max(1, ...dash.week.map((w) => w.count));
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
      <View style={[styles.top, { flexDirection: row }]}>
        <SimLabel ui={ui} text={L("common.simulated")} />
        <EmergencyButton ui={ui} onPress={() => setSos(true)} />
      </View>
      <Page>
        {/* Greeting */}
        <View style={[styles.hello, { flexDirection: row }]}>
          <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no">
            <Txt ui={ui} variant="h2" tone="primary">{firstName.slice(0, 1).toUpperCase()}</Txt>
          </View>
          <View style={{ flex: 1 }}>
            <Txt ui={ui} variant="h1">{`${L("home.greeting")} ${firstName}`}</Txt>
            <Txt ui={ui} tone="muted">{`${today(locale)} · ${L("home.sub")}`}</Txt>
          </View>
        </View>

        {/* My day: what is done today, as a ring of dots and one meter per zone */}
        {tasks.length > 0 && (
          <View style={styles.day}>
            <Rings color={color.accent} size={220} corner="topRight" opacity={0.22} />
            <Rings color={color.surface} size={140} corner="bottomLeft" opacity={0.08} />
            <View style={[styles.dayRow, { flexDirection: row }]}>
              <DotRing done={doneCount} total={tasks.length} size={ui.fontScale > 1.2 ? 120 : 108} on={color.accent} off="rgba(255,255,255,0.18)">
                <Txt ui={ui} variant="h1" tone="onPrimary" center>{`${doneCount}/${tasks.length}`}</Txt>
              </DotRing>
              <View style={{ flex: 1, gap: space.xs }}>
                <Txt ui={ui} variant="h2" tone="onPrimary">{L("day.title")}</Txt>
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

        {/* Today, like notifications */}
        <View style={[styles.sectionHead, { flexDirection: row }]}>
          <Txt ui={ui} variant="h2" style={{ flex: 1 }}>{L("home.today")}</Txt>
          {dash.feed.some((f) => f.state === "todo") && (
            <View style={styles.countBadge}>
              <Txt ui={ui} variant="small" tone="onPrimary">{dash.feed.filter((f) => f.state === "todo").length}</Txt>
            </View>
          )}
        </View>
        {dash.feed.length === 0 ? (
          <View style={styles.empty}>
            <Txt ui={ui} tone="inkSoft" center>{L("home.today-empty")}</Txt>
          </View>
        ) : (
          <View style={{ gap: space.xs }} accessibilityRole="list">
            {dash.feed.map((f) => (
              <Notice key={f.kind} ui={ui} item={f} L={L} onOpen={onOpen} />
            ))}
          </View>
        )}

        {/* The week */}
        <View style={styles.week}>
          <View style={[styles.weekHead, { flexDirection: row }]}>
            <View style={{ flex: 1 }}>
              <Txt ui={ui} variant="h3">{L("week.title")}</Txt>
              <Txt ui={ui} variant="small" tone="muted">{L("week.sub")}</Txt>
            </View>
            <View style={styles.bigNumber}>
              <Txt ui={ui} variant="h1" tone="primary">{`${dash.activeDays}/7`}</Txt>
              <Txt ui={ui} variant="small" tone="muted" center>{L("week.active")}</Txt>
            </View>
          </View>
          <View style={[styles.steps, { flexDirection: row }]} accessibilityElementsHidden importantForAccessibility="no">
            {dash.week.map((w) => (
              <View key={w.key} style={[styles.step, w.count > 0 && styles.stepOn, w.today && w.count === 0 && styles.stepToday]} />
            ))}
          </View>
          <View style={[styles.bars, { flexDirection: row }]}>
            {dash.week.map((w) => (
              <View key={w.key} style={styles.barCol} accessible accessibilityLabel={`${w.date.toLocaleDateString(loc(locale), { weekday: "long" })} : ${w.count}`}>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { height: `${Math.max(w.count ? 14 : 0, (w.count / max) * 100)}%` }, w.today ? styles.barToday : null]} />
                </View>
                <View style={[styles.dayChip, w.today && styles.dayChipToday]}>
                  <Txt ui={ui} variant="small" tone={w.today ? "onPrimary" : "muted"} center>
                    {w.date.toLocaleDateString(loc(locale), { weekday: "narrow" })}
                  </Txt>
                </View>
              </View>
            ))}
          </View>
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
      </Page>
      <EmergencySheet ui={ui} open={sos} onClose={() => setSos(false)} />
    </>
  );
}

/** One "today" line: icon, title, one fact, a state tag. Opens its module when it has one. */
function Notice({ ui, item, L, onOpen }: { ui: PatientUi; item: FeedItem; L: (k: PatientStringKey, v?: Record<string, number>) => string; onOpen: (path: string) => void }) {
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
      style={({ pressed }) => [styles.notice, { minHeight: ui.minTouch + 20, flexDirection: row }, done && styles.noticeDone, info && styles.noticeInfo, pressed && { opacity: 0.88 }]}
    >
      <View style={[styles.noticeIcon, done && { backgroundColor: color.surface }, info && { backgroundColor: color.primary }]}>
        <Icon name={done ? "check" : FEED_ICON[item.kind]} color={info ? color.onPrimary : color.primary} />
        {item.state === "todo" && <View style={styles.dot} />}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt ui={ui} variant="label" tone={done ? "inkSoft" : "ink"}>{L(`feed.${item.kind}` as PatientStringKey)}</Txt>
        <Txt ui={ui} variant="small" tone="muted">{body}</Txt>
      </View>
      <View style={[styles.tag, item.state === "todo" && styles.tagTodo, info && styles.tagInfo]}>
        <Txt ui={ui} variant="small" tone={item.state === "todo" || info ? "onPrimary" : "muted"}>{L(`feed.tag.${item.state}`)}</Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg, paddingVertical: space.xs, width: "100%", maxWidth: 560, alignSelf: "center" },
  hello: { alignItems: "center", gap: space.sm },
  avatar: { width: 56, height: 56, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft, borderWidth: 3, borderColor: color.surface },

  day: { padding: space.lg, borderRadius: radius.sheet + 4, backgroundColor: color.primary, overflow: "hidden" },
  dayRow: { alignItems: "center", gap: space.md },
  meterHead: { justifyContent: "space-between" },
  visit: { alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.accentSoft, overflow: "hidden" },
  visitIcon: { width: 48, height: 48, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  visitPill: { paddingHorizontal: space.sm, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.primary },

  sectionHead: { alignItems: "center", gap: space.xs, marginTop: space.xs },
  countBadge: { minWidth: 28, height: 28, paddingHorizontal: 8, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.primary },
  empty: { padding: space.lg, borderRadius: radius.sheet, backgroundColor: color.surfaceSunken },

  notice: { alignItems: "center", gap: space.sm, padding: space.sm, paddingRight: space.sm, borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  noticeDone: { backgroundColor: color.surfaceSunken, borderColor: color.surfaceSunken },
  noticeInfo: { backgroundColor: color.primarySoft, borderColor: color.primarySoft },
  noticeIcon: { width: 48, height: 48, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft },
  dot: { position: "absolute", top: 2, right: 2, width: 12, height: 12, borderRadius: 6, backgroundColor: color.accent, borderWidth: 2, borderColor: color.surface },
  tag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.surface },
  tagTodo: { backgroundColor: color.primary },
  tagInfo: { backgroundColor: color.primary },

  week: { gap: space.md, padding: space.md, borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, marginTop: space.xs },
  weekHead: { alignItems: "center", gap: space.sm },
  bigNumber: { alignItems: "center", maxWidth: 110 },
  steps: { gap: 6 },
  step: { flex: 1, height: 10, borderRadius: radius.pill, backgroundColor: color.surfaceSunken },
  stepOn: { backgroundColor: color.primary },
  stepToday: { borderWidth: 2, borderColor: color.accent, backgroundColor: color.surface },
  bars: { gap: 8, height: 150, alignItems: "flex-end" },
  barCol: { flex: 1, height: "100%", alignItems: "center", gap: 6 },
  barTrack: { flex: 1, width: "100%", maxWidth: 34, justifyContent: "flex-end", borderRadius: radius.pill, backgroundColor: color.surfaceSunken, overflow: "hidden" },
  barFill: { width: "100%", borderRadius: radius.pill, backgroundColor: color.accent },
  barToday: { backgroundColor: color.primary },
  dayChip: { minWidth: 28, paddingHorizontal: 4, paddingVertical: 2, borderRadius: radius.pill },
  dayChipToday: { backgroundColor: color.primary },

  tiles: { gap: space.xs },
  tile: { flex: 1, gap: 4, padding: space.sm, overflow: "hidden", borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  tileLead: { backgroundColor: color.primary, borderColor: color.primary },
  tileIcon: { width: 40, height: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: color.accentSoft, marginBottom: 4 },
});
