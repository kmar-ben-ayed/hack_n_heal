import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { color, radius, space, type } from "../tokens.js";
import { Txt } from "./Text.js";
import type { PatientUi } from "./ui.js";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const FILL: Record<ButtonVariant, { bg: string; fg: "onPrimary" | "primary" | "ink"; border: string }> = {
  primary: { bg: color.primary, fg: "onPrimary", border: color.primary },
  secondary: { bg: color.surface, fg: "primary", border: color.lineStrong },
  ghost: { bg: "transparent", fg: "primary", border: "transparent" },
  danger: { bg: color.danger, fg: "onPrimary", border: color.danger },
};

/**
 * Full-width button, at least the age band's touch size. Disabled is drawn in sunken grey with
 * muted text (4.8:1), not by fading the whole button. Busy shows a spinner and keeps the label
 * for screen readers.
 */
export function Button({
  ui,
  label,
  onPress,
  variant = "primary",
  disabled,
  busy,
  icon,
  accessibilityHint,
  role = "button",
}: {
  ui: PatientUi;
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  busy?: boolean;
  icon?: ReactNode;
  accessibilityHint?: string;
  role?: "button" | "link";
}) {
  const f = FILL[variant];
  const off = disabled || busy;
  const solid = variant === "primary" || variant === "danger";
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        { minHeight: ui.minTouch, backgroundColor: f.bg, borderColor: f.border, flexDirection: ui.rtl ? "row-reverse" : "row" },
        variant === "ghost" && styles.ghost,
        disabled && solid && styles.disabled,
        pressed && !off && (solid ? { backgroundColor: variant === "primary" ? color.primaryHover : color.danger, opacity: 0.92 } : { backgroundColor: color.primarySoft }),
      ]}
    >
      {busy ? (
        <ActivityIndicator color={solid ? color.onPrimary : color.primary} />
      ) : (
        <>
          {icon && <View>{icon}</View>}
          <Txt ui={ui} variant="label" tone={disabled && solid ? "muted" : f.fg} center style={{ fontSize: ui.fs(type.patient.button) }}>
            {label}
          </Txt>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.control,
    borderWidth: 1.5,
  },
  ghost: { paddingHorizontal: space.xs },
  disabled: { backgroundColor: color.surfaceSunken, borderColor: color.line },
});
