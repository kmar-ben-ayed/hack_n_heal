import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { color, fonts, radius, space, type } from "../tokens.js";
import { Txt } from "./Text.js";
import { familyFor, type PatientUi } from "./ui.js";

/**
 * A labelled text field: visible label above (never a placeholder alone), optional hint and error
 * under it, all scaled by the age band. `secure` adds a Show / Hide button.
 */
export function TextField({
  ui,
  label,
  hint,
  error,
  secure,
  showLabel,
  hideLabel,
  mono,
  center,
  arabicLabel,
  arabicHint,
  arabicError,
  ...input
}: {
  ui: PatientUi;
  label: string;
  hint?: string;
  error?: string | null;
  secure?: boolean;
  showLabel?: string;
  hideLabel?: string;
  mono?: boolean;
  center?: boolean;
  /** Optional Arabic lines under the French label, hint and error, on bilingual screens. */
  arabicLabel?: string;
  arabicHint?: string;
  arabicError?: string | null;
} & Omit<TextInputProps, "style" | "secureTextEntry">) {
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const rtl = ui.rtl;
  return (
    <View style={styles.wrap}>
      <View style={[styles.labelRow, { flexDirection: rtl ? "row-reverse" : "row" }]}>
        <View style={{ flex: 1 }}>
          <Txt ui={ui} variant="label">{label}</Txt>
          {arabicLabel && <Txt ui={ui} variant="label" arabic>{arabicLabel}</Txt>}
        </View>
        {secure && (
          <Pressable accessibilityRole="button" onPress={() => setShown((s) => !s)} hitSlop={8} style={[styles.toggle, { minHeight: ui.minTouch }]}>
            <Txt ui={ui} variant="small" tone="primary" style={{ fontFamily: familyFor(rtl, "semibold") }}>
              {shown ? hideLabel ?? "Masquer" : showLabel ?? "Afficher"}
            </Txt>
          </Pressable>
        )}
      </View>
      <TextInput
        {...input}
        accessibilityLabel={input.accessibilityLabel ?? label}
        accessibilityHint={[error, arabicError].filter(Boolean).join(" ") || [hint, arabicHint].filter(Boolean).join(" ") || undefined}
        secureTextEntry={secure && !shown}
        placeholderTextColor={color.muted}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[
          styles.input,
          {
            minHeight: Math.max(ui.minTouch, 52),
            fontSize: ui.fs(mono ? type.patient.code : type.patient.input),
            fontFamily: mono ? fonts.native.mono : familyFor(rtl),
            textAlign: center ? "center" : rtl ? "right" : "left",
            writingDirection: rtl ? "rtl" : "ltr",
          },
          mono && styles.mono,
          focused && styles.focused,
          !!error && styles.invalid,
        ]}
      />
      {hint && !error && <Txt ui={ui} variant="small" tone="muted" center={center}>{hint}</Txt>}
      {arabicHint && !error && <Txt ui={ui} variant="small" tone="muted" center={center} arabic>{arabicHint}</Txt>}
      {error && <Txt ui={ui} variant="small" tone="danger" center={center} accessibilityRole="alert">{error}</Txt>}
      {error && arabicError && <Txt ui={ui} variant="small" tone="danger" center={center} arabic>{arabicError}</Txt>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, alignSelf: "stretch" },
  labelRow: { alignItems: "flex-end", gap: space.xs },
  toggle: { justifyContent: "center", paddingHorizontal: space.xxs },
  input: {
    backgroundColor: color.surface,
    borderWidth: 1.5,
    borderColor: color.lineStrong,
    borderRadius: radius.control,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    color: color.ink,
  },
  mono: { letterSpacing: 4 },
  focused: { borderColor: color.primary, borderWidth: 2 },
  invalid: { borderColor: color.danger },
});
