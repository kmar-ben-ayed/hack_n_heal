import { useState } from "react";
import { View } from "react-native";
import type { PatientSessionResponse } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { space } from "@hk/ui";
import { Button, Page, TextField, Txt, patientUi } from "@hk/ui/native";
import { PatientApiError, type createPatientApi } from "../lib/api";
import { BrandMark } from "../components/BrandMark";

const fr = patientUi("fr");
const ar = patientUi("ar");
const both = (key: PatientStringKey) => `${t("fr", key)} · ${t("ar", key)}`;

/**
 * Later logins, with the email and password the patient chose after their first code.
 * The language is not known before login, so French with Arabic underneath, like the code screen.
 * Forgotten password: the doctor issues a new code, which lets the patient set a new one.
 */
export function LoginScreen(props: {
  api: ReturnType<typeof createPatientApi>;
  onLoggedIn: (res: PatientSessionResponse) => void;
  onHaveCode: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<PatientStringKey | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = email.trim().length > 3 && password.length > 0 && !busy;

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      props.onLoggedIn(await props.api.login(email, password));
    } catch (e) {
      const c = e instanceof PatientApiError ? e.code : "network";
      setError(
        c === "wrong-credentials" || c === "invalid-request"
          ? "login.error.wrong-credentials"
          : c === "too-many-attempts"
            ? "login.error.too-many-attempts"
            : "activation.error.network",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page centered maxWidth={480}>
      <BrandMark />
      <View style={{ gap: space.xxs }}>
        <Txt ui={fr} variant="h1" center>{t("fr", "login.title")}</Txt>
        <Txt ui={ar} variant="h1" center>{t("ar", "login.title")}</Txt>
      </View>
      <TextField
        ui={fr}
        label={t("fr", "login.email")}
        arabicLabel={t("ar", "login.email")}
        accessibilityLabel={both("login.email")}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
      />
      <TextField
        ui={fr}
        label={t("fr", "login.password")}
        arabicLabel={t("ar", "login.password")}
        accessibilityLabel={both("login.password")}
        value={password}
        onChangeText={setPassword}
        secure
        showLabel={both("login.show")}
        hideLabel={both("login.hide")}
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={submit}
        error={error ? t("fr", error) : null}
        arabicError={error ? t("ar", error) : null}
      />
      <Button ui={fr} label={both("login.submit")} onPress={submit} disabled={email.trim().length <= 3 || !password} busy={busy} />
      <View style={{ gap: space.xxs }}>
        <Txt ui={fr} variant="small" tone="muted" center>{t("fr", "login.forgot")}</Txt>
        <Txt ui={ar} variant="small" tone="muted" center>{t("ar", "login.forgot")}</Txt>
      </View>
      <Button ui={fr} variant="ghost" role="link" label={both("login.have-code")} onPress={props.onHaveCode} />
    </Page>
  );
}
