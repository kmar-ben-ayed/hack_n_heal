import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Platform, SafeAreaView, StyleSheet, View } from "react-native";
import { useFonts } from "expo-font";
import { IBMPlexMono_500Medium } from "@expo-google-fonts/ibm-plex-mono";
import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold } from "@expo-google-fonts/ibm-plex-sans";
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_600SemiBold } from "@expo-google-fonts/ibm-plex-sans-arabic";
import { t } from "@hk/i18n";
import { color, isRtl } from "@hk/ui";
import { patientUi } from "@hk/ui/native";
import type { ActivateResponse, PatientSessionResponse, PatientWithModules } from "@hk/contracts";
import { createPatientApi, PatientApiError } from "./lib/api";
import { API_URL } from "./lib/config";
import { tokenStore } from "./lib/storage";
import { AccountScreen } from "./screens/AccountScreen";
import { ActivationScreen } from "./screens/ActivationScreen";
import { EmergencySheet } from "./components/EmergencySheet";
import { TabBar, type TabItem } from "./components/TabBar";
import { HomeScreen } from "./screens/HomeScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { ZONE_ICON, ZoneTab } from "./screens/ZoneTab";
import { homeSections } from "./lib/home";
import { zones } from "./zones";
import { LoginScreen } from "./screens/LoginScreen";
import { ZoneScreenHost } from "./screens/ZoneScreenHost";

type State =
  | { kind: "loading" }
  | { kind: "activation" }
  | { kind: "login" }
  | { kind: "account"; setup: ActivateResponse }
  | { kind: "home"; ctx: PatientWithModules; open: string | null; tab: Tab };

type Tab = "home" | "a" | "b" | "c" | "profile";

/**
 * First launch: the doctor's code, then the patient chooses email and password.
 * Later launches: restore the session; after a logout, log in with email and password.
 * A new code from the doctor resets the password the same way.
 */
export default function App() {
  const api = useMemo(() => createPatientApi(API_URL), []);
  const [state, setState] = useState<State>({ kind: "loading" });
  // Font files for the pair in @hk/ui tokens (ACTIVE_FONTS). If you switch pair, load its files here.
  // Screens wait for them; if loading fails, the system font is used instead.
  const [fontsLoaded, fontError] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexMono_500Medium,
  });

  // Web: tell the browser the page language and direction (screen readers, text shaping).
  // Before login every screen is French with Arabic lines, so the page stays "fr", left to right.
  const locale = state.kind === "home" ? state.ctx.patient.locale : state.kind === "account" ? state.setup.context.patient.locale : "fr";
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    document.documentElement.lang = locale;
    document.documentElement.dir = isRtl(locale) ? "rtl" : "ltr";
  }, [locale]);

  useEffect(() => {
    (async () => {
      const token = await tokenStore.get();
      if (!token) return setState({ kind: "activation" });
      try {
        setState({ kind: "home", ctx: await api.me(token), open: null, tab: "home" });
      } catch (e) {
        if (e instanceof PatientApiError && e.code === "unauthorized") await tokenStore.clear();
        setState({ kind: "login" });
      }
    })();
  }, [api]);

  const signedIn = useCallback(async (res: PatientSessionResponse) => {
    await tokenStore.set(res.token);
    setState({ kind: "home", ctx: res.context, open: null, tab: "home" });
  }, []);
  const goHome = useCallback(() => setState((s) => (s.kind === "home" ? { ...s, open: null, tab: "home" } : s)), []);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      {(state.kind === "loading" || (!fontsLoaded && !fontError)) && <ActivityIndicator color={color.primary} style={{ flex: 1 }} />}
      {(fontsLoaded || fontError) && state.kind === "activation" && (
        <ActivationScreen
          api={api}
          onActivated={(setup) => setState({ kind: "account", setup })}
          onHaveAccount={() => setState({ kind: "login" })}
        />
      )}
      {(fontsLoaded || fontError) && state.kind === "account" && (
        <AccountScreen api={api} setup={state.setup} onDone={signedIn} onExpired={() => setState({ kind: "activation" })} />
      )}
      {(fontsLoaded || fontError) && state.kind === "login" && (
        <LoginScreen api={api} onLoggedIn={signedIn} onHaveCode={() => setState({ kind: "activation" })} />
      )}
      {(fontsLoaded || fontError) && state.kind === "home" && (
        <SignedIn
          ctx={state.ctx}
          tab={state.tab}
          open={state.open}
          onTab={(tab) => setState({ ...state, tab, open: null })}
          onOpen={(path) => setState({ ...state, open: path })}
          onBack={goHome}
          onLogout={async () => {
            const token = await tokenStore.get();
            if (token) await api.logout(token);
            await tokenStore.clear();
            setState({ kind: "login" });
          }}
        />
      )}
    </SafeAreaView>
  );
}

/**
 * The signed-in app on a phone: the open tab (home, one tab per zone with modules, profile) or the
 * module screen opened from it, and the floating tab bar under it. Changing tab closes the module.
 */
function SignedIn({
  ctx,
  tab,
  open,
  onTab,
  onOpen,
  onBack,
  onLogout,
}: {
  ctx: PatientWithModules;
  tab: Tab;
  open: string | null;
  onTab: (t: Tab) => void;
  onOpen: (path: string) => void;
  onBack: () => void;
  onLogout: () => void;
}) {
  const ui = patientUi(ctx.patient.locale, ctx.patient.ageBand);
  const [sos, setSos] = useState(false);
  const [todo, setTodo] = useState<Record<"a" | "b" | "c", number>>({ a: 0, b: 0, c: 0 });
  const zoneTabs = homeSections(zones, ctx.enabledModules).map((s) => s.zone);
  const tabs: TabItem[] = [
    { key: "home", label: t(ui.locale, "tab.home"), icon: "home", badge: todo.a + todo.b + todo.c },
    ...zoneTabs.map((z): TabItem => ({ key: z, label: t(ui.locale, `tab.${z}`), icon: ZONE_ICON[z], badge: todo[z] })),
    { key: "profile", label: t(ui.locale, "tab.profile"), icon: "user" },
  ];
  return (
    <View style={styles.root}>
      <View style={{ flex: 1 }}>
        {open !== null ? (
          <ZoneScreenHost ctx={ctx} path={open} onBack={onBack} />
        ) : tab === "home" ? (
          <HomeScreen ctx={ctx} onOpen={onOpen} onTab={onTab} onTodo={setTodo} />
        ) : tab === "profile" ? (
          <ProfileScreen ctx={ctx} onEmergency={() => setSos(true)} onLogout={onLogout} />
        ) : (
          <ZoneTab ctx={ctx} zone={tab} onOpen={onOpen} />
        )}
      </View>
      <TabBar ui={ui} tabs={tabs} active={tab} onChange={(k) => onTab(k as Tab)} label={t(ui.locale, "tab.nav")} />
      <EmergencySheet ui={ui} open={sos} onClose={() => setSos(false)} />
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: color.bg } });
