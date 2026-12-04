import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, PanResponder, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import * as THREE from "three";
import { color, space } from "@hk/ui";
import { Button, Txt, type PatientUi } from "@hk/ui/native";
import type { InjectionArea } from "../../contracts.js";
import type { AvatarParams } from "../../domain/avatar.js";
import { decodeBase64, parseBody, type BodyData } from "../../domain/body3d.js";
import { SKIN_TONES } from "../BodyMap.js";
import { BODY_BIN_BASE64 } from "./bodyData.js";
import { BodyScene } from "./scene.js";

/**
 * Task B9: the patient's body in 3D, shaped from their height, weight and sex. They drag to turn it and tap
 * where they injected. If the phone cannot draw 3D, `onFail` lets the screen fall back to the 2D drawing.
 */
let bodyData: Promise<BodyData> | null = null;
/** The body data is decoded the first time the 3D body is shown, then kept. */
const loadBody = () => (bodyData ??= new Promise<BodyData>((resolve, reject) => {
  // Let the screen draw its loading state first: decoding takes a moment on older phones.
  setTimeout(() => {
    try {
      resolve(parseBody(decodeBase64(BODY_BIN_BASE64)));
    } catch (e) {
      reject(e);
    }
  }, 0);
}));

export function Body3D({
  ui,
  avatar,
  recentAreas,
  streak,
  busy,
  onPick,
  onFail,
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
  labels: { front: string; back: string; turn: string; theirRight: string; theirLeft: string; hint: string; loading: string };
}) {
  const [data, setData] = useState<BodyData | null>(null);
  const [front, setFront] = useState(true);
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

  const palette = useMemo(
    () => ({ skin: SKIN_TONES[avatar.skin], primary: color.primary, warning: color.warning, background: color.bg }),
    [avatar.skin],
  );
  const uses = useMemo(() => {
    const u: Partial<Record<InjectionArea, number>> = {};
    for (const a of recentAreas) u[a] = (u[a] ?? 0) + 1;
    return u;
  }, [recentAreas]);

  // Keep the drawing in step with the avatar and the highlights.
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.setPalette(palette);
    s.setAvatar(avatar);
    s.setHighlight({ uses, streak, busy });
    draw.current();
  }, [avatar, palette, uses, streak, busy]);

  function onContextCreate(gl: ExpoWebGLRenderingContext) {
    if (!data) return;
    try {
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const web = (gl as unknown as { canvas?: HTMLCanvasElement }).canvas;
      // On the phone there is no canvas: three only needs its size and a few no-op methods.
      const canvas = web && typeof web.addEventListener === "function"
        ? web
        : ({ width: w, height: h, style: {}, addEventListener: () => {}, removeEventListener: () => {}, clientHeight: h, getContext: () => gl } as unknown as HTMLCanvasElement);
      const renderer = new THREE.WebGLRenderer({ canvas, context: gl as unknown as WebGL2RenderingContext, antialias: true });
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const s = new BodyScene(data, palette);
      s.setSize(w, h);
      s.setAvatar(avatar);
      s.setHighlight({ uses, streak, busy });
      scene.current = s;
      draw.current = () => {
        s.render(renderer);
        gl.endFrameEXP?.();
        setFront(s.facingFront);
      };
      draw.current();
    } catch (e) {
      console.warn("3D body: drawing failed", e);
      onFail();
    }
  }

  // Turn to the front or the back, animated unless the phone asks for less motion.
  function turnTo(target: number) {
    const s = scene.current;
    if (!s) return;
    const from = s.yaw;
    if (reduce.current) {
      s.yaw = target;
      draw.current();
      return;
    }
    const start = Date.now();
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / 450);
      const e = 1 - (1 - t) ** 3;
      s.yaw = from + (target - from) * e;
      draw.current();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  const gesture = useMemo(() => {
    let yaw0 = 0, at = 0, x0 = 0, y0 = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => true,
      onPanResponderGrant: (e) => {
        yaw0 = scene.current?.yaw ?? 0;
        at = Date.now();
        x0 = e.nativeEvent.locationX;
        y0 = e.nativeEvent.locationY;
      },
      onPanResponderMove: (_, g) => {
        const s = scene.current;
        if (!s) return;
        s.yaw = yaw0 + g.dx * 0.012;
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

  const yaw = scene.current?.yaw ?? 0;
  const [leftSide, rightSide] = front ? [labels.theirRight, labels.theirLeft] : [labels.theirLeft, labels.theirRight];
  return (
    <View style={{ gap: space.xs }}>
      <View style={styles.sides}>
        <Txt ui={ui} variant="small" tone="muted">{leftSide}</Txt>
        <Txt ui={ui} variant="label">{front ? labels.front : labels.back}</Txt>
        <Txt ui={ui} variant="small" tone="muted">{rightSide}</Txt>
      </View>
      <View
        style={styles.stage}
        accessible
        accessibilityLabel={labels.hint}
        onLayout={(e: LayoutChangeEvent) => (size.current = { width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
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
      <Txt ui={ui} variant="small" tone="muted" center>{labels.hint}</Txt>
      <Button
        ui={ui}
        variant="secondary"
        label={labels.turn}
        onPress={() => turnTo(Math.cos(yaw) >= 0 ? Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI + Math.PI : Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sides: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.md },
  stage: { width: "100%", maxWidth: 320, height: 460, alignSelf: "center", borderRadius: 16, overflow: "hidden" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.xs },
});
