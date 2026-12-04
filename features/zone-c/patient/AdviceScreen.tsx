import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Card, Txt, type PatientUi } from "@hk/ui/native";
import type { ModuleId } from "@hk/contracts";
import type { AdviceReason, AdviceTip, FoodList, WeatherResponse } from "../contracts.js";
import { formatRange } from "../domain/totals.js";
import { pick, tc } from "../i18n/index.js";
import { useLoad, useUi, ZonePage } from "./parts.js";

/** Rows follow the reading direction; `direction` is pinned so the web page's dir=rtl does not flip them twice. */
const row = (ui: PatientUi) => ({ direction: "ltr" as const, flexDirection: ui.rtl ? ("row-reverse" as const) : ("row" as const) });

function Section({ ui, title, children }: { ui: PatientUi; title: string; children: ReactNode }) {
  return (
    <Card>
      <Txt ui={ui} variant="h3" serif>{title}</Txt>
      <View style={styles.list}>{children}</View>
    </Card>
  );
}

function Point({ ui, text }: { ui: PatientUi; text: string }) {
  return (
    <View style={[row(ui), styles.point]}>
      <View style={styles.dot} />
      <Txt ui={ui} style={{ flex: 1 }}>{text}</Txt>
    </View>
  );
}

/** Why a tip is here, in a few words: "Lupus", "Votre semaine : 10 min d'activité", "Objectif : sel". */
const reasonOf = (b: AdviceReason, locale: PatientUi["locale"]) =>
  "profile" in b
    ? tc(locale, `c.profile.${b.profile}` as Parameters<typeof tc>[1])
    : "weekMinutes" in b
      ? tc(locale, "c.advice.because-week", { n: b.weekMinutes })
      : tc(locale, "c.advice.because-goal", { nutrient: tc(locale, `c.nutrient.${b.goal}`) });

/** One tip: why it is shown, then the tip. */
function Tip({ ui, tip }: { ui: PatientUi; tip: AdviceTip }) {
  return (
    <Card style={styles.tip}>
      <View style={styles.reason}>
        <Txt ui={ui} variant="small" tone="primary" style={{ fontWeight: "600" }}>{reasonOf(tip.because, ui.locale)}</Txt>
      </View>
      <Txt ui={ui}>{pick(tip.text, ui.locale)}</Txt>
    </Card>
  );
}

/**
 * Advice for this patient, for the modules the doctor switched on: today's weather, then the tips that fit
 * them (their profile, their week's activity, the doctor's goals), each saying why it is shown, then the
 * Tunisian foods holding the most of what the doctor limits. Wording stays general: no amount, no judgement.
 */
export function AdviceScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const on = (...m: ModuleId[]) => m.some((x) => ctx.enabledModules.includes(x));
  const paths = {
    weather: on("c.weather", "c.uv-reminder") ? "/zone-c/weather" : null,
    advice: "/zone-c/advice",
    lists: on("c.meal-tips") ? "/zone-c/food-lists" : null,
  };
  const weather = useLoad<WeatherResponse>(api, paths.weather);
  const advice = useLoad<AdviceTip[]>(api, paths.advice);
  const lists = useLoad<FoodList[]>(api, paths.lists);

  // A section that cannot load is left out: the others still show. The weather joins when it comes.
  const ready = ([[paths.advice, advice], [paths.lists, lists]] as const).every(([path, l]) => !path || l.data !== null || l.failed);
  const today = weather.data?.status === "card" ? weather.data : null;
  const empty = !today && !advice.data?.length && !lists.data?.length;

  return (
    <ZonePage ctx={ctx} title="c.advice.title" ready={ready}>
      {today && (
        <Section ui={ui} title={today.kinds.map((k) => tc(locale, `c.weather.${k}`)).join(" · ")}>
          {today.advice.map((a) => <Point key={a.fr} ui={ui} text={pick(a, locale)} />)}
          {today.simulated && <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.weather.simulated")}</Txt>}
        </Section>
      )}

      {!!advice.data?.length && (
        <View style={{ gap: space.sm }}>
          <Txt ui={ui} variant="h2" serif>{tc(locale, "c.advice.for-you")}</Txt>
          {advice.data.map((t) => <Tip key={t.id} ui={ui} tip={t} />)}
        </View>
      )}

      {lists.data?.map((l) => (
        <Section key={l.nutrient} ui={ui} title={tc(locale, "c.lists.nutrient", { nutrient: tc(locale, `c.nutrient.${l.nutrient}`) })}>
          {l.foods.map((f) => (
            <View key={f.id} style={[row(ui), styles.food]}>
              <View style={{ flex: 1 }}>
                <Txt ui={ui}>{pick(f.name, locale)}</Txt>
                <Txt ui={ui} variant="small" tone="muted">{`1 ${tc(locale, `c.measure.${f.measure}`)}`}</Txt>
              </View>
              {f.amount && <Txt ui={ui} variant="label" style={{ fontVariant: ["tabular-nums"] }}>{`${formatRange(f.amount)} g`}</Txt>}
            </View>
          ))}
        </Section>
      ))}

      {empty && <Txt ui={ui} tone="muted">{tc(locale, "c.advice.empty")}</Txt>}
      {!!lists.data?.length && <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.lists.note")}</Txt>}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm },
  point: { alignItems: "flex-start", gap: space.sm },
  dot: { width: 8, height: 8, marginTop: 9, borderRadius: 4, backgroundColor: color.accent },
  tip: { gap: space.sm },
  reason: { alignSelf: "flex-start", paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: color.primarySoft },
  food: { alignItems: "center", gap: space.md, paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: color.line },
});
