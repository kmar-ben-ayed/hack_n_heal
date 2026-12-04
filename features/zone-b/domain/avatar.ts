import type { AvatarSkin, InjectionArea } from "../contracts.js";

/**
 * Task B9: the patient's avatar on the injection map, as pure geometry (SVG paths in a 200 x 430 box) so it can
 * be tested without a phone. Height and weight only change the shape of the drawing: a broader or slimmer
 * build, and a larger head for a child's height. No figure, index or advice is derived from them for display.
 * The areas stay in the patient's own left and right: seen from the front, their right is on the left of the
 * screen; seen from the back, their left is on the left of the screen.
 */
export type BodyView = "front" | "back";
export type AvatarSex = "female" | "male";
export interface AvatarParams {
  heightCm: number;
  weightKg: number;
  sex: AvatarSex;
  skin: AvatarSkin;
}
export interface Spot {
  area: InjectionArea;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}
export interface AvatarShape {
  head: { cx: number; cy: number; rx: number; ry: number };
  neck: string;
  torso: string;
  arms: [string, string];
  hands: [{ cx: number; cy: number; rx: number; ry: number }, { cx: number; cy: number; rx: number; ry: number }];
  legs: [string, string];
  feet: [{ cx: number; cy: number; rx: number; ry: number }, { cx: number; cy: number; rx: number; ry: number }];
  /** Female: a sports top, seen from the front and from the back. Male: none. */
  top: Record<BodyView, string> | null;
  shorts: string;
  navel: { cx: number; cy: number };
  floor: { cx: number; cy: number; rx: number };
  spots: Record<BodyView, Spot[]>;
}

export const VIEWBOX = { width: 200, height: 430 } as const;
export const DEFAULT_AVATAR: AvatarParams = { heightCm: 165, weightKg: 65, sex: "female", skin: "medium" };

const CX = 100;
const TOP = 10;
const SOLE = 418;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * How broad the body is drawn, 0.85 (slim) to 1.42 (broad), from weight for height compared with a typical
 * value for that height (children are lighter for their height). Used for the drawing only.
 */
export function buildFactor(heightCm: number, weightKg: number): number {
  const h = clamp(heightCm, 90, 220);
  const w = clamp(weightKg, 15, 250);
  const typical = clamp(15.5 + (h - 100) * 0.11, 15.5, 22);
  const ratio = w / (h / 100) ** 2;
  return 1 + clamp((ratio - typical) / 10, -0.35, 1) * 0.42;
}

/** How many heads tall the drawing is: about 5.4 for a small child, 7.5 for an adult. */
export const headsTall = (heightCm: number) => clamp(5.4 + ((clamp(heightCm, 90, 220) - 100) / 70) * 2.1, 5.4, 7.5);

type P = { x: number; y: number };

/** A smooth curve through the points (Catmull-Rom), as SVG cubic segments after an initial point. */
function curve(pts: P[], closed = false): string {
  const n = pts.length;
  const at = (i: number) => (closed ? pts[(i + n) % n]! : pts[clamp(i, 0, n - 1)]!);
  let d = "";
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C${r1(c1.x)} ${r1(c1.y)} ${r1(c2.x)} ${r1(c2.y)} ${r1(p2.x)} ${r1(p2.y)}`;
  }
  return d;
}
const M = (p: P) => `M${r1(p.x)} ${r1(p.y)}`;

/** A limb along a line of joints, each with a half-thickness r: a smooth outline with rounded ends. */
function limb(joints: { x: number; y: number; r: number }[]): string {
  const side = (sign: 1 | -1) =>
    joints.map((j, i) => {
      const a = joints[Math.max(0, i - 1)]!, b = joints[Math.min(joints.length - 1, i + 1)]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      return { x: j.x + nx * j.r * sign, y: j.y + ny * j.r * sign };
    });
  const left = side(1), right = side(-1).reverse();
  const end = joints[joints.length - 1]!, prev = joints[joints.length - 2]!;
  const el = Math.hypot(end.x - prev.x, end.y - prev.y) || 1;
  const tip = { x: end.x + ((end.x - prev.x) / el) * end.r, y: end.y + ((end.y - prev.y) / el) * end.r };
  const start = joints[0]!, next = joints[1]!;
  const sl = Math.hypot(next.x - start.x, next.y - start.y) || 1;
  const back = { x: start.x - ((next.x - start.x) / sl) * start.r, y: start.y - ((next.y - start.y) / sl) * start.r };
  return `${M(left[0]!)}${curve(left)} Q${r1(tip.x)} ${r1(tip.y)} ${r1(right[0]!.x)} ${r1(right[0]!.y)}${curve(right)} Q${r1(back.x)} ${r1(back.y)} ${r1(left[0]!.x)} ${r1(left[0]!.y)} Z`;
}

/** Mirror a screen-left x to the screen-right side. */
const mx = (x: number) => 2 * CX - x;

export function avatarShape(params: AvatarParams): AvatarShape {
  const b = buildFactor(params.heightCm, params.weightKg);
  const h = clamp(params.heightCm, 90, 220);
  const female = params.sex === "female";
  // A slightly larger head than life keeps the avatar friendly and the face readable.
  const headH = ((SOLE - TOP) / headsTall(h)) * 1.15;
  const head = { cx: CX, cy: TOP + headH / 2, rx: (headH / 2) * 0.82, ry: headH / 2 };
  const chin = TOP + headH;
  const sy = chin + headH * 0.17; // top of the shoulders
  const L = SOLE - sy;
  const k = L / 334; // proportions are set for an adult body of 334 units below the shoulders
  const y = (f: number) => sy + L * f;

  // Half-widths. A child's body is drawn the same for both sexes.
  const child = clamp((150 - h) / 40, 0, 1);
  const base = female ? { sh: 31, ch: 28, wa: 21, hi: 33, cr: 27 } : { sh: 38, ch: 33, wa: 27, hi: 29, cr: 26 };
  const kid = { sh: 30, ch: 27, wa: 25, hi: 27, cr: 24 };
  const mix = (key: keyof typeof base) => lerp(base[key], kid[key], child) * k;
  const sh = mix("sh") * b ** 0.5;
  const ch = mix("ch") * b ** 1.0;
  const wa = mix("wa") * b ** 1.6;
  const hi = mix("hi") * b ** 1.2;
  const cr = mix("cr") * b ** 1.15;
  const nw = head.rx * 0.42;

  const Y = { arm: y(0.075), chest: y(0.12), waist: y(female ? 0.27 : 0.29), hip: y(0.37), crotch: y(0.43), knee: y(0.7), calf: y(0.78), ankle: y(0.955) };

  // Torso outline, screen-left side from the neck down, then the mirror back up.
  const leftSide: P[] = [
    { x: CX - nw, y: sy - 4 },
    { x: CX - sh, y: sy + 6 * k },
    { x: CX - ch, y: Y.arm + 4 * k },
    { x: CX - ch * 0.98, y: Y.chest },
    { x: CX - wa, y: Y.waist },
    { x: CX - hi, y: Y.hip },
    { x: CX - cr, y: Y.crotch },
  ];
  const outline = [...leftSide, ...leftSide.map((p) => ({ x: mx(p.x), y: p.y })).reverse()];
  const torso = `${M(outline[0]!)}${curve(outline, true)} Z`;
  /** Torso half-width at a height (straight lines between the outline points). */
  const torsoHalf = (yy: number) => {
    for (let i = 0; i < leftSide.length - 1; i++) {
      const a = leftSide[i]!, c = leftSide[i + 1]!;
      if (yy >= a.y && yy <= c.y) return CX - lerp(a.x, c.x, (yy - a.y) / (c.y - a.y || 1));
    }
    return yy < leftSide[0]!.y ? nw : cr;
  };

  const neck = `M${r1(CX - nw)} ${r1(chin - 10)} L${r1(CX + nw)} ${r1(chin - 10)} L${r1(CX + nw * 1.08)} ${r1(sy + 4)} L${r1(CX - nw * 1.08)} ${r1(sy + 4)} Z`;

  // Legs: thighs meet sooner in a broader build.
  const gap = Math.max(0.6, 3 - (b - 1) * 8) * k;
  const tw = (cr - gap) / 2 + 1.5 * k;
  const kw = (tw * 0.5 + 3.2 * k) * b ** 0.3;
  const cw = kw * 1.2;
  const aw = Math.max(3.8 * k, tw * 0.36);
  const legC = gap + tw;
  const kneeC = gap * 0.5 + tw * 0.82;
  const legJoints = [
    { x: CX - legC, y: Y.crotch - 14 * k, r: tw },
    { x: CX - legC * 0.99, y: lerp(Y.crotch, Y.knee, 0.45), r: tw * 0.86 },
    { x: CX - kneeC, y: Y.knee, r: kw },
    { x: CX - kneeC * 0.98, y: Y.calf, r: cw },
    { x: CX - kneeC * 0.94, y: Y.ankle, r: aw },
    { x: CX - kneeC * 0.93, y: y(0.978), r: aw * 0.95 },
  ];
  const legLeft = limb(legJoints);
  const legRight = limb(legJoints.map((j) => ({ ...j, x: mx(j.x) })));
  /** Leg centre and half-thickness at a height, screen-left leg. */
  const legAt = (yy: number) => {
    for (let i = 0; i < legJoints.length - 1; i++) {
      const a = legJoints[i]!, c = legJoints[i + 1]!;
      if (yy >= a.y && yy <= c.y) {
        const t = (yy - a.y) / (c.y - a.y);
        return { x: lerp(a.x, c.x, t), r: lerp(a.r, c.r, t) };
      }
    }
    const last = legJoints[legJoints.length - 1]!;
    return { x: last.x, r: last.r };
  };
  const footL = { cx: r1(CX - kneeC * 0.93 - aw * 0.45), cy: r1(SOLE - 4 * k), rx: r1(aw * 1.9), ry: r1(5.2 * k) };
  const feet: AvatarShape["feet"] = [footL, { ...footL, cx: r1(mx(footL.cx)) }];

  // Arms hang a little away from the body so the upper arm stays easy to tap.
  const ua = (female ? 7.4 : 8.6) * k * b ** 0.8;
  const fa = ua * 0.74;
  const wr = ua * 0.5;
  const Ya = { shoulder: sy + 13 * k, elbow: y(0.29), wrist: y(0.46) };
  const sx = sh - ua * 0.35;
  const ex = Math.max(sh + 3 * k, torsoHalf(Ya.elbow) + ua * 0.9 + 2 * k);
  const wx = Math.max(ex + 3 * k, torsoHalf(Math.min(Ya.wrist, Y.crotch)) + fa + 4 * k);
  const armJoints = [
    { x: CX - sx, y: Ya.shoulder, r: ua * 1.05 },
    { x: CX - lerp(sx, ex, 0.5), y: lerp(Ya.shoulder, Ya.elbow, 0.5), r: ua },
    { x: CX - ex, y: Ya.elbow, r: ua * 0.82 },
    { x: CX - lerp(ex, wx, 0.5), y: lerp(Ya.elbow, Ya.wrist, 0.5), r: fa },
    { x: CX - wx, y: Ya.wrist, r: wr },
  ];
  const armLeft = limb(armJoints);
  const armRight = limb(armJoints.map((j) => ({ ...j, x: mx(j.x) })));
  const handL = { cx: r1(CX - wx - 1), cy: r1(Ya.wrist + 9 * k), rx: r1(wr * 1.35), ry: r1(10 * k) };
  const hands: AvatarShape["hands"] = [handL, { ...handL, cx: r1(mx(handL.cx)) }];

  // Shorts: from just below the belly to the top of the thighs.
  const band = Y.hip - 6 * k;
  const hem = Y.crotch + 0.06 * L;
  const hemLeg = legAt(hem);
  const shortsLeft: P[] = [
    { x: CX - torsoHalf(band) - 0.8, y: band },
    { x: CX - hi - 1.2, y: Y.hip },
    { x: hemLeg.x - hemLeg.r - 1.4, y: hem },
  ];
  const shorts =
    `M${r1(CX)} ${r1(band)} L${r1(shortsLeft[0]!.x)} ${r1(band)}` +
    curve(shortsLeft) +
    ` L${r1(hemLeg.x + hemLeg.r + 0.6)} ${r1(hem + 1)} L${r1(CX)} ${r1(Y.crotch + 3 * k)}` +
    ` L${r1(mx(hemLeg.x + hemLeg.r + 0.6))} ${r1(hem + 1)} L${r1(mx(shortsLeft[2]!.x))} ${r1(hem)}` +
    curve(shortsLeft.map((p) => ({ x: mx(p.x), y: p.y })).reverse()) +
    ` L${r1(CX)} ${r1(band)} Z`;

  // Female: a sports top that leaves the belly free (a deep neckline in front, a shallow one at the back).
  const sportsTop = (dip: number) => {
    const bottom = y(0.17);
    const strap = sh * 0.6;
    const armY = Y.arm + 2 * k;
    return (
      `M${r1(CX - strap)} ${r1(sy + 1)} L${r1(CX - strap + 6 * k)} ${r1(sy + 1)}` +
      ` Q${r1(CX - strap + 6 * k)} ${r1(sy + dip * 0.8)} ${r1(CX)} ${r1(sy + dip)}` +
      ` Q${r1(CX + strap - 6 * k)} ${r1(sy + dip * 0.8)} ${r1(CX + strap - 6 * k)} ${r1(sy + 1)}` +
      ` L${r1(CX + strap)} ${r1(sy + 1)} L${r1(CX + ch + 0.6)} ${r1(armY)}` +
      ` L${r1(CX + torsoHalf(bottom) + 0.6)} ${r1(bottom)}` +
      ` Q${r1(CX)} ${r1(bottom + 4 * k)} ${r1(CX - torsoHalf(bottom) - 0.6)} ${r1(bottom)}` +
      ` L${r1(CX - ch - 0.6)} ${r1(armY)} Z`
    );
  };
  const top = female ? { front: sportsTop(Y.arm - sy + 12 * k), back: sportsTop(8 * k) } : null;

  // Injection areas, computed on the drawn body.
  const armSpot = { cx: r1(CX - lerp(sx, ex, 0.42)), cy: r1(lerp(Ya.shoulder, Ya.elbow, 0.42)), rx: r1(Math.max(7, ua * 0.85)), ry: r1(Math.max(11, (Ya.elbow - Ya.shoulder) * 0.24)) };
  const bellyY = Y.waist + 10 * k;
  const abSpot = { cx: r1(CX - Math.max(wa * 0.44, 11)), cy: r1(bellyY), rx: r1(Math.max(8, wa * 0.3)), ry: r1(Math.max(10, 14 * k)) };
  const thighY = lerp(Y.crotch, Y.knee, 0.5);
  const thigh = legAt(thighY);
  const thSpot = { cx: r1(thigh.x), cy: r1(thighY), rx: r1(Math.max(7, thigh.r * 0.62)), ry: r1(Math.max(12, (Y.knee - Y.crotch) * 0.22)) };
  const buSpot = { cx: r1(CX - Math.max(hi * 0.46, 11)), cy: r1(Y.hip + 8 * k), rx: r1(Math.max(9, hi * 0.34)), ry: r1(Math.max(10, 15 * k)) };
  const right = <T extends { cx: number }>(s: T): T => ({ ...s, cx: r1(mx(s.cx)) });
  const spots: Record<BodyView, Spot[]> = {
    // Front: the patient's right is on the screen's left.
    front: [
      { area: "arm-right", ...armSpot },
      { area: "arm-left", ...right(armSpot) },
      { area: "abdomen-right", ...abSpot },
      { area: "abdomen-left", ...right(abSpot) },
      { area: "thigh-right", ...thSpot },
      { area: "thigh-left", ...right(thSpot) },
    ],
    // Back: the patient's left is on the screen's left.
    back: [
      { area: "arm-left", ...armSpot },
      { area: "arm-right", ...right(armSpot) },
      { area: "buttock-left", ...buSpot },
      { area: "buttock-right", ...right(buSpot) },
    ],
  };

  return {
    head: { cx: r1(head.cx), cy: r1(head.cy), rx: r1(head.rx), ry: r1(head.ry) },
    neck,
    torso,
    arms: [armLeft, armRight],
    hands,
    legs: [legLeft, legRight],
    feet,
    top,
    shorts,
    navel: { cx: CX, cy: r1(bellyY + 2 * k) },
    floor: { cx: CX, cy: SOLE + 2, rx: r1(Math.max(hi, wx) + 14) },
    spots,
  };
}

type Oval = { cx: number; cy: number; rx: number; ry: number };

/** The face, seen from the front: eyes, brows, nose, smile, cheeks and ears, placed on the head. */
export function avatarFace(head: Oval) {
  const { cx, cy, rx, ry } = head;
  const eye = (side: 1 | -1) => ({ cx: r1(cx + side * rx * 0.36), cy: r1(cy + ry * 0.1), rx: r1(rx * 0.1), ry: r1(rx * 0.13) });
  const brow = (side: 1 | -1) =>
    `M${r1(cx + side * rx * 0.22)} ${r1(cy - ry * 0.1)} Q${r1(cx + side * rx * 0.36)} ${r1(cy - ry * 0.18)} ${r1(cx + side * rx * 0.5)} ${r1(cy - ry * 0.1)}`;
  return {
    eyes: [eye(-1), eye(1)] as const,
    brows: [brow(-1), brow(1)] as const,
    nose: `M${r1(cx - rx * 0.06)} ${r1(cy + ry * 0.34)} Q${r1(cx)} ${r1(cy + ry * 0.4)} ${r1(cx + rx * 0.06)} ${r1(cy + ry * 0.34)}`,
    mouth: `M${r1(cx - rx * 0.22)} ${r1(cy + ry * 0.52)} Q${r1(cx)} ${r1(cy + ry * 0.68)} ${r1(cx + rx * 0.22)} ${r1(cy + ry * 0.52)}`,
    cheeks: [{ cx: r1(cx - rx * 0.56), cy: r1(cy + ry * 0.4) }, { cx: r1(cx + rx * 0.56), cy: r1(cy + ry * 0.4) }] as const,
    cheekR: r1(rx * 0.16),
    ears: [{ cx: r1(cx - rx * 0.97), cy: r1(cy + ry * 0.1), rx: r1(rx * 0.17), ry: r1(ry * 0.2) }, { cx: r1(cx + rx * 0.97), cy: r1(cy + ry * 0.1), rx: r1(rx * 0.17), ry: r1(ry * 0.2) }] as const,
  };
}

/**
 * Hair: `behind` is drawn before the head, `over` after it. Female: a shoulder-length bob. Male: short hair.
 * From the back, the hair covers the head.
 */
export function avatarHair(head: Oval, sex: AvatarSex, view: BodyView): { behind: string | null; over: string } {
  const { cx, cy, rx, ry } = head;
  const X = (f: number) => r1(cx + rx * f);
  const Yh = (f: number) => r1(cy + ry * f);
  const crown = `M${X(-1.03)} ${Yh(0.08)} C${X(-1.12)} ${Yh(-1.4)} ${X(1.12)} ${Yh(-1.4)} ${X(1.03)} ${Yh(0.08)}`;
  if (sex === "female") {
    const bob =
      `M${X(-1.1)} ${Yh(-0.1)} C${X(-1.25)} ${Yh(-1.42)} ${X(1.25)} ${Yh(-1.42)} ${X(1.1)} ${Yh(-0.1)}` +
      ` L${X(1.22)} ${Yh(0.98)} Q${X(1.0)} ${Yh(1.16)} ${X(0.72)} ${Yh(0.98)} L${X(-0.72)} ${Yh(0.98)} Q${X(-1.0)} ${Yh(1.16)} ${X(-1.22)} ${Yh(0.98)} Z`;
    if (view === "back") return { behind: null, over: bob };
    const fringe = `${crown} Q${X(0.8)} ${Yh(-0.62)} ${X(0.1)} ${Yh(-0.52)} Q${X(-0.55)} ${Yh(-0.42)} ${X(-0.88)} ${Yh(0.1)} Z`;
    return { behind: bob, over: fringe };
  }
  if (view === "back") {
    return { behind: null, over: `${crown} L${X(0.98)} ${Yh(0.42)} Q${X(0)} ${Yh(0.62)} ${X(-0.98)} ${Yh(0.42)} Z` };
  }
  const cap = `M${X(-1.0)} ${Yh(-0.02)} C${X(-1.1)} ${Yh(-1.4)} ${X(1.1)} ${Yh(-1.4)} ${X(1.0)} ${Yh(-0.02)} Q${X(0.86)} ${Yh(-0.55)} ${X(0.35)} ${Yh(-0.6)} Q${X(-0.3)} ${Yh(-0.72)} ${X(-0.86)} ${Yh(-0.5)} Z`;
  return { behind: null, over: cap };
}

export const viewOf = (a: InjectionArea): BodyView => (a.startsWith("buttock") ? "back" : "front");
