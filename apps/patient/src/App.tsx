import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, SafeAreaView, StyleSheet, View } from "react-native";
import { useFonts } from "expo-font";
import { IBMPlexMono_500Medium } from "@expo-google-fonts/ibm-plex-mono";
import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold } from "@expo-google-fonts/ibm-plex-sans";
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_600SemiBold } from "@expo-google-fonts/ibm-plex-sans-arabic";
import { t } from "@hk/i18n";
import { color, isRtl } from "@hk/ui";
import { patientUi, phoneNotifier, setEasyMode } from "@hk/ui/native";
import { CONSENT_VERSION, type ActivateResponse, type CareTeam, type PatientSessionResponse, type PatientWithModules } from "@hk/contracts";
import { createPatientApi, PatientApiError } from "./lib/api";
import { API_URL } from "./lib/config";
import { clearPhone, registerPhone } from "./lib/phone";
import { registerSpeech } from "./lib/speech";
import { easyModeStore, tokenStore } from "./lib/storage";
import { AccountScreen } from "./screens/AccountScreen";
import { AppointmentsScreen } from "./screens/AppointmentsScreen";
import { ActivationScreen } from "./screens/ActivationScreen";
import { CaregiverScreen } from "./screens/CaregiverScreen";
import { ConsentScreen } from "./screens/ConsentScreen";
import { EmergencySheet } from "./components/EmergencySheet";
import { TabBar, type TabItem } from "./components/TabBar";
import { homeSections } from "./lib/home";
import { clearZoneCaches, zones } from "./zones";
import { HomeScreen } from "./screens/HomeScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { ZONE_ICON, ZoneTab } from "./screens/ZoneTab";
import { LoginScreen } from "./screens/LoginScreen";
import { PrivacyScreen } from "./screens/PrivacyScreen";
import { ZoneScreenHost } from "./screens/ZoneScreenHost";

registerSpeech();

type State =
  | { kind: "loading" }
  | { kind: "activation" }
  | { kind: "login" }
  | { kind: "caregiver" }
  | { kind: "account"; setup: ActivateResponse }
  | { kind: "consent"; ctx: PatientWithModules; token: string }
  | { kind: "home"; ctx: PatientWithModules; token: string; open: string | null; tab: Tab };

type Tab = "home" | "a" | "b" | "c" | "profile";

/** Opens the privacy screen from home (not a zone route). */
const PRIVACY = "core:privacy";
/** Opens the appointment requests from home (not a zone route). */
const APPOINTMENTS = "core:appointments";

/**
 * First launch: the doctor's code, then the patient chooses email and password.
 * Later launches: restore the session; after a logout, log in with email and password.
 * A new code from the doctor resets the password the same way.
 * Home is reached only once the patient has accepted the current consent text (task K6).
 */
export default function App() {
  const api = useMemo(() => {
    const a = createPatientApi(API_URL);
    // Reminders that ring and the steroid card on the lock screen, from GET /core/me/phone.
    registerPhone(async () => {
      const token = await tokenStore.get();
      return token ? a.phone(token) : null;
    });
    return a;
  }, []);
  const [state, setState] = useState<State>({ kind: "loading" });
  // Easy mode (optional, saved on this phone): set before drawing, so every screen's patientUi() follows it.
  const [easy, setEasy] = useState(false);
  setEasyMode(easy);
  useEffect(() => {
    easyModeStore.get().then(setEasy, () => undefined);
  }, []);
  const changeEasy = useCallback((on: boolean) => {
    setEasy(on);
    void easyModeStore.set(on).catch(() => undefined);
  }, []);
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
  const locale = state.kind === "home" || state.kind === "consent" ? state.ctx.patient.locale : state.kind === "account" ? state.setup.context.patient.locale : "fr";
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    document.documentElement.lang = locale;
    document.documentElement.dir = isRtl(locale) ? "rtl" : "ltr";
  }, [locale]);

  /** Home if the current consent text was accepted, otherwise the consent screen (also when the check fails). */
  const enter = useCallback(
    async (token: string, ctx: PatientWithModules) => {
      const accepted = await api
        .consent(token)
        .then((c) => c.acceptedAt !== null)
        .catch(() => false);
      setState(accepted ? { kind: "home", ctx, token, open: null, tab: "home" } : { kind: "consent", ctx, token });
    },
    [api],
  );

  useEffect(() => {
    (async () => {
      const token = await tokenStore.get();
      if (!token) return setState({ kind: "activation" });
      try {
        await enter(token, await api.me(token));
      } catch (e) {
        if (e instanceof PatientApiError && e.code === "unauthorized") await tokenStore.clear();
        setState({ kind: "login" });
      }
    })();
  }, [api, enter]);

  const signedIn = useCallback(
    async (res: PatientSessionResponse) => {
      await tokenStore.set(res.token);
      await enter(res.token, res.context);
    },
    [enter],
  );
  const loadCareTeam = useCallback(async () => {
    const token = await tokenStore.get();
    if (!token) throw new Error("no session");
    return api.careTeam(token);
  }, [api]);
  // Entering home (after login or consent): schedule the phone's reminders and cards again.
  const atHome = state.kind === "home";
  useEffect(() => {
    if (atHome) void phoneNotifier()?.refresh().catch(() => undefined);
  }, [atHome]);
  const goHome = useCallback(() => setState((s) => (s.kind === "home" ? { ...s, open: null } : s)), []);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      {(state.kind === "loading" || (!fontsLoaded && !fontError)) && <ActivityIndicator color={color.primary} style={{ flex: 1 }} />}
      {(fontsLoaded || fontError) && state.kind === "activation" && (
        <ActivationScreen
          api={api}
          onActivated={(setup) => setState({ kind: "account", setup })}
          onHaveAccount={() => setState({ kind: "login" })}
          onCaregiver={() => setState({ kind: "caregiver" })}
        />
      )}
      {(fontsLoaded || fontError) && state.kind === "caregiver" && <CaregiverScreen api={api} onBack={() => setState({ kind: "activation" })} />}
      {(fontsLoaded || fontError) && state.kind === "consent" && (
        <ConsentScreen
          ctx={state.ctx}
          version={CONSENT_VERSION}
          onAccept={async (version) => {
            await api.acceptConsent(state.token, version);
            setState({ kind: "home", ctx: state.ctx, token: state.token, open: null, tab: "home" });
          }}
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
          loadCareTeam={loadCareTeam}
          onEasy={changeEasy}
          screen={(open) =>
            open === PRIVACY ? (
              <PrivacyScreen ctx={state.ctx} api={api} token={state.token} onBack={goHome} />
            ) : open === APPOINTMENTS ? (
              <AppointmentsScreen ctx={state.ctx} api={api} token={state.token} onBack={goHome} />
            ) : (
              <ZoneScreenHost ctx={state.ctx} path={open} onBack={goHome} />
            )
          }
          onPrivacy={() => setState({ ...state, open: PRIVACY })}
          onAppointments={() => setState({ ...state, open: APPOINTMENTS })}
          onLogout={async () => {
            const token = await tokenStore.get();
            if (token) await api.logout(token);
            await tokenStore.clear();
            await clearPhone();
            await clearZoneCaches();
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
  onLogout,
  onPrivacy,
  onAppointments,
  loadCareTeam,
  onEasy,
  screen,
}: {
  ctx: PatientWithModules;
  tab: Tab;
  open: string | null;
  onTab: (t: Tab) => void;
  onOpen: (path: string) => void;
  onLogout: () => void;
  onPrivacy: () => void;
  onAppointments: () => void;
  loadCareTeam: () => Promise<CareTeam>;
  onEasy: (on: boolean) => void;
  /** The screen opened from a tab: a zone module, or privacy and appointments. */
  screen: (open: string) => ReactNode;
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
          screen(open)
        ) : tab === "home" ? (
          <HomeScreen ctx={ctx} onOpen={onOpen} onTab={onTab} onTodo={setTodo} loadCareTeam={loadCareTeam} onEasy={onEasy} />
        ) : tab === "profile" ? (
          <ProfileScreen ctx={ctx} onEmergency={() => setSos(true)} onLogout={onLogout} onPrivacy={onPrivacy} onAppointments={onAppointments} onEasy={onEasy} />
        ) : (
          <ZoneTab ctx={ctx} zone={tab} onOpen={onOpen} />
        )}
      </View>
      <TabBar ui={ui} tabs={tabs} active={tab} onChange={(k) => onTab(k as Tab)} label={t(ui.locale, "tab.nav")} />
      <EmergencySheet ui={ui} open={sos} onClose={() => setSos(false)} loadCareTeam={loadCareTeam} />
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: color.bg } });
