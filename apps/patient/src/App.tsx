import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, SafeAreaView, StyleSheet } from "react-native";
import type { ActivateResponse, PatientSessionResponse, PatientWithModules } from "@hk/contracts";
import { createPatientApi, PatientApiError } from "./lib/api";
import { API_URL } from "./lib/config";
import { tokenStore } from "./lib/storage";
import { AccountScreen } from "./screens/AccountScreen";
import { ActivationScreen } from "./screens/ActivationScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { ZoneScreenHost } from "./screens/ZoneScreenHost";

type State =
  | { kind: "loading" }
  | { kind: "activation" }
  | { kind: "login" }
  | { kind: "account"; setup: ActivateResponse }
  | { kind: "home"; ctx: PatientWithModules; open: string | null };

/**
 * First launch: the doctor's code, then the patient chooses email and password.
 * Later launches: restore the session; after a logout, log in with email and password.
 * A new code from the doctor resets the password the same way.
 */
export default function App() {
  const api = useMemo(() => createPatientApi(API_URL), []);
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    (async () => {
      const token = await tokenStore.get();
      if (!token) return setState({ kind: "activation" });
      try {
        setState({ kind: "home", ctx: await api.me(token), open: null });
      } catch (e) {
        if (e instanceof PatientApiError && e.code === "unauthorized") await tokenStore.clear();
        setState({ kind: "login" });
      }
    })();
  }, [api]);

  const signedIn = useCallback(async (res: PatientSessionResponse) => {
    await tokenStore.set(res.token);
    setState({ kind: "home", ctx: res.context, open: null });
  }, []);
  const goHome = useCallback(() => setState((s) => (s.kind === "home" ? { ...s, open: null } : s)), []);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      {state.kind === "loading" && <ActivityIndicator style={{ flex: 1 }} />}
      {state.kind === "activation" && (
        <ActivationScreen
          api={api}
          onActivated={(setup) => setState({ kind: "account", setup })}
          onHaveAccount={() => setState({ kind: "login" })}
        />
      )}
      {state.kind === "account" && (
        <AccountScreen api={api} setup={state.setup} onDone={signedIn} onExpired={() => setState({ kind: "activation" })} />
      )}
      {state.kind === "login" && (
        <LoginScreen api={api} onLoggedIn={signedIn} onHaveCode={() => setState({ kind: "activation" })} />
      )}
      {state.kind === "home" && state.open === null && (
        <HomeScreen
          ctx={state.ctx}
          onOpen={(path) => setState({ ...state, open: path })}
          onLogout={async () => {
            const token = await tokenStore.get();
            if (token) await api.logout(token);
            await tokenStore.clear();
            setState({ kind: "login" });
          }}
        />
      )}
      {state.kind === "home" && state.open !== null && <ZoneScreenHost ctx={state.ctx} path={state.open} onBack={goHome} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: "#f7f8fa" } });
