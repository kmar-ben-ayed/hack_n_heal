import { useState } from "react";
import type { PatientScreenProps } from "@hk/ui";
import { Button, Card, Txt } from "@hk/ui/native";
import { EnergyLevel, SleepLevel, type EnergyInput, type EnergyResponse } from "../contracts.js";
import { pick, tc } from "../i18n/index.js";
import { Chip, ErrorCard, formatDay, useLoad, useUi, Wrap, ZonePage } from "./parts.js";

/** Energy and sleep, once a day, as the patient feels them. The tips never depend on the answer. */
export function EnergyScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const { data, failed, reload } = useLoad<EnergyResponse>(api, "/zone-c/energy");
  const [energy, setEnergy] = useState<EnergyInput["energy"] | null>(null);
  const [sleep, setSleep] = useState<EnergyInput["sleep"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"saved" | "error" | null>(null);
  const [onYesterday, setOnYesterday] = useState(false);
  const day = data && (onYesterday ? data.yesterday : data.day);
  const today = data?.recent.find((r) => r.day === day);
  const e = energy ?? today?.energy ?? null;
  const s = sleep ?? today?.sleep ?? null;

  async function save() {
    if (!day || !e || !s) return;
    setBusy(true);
    setNotice(null);
    try {
      await api.post("/zone-c/energy", { day, energy: e, sleep: s } satisfies EnergyInput);
      setNotice("saved");
      void reload();
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ZonePage ctx={ctx} title="c.energy.title" ready={!!data} failed={failed} onRetry={reload}>
      {ctx.patient.ageBand !== "child" && (
        <Wrap ui={ui}>
          {[false, true].map((y) => (
            <Chip key={String(y)} ui={ui} label={tc(locale, y ? "c.meal.yesterday" : "c.energy.today")} on={onYesterday === y} onPress={() => { setNotice(null); setEnergy(null); setSleep(null); setOnYesterday(y); }} />
          ))}
        </Wrap>
      )}
      <Txt ui={ui} variant="label">{tc(locale, onYesterday ? "c.energy.question-yesterday" : "c.energy.question")}</Txt>
      <Wrap ui={ui}>{EnergyLevel.options.map((k) => <Chip key={k} ui={ui} label={tc(locale, `c.energy.${k}`)} on={e === k} onPress={() => { setNotice(null); setEnergy(k); }} />)}</Wrap>
      <Txt ui={ui} variant="label">{tc(locale, "c.sleep.question")}</Txt>
      <Wrap ui={ui}>{SleepLevel.options.map((k) => <Chip key={k} ui={ui} label={tc(locale, `c.sleep.${k}`)} on={s === k} onPress={() => { setNotice(null); setSleep(k); }} />)}</Wrap>
      <Button ui={ui} label={tc(locale, "c.save")} onPress={save} busy={busy} disabled={!e || !s} />
      {notice === "saved" && <Txt ui={ui} accessibilityRole="alert">{tc(locale, "c.saved")}</Txt>}
      {notice === "error" && <ErrorCard ui={ui} />}
      {data?.tips.map((tip) => <Card key={tip.fr}><Txt ui={ui}>{pick(tip, locale)}</Txt></Card>)}
      {!!data?.recent.length && <Txt ui={ui} variant="h3">{tc(locale, "c.energy.mine")}</Txt>}
      {data?.recent.map((r) => (
        <Txt key={r.day} ui={ui}>{`${formatDay(r.day, locale)} · ${tc(locale, "c.energy.short")} : ${tc(locale, `c.energy.${r.energy}`)} · ${tc(locale, "c.sleep.short")} : ${tc(locale, `c.sleep.${r.sleep}`)}`}</Txt>
      ))}
    </ZonePage>
  );
}
