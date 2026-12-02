import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import { formatGL, GlucoseContext, Meal, toMgDl, GLUCOSE_MAX_MGDL, GLUCOSE_MIN_MGDL, type GlucoseReading } from "../glucose.js";
import { ta } from "../i18n/index.js";
import { findCrisisPhrase } from "../safety/crisis.js";
import { styles } from "./AnswerInput.js";

const DELAYS = [60, 90, 120, 180];
const HOURS_AGO = [0, 1, 2, 3, 6];

/**
 * Recording a glucose reading: value in mg/dL or g/L, when, the context (after a meal and how long after,
 * fasting...). The app only records: it does not say whether the value is good or bad.
 */
export function GlucoseScreen({ ctx, api }: PatientScreenProps) {
  const { locale, ageBand } = ctx.patient;
  const theme = AGE_THEMES[ageBand];
  const rtl = isRtl(locale);
  const [raw, setRaw] = useState("");
  const [unit, setUnit] = useState<"mg/dL" | "g/L">("g/L");
  const [hoursAgo, setHoursAgo] = useState(0);
  const [context, setContext] = useState<GlucoseContext>("after-meal");
  const [delay, setDelay] = useState(120);
  const [meal, setMeal] = useState<Meal | undefined>(undefined);
  const [note, setNote] = useState("");
  const [items, setItems] = useState<GlucoseReading[] | null>(null);
  const [notice, setNotice] = useState<"saved" | "error" | "range" | null>(null);
  const [busy, setBusy] = useState(false);
  const [crisis, setCrisis] = useState(false);

  const load = useCallback(() => {
    api.get<GlucoseReading[]>("/zone-a/glucose").then(setItems, () => undefined);
  }, [api]);
  useEffect(() => {
    load();
    return api.events("/zone-a/events", (e) => {
      if (e.type === "glucose" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, load]);

  const mgdl = toMgDl(raw, unit);
  const valid = mgdl !== null && mgdl >= GLUCOSE_MIN_MGDL && mgdl <= GLUCOSE_MAX_MGDL;

  async function save() {
    if (!valid) return setNotice("range");
    if (note && findCrisisPhrase(note)) setCrisis(true);
    setBusy(true);
    setNotice(null);
    try {
      const r = await api.post<{ safety?: { level: number } }>("/zone-a/glucose", {
        valueMgDl: mgdl,
        measuredAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
        context,
        ...(context === "after-meal" ? { minutesAfterMeal: delay } : {}),
        ...(meal ? { meal } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      if ((r.safety?.level ?? 0) >= 3) setCrisis(true);
      setRaw("");
      setNote("");
      setNotice("saved");
      load();
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const dir = rtl ? styles.rtl : undefined;
  const row = [styles.wrap, rtl && styles.rowReverse];
  const chip = (key: string, label: string, on: boolean, press: () => void) => (
    <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={press} style={[styles.chip, touch, on && styles.chipOn]}>
      <Text style={[font, on && styles.chipOnText]}>{label}</Text>
    </Pressable>
  );
  const label = (k: Parameters<typeof ta>[1]) => <Text style={[styles.muted, dir, { marginTop: 8 }]}>{ta(locale, k)}</Text>;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
      <Text style={[font, { fontWeight: "700" }, dir]}>{ta(locale, "a.glucose.title")}</Text>

      {crisis && (
        <View accessibilityRole="alert" style={{ backgroundColor: "#fdecea", borderColor: "#b42318", borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 }}>
          <Text style={[font, { fontWeight: "700", color: "#7a1a12" }, dir]}>{ta(locale, "a.crisis.title")}</Text>
          <Text style={[font, { color: "#7a1a12" }, dir]}>{ta(locale, "a.crisis.body")}</Text>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL("tel:190")} style={[styles.primary, touch, { backgroundColor: "#b42318" }]}>
            <Text style={[font, styles.primaryText]}>{ta(locale, "a.crisis.call")}</Text>
          </Pressable>
        </View>
      )}

      {label("a.glucose.value")}
      <View style={[styles.row, rtl && styles.rowReverse]}>
        <TextInput keyboardType="decimal-pad" value={raw} onChangeText={setRaw} placeholder={unit === "g/L" ? "1,20" : "120"} style={[styles.input, styles.grow, font, touch, dir]} />
        {chip("gl", "g/L", unit === "g/L", () => setUnit("g/L"))}
        {chip("mg", "mg/dL", unit === "mg/dL", () => setUnit("mg/dL"))}
      </View>
      {raw.trim() !== "" && valid && <Text style={[styles.muted, dir]}>= {mgdl} mg/dL · {formatGL(mgdl!)} g/L</Text>}

      {label("a.glucose.when")}
      <View style={row}>{HOURS_AGO.map((h) => chip(`h${h}`, h === 0 ? ta(locale, "a.glucose.now") : ta(locale, "a.glucose.ago").replace("{h}", String(h)), hoursAgo === h, () => setHoursAgo(h)))}</View>

      {label("a.glucose.context")}
      <View style={row}>{GlucoseContext.options.map((c) => chip(c, ta(locale, `a.glucose.${c}`), context === c, () => setContext(c)))}</View>

      {context === "after-meal" && (
        <>
          {label("a.glucose.delay")}
          <View style={row}>{DELAYS.map((m) => chip(`d${m}`, `${m} min`, delay === m, () => setDelay(m)))}</View>
        </>
      )}
      {(context === "after-meal" || context === "before-meal") && (
        <>
          {label("a.glucose.meal")}
          <View style={row}>{Meal.options.map((m) => chip(m, ta(locale, `a.glucose.${m}`), meal === m, () => setMeal(meal === m ? undefined : m)))}</View>
        </>
      )}

      {label("a.glucose.note")}
      <TextInput value={note} onChangeText={(t) => (setNote(t), findCrisisPhrase(t) && setCrisis(true))} maxLength={500} style={[styles.input, font, dir]} />

      <Pressable accessibilityRole="button" disabled={busy || !raw.trim()} onPress={save} style={[styles.primary, touch, (busy || !raw.trim()) && styles.disabled]}>
        <Text style={[font, styles.primaryText]}>{ta(locale, "a.glucose.save")}</Text>
      </Pressable>
      {notice === "saved" && <Text style={[font, dir]}>{ta(locale, "a.glucose.saved")}</Text>}
      {notice === "range" && <Text style={[{ color: "#b42318" }, dir]}>{ta(locale, "a.glucose.range")}</Text>}
      {notice === "error" && <Text style={[{ color: "#b42318" }, dir]}>{ta(locale, "a.error")}</Text>}

      <Text style={[font, { fontWeight: "700", marginTop: 16 }, dir]}>{ta(locale, "a.glucose.mine")}</Text>
      {items?.length === 0 && <Text style={[styles.muted, dir]}>{ta(locale, "a.empty-history")}</Text>}
      {items?.slice(0, 30).map((g) => (
        <View key={g.entryId} style={[styles.between, rtl && styles.rowReverse, { paddingVertical: 6, borderBottomWidth: 1, borderColor: "#e3e6ec" }]}>
          <Text style={[font, dir]}>
            {formatGL(g.valueMgDl)} g/L · {g.valueMgDl} mg/dL
          </Text>
          <Text style={[styles.muted, dir]}>
            {ta(locale, `a.glucose.${g.context}`)} · {new Date(g.measuredAt).toLocaleString(locale === "fr" ? "fr-TN" : "ar-TN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}
