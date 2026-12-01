import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, SafeAreaView, StyleSheet } from "react-native";
import type { PatientWithModules } from "@hk/contracts";
import { createPatientApi, PatientApiError } from "./lib/api";
import { API_URL } from "./lib/config";
import { tokenStore } from "./lib/storage";
import { ActivationScreen } from "./screens/ActivationScreen";
import { HomeScreen } from "./screens/HomeScreen";

type State = { kind: "loading" } | { kind: "activation" } | { kind: "home"; ctx: PatientWithModules };

/** First launch: code entry. Later launches: restore the session and reload what the doctor enabled. */
export default function App() {
  const api = useMemo(() => createPatientApi(API_URL), []);
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    (async () => {
      const token = await tokenStore.get();
      if (!token) return setState({ kind: "activation" });
      try {
        setState({ kind: "home", ctx: await api.me(token) });
      } catch (e) {
        if (e instanceof PatientApiError && e.code === "unauthorized") await tokenStore.clear();
        setState({ kind: "activation" });
      }
    })();
  }, [api]);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      {state.kind === "loading" && <ActivityIndicator style={{ flex: 1 }} />}
      {state.kind === "activation" && (
        <ActivationScreen
          api={api}
          onActivated={async (res) => {
            await tokenStore.set(res.token);
            setState({ kind: "home", ctx: res.context });
          }}
        />
      )}
      {state.kind === "home" && (
        <HomeScreen
          ctx={state.ctx}
          onLogout={async () => {
            await tokenStore.clear();
            setState({ kind: "activation" });
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: "#f7f8fa" } });
