import { useState } from "react";
import { View } from "react-native";
import type { ActivateResponse, PatientSessionResponse } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { space } from "@hk/ui";
import { Button, Page, TextField, Txt, patientUi } from "@hk/ui/native";
import { PatientApiError, type createPatientApi } from "../lib/api";
import { credentialsProblem } from "../lib/credentials";
import { BrandMark } from "../components/BrandMark";

/**
 * Right after the code: the doctor already created the account (form or scanned fiche), so the
 * patient only chooses the email and password for later logins. After a new code from the doctor
 * (forgotten password) the same screen sets a new password and logs out the other phones.
 * The patient's language is known here, from the doctor's form.
 */
export function AccountScreen(props: {
  api: ReturnType<typeof createPatientApi>;
  setup: ActivateResponse;
  onDone: (res: PatientSessionResponse) => void;
  onExpired: () => void;
}) {
  const { locale, ageBand, displayName } = props.setup.context.patient;
  const ui = patientUi(locale, ageBand);
  const reset = props.setup.accountEmail !== null;
  const [email, setEmail] = useState(props.setup.accountEmail ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<PatientStringKey | null>(null);
  const [busy, setBusy] = useState(false);
  const L = (k: PatientStringKey) => t(locale, k);

  async function submit() {
    const problem = credentialsProblem(email, password, confirm);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      props.onDone(await props.api.setCredentials(props.setup.token, email, password));
    } catch (e) {
      const c = e instanceof PatientApiError ? e.code : "network";
      if (c === "unauthorized") return props.onExpired();
      setError(c === "email-taken" ? "account.error.email-taken" : c === "invalid-request" ? "account.error.invalid" : "activation.error.network");
    } finally {
      setBusy(false);
    }
  }

  // Which field the error belongs to, so it shows under that field.
  const onConfirm = error === "account.error.mismatch";
  const onEmail = error === "account.error.email-taken";

  return (
    <Page centered maxWidth={480}>
      <BrandMark />
      <View style={{ gap: space.xs }}>
        <Txt ui={ui} variant="h1">{L("account.title")}</Txt>
        <Txt ui={ui} variant="label" tone="primary">{displayName}</Txt>
        <Txt ui={ui} tone="inkSoft">{L(reset ? "account.reset-body" : "account.body")}</Txt>
      </View>
      <TextField
        ui={ui}
        label={L("login.email")}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        error={onEmail ? L(error!) : null}
      />
      <TextField
        ui={ui}
        label={L("login.password")}
        value={password}
        onChangeText={setPassword}
        secure
        showLabel={L("login.show")}
        hideLabel={L("login.hide")}
        autoComplete="new-password"
        textContentType="newPassword"
        hint={L("account.password-hint")}
      />
      <TextField
        ui={ui}
        label={L("account.confirm")}
        value={confirm}
        onChangeText={setConfirm}
        secure
        showLabel={L("login.show")}
        hideLabel={L("login.hide")}
        autoComplete="new-password"
        textContentType="newPassword"
        onSubmitEditing={submit}
        error={onConfirm ? L(error!) : null}
      />
      {error && !onConfirm && !onEmail && <Txt ui={ui} variant="small" tone="danger" accessibilityRole="alert">{L(error)}</Txt>}
      <Button ui={ui} label={L("account.submit")} onPress={submit} busy={busy} />
    </Page>
  );
}
