import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { Text } from "./Text.js";
import { Hero, patientUi } from "@hk/ui/native";
import { color, AGE_THEMES, isRtl, type PatientScreenProps } from "@hk/ui";
import { LAB_FIELDS, type LabField, type LabResult } from "../ra.js";
import type { LabScanResult, ScannedValue } from "../labScanTypes.js";
import { ta } from "../i18n/index.js";
import { styles } from "./AnswerInput.js";
import { pickLabDocument } from "./pickDocument.js";
import { subscribeLive } from "../liveShared.js";
import { useFormWidth } from "./formWidth.js";

const FIELDS = Object.keys(LAB_FIELDS) as LabField[];
const DAYS_AGO = [0, 1, 2, 3, 7, 14];
const isoDay = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
const parse = (raw: string) => {
  const t = raw.trim().replace(",", ".");
  return t === "" ? undefined : Number(t);
};
const shortDate = (iso: string, locale: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale === "fr" ? "fr-TN" : "ar-TN");
type ScanNotice = Exclude<LabScanResult["status"], "ok"> | "unsupported" | "too-many" | "error";

/**
 * The patient copies the values of their lab report (guide section 1B: CRP, VS, blood count,
 * transaminases, creatinine), or attaches the report (PDF or photo) to prefill them. Every value read from
 * the document is shown with the line it comes from, and the patient checks it before saving.
 * The app records the values for the doctor; it does not say whether they are good or bad.
 */
export function LabForm({ ctx, api }: PatientScreenProps) {
  const { locale, ageBand } = ctx.patient;
  const theme = AGE_THEMES[ageBand];
  const rtl = isRtl(locale);
  const [values, setValues] = useState<Partial<Record<LabField, string>>>({});
  const [sampledOn, setSampledOn] = useState(isoDay(0));
  const [docDate, setDocDate] = useState<string | null>(null);
  const [scanned, setScanned] = useState<Partial<Record<LabField, ScannedValue>>>({});
  const [reading, setReading] = useState(false);
  const [scanNotice, setScanNotice] = useState<ScanNotice | null>(null);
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
  const fromDocument = Object.keys(scanned).length > 0;

  async function attach() {
    setScanNotice(null);
    setNotice(null);
    const picked = await pickLabDocument().catch(() => ({ ok: false as const, reason: "unsupported" as const }));
    if (!picked.ok) return picked.reason !== "canceled" && setScanNotice(picked.reason);
    setReading(true);
    try {
      const r = await api.post<LabScanResult>("/zone-a/labs/scan", { mime: picked.mime, data: picked.data });
      if (r.status !== "ok") return setScanNotice(r.status);
      setScanned(Object.fromEntries(r.values.map((v) => [v.field, v])));
      setValues(Object.fromEntries(r.values.map((v) => [v.field, String(v.value).replace(".", ",")])));
      if (r.sampledOn) (setDocDate(r.sampledOn), setSampledOn(r.sampledOn));
    } catch (e) {
      setScanNotice(String(e).includes("429") ? "too-many" : "error");
    } finally {
      setReading(false);
    }
  }

  async function save() {
    if (!valid) return setNotice("invalid");
    setBusy(true);
    setNotice(null);
    try {
      await api.post("/zone-a/labs", { sampledOn, source: fromDocument ? "scan" : "manual", ...Object.fromEntries(filled.map((f) => [f, parsed[f]])) });
      setValues({});
      setScanned({});
      setDocDate(null);
      setSampledOn(isoDay(0));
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
    <View style={{ gap: 8 }}>
      <Hero ui={patientUi(locale, ageBand)} title={ta(locale, "a.labs.title")} sub={ta(locale, "a.labs.intro")} art="pulse" />

      <Pressable accessibilityRole="button" disabled={reading} onPress={attach} style={[styles.chip, touch, { alignSelf: rtl ? "flex-end" : "flex-start" }, reading && styles.disabled]}>
        <Text style={[font, { color: color.primary }]}>{reading ? ta(locale, "a.labs.reading") : ta(locale, "a.labs.attach")}</Text>
      </Pressable>
      <Text style={[styles.muted, dir]}>{ta(locale, "a.labs.privacy")}</Text>
      {scanNotice && <Text style={[{ color: color.danger }, dir]}>{ta(locale, `a.labs.scan.${scanNotice}`)}</Text>}
      {fromDocument && (
        <View style={{ padding: 10, borderRadius: 16, backgroundColor: color.warningSoft }}>
          <Text style={[font, dir]}>{ta(locale, "a.labs.check")}</Text>
        </View>
      )}

      <Text style={[styles.muted, dir, { marginTop: 8 }]}>{ta(locale, "a.labs.when")}</Text>
      <View style={[styles.wrap, rtl && styles.rowReverse]}>
        {docDate && chip("doc", `${shortDate(docDate, locale)} · ${ta(locale, "a.labs.date-from-doc")}`, sampledOn === docDate, () => setSampledOn(docDate))}
        {DAYS_AGO.map((d) => chip(`d${d}`, when(d), sampledOn === isoDay(d) && sampledOn !== docDate, () => setSampledOn(isoDay(d))))}
      </View>

      {FIELDS.map((f) => (
        <View key={f}>
          <View style={[styles.row, rtl && styles.rowReverse, { alignItems: "center" }]}>
            <Text style={[font, styles.grow, dir]}>{ta(locale, `a.labs.${f}`)}</Text>
            <TextInput
              keyboardType="decimal-pad"
              value={values[f] ?? ""}
              onChangeText={(t) => setValues((v) => ({ ...v, [f]: t }))}
              accessibilityLabel={ta(locale, `a.labs.${f}`)}
              style={[styles.input, font, touch, { width: 110 }, scanned[f] && { borderColor: color.warning, borderWidth: 2 }]}
            />
            <Text style={[styles.muted, { width: 60 }]}>{LAB_FIELDS[f].unit}</Text>
          </View>
          {scanned[f] && (
            <Text style={[styles.muted, dir]}>
              {ta(locale, "a.labs.from-doc")} « {scanned[f]!.line} »{scanned[f]!.by === "ai" ? ` · ${ta(locale, "a.labs.by-ai")}` : ""}
            </Text>
          )}
        </View>
      ))}

      <Pressable accessibilityRole="button" disabled={busy || filled.length === 0} onPress={save} style={[styles.primary, touch, (busy || filled.length === 0) && styles.disabled]}>
        <Text style={[font, styles.primaryText]}>{ta(locale, fromDocument ? "a.labs.save-checked" : "a.labs.save")}</Text>
      </Pressable>
      {notice === "saved" && <Text style={[font, dir]}>{ta(locale, "a.labs.saved")}</Text>}
      {notice === "invalid" && <Text style={[{ color: color.danger }, dir]}>{ta(locale, "a.labs.invalid")}</Text>}
      {notice === "error" && <Text style={[{ color: color.danger }, dir]}>{ta(locale, "a.error")}</Text>}

      <Text style={[font, { fontWeight: "700", marginTop: 16 }, dir]}>{ta(locale, "a.labs.mine")}</Text>
      {items?.length === 0 && <Text style={[styles.muted, dir]}>{ta(locale, "a.empty-history")}</Text>}
      {items?.slice(0, 20).map((l) => (
        <View key={l.entryId} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: color.line }}>
          <Text style={[styles.muted, dir]}>
            {shortDate(l.sampledOn, locale)}
            {l.source === "scan" ? ` · ${ta(locale, "a.labs.source-scan")}` : ""}
          </Text>
          <Text style={[font, dir]}>
            {FIELDS.filter((f) => l[f] !== undefined)
              .map((f) => `${ta(locale, `a.labs.${f}`)} ${String(l[f]).replace(".", ",")} ${LAB_FIELDS[f].unit}`)
              .join(" · ")}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The lab screen on its own (module a.lab-scan); the flare flow shows the same form after its questions. */
export function LabScreen(props: PatientScreenProps) {
  return (
    <ScrollView contentContainerStyle={[styles.page, useFormWidth()]}>
      <LabForm {...props} />
    </ScrollView>
  );
}
