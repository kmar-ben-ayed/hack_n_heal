import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { ActivateResponse, Locale } from "@hk/contracts";
import { t } from "@hk/i18n";
import { isRtl } from "@hk/ui";
import { PatientApiError, type createPatientApi } from "../lib/api";
import { formatCodeInput, isCompleteCode } from "../lib/code";

/**
 * PDF part 0, step 3: the patient types the code from their doctor. They never choose their disease.
 * Shown before activation, so the language is not known yet: French with Arabic underneath.
 */
export function ActivationScreen(props: {
  api: ReturnType<typeof createPatientApi>;
  onActivated: (res: ActivateResponse) => void;
  onHaveAccount: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const both = (key: Parameters<typeof t>[1]) => (["fr", "ar"] as Locale[]).map((l) => (
    <Text key={l} style={[styles.body, isRtl(l) && styles.rtl]}>{t(l, key)}</Text>
  ));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      props.onActivated(await props.api.activate(code));
    } catch (e) {
      const c = e instanceof PatientApiError ? e.code : "network";
      const key = (["invalid-format", "unknown", "already-used", "expired"].includes(c) ? `activation.error.${c}` : "activation.error.network") as Parameters<typeof t>[1];
      setError(`${t("fr", key)}\n${t("ar", key)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t("fr", "activation.title")} · {t("ar", "activation.title")}</Text>
      {both("activation.body")}
      <TextInput
        accessibilityLabel="Code d'activation"
        value={code}
        onChangeText={(v) => setCode(formatCodeInput(v))}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="K7Q4-2M9X"
        style={styles.input}
      />
      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable
        accessibilityRole="button"
        disabled={!isCompleteCode(code) || busy}
        onPress={submit}
        style={[styles.button, (!isCompleteCode(code) || busy) && styles.disabled]}
      >
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{t("fr", "activation.submit")} · {t("ar", "activation.submit")}</Text>}
      </Pressable>
      <Pressable accessibilityRole="link" onPress={props.onHaveAccount} style={styles.link}>
        <Text style={styles.linkText}>{t("fr", "activation.has-account")} · {t("ar", "activation.has-account")}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", padding: 24, gap: 12, maxWidth: 480, width: "100%", alignSelf: "center" },
  title: { fontSize: 28, fontWeight: "700", textAlign: "center" },
  body: { fontSize: 17, textAlign: "center", color: "#384152" },
  rtl: { writingDirection: "rtl" },
  input: { fontSize: 30, letterSpacing: 4, textAlign: "center", borderWidth: 1, borderColor: "#c8ccd4", borderRadius: 10, padding: 14, fontFamily: "monospace" },
  error: { color: "#b42318", textAlign: "center", fontSize: 15 },
  button: { backgroundColor: "#1f6feb", borderRadius: 10, minHeight: 52, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.45 },
  buttonText: { color: "#fff", fontSize: 18, fontWeight: "600" },
  link: { alignItems: "center", padding: 12 },
  linkText: { color: "#1f6feb", fontSize: 16 },
});
