import type { ReactNode } from "react";
import { StyleSheet, Text as RNText, type TextProps } from "react-native";
import { color } from "@hk/ui";
import { familyFor, type Weight } from "@hk/ui/native";

const ARABIC = /[؀-ۿ]/;

/** Plain text of the children, to tell Arabic lines from Latin ones. */
const plain = (n: ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(plain).join("") : "";

const weightOf = (w: unknown): Weight => (w === "500" ? "medium" : w === "600" || w === "700" || w === "bold" ? "semibold" : "regular");

/**
 * React Native's Text with the design system's type: IBM Plex Sans, or Plex Sans Arabic for an Arabic
 * line, the weight read from `fontWeight` (custom fonts carry their own weight) and `ink` as the default
 * colour. Zone A screens import this one instead of react-native's.
 */
export function Text({ style, children, ...rest }: TextProps) {
  const flat = StyleSheet.flatten(style) ?? {};
  const arabic = flat.writingDirection === "rtl" || ARABIC.test(plain(children));
  const { fontWeight, ...own } = flat;
  return (
    <RNText {...rest} style={[{ color: color.ink, fontFamily: familyFor(arabic, weightOf(fontWeight)) }, own]}>
      {children}
    </RNText>
  );
}
