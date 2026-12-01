import { useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import type { ActivateResponse, PatientSessionResponse } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { AGE_THEMES, isRtl } from "@hk/ui";
import { PatientApiError, type createPatientApi } from "../lib/api";
import { credentialsProblem } from "../lib/credentials";
import { formStyles as styles } from "./LoginScreen";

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
  const rtl = isRtl(locale);
  const fs = (n: number) => n * AGE_THEMES[ageBand].fontScale;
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

  const input = [styles.input, { fontSize: fs(18) }, rtl && { textAlign: "right" as const }];
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { fontSize: fs(26) }]}>{L("account.title")}</Text>
      <Text style={[styles.body, { fontSize: fs(17) }, rtl && styles.rtl]}>{displayName}</Text>
      <Text style={[styles.body, { fontSize: fs(16) }, rtl && styles.rtl]}>{L(reset ? "account.reset-body" : "account.body")}</Text>
      <TextInput
        accessibilityLabel={L("login.email")}
        placeholder={L("login.email")}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        style={input}
      />
      <TextInput
        accessibilityLabel={L("login.password")}
        placeholder={L("login.password")}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        style={input}
      />
      <TextInput
        accessibilityLabel={L("account.confirm")}
        placeholder={L("account.confirm")}
        value={confirm}
        onChangeText={setConfirm}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        style={input}
      />
      <Text style={[styles.muted, rtl && styles.rtl]}>{L("account.password-hint")}</Text>
      {error && <Text style={[styles.error, rtl && styles.rtl]}>{L(error)}</Text>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={submit} style={[styles.button, { minHeight: AGE_THEMES[ageBand].minTouch }, busy && styles.disabled]}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={[styles.buttonText, { fontSize: fs(18) }]}>{L("account.submit")}</Text>}
      </Pressable>
    </View>
  );
}
