import { useState } from "react";
import { Image, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Text } from "./Text.js";
import type { Locale } from "@hk/contracts";
import { color, radius, space, type AgeTheme } from "@hk/ui";
import { familyFor } from "@hk/ui/native";
import { BodyArea, isValidAnswer, type AnswerSpec, type AnswerValue } from "../contracts.js";
import { pick, ta } from "../i18n/index.js";
import { DURATION_UNITS, toMinutes, type DurationUnit } from "./flow.js";
import { JOINTS_28 } from "../ra.js";
import { JointPicker } from "./JointPicker.js";
import { pickPhoto, type PhotoSource } from "./pickPhoto.js";

interface Props {
  spec: AnswerSpec;
  locale: Locale;
  theme: AgeTheme;
  rtl: boolean;
  onAnswer: (value: AnswerValue) => void;
  /** Sends a photo to zone A and returns its id (photo answers only). */
  uploadPhoto?: (photo: { mime: string; dataBase64: string }) => Promise<string>;
}

/** One input per answer type. Calls onAnswer once the patient confirms a valid answer. */
export function AnswerInput({ spec, locale, theme, rtl, onAnswer, uploadPhoto }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [unit, setUnit] = useState<DurationUnit>("minutes");
  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const dir = rtl ? styles.rtl : undefined;

  const chip = (id: string, label: string, on: boolean, press: () => void, extra?: object) => (
    <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={press} style={[styles.chip, touch, on && styles.chipOn, extra]}>
      <Text style={[font, on && styles.chipOnText]}>{label}</Text>
    </Pressable>
  );
  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const next = (value: AnswerValue) => (
    <Pressable
      accessibilityRole="button"
      disabled={!isValidAnswer(spec, value) || value === null}
      onPress={() => onAnswer(value)}
      style={[styles.primary, touch, (!isValidAnswer(spec, value) || value === null) && styles.disabled]}
    >
      <Text style={[font, styles.primaryText]}>{ta(locale, "a.next")}</Text>
    </Pressable>
  );

  switch (spec.type) {
    case "scale": {
      // Wide scales (EVA 0-100) get a slider; 0-10 keeps one button per value.
      if (spec.max - spec.min > 10) return <ScaleSlider spec={spec} locale={locale} theme={theme} rtl={rtl} onAnswer={onAnswer} />;
      const values = Array.from({ length: spec.max - spec.min + 1 }, (_, i) => spec.min + i);
      return (
        <View>
          <View style={[styles.wrap, dir && styles.rowReverse]}>
            {values.map((v) => chip(String(v), String(v), false, () => onAnswer(v), styles.scaleChip))}
          </View>
          <View style={[styles.between, dir && styles.rowReverse]}>
            <Text style={styles.muted}>{pick(spec.minLabel, locale)}</Text>
            <Text style={styles.muted}>{pick(spec.maxLabel, locale)}</Text>
          </View>
        </View>
      );
    }
    case "yes-no":
      return (
        <View style={[styles.wrap, dir && styles.rowReverse]}>
          {chip("yes", ta(locale, "a.yes"), false, () => onAnswer(true))}
          {chip("no", ta(locale, "a.no"), false, () => onAnswer(false))}
        </View>
      );
    case "single":
      return <View style={[styles.wrap, dir && styles.rowReverse]}>{spec.options.map((o) => chip(o.id, pick(o.label, locale), false, () => onAnswer(o.id)))}</View>;
    case "multi":
      // The 28 DAS28 joints: a body map instead of 29 chips.
      if (JOINTS_28.every((j) => spec.options.some((o) => o.id === j.id))) return <JointPicker locale={locale} theme={theme} rtl={rtl} onAnswer={onAnswer} />;
      return (
        <View>
          <View style={[styles.wrap, dir && styles.rowReverse]}>{spec.options.map((o) => chip(o.id, pick(o.label, locale), selected.includes(o.id), () => toggle(o.id)))}</View>
          {next(selected.length ? selected : null)}
        </View>
      );
    case "body-area":
      return (
        <View>
          <View style={[styles.wrap, dir && styles.rowReverse]}>
            {BodyArea.options.map((a) => chip(a, ta(locale, `a.body.${a}`), selected.includes(a), () => toggle(a)))}
          </View>
          {next(selected.length ? selected : null)}
        </View>
      );
    case "duration": {
      const amount = Number(text.replace(",", "."));
      return (
        <View>
          <TextInput keyboardType="numeric" value={text} onChangeText={setText} style={[styles.input, font, touch, dir]} />
          <View style={[styles.wrap, dir && styles.rowReverse]}>
            {(Object.keys(DURATION_UNITS) as DurationUnit[]).map((u) => chip(u, ta(locale, `a.${u}`), unit === u, () => setUnit(u)))}
          </View>
          {next(text.trim() && Number.isFinite(amount) ? toMinutes(amount, unit) : null)}
        </View>
      );
    }
    case "number": {
      const n = Number(text.replace(",", "."));
      return (
        <View>
          <View style={[styles.row, dir && styles.rowReverse]}>
            <TextInput keyboardType="numeric" value={text} onChangeText={setText} style={[styles.input, styles.grow, font, touch, dir]} />
            <Text style={font}>{spec.unit}</Text>
          </View>
          {next(text.trim() && Number.isFinite(n) ? n : null)}
        </View>
      );
    }
    case "text":
      return (
        <View>
          <TextInput multiline maxLength={spec.maxLength} value={text} onChangeText={setText} style={[styles.input, styles.multiline, font, dir]} />
          {next(text.trim() ? text.trim() : null)}
        </View>
      );
    case "photo":
      return <PhotoAnswer locale={locale} theme={theme} rtl={rtl} onAnswer={onAnswer} upload={uploadPhoto} />;
  }
}

/**
 * Optional photo for the doctor: taken or picked, shrunk on the device, shown back to the patient, sent only
 * when they confirm. The app never reads or evaluates it.
 */
function PhotoAnswer({ locale, theme, rtl, onAnswer, upload }: Omit<Props, "spec" | "uploadPhoto"> & { upload?: Props["uploadPhoto"] }) {
  const [photo, setPhoto] = useState<{ mime: string; dataBase64: string } | null>(null);
  const [problem, setProblem] = useState<"a.photo.too-large" | "a.photo.unsupported" | "a.photo.failed" | "a.photo.denied" | null>(null);
  const [busy, setBusy] = useState(false);
  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const dir = rtl ? styles.rtl : undefined;
  async function choose(source: PhotoSource) {
    setProblem(null);
    const r = await pickPhoto(source);
    if (r.ok) setPhoto({ mime: r.mime, dataBase64: r.dataBase64 });
    else if (r.reason !== "canceled") setProblem(r.reason === "too-large" ? "a.photo.too-large" : r.reason === "denied" ? "a.photo.denied" : "a.photo.unsupported");
  }
  async function send() {
    if (!photo || !upload) return;
    setBusy(true);
    setProblem(null);
    try {
      onAnswer(await upload(photo));
    } catch {
      setProblem("a.photo.failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 10 }}>
      <Text style={[styles.muted, dir]}>{ta(locale, "a.photo.note")}</Text>
      {photo && <Image accessibilityIgnoresInvertColors source={{ uri: `data:${photo.mime};base64,${photo.dataBase64}` }} style={{ width: "100%", height: 260, borderRadius: 16 }} resizeMode="contain" />}
      <View style={[styles.wrap, rtl && styles.rowReverse]}>
        {(["camera", "library"] as const).map((source) => (
          <Pressable key={source} accessibilityRole="button" onPress={() => choose(source)} style={[photo ? styles.chip : styles.primary, touch, { justifyContent: "center", flexGrow: 1 }]}>
            <Text style={[font, !photo && styles.primaryText]}>{ta(locale, source === "camera" ? "a.photo.camera" : "a.photo.library")}</Text>
          </Pressable>
        ))}
      </View>
      {photo && (
        <Pressable accessibilityRole="button" disabled={busy || !upload} onPress={send} style={[styles.primary, touch, (busy || !upload) && styles.disabled]}>
          <Text style={[font, styles.primaryText]}>{ta(locale, busy ? "a.loading" : "a.photo.use")}</Text>
        </Pressable>
      )}
      {problem && <Text style={[{ color: color.danger }, dir]}>{ta(locale, problem)}</Text>}
    </View>
  );
}

/**
 * Slider for a wide scale (EVA 0-100): tap or drag on the bar, or − / + for one point. No value until the
 * patient touches it, so nothing is pre-selected for them. Works with a screen reader (adjustable).
 */
function ScaleSlider({ spec, locale, theme, rtl, onAnswer }: Props & { spec: Extract<AnswerSpec, { type: "scale" }> }) {
  const [value, setValue] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const span = spec.max - spec.min;
  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const clamp = (v: number) => Math.min(spec.max, Math.max(spec.min, Math.round(v)));
  const fromX = (x: number) => {
    if (width <= 0) return;
    const ratio = Math.min(1, Math.max(0, x / width));
    setValue(clamp(spec.min + (rtl ? 1 - ratio : ratio) * span));
  };
  const step = (d: number) => setValue((v) => clamp((v ?? Math.round(spec.min + span / 2)) + d));
  const pct = value === null ? 0 : ((value - spec.min) / span) * 100;
  const button = (label: string, d: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => step(d)} style={[styles.chip, touch, { minWidth: theme.minTouch, alignItems: "center" }]}>
      <Text style={font}>{label}</Text>
    </Pressable>
  );
  return (
    <View>
      <Text style={[{ fontSize: 32 * theme.fontScale, fontWeight: "700", textAlign: "center" }]}>{value === null ? "–" : value}<Text style={styles.muted}>{` / ${spec.max}`}</Text></Text>
      <View style={[styles.row, rtl && styles.rowReverse, { marginTop: 8 }]}>
        {button("−", -1)}
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityValue={{ min: spec.min, max: spec.max, now: value ?? undefined }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) => step(e.nativeEvent.actionName === "increment" ? 1 : -1)}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => fromX(e.nativeEvent.locationX)}
          onResponderMove={(e) => fromX(e.nativeEvent.locationX)}
          style={[styles.grow, { height: Math.max(44, theme.minTouch), justifyContent: "center" }]}
        >
          <View pointerEvents="none" style={styles.track}>
            <View style={[styles.fill, { width: `${pct}%` }, rtl && { alignSelf: "flex-end" }]} />
          </View>
          {value !== null && <View pointerEvents="none" style={[styles.thumb, rtl ? { right: `${pct}%` } : { left: `${pct}%` }]} />}
        </View>
        {button("+", 1)}
      </View>
      <View style={[styles.between, rtl && styles.rowReverse]}>
        <Text style={styles.muted}>{`${spec.min} · ${pick(spec.minLabel, locale)}`}</Text>
        <Text style={styles.muted}>{`${pick(spec.maxLabel, locale)} · ${spec.max}`}</Text>
      </View>
      <Text style={[styles.muted, rtl && styles.rtl, { marginTop: 6 }]}>{ta(locale, "a.slider.hint")}</Text>
      <Pressable accessibilityRole="button" disabled={value === null} onPress={() => value !== null && onAnswer(value)} style={[styles.primary, touch, value === null && styles.disabled]}>
        <Text style={[font, styles.primaryText]}>{ta(locale, "a.next")}</Text>
      </Pressable>
    </View>
  );
}

export const styles = StyleSheet.create({
  track: { height: 10, borderRadius: 5, backgroundColor: color.line, overflow: "hidden" },
  fill: { height: 10, borderRadius: 5, backgroundColor: color.primary },
  thumb: { position: "absolute", width: 28, height: 28, marginLeft: -14, marginRight: -14, borderRadius: 14, backgroundColor: color.surface, borderWidth: 3, borderColor: color.primary },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  /**
   * Arabic rows. On the web the page itself is dir="rtl", so a plain row already starts on the right and
   * reversing it would undo the mirroring; on phones nothing mirrors it, so the row is reversed there.
   */
  rowReverse: { flexDirection: Platform.OS === "web" ? "row" : "row-reverse" },
  between: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  chip: { paddingHorizontal: 16, justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: color.lineStrong, backgroundColor: color.surface },
  /** 0-10 scale: equal widths, six per row, so the rows line up. */
  scaleChip: { flexGrow: 1, flexBasis: "14%", maxWidth: "16%", alignItems: "center", paddingHorizontal: 0 },
  chipOn: { backgroundColor: color.primary, borderColor: color.primary },
  chipOnText: { color: color.surface },
  primary: { marginTop: space.md, borderRadius: radius.pill, backgroundColor: color.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  primaryText: { color: color.surface, fontWeight: "600" },
  disabled: { opacity: 0.4 },
  input: { borderWidth: 1, borderColor: color.lineStrong, borderRadius: radius.control, paddingHorizontal: 12, marginBottom: 8, backgroundColor: color.surface, color: color.ink, fontFamily: familyFor(true) },
  multiline: { minHeight: 110, textAlignVertical: "top", paddingTop: 10 },
  grow: { flex: 1 },
  muted: { color: color.muted },
  rtl: { writingDirection: "rtl", textAlign: "right" },
  /** The page column of zone A screens: centred, at most 560 px wide (as in zones B and C). */
  page: { padding: space.lg, gap: space.md, width: "100%", maxWidth: 560, alignSelf: "center" },
  /** White card with a 1 px border, no shadow (DESIGN.md). */
  card: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: radius.sheet - 4, padding: space.md, gap: space.sm },
  link: { color: color.primary, fontWeight: "600" },
});
