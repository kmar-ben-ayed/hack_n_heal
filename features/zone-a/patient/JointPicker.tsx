import { useState } from "react";
import { Pressable, View, type DimensionValue, type ViewStyle } from "react-native";
import { Text } from "./Text.js";
import type { Locale } from "@hk/contracts";
import { color, type AgeTheme } from "@hk/ui";
import { JOINT_POSITIONS, JOINTS_28, type JointPanel } from "../ra.js";
import { ta } from "../i18n/index.js";
import { styles } from "./AnswerInput.js";

const NONE = "aucune";
const pct = (n: number): DimensionValue => `${n}%`;
const LABEL = new Map(JOINTS_28.map((j) => [j.id, j.label]));
const SKIN = color.surfaceSunken;

/** Rounded shape of the figure, in % of its panel. */
const shape = (x: number, y: number, w: number, h: number, round = 999): ViewStyle => ({
  position: "absolute",
  left: pct(x),
  top: pct(y),
  width: pct(w),
  height: pct(h),
  borderRadius: round,
  backgroundColor: SKIN,
});

/** Body seen from behind: head, arms, trunk, legs. */
const BODY: ViewStyle[] = [
  shape(42, 1, 16, 12),
  shape(33, 15, 34, 42, 18),
  shape(14, 18, 15, 44),
  shape(71, 18, 15, 44),
  shape(36, 55, 12, 42),
  shape(52, 55, 12, 42),
];
/** Back of a hand; the left hand has its thumb on the right. */
const hand = (side: "g" | "d"): ViewStyle[] => {
  const m = (x: number, w: number) => (side === "g" ? x : 100 - x - w);
  return [shape(m(14, 64), 50, 64, 46, 24), ...[66, 50, 35, 20].map((fx) => shape(m(fx - 6, 12), 18, 12, 46)), shape(m(78, 14), 44, 14, 36)];
};

interface Props {
  locale: Locale;
  theme: AgeTheme;
  rtl: boolean;
  onAnswer: (value: string[]) => void;
}

/**
 * The 28-joint map of the DAS28 (guide sections 1B and 6, DAS28 module PDF): the patient touches each joint that
 * hurts (or is swollen). Each point is a button with the joint's name for screen readers; the chosen joints are
 * also listed in words under the map.
 */
export function JointPicker({ locale, theme, rtl, onAnswer }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [none, setNone] = useState(false);
  const font = { fontSize: 18 * theme.fontScale };
  const touch = { minHeight: theme.minTouch };
  const dir = rtl ? styles.rtl : undefined;
  const dot = Math.max(30, Math.round(theme.minTouch * 0.7));
  const toggle = (id: string) => {
    setNone(false);
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const panel = (id: JointPanel, figure: ViewStyle[], height: number, title: string) => (
    <View key={id} style={{ marginBottom: 12 }}>
      <Text style={[styles.muted, dir, { marginBottom: 4 }]}>{title}</Text>
      <View style={{ height, width: "100%", maxWidth: 420, alignSelf: "center" }}>
        {figure.map((st, i) => (
          <View key={i} pointerEvents="none" style={st} />
        ))}
        {Object.entries(JOINT_POSITIONS)
          .filter(([, p]) => p.panel === id)
          .map(([jid, p]) => {
            const on = selected.includes(jid);
            return (
              <Pressable
                key={jid}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={LABEL.get(jid)}
                hitSlop={8}
                onPress={() => toggle(jid)}
                style={{
                  position: "absolute",
                  left: pct(p.x),
                  top: pct(p.y),
                  width: dot,
                  height: dot,
                  marginLeft: -dot / 2,
                  marginTop: -dot / 2,
                  borderRadius: dot / 2,
                  borderWidth: 2,
                  borderColor: on ? color.danger : color.muted,
                  backgroundColor: on ? color.danger : color.surface,
                }}
              />
            );
          })}
      </View>
    </View>
  );

  return (
    <View>
      <Text style={[styles.muted, dir, { marginBottom: 8 }]}>{ta(locale, "a.joints.hint")}</Text>
      {panel("body", BODY, 300, ta(locale, "a.joints.body"))}
      {panel("main-g", hand("g"), 190, ta(locale, "a.joints.hand-g"))}
      {panel("main-d", hand("d"), 190, ta(locale, "a.joints.hand-d"))}
      <Text style={[font, dir]}>
        {none ? ta(locale, "a.joints.none") : selected.length ? `${ta(locale, "a.joints.count").replace("{n}", String(selected.length))} : ${selected.map((j) => LABEL.get(j)).join(", ")}` : ""}
      </Text>
      <View style={[styles.wrap, rtl && styles.rowReverse, { marginTop: 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: none }}
          onPress={() => {
            setSelected([]);
            setNone((v) => !v);
          }}
          style={[styles.chip, touch, none && styles.chipOn]}
        >
          <Text style={[font, none && styles.chipOnText]}>{ta(locale, "a.joints.none")}</Text>
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={!none && selected.length === 0}
        onPress={() => onAnswer(none ? [NONE] : selected)}
        style={[styles.primary, touch, !none && selected.length === 0 && styles.disabled]}
      >
        <Text style={[font, styles.primaryText]}>{ta(locale, "a.next")}</Text>
      </Pressable>
    </View>
  );
}
