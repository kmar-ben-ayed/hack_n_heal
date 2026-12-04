import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";

/**
 * Progress drawn as a ring of dots (no SVG package needed): `done` of `total` dots are filled, starting
 * at the top and going clockwise. For counts of things done, never for a health value.
 */
export function DotRing({
  done,
  total,
  size = 112,
  dots = 24,
  on,
  off,
  children,
}: {
  done: number;
  total: number;
  size?: number;
  dots?: number;
  on: string;
  off: string;
  children?: ReactNode;
}) {
  const filled = total > 0 ? Math.round((Math.min(done, total) / total) * dots) : 0;
  const dot = Math.max(5, size / 13);
  const r = size / 2 - dot / 2;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: dots }, (_, i) => {
        const a = (i / dots) * 2 * Math.PI - Math.PI / 2;
        const big = i < filled;
        const d = big ? dot : dot * 0.7;
        return (
          <View
            key={i}
            style={{
              position: "absolute",
              left: size / 2 + r * Math.cos(a) - d / 2,
              top: size / 2 + r * Math.sin(a) - d / 2,
              width: d,
              height: d,
              borderRadius: d / 2,
              backgroundColor: big ? on : off,
            }}
          />
        );
      })}
      {children}
    </View>
  );
}

/**
 * Decorative concentric circles for the corner of a card (the infographic look). Purely visual:
 * hidden from screen readers and never catches a touch. The card needs overflow: "hidden".
 */
export function Rings({ color, size = 180, corner = "topRight", opacity = 0.18 }: { color: string; size?: number; corner?: "topRight" | "bottomRight" | "bottomLeft" | "topLeft"; opacity?: number }) {
  const pos: ViewStyle = {
    position: "absolute",
    width: size,
    height: size,
    ...(corner.startsWith("top") ? { top: -size / 2.6 } : { bottom: -size / 2.6 }),
    ...(corner.endsWith("Right") ? { right: -size / 2.6 } : { left: -size / 2.6 }),
    alignItems: "center",
    justifyContent: "center",
    opacity,
  };
  return (
    <View style={pos} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[1, 0.72, 0.44].map((k) => (
        <View key={k} style={{ position: "absolute", width: size * k, height: size * k, borderRadius: size, borderWidth: size * 0.05, borderColor: color }} />
      ))}
    </View>
  );
}

/** A thin rounded progress bar (the infographic's slider look): track and fill. */
export function Meter({ value, max, track, fill, height = 8 }: { value: number; max: number; track: string; fill: string; height?: number }) {
  const pct = max > 0 ? Math.min(1, value / max) * 100 : 0;
  return (
    <View style={{ height, borderRadius: height, backgroundColor: track, overflow: "hidden" }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ width: `${pct}%`, height, borderRadius: height, backgroundColor: fill }} />
    </View>
  );
}
