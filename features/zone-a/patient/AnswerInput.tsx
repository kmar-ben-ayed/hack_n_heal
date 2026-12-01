import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { Locale } from "@hk/contracts";
import type { AgeTheme } from "@hk/ui";
import { BodyArea, isValidAnswer, type AnswerSpec, type AnswerValue } from "../contracts.js";
import { pick, ta } from "../i18n/index.js";
import { DURATION_UNITS, toMinutes, type DurationUnit } from "./flow.js";

interface Props {
  spec: AnswerSpec;
  locale: Locale;
  theme: AgeTheme;
  rtl: boolean;
  onAnswer: (value: AnswerValue) => void;
}

/** One input per answer type. Calls onAnswer once the patient confirms a valid answer. */
export function AnswerInput({ spec, locale, theme, rtl, onAnswer }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [unit, setUnit] = useState<DurationUnit>("minutes");
  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const dir = rtl ? styles.rtl : undefined;

  const chip = (id: string, label: string, on: boolean, press: () => void) => (
    <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={press} style={[styles.chip, touch, on && styles.chipOn]}>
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
      const values = Array.from({ length: spec.max - spec.min + 1 }, (_, i) => spec.min + i);
      return (
        <View>
          <View style={[styles.wrap, dir && styles.rowReverse]}>
            {values.map((v) => chip(String(v), String(v), false, () => onAnswer(v)))}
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
  }
}

export const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowReverse: { flexDirection: "row-reverse" },
  between: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  chip: { paddingHorizontal: 14, justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: "#c9d1dc", backgroundColor: "#fff" },
  chipOn: { backgroundColor: "#1f6feb", borderColor: "#1f6feb" },
  chipOnText: { color: "#fff" },
  primary: { marginTop: 16, borderRadius: 10, backgroundColor: "#1f6feb", alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  primaryText: { color: "#fff", fontWeight: "600" },
  disabled: { opacity: 0.4 },
  input: { borderWidth: 1, borderColor: "#c9d1dc", borderRadius: 10, paddingHorizontal: 12, marginBottom: 8, backgroundColor: "#fff" },
  multiline: { minHeight: 110, textAlignVertical: "top", paddingTop: 10 },
  grow: { flex: 1 },
  muted: { color: "#5b6573" },
  rtl: { writingDirection: "rtl", textAlign: "right" },
});
