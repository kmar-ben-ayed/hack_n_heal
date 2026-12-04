import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { CareTeam, PatientWithModules } from "@hk/contracts";
import { MODULE_LABELS, t } from "@hk/i18n";
import { color, radius, space } from "@hk/ui";
import { Button, Card, ListenButton, Page, SimLabel, Tag, Txt, patientUi } from "@hk/ui/native";
import { homeSections, type HomeTile } from "../lib/home";
import { zones } from "../zones";
import { EmergencyButton, EmergencySheet } from "../components/EmergencySheet";

/** Date in the patient's language, with Western digits 0 to 9 in every language (PRODUCT.md). */
const today = (locale: string) =>
  new Date().toLocaleDateString(locale === "fr" ? "fr-FR" : "ar-TN-u-nu-latn", { weekday: "long", day: "numeric", month: "long" });

/**
 * Home. Answers "what do I do today?" first, then lists only the modules the doctor switched on,
 * grouped by zone and named in the patient's language. Sized for the age band; mirrored for RTL.
 * A tile opens its zone's screen (declared in the zone manifest's patientRoutes); until a zone
 * ships one, its modules say "coming soon".
 */
export function HomeScreen({
  ctx,
  onOpen,
  onLogout,
  loadCareTeam,
  onPrivacy,
  onAppointments,
}: {
  ctx: PatientWithModules;
  onOpen: (path: string) => void;
  onLogout: () => void;
  /** The doctor's numbers for the emergency sheet. */
  loadCareTeam?: () => Promise<CareTeam>;
  /** Relatives who see the follow-up, and the doctor's reads of the record (task K6). */
  onPrivacy?: () => void;
  onAppointments?: () => void;
}) {
  const { locale, ageBand, displayName } = ctx.patient;
  const ui = patientUi(locale, ageBand);
  const L = (k: Parameters<typeof t>[1], vars?: Record<string, number>) => t(locale, k, vars);
  const sections = homeSections(zones, ctx.enabledModules);
  const ready = sections.flatMap((s) => s.modules).filter((m) => m.path);
  const firstName = displayName.split(" ")[0] ?? displayName;
  const [sos, setSos] = useState(false);
  const row = ui.rtl ? "row-reverse" : "row";
  /** The tile's own name when it stands for several modules (Darija falls back to Arabic), else the module's. */
  const nameOf = (m: HomeTile) => (m.label ? (m.label[locale] ?? (locale === "ar-TN" ? m.label.ar : undefined) ?? m.label.fr) : MODULE_LABELS[locale][m.moduleId]);

  return (
    <>
      <View style={[styles.top, { flexDirection: row }]}>
        <SimLabel ui={ui} text={L("common.simulated")} />
        <EmergencyButton ui={ui} onPress={() => setSos(true)} />
      </View>
      <Page>
        <View style={{ gap: space.xxs }}>
          <Txt ui={ui} variant="h1">{`${L("home.greeting")} ${firstName}`}</Txt>
          <Txt ui={ui} tone="muted">{today(locale)}</Txt>
        </View>
        <ListenButton
          ui={ui}
          lines={[
            `${L("home.greeting")} ${firstName}`,
            today(locale),
            L("home.today"),
            ...(ready.length === 0 ? [L("home.today-empty")] : ready.slice(0, ui.showPictograms ? 1 : 3).map((m) => MODULE_LABELS[locale][m.moduleId])),
          ]}
        />

        <Card tone="primary" style={{ gap: space.sm }}>
          <Txt ui={ui} variant="h2" tone="onPrimary">{L("home.today")}</Txt>
          {ready.length === 0 ? (
            <Txt ui={ui} tone="onPrimary">{L("home.today-empty")}</Txt>
          ) : (
            ready.slice(0, ui.showPictograms ? 1 : 3).map((m) => (
              <Pressable
                key={m.moduleId}
                accessibilityRole="button"
                onPress={() => onOpen(m.path!)}
                style={({ pressed }) => [styles.todayItem, { minHeight: ui.minTouch, flexDirection: row }, pressed && { opacity: 0.85 }]}
              >
                <Txt ui={ui} variant="label" style={{ flex: 1 }}>{nameOf(m)}</Txt>
                <Txt ui={ui} variant="h3" tone="primary">{ui.rtl ? "‹" : "›"}</Txt>
              </Pressable>
            ))
          )}
          {sections.length > 0 && (
            <Txt ui={ui} variant="small" tone="onPrimary" style={{ opacity: 0.9 }}>
              {L("home.today-count", { n: ctx.enabledModules.length })}
            </Txt>
          )}
        </Card>

        {sections.length === 0 ? (
          <Card>
            <Txt ui={ui} tone="inkSoft">{L("home.empty")}</Txt>
          </Card>
        ) : (
          <View style={{ gap: space.lg, marginTop: space.xs }}>
            <Txt ui={ui} variant="h2">{L("home.modules")}</Txt>
            {sections.map((s) => (
              <View key={s.zone} style={{ gap: space.xs }} accessibilityRole="list">
                <Txt ui={ui} variant="label" tone="muted">{L(`home.zone.${s.zone}`)}</Txt>
                <View style={styles.group}>
                  {s.modules.map((m, i) => (
                    <Pressable
                      key={m.moduleId}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: !m.path }}
                      accessibilityHint={m.path ? undefined : L("home.soon")}
                      disabled={!m.path}
                      onPress={() => m.path && onOpen(m.path)}
                      style={({ pressed }) => [
                        styles.tile,
                        { minHeight: ui.minTouch + 8, flexDirection: row },
                        i > 0 && styles.tileDivider,
                        pressed && { backgroundColor: color.primarySoft },
                      ]}
                    >
                      <Txt ui={ui} variant="label" tone={m.path ? "ink" : "inkSoft"} style={{ flex: 1 }}>
                        {nameOf(m)}
                      </Txt>
                      {m.path ? (
                        <Txt ui={ui} variant="h3" tone="primary">{ui.rtl ? "‹" : "›"}</Txt>
                      ) : (
                        <Tag ui={ui} text={L("home.soon")} />
                      )}
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}
          </View>
        )}

        <View style={{ marginTop: space.lg, gap: space.xs }}>
          {onAppointments && <Button ui={ui} variant="secondary" label={L("rdv.open")} onPress={onAppointments} />}
          {onPrivacy && <Button ui={ui} variant="secondary" label={L("privacy.open")} onPress={onPrivacy} />}
          <Button ui={ui} variant="ghost" label={L("common.logout")} onPress={onLogout} />
        </View>
      </Page>
      <EmergencySheet ui={ui} open={sos} onClose={() => setSos(false)} loadCareTeam={loadCareTeam} />
    </>
  );
}

const styles = StyleSheet.create({
  top: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  todayItem: { alignItems: "center", gap: space.sm, backgroundColor: color.surface, borderRadius: radius.control, paddingHorizontal: space.md },
  group: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, overflow: "hidden" },
  tile: { alignItems: "center", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  tileDivider: { borderTopWidth: 1, borderTopColor: color.line },
});
