import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { color, space, type PatientScreenProps } from "@hk/ui";
import { Card, Txt, type PatientUi } from "@hk/ui/native";
import type { ModuleId } from "@hk/contracts";
import type { EnergyResponse, FoodList, LocalText, WeatherResponse } from "../contracts.js";
import { formatRange } from "../domain/totals.js";
import { pick, tc } from "../i18n/index.js";
import { EnergyCheck } from "./EnergyCheck.js";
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

/**
 * Every piece of advice in one page, for the modules the doctor switched on: today's weather, the
 * meal tips tied to the doctor's goals, the Tunisian foods holding the most of what the doctor limits,
 * and fatigue with the day's energy question. Advice is general: none of it depends on what the patient logged.
 */
export function AdviceScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const on = (...m: ModuleId[]) => m.some((x) => ctx.enabledModules.includes(x));
  const paths = {
    weather: on("c.weather", "c.uv-reminder") ? "/zone-c/weather" : null,
    tips: on("c.meal-tips") ? "/zone-c/tips" : null,
    lists: on("c.meal-tips") ? "/zone-c/food-lists" : null,
    energy: on("c.fatigue-tips") ? "/zone-c/energy" : null,
  };
  const weather = useLoad<WeatherResponse>(api, paths.weather);
  const tips = useLoad<LocalText[]>(api, paths.tips);
  const lists = useLoad<FoodList[]>(api, paths.lists);
  const energy = useLoad<EnergyResponse>(api, paths.energy);

  // A section that cannot load is left out: the others still show. The weather joins when it comes.
  const ready = ([[paths.tips, tips], [paths.lists, lists], [paths.energy, energy]] as const).every(
    ([path, l]) => !path || l.data !== null || l.failed,
  );
  const today = weather.data?.status === "card" ? weather.data : null;
  const empty = !today && !tips.data?.length && !lists.data?.length && !energy.data;

  return (
    <ZonePage ctx={ctx} title="c.advice.title" ready={ready}>
      {today && (
        <Section ui={ui} title={today.kinds.map((k) => tc(locale, `c.weather.${k}`)).join(" · ")}>
          {today.advice.map((a) => <Point key={a.fr} ui={ui} text={pick(a, locale)} />)}
          {today.simulated && <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.weather.simulated")}</Txt>}
        </Section>
      )}

      {!!tips.data?.length && (
        <Section ui={ui} title={tc(locale, "c.advice.meals")}>
          {tips.data.map((t) => <Point key={t.fr} ui={ui} text={pick(t, locale)} />)}
        </Section>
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

      {energy.data && (
        <Section ui={ui} title={tc(locale, "c.advice.energy")}>
          {energy.data.tips.map((t) => <Point key={t.fr} ui={ui} text={pick(t, locale)} />)}
          <EnergyCheck ui={ui} api={api} data={energy.data} child={ctx.patient.ageBand === "child"} onSaved={() => void energy.reload()} />
        </Section>
      )}

      {empty && <Txt ui={ui} tone="muted">{tc(locale, "c.advice.empty")}</Txt>}
      {!!lists.data?.length && <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.lists.note")}</Txt>}
    </ZonePage>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm },
  point: { alignItems: "flex-start", gap: space.sm },
  dot: { width: 8, height: 8, marginTop: 9, borderRadius: 4, backgroundColor: color.accent },
  food: { alignItems: "center", gap: space.md, paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: color.line },
});
