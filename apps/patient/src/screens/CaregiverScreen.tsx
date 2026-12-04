import { useState } from "react";
import { View } from "react-native";
import type { CaregiverView } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { space } from "@hk/ui";
import { Button, Card, Page, TextField, Txt, patientUi } from "@hk/ui/native";
import { PatientApiError, type createPatientApi } from "../lib/api";
import { formatCodeInput, isCompleteCode } from "../lib/code";

// A relative has no account: the screen is French with Arabic lines, like activation.
const fr = patientUi("fr");
const ar = patientUi("ar");
const both = (k: PatientStringKey, vars?: Record<string, string | number>) => `${t("fr", k, vars)} · ${t("ar", k, vars)}`;

/**
 * Task K6: a relative types the code the patient gave them and sees only the parts the patient shared,
 * for the last 7 days. The lines are the doctor's summary lines (French); alerts show only their fixed message.
 */
export function CaregiverScreen({ api, onBack }: { api: ReturnType<typeof createPatientApi>; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [view, setView] = useState<CaregiverView | null>(null);
  const [error, setError] = useState<PatientStringKey | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!isCompleteCode(code)) return;
    setBusy(true);
    setError(null);
    try {
      setView(await api.caregiverView(code));
    } catch (e) {
      setError(e instanceof PatientApiError && (e.code === "unknown" || e.code === "not-found") ? "caregiver.unknown" : "privacy.error");
    } finally {
      setBusy(false);
    }
  }

  if (view) {
    return (
      <Page>
        <Button ui={fr} variant="ghost" role="link" label={`‹ ${both("common.back")}`} onPress={() => setView(null)} />
        <Txt ui={fr} variant="h1">{t("fr", "caregiver.heading", { name: view.patientName })}</Txt>
        <Txt ui={ar} variant="h2">{t("ar", "caregiver.heading", { name: view.patientName })}</Txt>
        <Txt ui={fr} tone="inkSoft">{t("fr", "caregiver.note")}</Txt>
        {view.alerts.map((a, i) => (
          <Card key={i} tone="accent" style={{ gap: space.xxs }}>
            <Txt ui={fr} variant="label" tone={a.level === 3 ? "danger" : "ink"}>{t("fr", `caregiver.alert.${a.level}` as PatientStringKey)}</Txt>
            <Txt ui={ar} variant="label" tone={a.level === 3 ? "danger" : "ink"}>{t("ar", `caregiver.alert.${a.level}` as PatientStringKey)}</Txt>
          </Card>
        ))}
        <Card style={{ gap: space.xs }}>
          {view.lines.length === 0 && view.alerts.length === 0 && <Txt ui={fr} tone="inkSoft">{both("caregiver.nothing")}</Txt>}
          {view.lines.map((l, i) => (
            <Txt key={i} ui={fr}>{`• ${l.text}`}</Txt>
          ))}
        </Card>
      </Page>
    );
  }

  return (
    <Page centered maxWidth={480}>
      <View style={{ gap: space.xxs }}>
        <Txt ui={fr} variant="h1" center>{t("fr", "caregiver.title")}</Txt>
        <Txt ui={ar} variant="h1" center>{t("ar", "caregiver.title")}</Txt>
      </View>
      <TextField
        ui={fr}
        label={t("fr", "caregiver.code-label")}
        arabicLabel={t("ar", "caregiver.code-label")}
        value={code}
        onChangeText={(v) => {
          setCode(formatCodeInput(v));
          setError(null);
        }}
        onSubmitEditing={submit}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        mono
        center
        maxLength={9}
        error={error ? t("fr", error) : null}
        arabicError={error ? t("ar", error) : null}
      />
      <Button ui={fr} label={both("caregiver.submit")} onPress={submit} disabled={!isCompleteCode(code)} busy={busy} />
      <Button ui={fr} variant="ghost" role="link" label={both("common.back")} onPress={onBack} />
    </Page>
  );
}
