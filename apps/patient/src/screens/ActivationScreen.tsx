import { useState } from "react";
import { View } from "react-native";
import type { ActivateResponse } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { space } from "@hk/ui";
import { Button, Page, TextField, Txt, patientUi } from "@hk/ui/native";
import { PatientApiError, type createPatientApi } from "../lib/api";
import { formatCodeInput, isCompleteCode } from "../lib/code";
import { BrandMark } from "../components/BrandMark";

// Before activation the language is unknown: every line shows French, then Arabic (RTL) under it.
const fr = patientUi("fr");
const ar = patientUi("ar");

/**
 * PDF part 0, step 3: the patient types the code from their doctor. They never choose their disease.
 */
export function ActivationScreen(props: {
  api: ReturnType<typeof createPatientApi>;
  onActivated: (res: ActivateResponse) => void;
  onHaveAccount: () => void;
  /** A relative with a code from the patient (task K6). */
  onCaregiver?: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<PatientStringKey | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = isCompleteCode(code) && !busy;

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      props.onActivated(await props.api.activate(code));
    } catch (e) {
      const c = e instanceof PatientApiError ? e.code : "network";
      setError(
        (["invalid-format", "unknown", "already-used", "expired"].includes(c)
          ? `activation.error.${c}`
          : c === "too-many-attempts"
            ? "login.error.too-many-attempts"
            : "activation.error.network") as PatientStringKey,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page centered maxWidth={480}>
      <BrandMark />
      <View style={{ gap: space.xxs }}>
        <Txt ui={fr} variant="h1" center>{t("fr", "activation.title")}</Txt>
        <Txt ui={ar} variant="h1" center>{t("ar", "activation.title")}</Txt>
      </View>
      <View style={{ gap: space.xxs }}>
        <Txt ui={fr} tone="inkSoft" center>{t("fr", "activation.body")}</Txt>
        <Txt ui={ar} tone="inkSoft" center>{t("ar", "activation.body")}</Txt>
      </View>
      <TextField
        ui={fr}
        label={t("fr", "activation.code-label")}
        arabicLabel={t("ar", "activation.code-label")}
        accessibilityLabel={`${t("fr", "activation.code-label")} · ${t("ar", "activation.code-label")}`}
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
        hint={t("fr", "activation.code-hint")}
        arabicHint={t("ar", "activation.code-hint")}
      />
      <Button ui={fr} label={`${t("fr", "activation.submit")} · ${t("ar", "activation.submit")}`} onPress={submit} disabled={!isCompleteCode(code)} busy={busy} />
      <Button ui={fr} variant="ghost" role="link" label={`${t("fr", "activation.has-account")} · ${t("ar", "activation.has-account")}`} onPress={props.onHaveAccount} />
      {props.onCaregiver && (
        <Button ui={fr} variant="ghost" role="link" label={`${t("fr", "caregiver.open")} · ${t("ar", "caregiver.open")}`} onPress={props.onCaregiver} />
      )}
    </Page>
  );
}
