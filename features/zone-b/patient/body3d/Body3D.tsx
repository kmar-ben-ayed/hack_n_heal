import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, PanResponder, Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import * as THREE from "three";
import Svg, { Circle, Path } from "react-native-svg";
import { color, radius, space } from "@hk/ui";
import { Txt, type PatientUi } from "@hk/ui/native";
import type { InjectionArea } from "../../contracts.js";
import type { AvatarParams } from "../../domain/avatar.js";
import { decodeBase64, parseBody, type BodyData } from "../../domain/body3d.js";
import { BODY_BIN_BASE64 } from "./bodyData.js";
import { BodyScene } from "./scene.js";

/**
 * Task B9: the patient's body in 3D, shaped from their height, weight and sex (a woman's or a man's body),
 * drawn as a frosted-glass figure with its vessels showing through, whose injection areas glow. A summary card
 * comes out of the glowing area, joined to it by a line. The patient turns it (drag, or Face / Côté / Dos), zooms with the round
 * buttons and taps where they injected. If the phone cannot draw 3D, `onFail` lets the screen use the 2D drawing.
 */
let bodyData: Promise<BodyData> | null = null;
/** The body data is decoded the first time the 3D body is shown, then kept. */
const loadBody = () =>
  (bodyData ??= new Promise<BodyData>((resolve, reject) => {
    // Let the screen draw its loading state first: decoding takes a moment on older phones.
    setTimeout(() => {
      try {
        resolve(parseBody(decodeBase64(BODY_BIN_BASE64)));
      } catch (e) {
        reject(e);
      }
    }, 0);
  }));

const STAGE_BG = "#e4eaf1";
const VIEWS = [
  { key: "front", yaw: 0 },
  { key: "side", yaw: Math.PI / 2 },
  { key: "back", yaw: Math.PI },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={d} stroke={color.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
const ICON = { plus: "M12 5v14M5 12h14", minus: "M5 12h14", fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" };

export function Body3D({
  ui,
  avatar,
  recentAreas,
  streak,
  busy,
  onPick,
  onFail,
  card,
  labels,
}: {
  ui: PatientUi;
  avatar: AvatarParams;
  /** The last 3 injections, newest first. */
  recentAreas: InjectionArea[];
  streak: InjectionArea | null;
  busy: InjectionArea | null;
  onPick: (a: InjectionArea) => void;
  onFail: () => void;
  /** The card over the body: the last injection, or the "change area" warning. */
  card: { title: string; line: string; count: number | null; warning: boolean; details?: string[] } | null;
  labels: {
    front: string;
    side: string;
    back: string;
    theirRight: string;
    theirLeft: string;
    hint: string;
    loading: string;
    zoomIn: string;
    zoomOut: string;
    fit: string;
  };
}) {
  const [data, setData] = useState<BodyData | null>(null);
  const [facing, setFacing] = useState<ViewKey>("front");
  /** Where the glowing area is on the stage, in pixels, for the line to the card. */
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [cardBox, setCardBox] = useState<{ x: number; y: number; width: number } | null>(null);
  const scene = useRef<BodyScene | null>(null);
  const draw = useRef<() => void>(() => {});
  const size = useRef({ width: 1, height: 1 });
  const reduce = useRef(false);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    let live = true;
    loadBody().then(
      (d) => live && setData(d),
      (e: unknown) => {
        console.warn("3D body: data not loaded", e);
        if (live) onFail();
      },
    );
    AccessibilityInfo.isReduceMotionEnabled().then((r) => (reduce.current = r), () => {});
    return () => {
      live = false;
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  const palette = useMemo(() => ({ primary: color.primary, warning: color.warning, background: STAGE_BG }), []);
  const last = recentAreas[0] ?? null;
  const focus = streak ?? busy ?? last;
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const uses = useMemo(() => {
    const u: Partial<Record<InjectionArea, number>> = {};
    for (const a of recentAreas) u[a] = (u[a] ?? 0) + 1;
    return u;
  }, [recentAreas]);

  // Keep the drawing in step with the avatar and the highlights.
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.setAvatar(avatar);
    s.setHighlight({ uses, streak, busy, last });
    draw.current();
  }, [avatar, uses, streak, busy, last, focus]);

  function onContextCreate(gl: ExpoWebGLRenderingContext) {
    if (!data) return;
    try {
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const web = (gl as unknown as { canvas?: HTMLCanvasElement }).canvas;
      // On the phone there is no canvas: three only needs its size and a few no-op methods.
      const canvas =
        web && typeof web.addEventListener === "function"
          ? web
          : ({ width: w, height: h, style: {}, addEventListener: () => {}, removeEventListener: () => {}, clientHeight: h, getContext: () => gl } as unknown as HTMLCanvasElement);
      const renderer = new THREE.WebGLRenderer({ canvas, context: gl as unknown as WebGL2RenderingContext, antialias: true });
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const s = new BodyScene(data, palette);
      s.setSize(w, h);
      s.setAvatar(avatar);
      s.setHighlight({ uses, streak, busy, last });
      scene.current = s;
      draw.current = () => {
        s.render(renderer);
        gl.endFrameEXP?.();
        const c = Math.cos(s.yaw);
        setFacing(Math.abs(c) < 0.5 ? "side" : c > 0 ? "front" : "back");
        const f = focusRef.current;
        const pt = f ? s.project(f) : null;
        const { width, height } = size.current;
        const next = pt && pt.visible && pt.x > 0 && pt.x < 1 && pt.y > 0 && pt.y < 1 ? { x: Math.round(pt.x * width), y: Math.round(pt.y * height) } : null;
        setAnchor((old) => (old?.x === next?.x && old?.y === next?.y ? old : next));
      };
      draw.current();
    } catch (e) {
      console.warn("3D body: drawing failed", e);
      onFail();
    }
  }

  /** Animates a change of turn or zoom, at once if the phone asks for less motion. */
  function animate(to: { yaw?: number; zoom?: number; panY?: number }) {
    const s = scene.current;
    if (!s) return;
    const from = { yaw: s.yaw, zoom: s.zoom, panY: s.panY };
    const target = { yaw: to.yaw ?? from.yaw, zoom: to.zoom ?? from.zoom, panY: to.panY ?? from.panY };
    const apply = (e: number) => {
      s.yaw = from.yaw + (target.yaw - from.yaw) * e;
      s.zoom = from.zoom + (target.zoom - from.zoom) * e;
      s.panY = from.panY + (target.panY - from.panY) * e;
      draw.current();
    };
    if (reduce.current) return apply(1);
    const start = Date.now();
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / 420);
      apply(1 - (1 - t) ** 3);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  /** The nearest turn that shows the body from that side. */
  const turnTo = (yaw: number) => {
    const s = scene.current;
    if (!s) return;
    const k = Math.round((s.yaw - yaw) / (2 * Math.PI));
    animate({ yaw: yaw + k * 2 * Math.PI });
  };
  const zoomBy = (f: number) => {
    const s = scene.current;
    if (s) animate({ zoom: Math.min(3, Math.max(1, s.zoom * f)) });
  };

  const gesture = useMemo(() => {
    let yaw0 = 0, pan0 = 0, at = 0, x0 = 0, y0 = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy) || (scene.current?.zoom ?? 1) > 1,
      onPanResponderTerminationRequest: () => true,
      onPanResponderGrant: (e) => {
        yaw0 = scene.current?.yaw ?? 0;
        pan0 = scene.current?.panY ?? 0;
        at = Date.now();
        x0 = e.nativeEvent.locationX;
        y0 = e.nativeEvent.locationY;
      },
      onPanResponderMove: (_, g) => {
        const s = scene.current;
        if (!s) return;
        s.yaw = yaw0 + g.dx * 0.012;
        // Zoomed in, an up or down drag moves along the body.
        if (s.zoom > 1) s.panY = pan0 + (g.dy / size.current.height) * 1.6 / s.zoom;
        draw.current();
      },
      onPanResponderRelease: (_, g) => {
        const s = scene.current;
        if (!s) return;
        if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8 && Date.now() - at < 500) {
          const area = s.pick(x0 / size.current.width, y0 / size.current.height);
          if (area) onPickRef.current(area);
        }
      },
    });
  }, []);

  const [leftSide, rightSide] = facing === "back" ? [labels.theirLeft, labels.theirRight] : [labels.theirRight, labels.theirLeft];
  const row = ui.rtl ? "row-reverse" : "row";
  return (
    <View style={{ gap: space.xs }}>
      {/* Face / Côté / Dos, like the view switch of a 3D viewer. */}
      <View style={[styles.segment, { flexDirection: row }]} accessibilityRole="tablist">
        {VIEWS.map((v) => (
          <Pressable
            key={v.key}
            onPress={() => turnTo(v.yaw)}
            accessibilityRole="tab"
            accessibilityState={{ selected: facing === v.key }}
            style={[styles.segmentItem, facing === v.key && styles.segmentOn]}
          >
            <Txt ui={ui} variant="small" tone={facing === v.key ? "primary" : "inkSoft"}>{labels[v.key]}</Txt>
          </Pressable>
        ))}
      </View>
      <View style={[styles.stage, { backgroundColor: STAGE_BG }]}>
        <View
          style={StyleSheet.absoluteFill}
          accessible
          accessibilityLabel={labels.hint}
          onLayout={(e: LayoutChangeEvent) => {
            size.current = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height };
            draw.current();
          }}
          {...gesture.panHandlers}
        >
          {data ? (
            <GLView style={StyleSheet.absoluteFill} onContextCreate={onContextCreate} />
          ) : (
            <View style={styles.loading}>
              <ActivityIndicator color={color.primary} />
              <Txt ui={ui} variant="small" tone="muted">{labels.loading}</Txt>
            </View>
          )}
        </View>

        {facing !== "side" && (
          <View style={[styles.sides, { flexDirection: row }]} pointerEvents="none">
            <Txt ui={ui} variant="small" tone="muted">{leftSide}</Txt>
            <Txt ui={ui} variant="small" tone="muted">{rightSide}</Txt>
          </View>
        )}

        {/* Zoom, bottom right. */}
        <View style={[styles.zoom, ui.rtl ? { left: space.sm } : { right: space.sm }]}>
          {[
            { label: labels.zoomIn, d: ICON.plus, on: () => zoomBy(1.5) },
            { label: labels.zoomOut, d: ICON.minus, on: () => zoomBy(1 / 1.5) },
            { label: labels.fit, d: ICON.fit, on: () => animate({ zoom: 1, panY: 0 }) },
          ].map((b) => (
            <Pressable key={b.label} onPress={b.on} accessibilityRole="button" accessibilityLabel={b.label} style={styles.round}>
              <Icon d={b.d} />
            </Pressable>
          ))}
        </View>

        {/* The line from the glowing area to the summary card, with a marker on the body. */}
        {card && anchor && cardBox && (() => {
          const tx = cardBox.x + cardBox.width * (ui.rtl ? 0.25 : 0.75);
          const ty = cardBox.y;
          const knee = Math.min(ty - 14, Math.max(anchor.y + 24, ty - 70));
          const d = anchor.y < ty - 20 ? `M${anchor.x} ${anchor.y} L${tx} ${knee} L${tx} ${ty}` : null;
          const tint = card.warning ? "#ff6a1f" : "#ff7a2c";
          return (
            <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
              {d && <Path d={d} stroke="rgba(255,255,255,0.95)" strokeWidth={3.5} fill="none" strokeLinejoin="round" />}
              {d && <Path d={d} stroke="#4d6178" strokeWidth={1.3} fill="none" strokeLinejoin="round" />}
              {d && <Circle cx={tx} cy={ty} r={3} fill="#4d6178" />}
              <Circle cx={anchor.x} cy={anchor.y} r={11} fill="rgba(255,255,255,0.25)" stroke="rgba(255,255,255,0.9)" strokeWidth={1.5} />
              <Circle cx={anchor.x} cy={anchor.y} r={4.5} fill={tint} stroke="#ffffff" strokeWidth={1.5} />
            </Svg>
          );
        })()}

        {/* The summary card: the last injection, or the warning after 3 in a row on one area, bottom left. */}
        {card && (
          <View
            style={[styles.card, ui.rtl ? { right: space.sm } : { left: space.sm }, card.warning && { borderColor: "rgba(255,150,90,0.9)" }]}
            pointerEvents="none"
            onLayout={(e: LayoutChangeEvent) => {
              const l = e.nativeEvent.layout;
              setCardBox({ x: l.x, y: l.y, width: l.width });
            }}
          >
            <View style={[{ flexDirection: row, alignItems: "center", gap: space.xs }]}>
              {card.count !== null && (
                <Txt ui={ui} variant="h1" tone="onPrimary" style={card.warning ? { color: "#ffb48a" } : undefined}>{String(card.count)}</Txt>
              )}
              <Txt ui={ui} variant="label" tone="onPrimary" style={{ flexShrink: 1 }}>{card.title}</Txt>
            </View>
            <Txt ui={ui} variant="small" tone="onPrimary" style={{ opacity: 0.92 }}>{card.line}</Txt>
            {card.details && card.details.length > 0 && (
              <View style={styles.cardDetails}>
                {card.details.map((d) => (
                  <View key={d} style={[styles.cardRow, { flexDirection: row }]}>
                    <View style={styles.cardDot} />
                    <Txt ui={ui} variant="small" tone="onPrimary" style={{ flexShrink: 1, opacity: 0.85 }}>{d}</Txt>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </View>
      <Txt ui={ui} variant="small" tone="muted" center>{labels.hint}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { width: "100%", height: 560, alignSelf: "center", borderRadius: 24, overflow: "hidden", borderWidth: 1, borderColor: "#d6dfe9" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.xs },
  segment: {
    alignSelf: "center",
    backgroundColor: "#e6edf4",
    borderRadius: radius.pill,
    padding: 4,
    gap: 2,
    borderWidth: 1,
    borderColor: "#dde6ef",
  },
  segmentItem: { minHeight: 40, minWidth: 64, paddingHorizontal: space.sm, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  segmentOn: { backgroundColor: "#ffffff", shadowColor: "#2b4a6b", shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  sides: { position: "absolute", top: space.sm, left: space.md, right: space.md, justifyContent: "space-between" },
  zoom: { position: "absolute", bottom: space.sm, gap: space.xs },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.85)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.95)",
    shadowColor: "#2b4a6b",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  // Slate frosted glass, like a floating panel over the stage.
  card: {
    position: "absolute",
    bottom: space.sm,
    maxWidth: "66%",
    minWidth: 180,
    padding: space.sm,
    gap: 4,
    borderRadius: 18,
    backgroundColor: "rgba(72,90,114,0.78)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
    shadowColor: "#1d2f45",
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  cardDetails: { marginTop: 4, paddingTop: 6, gap: 2, borderTopWidth: 1, borderColor: "rgba(255,255,255,0.22)" },
  cardRow: { alignItems: "center", gap: 8 },
  cardDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.7)" },
});
