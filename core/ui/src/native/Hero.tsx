import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { color, radius, space } from "../tokens.js";
import { CapsulesArt, PlateArt, PulseArt, Rings, Sprig } from "./Graphics.js";
import { Txt } from "./Text.js";
import type { PatientUi } from "./ui.js";

export type HeroArt = "pulse" | "capsules" | "plate" | "sprig";

/**
 * The dark green banner that opens a module screen: a serif title, one line on what the screen is for,
 * a picture for the zone in the top corner, and room below for a progress line or a count.
 * The picture never sits under the text.
 */
export function Hero({ ui, title, sub, art = "sprig", children }: { ui: PatientUi; title: string; sub?: string; art?: HeroArt; children?: ReactNode }) {
  const side = ui.rtl ? "left" : "right";
  const size = 104;
  const props = { color: color.accent, soft: "rgba(255,255,255,0.10)", size, side, opacity: 0.8 } as const;
  return (
    <View style={[styles.hero, { alignItems: ui.rtl ? "flex-end" : "flex-start" }]}>
      <Rings color={color.surface} size={120} corner={ui.rtl ? "bottomRight" : "bottomLeft"} opacity={0.07} />
      {art === "sprig" ? (
        <Sprig color={color.accent} size={150} corner={ui.rtl ? "topLeft" : "topRight"} opacity={0.35} tilt={ui.rtl ? 28 : -28} />
      ) : (
        <View style={{ position: "absolute", top: 0, [side]: space.md, width: size, height: size }} pointerEvents="none">
          {art === "pulse" ? <PulseArt {...props} /> : art === "capsules" ? <CapsulesArt {...props} /> : <PlateArt {...props} />}
        </View>
      )}
      <View style={{ alignSelf: "stretch", gap: 4, [ui.rtl ? "paddingLeft" : "paddingRight"]: size * 0.75 }}>
        <Txt ui={ui} variant="h1" tone="onPrimary" serif>{title}</Txt>
        {sub ? <Txt ui={ui} variant="small" tone="onPrimary" style={{ opacity: 0.85 }}>{sub}</Txt> : null}
      </View>
      {children ? <View style={{ alignSelf: "stretch", gap: space.xs }}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { gap: space.sm, padding: space.lg, minHeight: 128, justifyContent: "center", overflow: "hidden", borderRadius: radius.sheet + 4, backgroundColor: color.primary },
});
