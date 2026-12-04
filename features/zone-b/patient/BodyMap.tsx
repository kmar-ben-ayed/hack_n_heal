import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";
import { color, space } from "@hk/ui";
import { Button, Txt, type PatientUi } from "@hk/ui/native";
import type { AvatarSkin, InjectionArea } from "../contracts.js";
import { avatarFace, avatarHair, avatarShape, VIEWBOX, type AvatarParams, type BodyView } from "../domain/avatar.js";

export { viewOf, type BodyView } from "../domain/avatar.js";

/**
 * Task B9: the patient's own avatar, drawn from their height, weight, sex and skin tone (domain/avatar.ts), that
 * they turn (front, back) and tap where they injected. Soft shading and a 3D turn give it volume; it is not a
 * full 3D model. The areas stay in the patient's own left and right. The list of buttons under it does the same
 * thing for anyone who cannot use the drawing.
 */
export const SKIN_TONES: Record<AvatarSkin, { edge: string; mid: string; hair: string }> = {
  light: { edge: "#c9a58a", mid: "#f6e3d3", hair: "#4a3426" },
  medium: { edge: "#b0805e", mid: "#e8c4a4", hair: "#3a2a20" },
  tan: { edge: "#8d5a3b", mid: "#c98f68", hair: "#2c1f18" },
  dark: { edge: "#4f3123", mid: "#8a5a40", hair: "#1b1310" },
};
const CLOTH = { shortsEdge: "#3d4e62", shortsMid: "#62788f", topEdge: "#2b6a64", topMid: "#4f9a90", lip: "#8a3b34", cheek: "#e88a7a", eye: "#2a1d17" };

function Avatar({ avatar, view }: { avatar: AvatarParams; view: BodyView }) {
  const s = useMemo(() => avatarShape(avatar), [avatar]);
  const face = useMemo(() => avatarFace(s.head), [s]);
  const hair = useMemo(() => avatarHair(s.head, avatar.sex, view), [s, avatar.sex, view]);
  const tone = SKIN_TONES[avatar.skin];
  return (
    <>
      <Defs>
        <LinearGradient id="av-skin" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={tone.edge} />
          <Stop offset="0.42" stopColor={tone.mid} />
          <Stop offset="1" stopColor={tone.edge} />
        </LinearGradient>
        <RadialGradient id="av-round" cx="0.42" cy="0.38" r="0.7">
          <Stop offset="0" stopColor={tone.mid} />
          <Stop offset="1" stopColor={tone.edge} />
        </RadialGradient>
        <LinearGradient id="av-shorts" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={CLOTH.shortsEdge} />
          <Stop offset="0.42" stopColor={CLOTH.shortsMid} />
          <Stop offset="1" stopColor={CLOTH.shortsEdge} />
        </LinearGradient>
        <LinearGradient id="av-top" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={CLOTH.topEdge} />
          <Stop offset="0.42" stopColor={CLOTH.topMid} />
          <Stop offset="1" stopColor={CLOTH.topEdge} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={s.floor.cx} cy={s.floor.cy} rx={s.floor.rx} ry={7} fill="#000" opacity={0.12} />
      {s.arms.map((d, i) => <Path key={`a${i}`} d={d} fill="url(#av-skin)" />)}
      {s.hands.map((h, i) => <Ellipse key={`h${i}`} {...h} fill="url(#av-round)" />)}
      {s.legs.map((d, i) => <Path key={`l${i}`} d={d} fill="url(#av-skin)" />)}
      {s.feet.map((f, i) => <Ellipse key={`f${i}`} {...f} fill="url(#av-round)" />)}
      <Path d={s.neck} fill="url(#av-skin)" />
      <Path d={s.torso} fill="url(#av-skin)" />
      {view === "back" && <Path d={`M100 ${s.head.cy + s.head.ry + 20} L100 ${s.navel.cy - 4}`} stroke={tone.edge} strokeWidth={1.2} strokeOpacity={0.5} />}
      {s.top && <Path d={s.top[view]} fill="url(#av-top)" />}
      <Path d={s.shorts} fill="url(#av-shorts)" />
      {view === "front" && <Circle cx={s.navel.cx} cy={s.navel.cy} r={1.6} fill={tone.edge} />}
      {hair.behind && <Path d={hair.behind} fill={tone.hair} />}
      {view === "front" && face.ears.map((e, i) => <Ellipse key={`e${i}`} {...e} fill={tone.edge} />)}
      <Ellipse {...s.head} fill="url(#av-round)" />
      {view === "front" && (
        <>
          {face.eyes.map((e, i) => (
            <G key={`y${i}`}>
              <Ellipse {...e} fill={CLOTH.eye} />
              <Circle cx={e.cx + e.rx * 0.35} cy={e.cy - e.ry * 0.35} r={e.rx * 0.4} fill="#fff" />
            </G>
          ))}
          {face.brows.map((d, i) => <Path key={`b${i}`} d={d} stroke={tone.hair} strokeWidth={1.4} strokeLinecap="round" fill="none" />)}
          <Path d={face.nose} stroke={tone.edge} strokeWidth={1.2} strokeLinecap="round" fill="none" />
          <Path d={face.mouth} stroke={CLOTH.lip} strokeWidth={1.6} strokeLinecap="round" fill="none" />
          {face.cheeks.map((c, i) => <Circle key={`c${i}`} cx={c.cx} cy={c.cy} r={face.cheekR} fill={CLOTH.cheek} opacity={0.3} />)}
        </>
      )}
      <Path d={hair.over} fill={tone.hair} />
    </>
  );
}

export function BodyMap({
  ui,
  avatar,
  view,
  onTurn,
  recentAreas,
  streak,
  busy,
  onPick,
  labels,
}: {
  ui: PatientUi;
  avatar: AvatarParams;
  view: BodyView;
  onTurn: (v: BodyView) => void;
  /** The last 3 injections, newest first. */
  recentAreas: InjectionArea[];
  streak: InjectionArea | null;
  busy: InjectionArea | null;
  onPick: (a: InjectionArea) => void;
  labels: { area: (a: InjectionArea) => string; front: string; back: string; turn: string; theirRight: string; theirLeft: string; hint: string };
}) {
  const turn = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState<BodyView>(view);
  const reduce = useRef(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((r) => (reduce.current = r), () => {});
  }, []);

  // Turn: rotate to the side, swap the drawing, rotate back in from the other side.
  useEffect(() => {
    if (view === shown) return;
    if (reduce.current) {
      setShown(view);
      return;
    }
    Animated.timing(turn, { toValue: 1, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      setShown(view);
      turn.setValue(-1);
      Animated.timing(turn, { toValue: 0, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    });
  }, [view, shown, turn]);

  const spots = useMemo(() => avatarShape(avatar).spots, [avatar]);
  const rotateY = turn.interpolate({ inputRange: [-1, 0, 1], outputRange: ["-90deg", "0deg", "90deg"] });
  const uses = (a: InjectionArea) => recentAreas.filter((r) => r === a).length;
  // Seen from the front, the patient's right is on the left of the screen.
  const [leftSide, rightSide] = shown === "front" ? [labels.theirRight, labels.theirLeft] : [labels.theirLeft, labels.theirRight];

  return (
    <View style={{ gap: space.xs }}>
      <View style={styles.sides}>
        <Txt ui={ui} variant="small" tone="muted">{leftSide}</Txt>
        <Txt ui={ui} variant="label">{shown === "front" ? labels.front : labels.back}</Txt>
        <Txt ui={ui} variant="small" tone="muted">{rightSide}</Txt>
      </View>
      <Animated.View style={[styles.stage, { transform: [{ perspective: 900 }, { rotateY }] }]}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${VIEWBOX.width} ${VIEWBOX.height}`} accessibilityLabel={labels.hint}>
          <Avatar avatar={avatar} view={shown} />
          {spots[shown].map((s) => {
            const n = uses(s.area);
            const warn = streak === s.area;
            const tint = warn ? color.warning : color.primary;
            return (
              <G key={s.area} onPress={() => onPick(s.area)}>
                <Ellipse cx={s.cx} cy={s.cy} rx={s.rx + 6} ry={s.ry + 6} fill="transparent" />
                <Ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill="#fff" fillOpacity={0.4} />
                <Ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill={tint} fillOpacity={busy === s.area ? 0.55 : warn ? 0.35 : 0.18}
                  stroke={tint} strokeWidth={warn ? 2.5 : 1.6} strokeDasharray={warn ? "4 3" : undefined} />
                {/* One dot per use among the last 3 injections: the number is also in the list below. */}
                {Array.from({ length: n }, (_, i) => (
                  <Circle key={i} cx={s.cx - (n - 1) * 3.5 + i * 7} cy={s.cy} r={2.6} fill={tint} />
                ))}
              </G>
            );
          })}
        </Svg>
      </Animated.View>
      <Txt ui={ui} variant="small" tone="muted" center>{labels.hint}</Txt>
      <Button ui={ui} variant="secondary" label={labels.turn} onPress={() => onTurn(view === "front" ? "back" : "front")} />
    </View>
  );
}

const styles = StyleSheet.create({
  sides: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.md },
  stage: { width: "100%", maxWidth: 300, height: 430, alignSelf: "center", backfaceVisibility: "hidden" },
});
