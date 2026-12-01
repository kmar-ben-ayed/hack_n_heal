import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { Locale, PatientSessionResponse } from "@hk/contracts";
import { t, type PatientStringKey } from "@hk/i18n";
import { isRtl } from "@hk/ui";
import { PatientApiError, type createPatientApi } from "../lib/api";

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
  const both = (key: PatientStringKey) => `${t("fr", key)} · ${t("ar", key)}`;
  const ready = email.trim().length > 3 && password.length > 0 && !busy;

  async function submit() {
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
    <View style={styles.wrap}>
      <Text style={styles.title}>{both("login.title")}</Text>
      <TextInput
        accessibilityLabel={both("login.email")}
        placeholder={both("login.email")}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        style={styles.input}
      />
      <TextInput
        accessibilityLabel={both("login.password")}
        placeholder={both("login.password")}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={() => ready && submit()}
        style={styles.input}
      />
      {error && (
        <Text style={styles.error}>
          {(["fr", "ar"] as Locale[]).map((l) => t(l, error)).join("\n")}
        </Text>
      )}
      <Pressable accessibilityRole="button" disabled={!ready} onPress={submit} style={[styles.button, !ready && styles.disabled]}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{both("login.submit")}</Text>}
      </Pressable>
      {(["fr", "ar"] as Locale[]).map((l) => (
        <Text key={l} style={[styles.muted, isRtl(l) && styles.rtl]}>{t(l, "login.forgot")}</Text>
      ))}
      <Pressable accessibilityRole="link" onPress={props.onHaveCode} style={styles.link}>
        <Text style={styles.linkText}>{both("login.have-code")}</Text>
      </Pressable>
    </View>
  );
}

export const formStyles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", padding: 24, gap: 12, maxWidth: 480, width: "100%", alignSelf: "center" },
  title: { fontSize: 26, fontWeight: "700", textAlign: "center" },
  body: { fontSize: 17, textAlign: "center", color: "#384152" },
  muted: { fontSize: 14, textAlign: "center", color: "#5b6475" },
  rtl: { writingDirection: "rtl" },
  input: { fontSize: 18, borderWidth: 1, borderColor: "#c8ccd4", borderRadius: 10, padding: 14, backgroundColor: "#fff" },
  error: { color: "#b42318", textAlign: "center", fontSize: 15 },
  button: { backgroundColor: "#1f6feb", borderRadius: 10, minHeight: 52, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.45 },
  buttonText: { color: "#fff", fontSize: 18, fontWeight: "600" },
  link: { alignItems: "center", padding: 12 },
  linkText: { color: "#1f6feb", fontSize: 16, textAlign: "center" },
});
const styles = formStyles;
