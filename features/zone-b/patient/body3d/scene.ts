import * as THREE from "three";
import type { InjectionArea } from "../../contracts.js";
import type { AvatarParams, AvatarSex } from "../../domain/avatar.js";
import { areaAt, bodyPositions, type BodyData } from "../../domain/body3d.js";

/**
 * The 3D injection body drawn with three.js, as a frosted-glass figure with its arteries (red) and veins (blue)
 * seen through the skin, a heart, and injection areas that glow. It works on any WebGL context (expo-gl on the
 * phone, a canvas on the web). The areas are drawn in the shader from the average body's coordinates, so they
 * keep clean edges and stay in place whatever the blend. The vessels follow the blended body (woman or man,
 * adult or child), so they always sit inside it.
 */
export interface Highlight {
  /** Uses among the last 3 injections. */
  uses: Partial<Record<InjectionArea, number>>;
  streak: InjectionArea | null;
  busy: InjectionArea | null;
  /** The area of the last injection: it gets a soft halo. */
  last: InjectionArea | null;
}
export interface Palette {
  primary: string;
  warning: string;
  background: string;
}
const GLASS = { body: "#bfcddc", glow: "#5a9ad6", rim: "#ffffff", floor: "#9fb3c8", artery: "#d8313b", vein: "#3d6fd6", heart: "#e2403a", focus: "#ff7a2c" };

/** The stage behind the body: light in the middle, a little darker at the edges, like a studio backdrop. */
function backdropTexture() {
  const w = 64, h = 64;
  const px = new Uint8Array(w * h * 4);
  const inner = [246, 248, 251], outer = [214, 223, 233];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.min(1, Math.hypot((x - w * 0.5) / (w * 0.62), (y - h * 0.55) / (h * 0.7)));
      const t = d * d;
      px.set([0, 1, 2].map((k) => Math.round(inner[k]! + (outer[k]! - inner[k]!) * t)).concat(255), (y * w + x) * 4);
    }
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Small deterministic noise, so the vessels branch the same way each time. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A tube along points that narrows from `r0` to `r1`. */
function vessel(points: THREE.Vector3[], r0: number, r1: number) {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
  const tubular = Math.max(8, Math.round(curve.getLength() / 0.012));
  const radial = 6;
  const g = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let j = 0; j <= tubular; j++) {
    curve.getPointAt(j / tubular, c);
    const r = r0 + (r1 - r0) * (j / tubular);
    for (let k = 0; k <= radial; k++) {
      const i = j * (radial + 1) + k;
      v.fromBufferAttribute(p, i).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(i, v.x, v.y, v.z);
    }
  }
  return g;
}
type Slice = { c: THREE.Vector3; r: number };
/** How strongly the body's relief is shaded, and how much it is smoothed. */
const RELIEF = { gain: 0.5, fine: 2, broad: 14 };

/** A soft round light, made in code so it also works where there is no canvas (the phone). */
function haloTexture() {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
      const a = Math.max(0, 1 - d) ** 2.2;
      px.set([255, 255, 255, Math.round(a * 255)], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export class BodyScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
  private readonly pivot = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly halos = new THREE.Group();
  private readonly vessels = new THREE.Group();
  private readonly halo = haloTexture();
  private readonly backdrop = backdropTexture();
  private readonly arteryMat = new THREE.MeshStandardMaterial({ color: GLASS.artery, emissive: GLASS.artery, emissiveIntensity: 0.45, roughness: 0.45 });
  private readonly veinMat = new THREE.MeshStandardMaterial({ color: GLASS.vein, emissive: GLASS.vein, emissiveIntensity: 0.4, roughness: 0.45 });
  private readonly heartMat = new THREE.MeshStandardMaterial({ color: GLASS.heart, emissive: "#ff5a3a", emissiveIntensity: 0.55, roughness: 0.35 });
  private readonly raycaster = new THREE.Raycaster();
  private sex: AvatarSex = "female";
  private avatar: AvatarParams | null = null;
  private highlight: Highlight = { uses: {}, streak: null, busy: null, last: null };
  private fit = { dist: 3, midY: 0.85, height: 1.7 };
  yaw = 0;
  /** 1 shows the whole body; up to 3 brings it closer. */
  zoom = 1;
  /** Vertical shift of the view when zoomed, in metres. */
  panY = 0;

  constructor(
    private readonly data: BodyData,
    private palette: Palette,
  ) {
    const n = data.vertexCount;
    this.geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
    this.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.geometry.setAttribute("aBase", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.geometry.setAttribute("aSeg", new THREE.BufferAttribute(Float32Array.from(data.segment), 1));
    // 1 on the torso and legs: the belly and buttock areas may reach the top of the legs, never an arm.
    // How hollow (+) or rounded (-) the skin is at each vertex: it shades the body's own relief.
    this.geometry.setAttribute("aCurv", new THREE.BufferAttribute(new Float32Array(n), 1));
    this.geometry.setAttribute("aTrunk", new THREE.BufferAttribute(Float32Array.from(data.segment, (sg) => (sg === 0 || sg === 3 || sg === 4 ? 1 : 0)), 1));
    this.uniforms = {
      uRim: { value: new THREE.Color(GLASS.rim) },
      uTop: { value: 1 },
      uArea: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uAreaSeg: { value: new Array(8).fill(-1) },
      uAreaColor: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    };
    // Frosted glass: only the nearest skin is drawn (a depth pass first), see-through in the middle and
    // milky at the edges, so the vessels drawn before it show through.
    this.material = new THREE.MeshStandardMaterial({
      color: GLASS.body,
      roughness: 0.22,
      metalness: 0.08,
      emissive: new THREE.Color("#4a6684"),
      emissiveIntensity: 0.1,
      transparent: true,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec3 aBase;\nattribute float aSeg;\nattribute float aTrunk;\nattribute float aCurv;\nvarying float vCurv;\nvarying vec3 vBase;\nvarying float vSeg;\nvarying float vTrunk;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBase = aBase;\nvSeg = aSeg;\nvTrunk = aTrunk;\nvCurv = aCurv;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vBase; varying float vSeg; varying float vTrunk; varying float vCurv;
uniform vec3 uRim; uniform float uTop;
uniform vec4 uArea[8]; uniform float uAreaSeg[8]; uniform vec4 uAreaColor[8];`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
// Lighter towards the head, like light falling from above.
diffuseColor.rgb *= mix(0.9, 1.06, clamp((vBase.z + 0.9) / max(uTop + 0.9, 0.1), 0.0, 1.0));
// The body's relief: hollows (around the kneecap, between muscles, under the collarbones) in slate grey,
// rounded parts (kneecaps, shoulders, calves) a little brighter, like sculpted glass.
float hollow = smoothstep(0.04, 0.65, vCurv);
float bump = smoothstep(0.04, 0.8, -vCurv);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.39, 0.5), hollow * 0.85);
diffuseColor.rgb += vec3(0.12, 0.13, 0.14) * bump;`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
// A bright rim where the surface turns away, which gives the glassy look.
float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
totalEmissiveRadiance += uRim * pow(1.0 - facing, 2.4) * 1.1;
float glassAlpha = mix(0.6, 0.97, pow(1.0 - facing, 1.4));
glassAlpha = min(1.0, glassAlpha + hollow * 0.4);
totalEmissiveRadiance *= 1.0 - hollow * 0.6;
for (int i = 0; i < 8; i++) {
  if (uAreaSeg[i] < -1.5 ? vTrunk < 0.5 : abs(vSeg - uAreaSeg[i]) > 0.25) continue;
  float r = uArea[i].w; float d = distance(vBase, uArea[i].xyz);
  if (d > r * 1.6) continue;
  float glow = exp(-pow(d / r, 2.0) * 2.2);
  float ring = smoothstep(r - 0.006, r - 0.002, d) * (1.0 - smoothstep(r, r + 0.003, d));
  totalEmissiveRadiance += uAreaColor[i].rgb * (glow * uAreaColor[i].a + ring * 0.9);
  glassAlpha = max(glassAlpha, min(0.95, glow * uAreaColor[i].a * 0.9 + ring));
}`,
        )
        .replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.a = glassAlpha;");
    };
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.renderOrder = 2;
    const depth = new THREE.Mesh(this.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }));
    depth.renderOrder = 1;
    // The model is z up and faces -y; the scene is y up and the camera looks from +z.
    for (const o of [this.mesh, depth, this.halos, this.vessels]) o.rotation.x = -Math.PI / 2;
    this.halos.renderOrder = 3;
    this.pivot.add(this.vessels, depth, this.mesh, this.halos);
    // A soft light pool under the feet.
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(0.3, 48),
      new THREE.MeshBasicMaterial({ map: this.halo, color: GLASS.floor, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.name = "floor";
    this.scene.add(this.pivot, floor);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x95abc3, 1.25));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(2.4, 2.8, 1.5);
    const fill = new THREE.DirectionalLight(0xcfe2ff, 0.7);
    fill.position.set(-2, 0.8, 1.5);
    const back = new THREE.DirectionalLight(0xbfd8ff, 1.2);
    back.position.set(0, 1.8, -2.5);
    this.scene.add(key, fill, back);
    this.setPalette(palette);
  }

  setPalette(p: Palette) {
    this.palette = p;
    this.scene.background = this.backdrop;
    this.applyHighlight();
  }

  setAvatar(a: AvatarParams) {
    this.avatar = a;
    this.sex = a.sex;
    const s = this.data.sexes[a.sex];
    const pos = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    bodyPositions(this.data, a, pos.array as Float32Array);
    this.sculpt(pos.array as Float32Array);
    pos.needsUpdate = true;
    const base = this.geometry.getAttribute("aBase") as THREE.BufferAttribute;
    (base.array as Float32Array).set(s.base);
    base.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.computeRelief(pos.array as Float32Array);
    this.geometry.computeBoundingBox();
    this.geometry.computeBoundingSphere();
    let top = -Infinity;
    for (let i = 2; i < s.base.length; i += 3) top = Math.max(top, s.base[i]!);
    this.uniforms.uTop!.value = top;
    s.areas.forEach((ar, i) => {
      (this.uniforms.uArea!.value as THREE.Vector4[])[i]!.set(ar.center[0], ar.center[1], ar.center[2], ar.radius);
      (this.uniforms.uAreaSeg!.value as number[])[i] = ar.seg;
    });
    const box = this.geometry.boundingBox!;
    const height = box.max.z - box.min.z;
    this.pivot.position.set(0, -box.min.z, 0);
    this.fit = { height, midY: height / 2, dist: height / 0.9 / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) };
    this.scene.getObjectByName("floor")!.scale.set(Math.max(0.7, height * 0.6), Math.max(0.5, height * 0.45), 1);
    this.buildVessels(pos.array as Float32Array);
    this.applyHighlight();
  }

  /**
   * Anatomy the average body only hints at, sculpted in: the kneecaps with the hollows beside them and the
   * tendon below, the thigh muscles over the knee, the calves, the hollow behind the knee, the shin bone, and
   * the collarbones. Each is a soft bump or dip pushed out from (or into) the middle of the limb, placed from
   * the body's height so it follows the blend (taller, heavier, a child).
   */
  private sculpt(p: Float32Array) {
    const n = this.data.vertexCount, seg = this.data.segment;
    let lo = Infinity, hi = -Infinity;
    for (let i = 2; i < p.length; i += 3) (lo = Math.min(lo, p[i]!)), (hi = Math.max(hi, p[i]!));
    const H = hi - lo, k = H / 1.7;
    const g = (u: number) => Math.exp(-u * u);
    const knee = lo + 0.285 * H, ankle = lo + 0.06 * H;
    /** The middle of a body part at a height, from its slices. */
    const centre = (sl: Slice[], z: number) => {
      if (z >= sl[0]!.c.z) return sl[0]!.c;
      for (let j = 1; j < sl.length; j++)
        if (z >= sl[j]!.c.z) return sl[j - 1]!.c.clone().lerp(sl[j]!.c, (sl[j - 1]!.c.z - z) / (sl[j - 1]!.c.z - sl[j]!.c.z || 1));
      return sl[sl.length - 1]!.c;
    };
    const push = (i: number, c: THREE.Vector3, amount: number) => {
      const dx = p[i * 3]! - c.x, dy = p[i * 3 + 1]! - c.y, l = Math.hypot(dx, dy) || 1;
      p[i * 3]! += (dx / l) * amount;
      p[i * 3 + 1]! += (dy / l) * amount;
    };
    // Legs. The angle around the leg is 0 at the front, + towards the outside, - towards the inside, ±π behind.
    for (const [sg, out] of [[3, 1], [4, -1]] as const) {
      const sl = this.slices(p, sg, 0, 1, 40);
      if (sl.length < 4) continue;
      for (let i = 0; i < n; i++) {
        if (seg[i] !== sg) continue;
        const z = p[i * 3 + 2]!;
        if (z < ankle - 0.03 * k) continue;
        const c = centre(sl, z);
        const th = Math.atan2((p[i * 3]! - c.x) * out, -(p[i * 3 + 1]! - c.y));
        const dz = (z - knee) / k, at = Math.abs(th);
        let d = 0;
        d += 0.012 * g(dz / 0.036) * g(th / 0.55); // kneecap
        d -= 0.0045 * g(dz / 0.05) * g((at - 1.05) / 0.28); // hollows either side of it
        d += 0.0032 * g((dz + 0.062) / 0.022) * g(th / 0.3); // tendon and bump below it
        d -= 0.0022 * g((dz - 0.058) / 0.018) * g(th / 0.4); // dip just above it
        d += 0.0075 * g((dz - 0.075) / 0.045) * g((th + 0.95) / 0.42); // inner thigh muscle over the knee
        d += 0.0045 * g((dz - 0.16) / 0.09) * g((th - 1.15) / 0.5); // outer thigh muscle
        d -= 0.004 * g(dz / 0.035) * g((at - Math.PI) / 0.55); // hollow behind the knee
        d += 0.007 * g((dz + 0.13) / 0.07) * g((at - 2.55) / 0.5); // calf
        if (z < knee - 0.08 * k && z > ankle + 0.06 * k) d += 0.0022 * g(th / 0.16); // shin bone
        if (d) push(i, c, d * k);
      }
    }
    // Collarbones: a ridge from the base of the neck out to each shoulder, a slight hollow under it.
    const torso = this.slices(p, 0, 0, 1, 40);
    if (torso.length >= 4) {
      const clav = lo + 0.815 * H;
      for (let i = 0; i < n; i++) {
        if (seg[i] !== 0) continue;
        const y = p[i * 3 + 1]!, z = p[i * 3 + 2]!;
        const c = centre(torso, z);
        if (y > c.y) continue; // front only
        const ax = Math.abs(p[i * 3]! - c.x) / k;
        if (ax < 0.015 || ax > 0.17) continue;
        const span = Math.min(1, (ax - 0.015) / 0.02) * Math.min(1, (0.17 - ax) / 0.03);
        const zc = (z - (clav + (0.012 + 0.06 * ax) * k)) / k;
        const d = (0.0038 * g(zc / 0.011) - 0.0018 * g((zc + 0.03) / 0.014)) * span;
        if (d) push(i, c, d * k);
      }
    }
  }

  /**
   * The relief of the skin at each vertex: how far it sits below (+) or above (-) its neighbours along its
   * normal, compared with the edge length, smoothed so it follows forms (kneecap, muscles), not triangles.
   */
  private computeRelief(p: Float32Array) {
    const n = this.data.vertexCount, idx = this.data.index;
    const nor = (this.geometry.getAttribute("normal") as THREE.BufferAttribute).array as Float32Array;
    const sum = new Float32Array(n * 3), cnt = new Float32Array(n), edge = new Float32Array(n);
    for (let t = 0; t < idx.length; t += 3)
      for (let k = 0; k < 3; k++) {
        const a = idx[t + k]!, b = idx[t + ((k + 1) % 3)]!;
        const dx = p[b * 3]! - p[a * 3]!, dy = p[b * 3 + 1]! - p[a * 3 + 1]!, dz = p[b * 3 + 2]! - p[a * 3 + 2]!;
        const len = Math.hypot(dx, dy, dz);
        sum[a * 3]! += dx, sum[a * 3 + 1]! += dy, sum[a * 3 + 2]! += dz, cnt[a]!++, edge[a]! += len;
        sum[b * 3]! -= dx, sum[b * 3 + 1]! -= dy, sum[b * 3 + 2]! -= dz, cnt[b]!++, edge[b]! += len;
      }
    let curv: Float32Array = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (!cnt[i]) continue;
      const d = (sum[i * 3]! * nor[i * 3]! + sum[i * 3 + 1]! * nor[i * 3 + 1]! + sum[i * 3 + 2]! * nor[i * 3 + 2]!) / cnt[i]!;
      curv[i] = d / (edge[i]! / cnt[i]! + 1e-6);
    }
    const smooth = (v: Float32Array, passes: number): Float32Array => {
      for (let pass = 0; pass < passes; pass++) {
        const acc = Float32Array.from(v), c = new Float32Array(n).fill(1);
        for (let t = 0; t < idx.length; t += 3)
          for (let k = 0; k < 3; k++) {
            const a = idx[t + k]!, b = idx[t + ((k + 1) % 3)]!;
            acc[a]! += v[b]!, c[a]!++, acc[b]! += v[a]!, c[b]!++;
          }
        v = acc.map((x, i) => x / c[i]!);
      }
      return v;
    };
    // The fine relief minus the broad roundness of the limb or trunk: what is left is the kneecap, the
    // muscles, the collarbones, the ribs and the navel, not the fact that a leg is round.
    curv = smooth(curv, RELIEF.fine);
    const broad = smooth(curv, RELIEF.broad);
    let sq = 0;
    for (let i = 0; i < n; i++) (curv[i] = curv[i]! - broad[i]!), (sq += curv[i]! ** 2);
    const scale = RELIEF.gain / (Math.sqrt(sq / n) + 1e-6);
    const attr = this.geometry.getAttribute("aCurv") as THREE.BufferAttribute;
    const out = attr.array as Float32Array;
    // Softer on the head: the face's small hollows (eyes, mouth) would look smudged.
    for (let i = 0; i < n; i++) out[i] = Math.max(-1, Math.min(1, curv[i]! * scale * (this.data.segment[i] === 5 ? 0.45 : 1)));
    attr.needsUpdate = true;
  }

  /**
   * The centre line of a body part: the middle of each horizontal slice, from the top down, with how far the
   * skin is from it. Coordinates are the blended body's.
   */
  private slices(p: Float32Array, seg: number, from: number, to: number, count: number): Slice[] {
    let lo = Infinity, hi = -Infinity;
    const n = this.data.vertexCount;
    for (let i = 0; i < n; i++) if (this.data.segment[i] === seg) (lo = Math.min(lo, p[i * 3 + 2]!)), (hi = Math.max(hi, p[i * 3 + 2]!));
    const z0 = lo + (hi - lo) * from, z1 = lo + (hi - lo) * to;
    const sum = Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0, n: 0, r: 0 }));
    const bin = (z: number) => Math.min(count - 1, Math.floor(((z1 - z) / (z1 - z0)) * count));
    for (let i = 0; i < n; i++) {
      if (this.data.segment[i] !== seg) continue;
      const z = p[i * 3 + 2]!;
      if (z < z0 || z > z1) continue;
      const b = sum[bin(z)]!;
      b.x += p[i * 3]!, b.y += p[i * 3 + 1]!, b.z += z, b.n++;
    }
    for (let i = 0; i < n; i++) {
      if (this.data.segment[i] !== seg) continue;
      const z = p[i * 3 + 2]!;
      if (z < z0 || z > z1) continue;
      const b = sum[bin(z)]!;
      b.r += Math.hypot(p[i * 3]! - b.x / b.n, p[i * 3 + 1]! - b.y / b.n);
    }
    return sum.filter((b) => b.n > 0).map((b) => ({ c: new THREE.Vector3(b.x / b.n, b.y / b.n, b.z / b.n), r: b.r / b.n }));
  }

  /** Arteries and veins, a heart, and small side branches, all inside the blended body. */
  private buildVessels(p: Float32Array) {
    for (const c of this.vessels.children) (c as THREE.Mesh).geometry.dispose();
    this.vessels.clear();
    const torso = this.slices(p, 0, 0.12, 0.98, 14);
    const head = this.slices(p, 5, 0.0, 0.42, 6).reverse(); // neck to jaw
    const leg = [this.slices(p, 3, 0.07, 0.86, 12), this.slices(p, 4, 0.07, 0.86, 12)]; // left (+x), right
    const arm = [this.slices(p, 1, 0.16, 0.8, 10), this.slices(p, 2, 0.16, 0.8, 10)];
    if (torso.length < 6 || head.length < 3) return;
    const at = (sl: Slice[], f: number) => sl[Math.min(sl.length - 1, Math.max(0, Math.round(f * (sl.length - 1))))]!;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const chest = at(torso, 0.3);
    const scale = chest.r / 0.13;
    const heart = chest.c.clone().add(V(0.022 * scale, -0.02 * scale, 0));
    const add = (pts: THREE.Vector3[], r0: number, r1: number, artery: boolean) => {
      if (pts.length >= 2) this.vessels.add(new THREE.Mesh(vessel(pts, r0 * scale, r1 * scale), artery ? this.arteryMat : this.veinMat));
    };
    // Each line of vessels: an artery in front and inside, a vein beside it.
    const along = (sl: Slice[], side: number, artery: boolean, inward: number) =>
      sl.map((s) => s.c.clone().add(V((artery ? -0.3 : -0.05) * s.r * side * inward, (artery ? -0.25 : 0.12) * s.r, 0)));
    const branches: { pts: THREE.Vector3[]; sl: Slice[]; artery: boolean }[] = [];

    // Heart.
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.03 * scale, 18, 14), this.heartMat);
    h.position.copy(heart);
    h.scale.set(1, 0.85, 1.15);
    h.rotation.y = -0.4;
    this.vessels.add(h);

    // Aorta: up from the heart, over the arch, down in front of the spine to the hips.
    const spine = torso.slice(Math.round(torso.length * 0.28));
    const aorta = [heart.clone(), heart.clone().add(V(0, 0.01, 0.05 * scale)), ...spine.map((s) => s.c.clone().add(V(0.012 * scale, 0.02 * scale, 0)))];
    add(aorta, 0.0085, 0.0065, true);
    const cava = [...spine.map((s) => s.c.clone().add(V(-0.018 * scale, 0.025 * scale, 0))).reverse(), heart.clone().add(V(-0.02 * scale, 0, 0.01))];
    add(cava, 0.0065, 0.0085, false);
    const hips = aorta[aorta.length - 1]!;
    branches.push({ pts: aorta.slice(2), sl: spine, artery: true }, { pts: [...cava].reverse().slice(1), sl: spine, artery: false });

    leg.forEach((sl, i) => {
      if (sl.length < 3) return;
      const side = i === 0 ? 1 : -1;
      // Down the inside of the thigh, then behind the knee and down the back of the calf, as in a real leg,
      // so the kneecap and the shin stay clear.
      const behind = (s: Slice, j: number, artery: boolean) => {
        const f = Math.min(1, Math.max(0, (j / (sl.length - 1) - 0.3) / 0.25));
        const inner = (artery ? 0.42 : 0.3) * s.r * side;
        const y = (artery ? -0.25 : 0.1) * s.r * (1 - f) + (artery ? 0.4 : 0.5) * s.r * f;
        return s.c.clone().add(V(-inner, y, 0));
      };
      const a = sl.map((s, j) => behind(s, j, true)), v = sl.map((s, j) => behind(s, j, false));
      add([hips.clone(), ...a], 0.0055, 0.0028, true);
      add([...v].reverse().concat(cava[0]!.clone()), 0.0032, 0.006, false);
      branches.push({ pts: a, sl, artery: true }, { pts: v, sl, artery: false });
    });
    arm.forEach((sl, i) => {
      if (sl.length < 3) return;
      const side = i === 0 ? 1 : -1;
      const a = along(sl, side, true, 1), v = along(sl, side, false, 1);
      // Under the collarbone, then into the armpit and down the inside of the arm.
      const shoulder = heart.clone().lerp(sl[0]!.c, 0.55).add(V(0, -0.01 * scale, 0.012 * scale));
      add([heart.clone().add(V(0, 0, 0.02 * scale)), shoulder, ...a], 0.0045, 0.0022, true);
      add([...v].reverse().concat(shoulder.clone().add(V(0, 0.015, 0)), heart.clone()), 0.0025, 0.005, false);
      branches.push({ pts: a, sl, artery: true }, { pts: v, sl, artery: false });
    });
    // Neck and head: the carotids and jugular veins, then fine branches over the skull.
    for (const side of [1, -1]) {
      const a = head.map((s, k) => s.c.clone().add(V(side * Math.max(0.018, s.r * 0.35), -s.r * (k < 3 ? 0.25 : 0.1), 0)));
      add([aorta[1]!.clone(), ...a], 0.004, 0.0018, true);
      const v = head.slice(0, 5).map((s) => s.c.clone().add(V(side * s.r * 0.5, 0.0, 0)));
      add([...v].reverse().concat(heart.clone().add(V(side * 0.03 * scale, 0.01, 0.03 * scale))), 0.0022, 0.0045, false);
    }

    // Fine branches reaching towards the skin, like the small vessels seen through the glass.
    const rand = rng(7);
    for (const b of branches) {
      for (let k = 1; k < b.pts.length - 1; k++) {
        if (rand() > 0.9) continue;
        const o = b.pts[k]!, s = b.sl[Math.min(k, b.sl.length - 1)]!;
        const ang = rand() * Math.PI * 2;
        const dir = V(Math.cos(ang), Math.sin(ang), -0.6 - rand() * 0.6).normalize();
        const len = s.r * (0.55 + rand() * 0.3);
        const mid = o.clone().addScaledVector(dir, len * 0.5).add(V((rand() - 0.5) * 0.01, (rand() - 0.5) * 0.01, 0));
        const end = o.clone().addScaledVector(dir, len);
        // Keep the tip inside the skin.
        const lim = s.c.clone();
        const off = end.clone().sub(lim);
        off.z = 0;
        if (off.length() > s.r * 0.85) end.sub(off.setLength(off.length() - s.r * 0.85));
        add([o.clone(), mid, end], 0.0014, 0.0006, b.artery);
      }
    }
  }

  setHighlight(h: Highlight) {
    this.highlight = h;
    this.applyHighlight();
  }

  private applyHighlight() {
    if (!this.avatar) return;
    const s = this.data.sexes[this.sex];
    const primary = new THREE.Color(this.palette.primary).lerp(new THREE.Color("#3fb5ad"), 0.45);
    const warning = new THREE.Color("#ff6a1f");
    const focus = new THREE.Color(GLASS.focus);
    const calm = new THREE.Color(GLASS.glow);
    const pos = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const nor = this.geometry.getAttribute("normal") as THREE.BufferAttribute;
    this.halos.clear();
    s.areas.forEach((ar, i) => {
      const h = this.highlight;
      const uses = h.uses[ar.area] ?? 0;
      const warn = h.streak === ar.area;
      // Calm blue for an area not used lately, teal once used, orange after 3 in a row.
      const lastOne = h.last === ar.area;
      const c = warn ? warning : lastOne || h.busy === ar.area ? focus : uses > 0 ? primary : calm;
      const strength = h.busy === ar.area ? 1.3 : warn ? 1.1 : uses > 0 ? 0.45 + uses * 0.15 : 0.35;
      (this.uniforms.uAreaColor!.value as THREE.Vector4[])[i]!.set(c.r, c.g, c.b, strength);
      if (warn || lastOne || h.busy === ar.area) {
        const at = new THREE.Vector3().fromBufferAttribute(pos, ar.anchor);
        const n = new THREE.Vector3().fromBufferAttribute(nor, ar.anchor);
        // A warm glow, as if lit from inside: a wide soft halo and a brighter core.
        for (const [k, op] of [[5.4, warn ? 0.6 : 0.5], [2.6, 0.75], [1.1, 0.9]] as const) {
          const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.halo, color: c, blending: THREE.NormalBlending, transparent: true, depthWrite: false, opacity: op }));
          sprite.position.copy(at).addScaledVector(n, 0.015);
          sprite.scale.setScalar(ar.radius * k);
          sprite.renderOrder = 3;
          this.halos.add(sprite);
        }
      }
    });
  }

  setSize(width: number, height: number) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** True while the patient sees the front of the body. */
  get facingFront() {
    return Math.cos(this.yaw) >= 0;
  }

  private place() {
    const z = Math.min(3, Math.max(1, this.zoom));
    // Zooming in starts around the belly, where most injections are; the patient can then move up or down.
    const limit = (this.fit.height / 2) * (1 - 1 / z);
    this.panY = Math.max(-limit, Math.min(limit, this.panY));
    const y = this.fit.midY + (z > 1 ? this.fit.height * 0.05 * (z - 1) : 0) + this.panY;
    this.camera.position.set(0, y, this.fit.dist / z);
    this.camera.lookAt(0, y, 0);
    this.pivot.rotation.y = this.yaw;
    this.scene.updateMatrixWorld();
  }

  render(renderer: THREE.WebGLRenderer) {
    this.place();
    renderer.render(this.scene, this.camera);
  }

  /**
   * Where an area's middle is on the view (0..1 from the top left), and whether the patient sees it (it faces
   * the camera), so a card can point at it.
   */
  project(area: InjectionArea): { x: number; y: number; visible: boolean } | null {
    const ar = this.data.sexes[this.sex].areas.find((a) => a.area === area);
    if (!ar) return null;
    this.place();
    const pos = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const nor = this.geometry.getAttribute("normal") as THREE.BufferAttribute;
    const p = this.mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, ar.anchor));
    const n = new THREE.Vector3().fromBufferAttribute(nor, ar.anchor).transformDirection(this.mesh.matrixWorld);
    const visible = n.dot(this.camera.position.clone().sub(p)) > 0;
    p.project(this.camera);
    return { x: (p.x + 1) / 2, y: (1 - p.y) / 2, visible };
  }

  /** The injection area under a point of the view (0..1 from the top left), if any. */
  pick(x: number, y: number): InjectionArea | null {
    this.place();
    this.raycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), this.camera);
    const hit = this.raycaster.intersectObject(this.mesh, false)[0];
    if (!hit?.face) return null;
    const pos = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const base = this.geometry.getAttribute("aBase") as THREE.BufferAttribute;
    const { a, b, c } = hit.face;
    const local = this.mesh.worldToLocal(hit.point.clone());
    const bary = new THREE.Triangle(
      new THREE.Vector3().fromBufferAttribute(pos, a),
      new THREE.Vector3().fromBufferAttribute(pos, b),
      new THREE.Vector3().fromBufferAttribute(pos, c),
    ).getBarycoord(local, new THREE.Vector3());
    if (!bary) return null;
    const p = new THREE.Vector3()
      .addScaledVector(new THREE.Vector3().fromBufferAttribute(base, a), bary.x)
      .addScaledVector(new THREE.Vector3().fromBufferAttribute(base, b), bary.y)
      .addScaledVector(new THREE.Vector3().fromBufferAttribute(base, c), bary.z);
    const nearest = bary.x >= bary.y && bary.x >= bary.z ? a : bary.y >= bary.z ? b : c;
    return areaAt(this.data, this.sex, [p.x, p.y, p.z], this.data.segment[nearest]!);
  }

  dispose() {
    for (const c of this.vessels.children) (c as THREE.Mesh).geometry.dispose();
    for (const m of [this.arteryMat, this.veinMat, this.heartMat]) m.dispose();
    this.backdrop.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.halo.dispose();
  }
}
