import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import type { AccessLogDay, Caregiver, CaregiverScope, PatientWithModules } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { color, radius, space } from "@hk/ui";
import { Button, Card, Page, TextField, Txt, patientUi, type PatientUi } from "@hk/ui/native";
import type { createPatientApi } from "../lib/api";

/** React Native Web reads `dir` on a View (the `direction` style is dropped); phones ignore it. */
const LTR = { dir: "ltr" } as object;

const SCOPES: CaregiverScope[] = ["treatment", "symptoms", "lifestyle", "alerts"];

/** A switch per part the relative may see. */
function ScopeSwitches({ ui, locale, value, onChange }: { ui: PatientUi; locale: PatientWithModules["patient"]["locale"]; value: CaregiverScope[]; onChange: (v: CaregiverScope[]) => void }) {
  return (
    <View style={{ gap: space.xs }}>
      {SCOPES.map((s) => {
        const on = value.includes(s);
        const label = t(locale, `privacy.scope.${s}` as PatientStringKey);
        return (
          <View key={s} style={[styles.switchRow, { flexDirection: ui.rtl ? "row-reverse" : "row", minHeight: ui.minTouch }]}>
            <Txt ui={ui} style={{ flex: 1 }}>{label}</Txt>
            {/* The switch keeps its own left-to-right drawing: on a right-to-left web page the browser would
                mirror the knob's offset and push it out of the track. */}
            <View {...LTR}>
              <Switch
                accessibilityLabel={label}
                value={on}
                onValueChange={(v) => onChange(v ? [...value, s] : value.filter((x) => x !== s))}
                trackColor={{ true: color.primary, false: color.lineStrong }}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Task K6: the patient chooses which relatives see which parts of their follow-up, can switch a part off
 * or remove a relative at once, and sees every time their doctor opened their record.
 */
export function PrivacyScreen({ ctx, api, token, onBack }: { ctx: PatientWithModules; api: ReturnType<typeof createPatientApi>; token: string; onBack: () => void }) {
  const { locale, ageBand } = ctx.patient;
  const ui = patientUi(locale, ageBand);
  const L = (k: PatientStringKey, vars?: Record<string, string | number>) => t(locale, k, vars);
  const [caregivers, setCaregivers] = useState<Caregiver[] | null>(null);
  const [log, setLog] = useState<AccessLogDay[] | null>(null);
  const [error, setError] = useState(false);
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("");
  const [scopes, setScopes] = useState<CaregiverScope[]>(["treatment", "alerts"]);
  const [newCode, setNewCode] = useState<{ name: string; code: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (f: () => Promise<void>) => {
    setError(false);
    try {
      await f();
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    run(async () => {
      const [c, l] = await Promise.all([api.caregivers(token), api.accessLog(token)]);
      setCaregivers(c);
      setLog(l);
    });
  }, [api, token, run]);

  const add = () =>
    run(async () => {
      setBusy(true);
      try {
        const r = await api.addCaregiver(token, name.trim(), relation.trim() || null, scopes);
        setCaregivers((c) => [...(c ?? []), r.caregiver]);
        setNewCode({ name: r.caregiver.name, code: r.code });
        setName("");
        setRelation("");
      } finally {
        setBusy(false);
      }
    });
  const update = (id: string, s: CaregiverScope[]) =>
    run(async () => {
      const c = await api.updateCaregiver(token, id, s);
      setCaregivers((list) => (list ?? []).map((x) => (x.id === id ? c : x)));
    });
  const remove = (id: string) =>
    run(async () => {
      await api.removeCaregiver(token, id);
      setCaregivers((list) => (list ?? []).filter((x) => x.id !== id));
    });

  return (
    <Page>
      <Button ui={ui} variant="ghost" role="link" label={`${ui.rtl ? "›" : "‹"} ${L("common.back")}`} onPress={onBack} />
      <Txt ui={ui} variant="h1">{L("privacy.title")}</Txt>
      {error && <Txt ui={ui} tone="danger">{L("privacy.error")}</Txt>}

      <Txt ui={ui} variant="h2">{L("privacy.caregivers")}</Txt>
      {caregivers?.length === 0 && <Txt ui={ui} tone="inkSoft">{L("privacy.caregivers-empty")}</Txt>}
      {caregivers?.map((c) => (
        <Card key={c.id} style={{ gap: space.sm }}>
          <Txt ui={ui} variant="h3">{c.relation ? `${c.name} · ${c.relation}` : c.name}</Txt>
          <ScopeSwitches ui={ui} locale={locale} value={c.scopes} onChange={(s) => update(c.id, s)} />
          <Button ui={ui} variant="secondary" label={L("privacy.remove")} onPress={() => remove(c.id)} />
        </Card>
      ))}
      {newCode && (
        <Card tone="accent" style={{ gap: space.xs }}>
          <Txt ui={ui}>{L("privacy.code", { name: newCode.name })}</Txt>
          <Txt ui={ui} variant="h1" center>{newCode.code}</Txt>
        </Card>
      )}

      <Card style={{ gap: space.sm }}>
        <Txt ui={ui} variant="h3">{L("privacy.add")}</Txt>
        <TextField ui={ui} label={L("privacy.name")} value={name} onChangeText={setName} maxLength={80} />
        <TextField ui={ui} label={L("privacy.relation")} value={relation} onChangeText={setRelation} maxLength={40} />
        <ScopeSwitches ui={ui} locale={locale} value={scopes} onChange={setScopes} />
        <Button ui={ui} label={L("privacy.save")} onPress={add} disabled={!name.trim()} busy={busy} />
      </Card>

      <Txt ui={ui} variant="h2">{L("privacy.log")}</Txt>
      <Card style={{ gap: space.xs }}>
        {log?.length === 0 && <Txt ui={ui} tone="inkSoft">{L("privacy.log-empty")}</Txt>}
        {log?.map((l) => (
          <Txt key={`${l.doctorName}-${l.day}`} ui={ui}>
            {L("privacy.log-line", {
              name: l.doctorName,
              day: new Date(`${l.day}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-FR" : "ar-TN-u-nu-latn", { day: "numeric", month: "long" }),
              n: l.count,
            })}
          </Txt>
        ))}
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({
  switchRow: { alignItems: "center", gap: space.sm, borderRadius: radius.control },
});
