import { useState } from "react";
import { View } from "react-native";
import { space } from "@hk/ui";
import { Button, Txt, type PatientUi } from "@hk/ui/native";
import { EnergyLevel, SleepLevel, type EnergyInput, type EnergyResponse } from "../contracts.js";
import { tc } from "../i18n/index.js";
import { Chip, ErrorCard, Wrap } from "./parts.js";

/**
 * Energy and sleep, once a day, as the patient feels them: part of the fatigue section of the advice
 * page. The fatigue tips never depend on the answer.
 */
export function EnergyCheck({ ui, api, data, child, onSaved }: {
  ui: PatientUi;
  api: { post: <T>(path: string, body: unknown) => Promise<T> };
  data: EnergyResponse;
  child: boolean;
  onSaved: () => void;
}) {
  const { locale } = ui;
  const [energy, setEnergy] = useState<EnergyInput["energy"] | null>(null);
  const [sleep, setSleep] = useState<EnergyInput["sleep"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"saved" | "error" | null>(null);
  const [onYesterday, setOnYesterday] = useState(false);
  const day = onYesterday ? data.yesterday : data.day;
  const given = data.recent.find((r) => r.day === day);
  const e = energy ?? given?.energy ?? null;
  const s = sleep ?? given?.sleep ?? null;

  async function save() {
    if (!e || !s) return;
    setBusy(true);
    setNotice(null);
    try {
      await api.post("/zone-c/energy", { day, energy: e, sleep: s } satisfies EnergyInput);
      setNotice("saved");
      onSaved();
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  const pickDay = (y: boolean) => {
    setNotice(null);
    setEnergy(null);
    setSleep(null);
    setOnYesterday(y);
  };

  return (
    <View style={{ gap: space.sm }}>
      {!child && (
        <Wrap ui={ui}>
          {[false, true].map((y) => <Chip key={String(y)} ui={ui} label={tc(locale, y ? "c.meal.yesterday" : "c.energy.today")} on={onYesterday === y} onPress={() => pickDay(y)} />)}
        </Wrap>
      )}
      <Txt ui={ui} variant="label">{tc(locale, onYesterday ? "c.energy.question-yesterday" : "c.energy.question")}</Txt>
      <Wrap ui={ui}>{EnergyLevel.options.map((k) => <Chip key={k} ui={ui} label={tc(locale, `c.energy.${k}`)} on={e === k} onPress={() => { setNotice(null); setEnergy(k); }} />)}</Wrap>
      <Txt ui={ui} variant="label">{tc(locale, "c.sleep.question")}</Txt>
      <Wrap ui={ui}>{SleepLevel.options.map((k) => <Chip key={k} ui={ui} label={tc(locale, `c.sleep.${k}`)} on={s === k} onPress={() => { setNotice(null); setSleep(k); }} />)}</Wrap>
      <Button ui={ui} label={tc(locale, "c.save")} onPress={save} busy={busy} disabled={!e || !s} />
      {notice === "saved" && <Txt ui={ui} accessibilityRole="alert">{tc(locale, "c.saved")}</Txt>}
      {notice === "error" && <ErrorCard ui={ui} />}
    </View>
  );
}
