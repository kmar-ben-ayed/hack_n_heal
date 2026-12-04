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

/**
 * A leafy sprig drawn from plain Views (the botanical look of the reference boards), for a card corner.
 * Purely visual: hidden from screen readers, never catches a touch. The card needs overflow: "hidden".
 */
export function Sprig({
  color,
  vein,
  size = 160,
  corner = "topRight",
  opacity = 0.9,
  tilt = -28,
}: {
  color: string;
  /** The midrib colour; defaults to no midrib. */
  vein?: string;
  size?: number;
  corner?: "topRight" | "bottomRight" | "bottomLeft" | "topLeft";
  opacity?: number;
  /** Rotation of the whole sprig, in degrees. */
  tilt?: number;
}) {
  const leaf = size * 0.36;
  const stemX = size / 2;
  const pos: ViewStyle = {
    position: "absolute",
    width: size,
    height: size,
    ...(corner.startsWith("top") ? { top: -size * 0.18 } : { bottom: -size * 0.18 }),
    ...(corner.endsWith("Right") ? { right: -size * 0.12 } : { left: -size * 0.12 }),
    opacity,
    transform: [{ rotate: `${tilt}deg` }],
  };
  // Leaves from the bottom of the stem to its tip, alternating sides, smaller towards the tip.
  const leaves = [0.78, 0.6, 0.42, 0.26].flatMap((y, i) => {
    const k = 1 - i * 0.14;
    return [
      { y, side: -1, k },
      { y: y - 0.08, side: 1, k },
    ];
  });
  return (
    <View style={pos} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: "absolute", left: stemX - 1.5, top: size * 0.1, width: 3, height: size * 0.88, borderRadius: 2, backgroundColor: color }} />
      {leaves.map((l, i) => {
        const w = leaf * l.k;
        const h = w * 0.46;
        return (
          <View
            key={i}
            style={{
              position: "absolute",
              top: size * l.y - h / 2 - (l.side < 0 ? w * 0.18 : w * 0.18),
              left: l.side < 0 ? stemX - w + w * 0.06 : stemX - w * 0.06,
              width: w,
              height: h,
              backgroundColor: color,
              borderTopLeftRadius: l.side < 0 ? w : 0,
              borderBottomRightRadius: l.side < 0 ? w : 0,
              borderTopRightRadius: l.side < 0 ? 0 : w,
              borderBottomLeftRadius: l.side < 0 ? 0 : w,
              transform: [{ rotate: `${l.side * -32}deg` }],
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {vein && <View style={{ width: w * 0.8, height: 1.5, backgroundColor: vein, opacity: 0.5 }} />}
          </View>
        );
      })}
      <View
        style={{
          position: "absolute",
          top: size * 0.02,
          left: stemX - leaf * 0.22,
          width: leaf * 0.44,
          height: leaf * 0.7,
          backgroundColor: color,
          borderTopLeftRadius: leaf,
          borderTopRightRadius: leaf,
          borderBottomLeftRadius: leaf * 0.2,
          borderBottomRightRadius: leaf * 0.2,
        }}
      />
    </View>
  );
}

/**
 * Rolling hills and a low sun, in steps of one colour family (the landscape of the reference app),
 * along the bottom of a card. Purely visual. Give the colours from back to front.
 */
export function Hills({ colors, sun, height = 90 }: { colors: string[]; sun?: string; height?: number }) {
  return (
    <View
      style={{ position: "absolute", left: 0, right: 0, bottom: 0, height, overflow: "hidden" }}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {sun && <View style={{ position: "absolute", right: "16%", top: 0, width: height * 0.36, height: height * 0.36, borderRadius: height, backgroundColor: sun }} />}
      {colors.map((c, i) => {
        // Back hills are high and wide, front hills low; they alternate sides so the crests overlap.
        const n = colors.length;
        const w = 640 - i * 50;
        const lift = height * (0.78 - (i / Math.max(1, n - 1)) * 0.5);
        const left = i % 2 === 0 ? `${-30 - i * 8}%` : `${12 + i * 6}%`;
        return (
          <View
            key={i}
            style={{ position: "absolute", left: left as `${number}%`, top: height - lift, width: w, height: w, borderRadius: w / 2, backgroundColor: c }}
          />
        );
      })}
    </View>
  );
}

// ---- Zone illustrations: one picture per tab, drawn from plain Views ---------------------------

type Side = "right" | "left";

/** Places an illustration against one side of a card, vertically centred, a little cut off. */
function Corner({ size, side, opacity, children }: { size: number; side: Side; opacity: number; children: ReactNode }) {
  return (
    <View
      style={{ position: "absolute", top: "50%", marginTop: -size / 2, width: size, height: size, opacity, ...(side === "right" ? { right: -size * 0.16 } : { left: -size * 0.16 }) }}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </View>
  );
}

/** A straight stroke from (x1, y1) to (x2, y2) with round ends. */
function Stroke({ x1, y1, x2, y2, w, color }: { x1: number; y1: number; x2: number; y2: number; w: number; color: string }) {
  const len = Math.hypot(x2 - x1, y2 - y1) + w;
  const deg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return (
    <View
      style={{ position: "absolute", left: (x1 + x2) / 2 - len / 2, top: (y1 + y2) / 2 - w / 2, width: len, height: w, borderRadius: w / 2, backgroundColor: color, transform: [{ rotate: `${deg}deg` }] }}
    />
  );
}

/**
 * Follow-up (zone A): a soft disc with a heartbeat trace running across it, the picture of "keeping
 * track". It is decoration only: never a reading, never a value.
 */
export function PulseArt({ color, soft, size = 160, side = "right", opacity = 0.5 }: { color: string; soft: string; size?: number; side?: Side; opacity?: number }) {
  const s = size;
  const pts: [number, number][] = [
    [0.02, 0.55], [0.26, 0.55], [0.33, 0.45], [0.4, 0.55], [0.48, 0.55], [0.55, 0.18], [0.63, 0.84], [0.7, 0.55], [0.98, 0.55],
  ];
  const w = Math.max(3, s / 34);
  return (
    <Corner size={s} side={side} opacity={opacity}>
      <View style={{ position: "absolute", left: s * 0.12, top: s * 0.12, width: s * 0.76, height: s * 0.76, borderRadius: s, backgroundColor: soft }} />
      {pts.slice(1).map(([x, y], i) => (
        <Stroke key={i} x1={pts[i]![0] * s} y1={pts[i]![1] * s} x2={x * s} y2={y * s} w={w} color={color} />
      ))}
      <View style={{ position: "absolute", left: s * 0.98 - w * 1.4, top: s * 0.55 - w * 1.4, width: w * 2.8, height: w * 2.8, borderRadius: w * 2, backgroundColor: color }} />
    </Corner>
  );
}

/** One two-tone capsule, `len` long, turned by `deg`. */
function Capsule({ x, y, len, deg, a, b }: { x: number; y: number; len: number; deg: number; a: string; b: string }) {
  const h = len * 0.4;
  return (
    <View style={{ position: "absolute", left: x - len / 2, top: y - h / 2, width: len, height: h, borderRadius: h / 2, overflow: "hidden", flexDirection: "row", transform: [{ rotate: `${deg}deg` }] }}>
      <View style={{ flex: 1, backgroundColor: a }} />
      <View style={{ flex: 1, backgroundColor: b }} />
    </View>
  );
}

/** Treatment (zone B): a few two-tone capsules and a scored round tablet. Decoration only. */
export function CapsulesArt({ color, soft, size = 160, side = "right", opacity = 0.55 }: { color: string; soft: string; size?: number; side?: Side; opacity?: number }) {
  const s = size;
  const tab = s * 0.26;
  return (
    <Corner size={s} side={side} opacity={opacity}>
      <Capsule x={s * 0.5} y={s * 0.3} len={s * 0.5} deg={-35} a={color} b={soft} />
      <Capsule x={s * 0.62} y={s * 0.7} len={s * 0.44} deg={20} a={soft} b={color} />
      <View style={{ position: "absolute", left: s * 0.12, top: s * 0.52, width: tab, height: tab, borderRadius: tab, backgroundColor: soft, alignItems: "center", justifyContent: "center", transform: [{ rotate: "-30deg" }] }}>
        <View style={{ width: tab * 0.7, height: Math.max(2, tab / 12), borderRadius: 2, backgroundColor: color }} />
      </View>
      <View style={{ position: "absolute", left: s * 0.8, top: s * 0.38, width: tab * 0.5, height: tab * 0.5, borderRadius: tab, backgroundColor: color }} />
    </Corner>
  );
}

/** Lifestyle and nutrition (zone C): a plate between a fork and a knife, with a leaf on it. Decoration only. */
export function PlateArt({ color, soft, size = 160, side = "right", opacity = 0.55 }: { color: string; soft: string; size?: number; side?: Side; opacity?: number }) {
  const s = size;
  const plate = s * 0.6;
  const inner = plate * 0.68;
  const leaf = inner * 0.62;
  const bar = Math.max(4, s / 26);
  const tine = Math.max(2, bar * 0.5);
  return (
    <Corner size={s} side={side} opacity={opacity}>
      {/* fork */}
      <View style={{ position: "absolute", left: s * 0.06, top: s * 0.4, width: bar, height: s * 0.42, borderRadius: bar, backgroundColor: color }} />
      {[-1, 0, 1].map((k) => (
        <View key={k} style={{ position: "absolute", left: s * 0.06 + bar / 2 - tine / 2 + k * bar * 0.9, top: s * 0.2, width: tine, height: s * 0.18, borderRadius: tine, backgroundColor: color }} />
      ))}
      <View style={{ position: "absolute", left: s * 0.06 - bar * 0.9, top: s * 0.36, width: bar * 2.8, height: bar * 1.2, borderRadius: bar, backgroundColor: color }} />
      {/* plate */}
      <View style={{ position: "absolute", left: s * 0.5 - plate / 2, top: s * 0.5 - plate / 2, width: plate, height: plate, borderRadius: plate, backgroundColor: soft, alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: inner, height: inner, borderRadius: inner, borderWidth: Math.max(2, s / 60), borderColor: color, alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: leaf, height: leaf * 0.5, backgroundColor: color, borderTopLeftRadius: leaf, borderBottomRightRadius: leaf, transform: [{ rotate: "-35deg" }] }} />
        </View>
      </View>
      {/* knife */}
      <View style={{ position: "absolute", left: s * 0.88, top: s * 0.2, width: bar * 1.6, height: s * 0.3, borderTopLeftRadius: bar * 1.6, borderTopRightRadius: bar * 0.3, borderBottomLeftRadius: bar * 0.3, backgroundColor: color }} />
      <View style={{ position: "absolute", left: s * 0.88, top: s * 0.48, width: bar, height: s * 0.34, borderRadius: bar, backgroundColor: color }} />
    </Corner>
  );
}
