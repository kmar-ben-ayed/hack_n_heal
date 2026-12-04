import type { InjectionArea } from "../contracts.js";
import type { AvatarParams, AvatarSex } from "./avatar.js";

/**
 * Task B9: the 3D body on the injection map, as pure data and maths (no drawing here, so it is tested without
 * a phone). The body comes from the Anny model (NAVER Corp., Apache-2.0 code; its MakeHuman body data is CC0),
 * baked by tooling/bake-anny-body.py into one binary: a woman's and a man's average adult body plus shape
 * targets (taller, shorter, heavier, slimmer, softer, child). The app blends them from the patient's height,
 * weight and sex. Height and weight only shape the drawing: no figure, index or advice is shown from them.
 * Coordinates are in metres, z up, the body facing -y; the patient's left is +x.
 */
export const BODY_TARGETS = ["tall", "short", "heavy", "slim", "soft", "child", "childHeavy", "childSlim"] as const;
export type BodyTarget = (typeof BODY_TARGETS)[number];
export const BODY_SEGMENTS = ["torso", "arm-left", "arm-right", "leg-left", "leg-right", "head"] as const;

export interface AreaSphere {
  area: InjectionArea;
  /** A vertex at the middle of the area, to place markers on the blended body. */
  anchor: number;
  /** Centre and radius on the average body (metres): the area is drawn and tapped there, whatever the blend. */
  center: [number, number, number];
  radius: number;
  /**
   * The body part the area stays on (index in BODY_SEGMENTS), so it never spills onto an arm or the other leg.
   * -2: the torso or a leg (the belly and buttock areas reach the top of the legs).
   */
  seg: number;
}
export interface Bands {
  shortsTop: number;
  shortsHem: number;
  hairTop: number;
  hairBack: number;
  hairBackY: number;
  topLow?: number;
  topHigh?: number;
}
export interface SexBody {
  base: Float32Array;
  targets: Record<BodyTarget, Float32Array>;
  areas: AreaSphere[];
  bands: Bands;
}
export interface BodyData {
  vertexCount: number;
  index: Uint16Array;
  /** Body part of each vertex (index in BODY_SEGMENTS). */
  segment: Uint8Array;
  sexes: Record<AvatarSex, SexBody>;
}

type Ref = { offset: number; kind: string; scale?: number };
interface Header {
  vertices: number;
  faces: number;
  targets: string[];
  index: Ref;
  segment: Ref;
  sexes: Record<AvatarSex, { base: Ref; targets: Record<string, Ref>; areas: AreaSphere[]; bands: Bands }>;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Base64 to bytes, without relying on atob (not on every phone engine). */
export function decodeBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  const map = new Int8Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) map[B64.charCodeAt(i)] = i;
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = map[clean.charCodeAt(i)]!, b = map[clean.charCodeAt(i + 1)]!;
    const c = i + 2 < clean.length ? map[clean.charCodeAt(i + 2)]! : -1;
    const d = i + 3 < clean.length ? map[clean.charCodeAt(i + 3)]! : -1;
    out[o++] = (a << 2) | (b >> 4);
    if (c >= 0 && o < out.length) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (d >= 0 && o < out.length) out[o++] = ((c & 3) << 6) | d;
  }
  return out.subarray(0, o);
}

/** Reads the baked binary: a 4-byte header length, a JSON header, then the arrays. */
export function parseBody(bytes: Uint8Array): BodyData {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const headLen = new DataView(buf).getUint32(0, true);
  let json = "";
  const head = new Uint8Array(buf, 4, headLen);
  for (let i = 0; i < head.length; i++) json += String.fromCharCode(head[i]!);
  const h = JSON.parse(json) as Header;
  const start = 4 + headLen;
  const n = h.vertices * 3;
  const positions = (r: Ref) => {
    const raw = new Int16Array(buf, start + r.offset, n);
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = raw[i]! / 10000;
    return f;
  };
  const deltas = (r: Ref) => {
    const raw = new Int8Array(buf, start + r.offset, n);
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = raw[i]! * r.scale!;
    return f;
  };
  const sex = (s: Header["sexes"][AvatarSex]): SexBody => ({
    base: positions(s.base),
    targets: Object.fromEntries(BODY_TARGETS.map((t) => [t, deltas(s.targets[t]!)])) as Record<BodyTarget, Float32Array>,
    areas: s.areas,
    bands: s.bands,
  });
  return {
    vertexCount: h.vertices,
    index: new Uint16Array(buf.slice(start + h.index.offset, start + h.index.offset + h.faces * 6)),
    segment: new Uint8Array(buf.slice(start + h.segment.offset, start + h.segment.offset + h.vertices)),
    sexes: { female: sex(h.sexes.female), male: sex(h.sexes.male) },
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Straight lines between (x, y) points, flat beyond the ends. */
const ramp = (x: number, pts: [number, number][]) => {
  if (x <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!, [x1, y1] = pts[i]!;
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return pts[pts.length - 1]![1];
};

/** Height of the model's adult body for its height setting 0..1 (measured on the baked model). */
const ADULT_HEIGHT = { female: { at0: 1.224, span: 1.089 }, male: { at0: 1.364, span: 1.089 } } as const;
const BASE_HEIGHT_SETTING = 0.4;

/**
 * How much of each shape target to blend in. Children (under 150 cm, fully from 115 cm) get the child body.
 * The build follows weight for height compared with a typical value for that height. Nothing here is shown.
 */
export function morphWeights(p: AvatarParams): Record<BodyTarget, number> {
  const h = clamp(p.heightCm, 90, 220);
  const w = clamp(p.weightKg, 15, 250);
  const child = clamp((150 - h) / 35, 0, 1);
  const typical = clamp(15.5 + (h - 100) * 0.11, 15.5, 22);
  const build = w / (h / 100) ** 2 - typical + 22; // compared with an adult of typical build (22)
  const fat = ramp(build, [[17, 0], [22, 0.5], [30, 1]]);
  const soft = ramp(build, [[30, 0], [40, 1]]);
  const adult = ADULT_HEIGHT[p.sex];
  const setting = clamp((h / 100 - adult.at0) / adult.span, 0, 1);
  const a = 1 - child;
  return {
    tall: a * clamp((setting - BASE_HEIGHT_SETTING) / (1 - BASE_HEIGHT_SETTING), 0, 1),
    short: a * clamp((BASE_HEIGHT_SETTING - setting) / BASE_HEIGHT_SETTING, 0, 1),
    heavy: a * clamp((fat - 0.5) * 2, 0, 1),
    slim: a * clamp((0.5 - fat) * 2, 0, 1),
    soft: a * soft,
    child,
    childHeavy: child * clamp((fat - 0.5) * 2, 0, 1),
    childSlim: child * clamp((0.5 - fat) * 2, 0, 1),
  };
}

/** The blended body's vertex positions. */
export function bodyPositions(data: BodyData, p: AvatarParams, out?: Float32Array): Float32Array {
  const s = data.sexes[p.sex];
  const w = morphWeights(p);
  const pos = out ?? new Float32Array(s.base.length);
  pos.set(s.base);
  for (const t of BODY_TARGETS) {
    const k = w[t];
    if (k === 0) continue;
    const d = s.targets[t];
    for (let i = 0; i < pos.length; i++) pos[i]! += k * d[i]!;
  }
  return pos;
}

/** The injection area at a point of the average body on a body part, if any. */
export function areaAt(data: BodyData, sex: AvatarSex, point: [number, number, number], seg: number): InjectionArea | null {
  let best: InjectionArea | null = null;
  let bestD = Infinity;
  for (const a of data.sexes[sex].areas) {
    if (a.seg === -2 ? !(seg === 0 || seg === 3 || seg === 4) : a.seg !== seg) continue;
    const d = Math.hypot(point[0] - a.center[0], point[1] - a.center[1], point[2] - a.center[2]);
    // A little tolerance around the drawn circle so a finger slightly off still counts.
    if (d < a.radius * 1.25 && d < bestD) {
      best = a.area;
      bestD = d;
    }
  }
  return best;
}

/** Width of the body (metres) across a horizontal slice of the torso, for tests and framing. */
export function sliceWidth(data: BodyData, positions: Float32Array, zFrom: number, zTo: number): number {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < data.vertexCount; i++) {
    if (data.segment[i] !== 0) continue;
    const z = data.sexes.female.base[i * 3 + 2]!;
    if (z < zFrom || z > zTo) continue;
    lo = Math.min(lo, positions[i * 3]!);
    hi = Math.max(hi, positions[i * 3]!);
  }
  return hi - lo;
}
