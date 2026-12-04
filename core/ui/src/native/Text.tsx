import type { ReactNode } from "react";
import { Platform, Text as RNText, type StyleProp, type TextStyle } from "react-native";
import { color, type } from "../tokens.js";
import { familyFor, lineHeight, type PatientUi, type Weight } from "./ui.js";

const VARIANTS = {
  display: { size: type.patient.display, weight: "semibold" },
  h1: { size: type.patient.h1, weight: "semibold" },
  h2: { size: type.patient.h2, weight: "semibold" },
  h3: { size: type.patient.h3, weight: "semibold" },
  body: { size: type.patient.body, weight: "regular" },
  label: { size: type.patient.body, weight: "semibold" },
  small: { size: type.patient.small, weight: "regular" },
} as const satisfies Record<string, { size: number; weight: Weight }>;

/** An editorial serif for Latin titles (the reference boards); Arabic keeps its own face. */
const SERIF = Platform.select({ web: "Georgia, 'Times New Roman', serif", ios: "Georgia", default: "serif" });

export type TextVariant = keyof typeof VARIANTS;
export type Tone = "ink" | "inkSoft" | "muted" | "primary" | "danger" | "warning" | "onPrimary";

/**
 * Patient text. Size follows the age band, family and alignment follow the language.
 * `arabic` overrides the direction for one line (bilingual screens before login).
 */
export function Txt({
  ui,
  variant = "body",
  tone = "ink",
  center,
  arabic,
  serif,
  style,
  children,
  ...rest
}: {
  ui: PatientUi;
  variant?: TextVariant;
  tone?: Tone;
  center?: boolean;
  arabic?: boolean;
  /** Serif title face (Latin only). */
  serif?: boolean;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  accessibilityRole?: "header" | "text" | "alert";
  nativeID?: string;
}) {
  const v = VARIANTS[variant];
  const rtl = arabic ?? ui.rtl;
  const size = ui.fs(v.size);
  return (
    <RNText
      {...rest}
      accessibilityRole={rest.accessibilityRole ?? (variant.startsWith("h") || variant === "display" ? "header" : undefined)}
      style={[
        {
          fontFamily: serif && !rtl ? SERIF : familyFor(rtl, v.weight),
          ...(serif && !rtl ? { fontWeight: "400" as const, letterSpacing: -0.3 } : null),
          fontSize: size,
          lineHeight: lineHeight(size, rtl),
          color: color[tone],
          textAlign: center ? "center" : rtl ? "right" : "left",
          writingDirection: rtl ? "rtl" : "ltr",
        },
        style,
      ]}
    >
      {children}
    </RNText>
  );
}
