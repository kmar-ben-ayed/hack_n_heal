import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import { LAB_FIELDS, type LabField, type LabResult } from "../ra.js";
import { ta } from "../i18n/index.js";
import { styles } from "./AnswerInput.js";
import { subscribeLive } from "../liveShared.js";

const FIELDS = Object.keys(LAB_FIELDS) as LabField[];
const DAYS_AGO = [0, 1, 2, 3, 7, 14];
const isoDay = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
const parse = (raw: string) => {
  const t = raw.trim().replace(",", ".");
  return t === "" ? undefined : Number(t);
};

/**
 * The patient copies the values of their lab report (guide section 1B: CRP, VS, blood count,
 * transaminases, creatinine). The app records them for the doctor; it does not say whether they are good or bad.
 */
export function LabScreen({ ctx, api }: PatientScreenProps) {
  const { locale, ageBand } = ctx.patient;
  const theme = AGE_THEMES[ageBand];
  const rtl = isRtl(locale);
  const [values, setValues] = useState<Partial<Record<LabField, string>>>({});
  const [daysAgo, setDaysAgo] = useState(0);
  const [items, setItems] = useState<LabResult[] | null>(null);
  const [notice, setNotice] = useState<"saved" | "error" | "invalid" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.get<LabResult[]>("/zone-a/labs").then(setItems, () => undefined);
  }, [api]);
  useEffect(() => {
    load();
    return subscribeLive(api, "/zone-a/events", (e) => {
      if (e.type === "labs" || e.type === "reconnected" || e.type === "poll") load();
    });
  }, [api, load]);

  const parsed = Object.fromEntries(FIELDS.map((f) => [f, parse(values[f] ?? "")])) as Record<LabField, number | undefined>;
  const filled = FIELDS.filter((f) => parsed[f] !== undefined);
  const valid = filled.length > 0 && filled.every((f) => Number.isFinite(parsed[f]) && parsed[f]! >= 0 && parsed[f]! <= LAB_FIELDS[f].max);

  async function save() {
    if (!valid) return setNotice("invalid");
    setBusy(true);
    setNotice(null);
    try {
      await api.post("/zone-a/labs", { sampledOn: isoDay(daysAgo), ...Object.fromEntries(filled.map((f) => [f, parsed[f]])) });
      setValues({});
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
  const chip = (key: string, label: string, on: boolean, press: () => void) => (
    <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={press} style={[styles.chip, touch, on && styles.chipOn]}>
      <Text style={[font, on && styles.chipOnText]}>{label}</Text>
    </Pressable>
  );
  const when = (d: number) => (d === 0 ? ta(locale, "a.labs.today") : ta(locale, "a.labs.days-ago").replace("{d}", String(d)));

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
      <Text style={[font, { fontWeight: "700" }, dir]}>{ta(locale, "a.labs.title")}</Text>
      <Text style={[styles.muted, dir]}>{ta(locale, "a.labs.intro")}</Text>

      <Text style={[styles.muted, dir, { marginTop: 8 }]}>{ta(locale, "a.labs.when")}</Text>
      <View style={[styles.wrap, rtl && styles.rowReverse]}>{DAYS_AGO.map((d) => chip(`d${d}`, when(d), daysAgo === d, () => setDaysAgo(d)))}</View>

      {FIELDS.map((f) => (
        <View key={f} style={[styles.row, rtl && styles.rowReverse, { alignItems: "center" }]}>
          <Text style={[font, styles.grow, dir]}>{ta(locale, `a.labs.${f}`)}</Text>
          <TextInput
            keyboardType="decimal-pad"
            value={values[f] ?? ""}
            onChangeText={(t) => setValues((v) => ({ ...v, [f]: t }))}
            accessibilityLabel={ta(locale, `a.labs.${f}`)}
            style={[styles.input, font, touch, { width: 110 }]}
          />
          <Text style={[styles.muted, { width: 60 }]}>{LAB_FIELDS[f].unit}</Text>
        </View>
      ))}

      <Pressable accessibilityRole="button" disabled={busy || filled.length === 0} onPress={save} style={[styles.primary, touch, (busy || filled.length === 0) && styles.disabled]}>
        <Text style={[font, styles.primaryText]}>{ta(locale, "a.labs.save")}</Text>
      </Pressable>
      {notice === "saved" && <Text style={[font, dir]}>{ta(locale, "a.labs.saved")}</Text>}
      {notice === "invalid" && <Text style={[{ color: "#b42318" }, dir]}>{ta(locale, "a.labs.invalid")}</Text>}
      {notice === "error" && <Text style={[{ color: "#b42318" }, dir]}>{ta(locale, "a.error")}</Text>}

      <Text style={[font, { fontWeight: "700", marginTop: 16 }, dir]}>{ta(locale, "a.labs.mine")}</Text>
      {items?.length === 0 && <Text style={[styles.muted, dir]}>{ta(locale, "a.empty-history")}</Text>}
      {items?.slice(0, 20).map((l) => (
        <View key={l.entryId} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: "#e3e6ec" }}>
          <Text style={[styles.muted, dir]}>{new Date(`${l.sampledOn}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN")}</Text>
          <Text style={[font, dir]}>
            {FIELDS.filter((f) => l[f] !== undefined)
              .map((f) => `${ta(locale, `a.labs.${f}`)} ${String(l[f]).replace(".", ",")} ${LAB_FIELDS[f].unit}`)
              .join(" · ")}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}
