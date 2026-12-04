import * as THREE from "three";
import type { InjectionArea } from "../../contracts.js";
import type { AvatarParams, AvatarSex } from "../../domain/avatar.js";
import { areaAt, bodyPositions, type BodyData } from "../../domain/body3d.js";

/**
 * The 3D injection body drawn with three.js. It works on any WebGL context (expo-gl on the phone, a canvas on
 * the web). Clothing, hair and the injection areas are painted in the shader from the average body's
 * coordinates, so they keep sharp edges and stay in place whatever the blend.
 */
export interface Highlight {
  /** Uses among the last 3 injections. */
  uses: Partial<Record<InjectionArea, number>>;
  streak: InjectionArea | null;
  busy: InjectionArea | null;
}
export interface Palette {
  skin: { edge: string; mid: string; hair: string };
  primary: string;
  warning: string;
  background: string;
}
const CLOTH = { top: "#3f8a82", shorts: "#4f6378" };

export class BodyScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
  private readonly pivot = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly dots = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private sex: AvatarSex = "female";
  private avatar: AvatarParams | null = null;
  private highlight: Highlight = { uses: {}, streak: null, busy: null };
  yaw = 0;

  constructor(
    private readonly data: BodyData,
    private palette: Palette,
  ) {
    const n = data.vertexCount;
    this.geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
    this.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.geometry.setAttribute("aBase", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.geometry.setAttribute("aSeg", new THREE.BufferAttribute(Float32Array.from(data.segment), 1));
    // Flags for painting: x = torso or leg (clothing), y = head (hair), z = torso (the top). Interpolated flags
    // give clean edges where two body parts meet.
    const kind = new Float32Array(n * 3);
    data.segment.forEach((sg, i) => {
      kind[i * 3] = sg === 0 || sg === 3 || sg === 4 ? 1 : 0;
      kind[i * 3 + 1] = sg === 5 ? 1 : 0;
      kind[i * 3 + 2] = sg === 0 ? 1 : 0;
    });
    this.geometry.setAttribute("aKind", new THREE.BufferAttribute(kind, 3));
    this.uniforms = {
      uSkin: { value: new THREE.Color() },
      uSkinEdge: { value: new THREE.Color() },
      uHair: { value: new THREE.Color() },
      uTop: { value: new THREE.Color(CLOTH.top) },
      uShorts: { value: new THREE.Color(CLOTH.shorts) },
      uBands: { value: new THREE.Vector4() },
      uHairB: { value: new THREE.Vector3() },
      uFemale: { value: 1 },
      uArea: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
      uAreaSeg: { value: new Array(8).fill(-1) },
      uAreaColor: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    };
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0 });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec3 aBase;\nattribute float aSeg;\nattribute vec3 aKind;\nvarying vec3 vBase;\nvarying float vSeg;\nvarying vec3 vKind;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBase = aBase;\nvSeg = aSeg;\nvKind = aKind;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vBase; varying float vSeg; varying vec3 vKind;
uniform vec3 uSkin; uniform vec3 uSkinEdge; uniform vec3 uHair; uniform vec3 uTop; uniform vec3 uShorts;
uniform vec4 uBands; uniform vec3 uHairB; uniform float uFemale;
uniform vec4 uArea[8]; uniform float uAreaSeg[8]; uniform vec4 uAreaColor[8];`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
vec3 col = uSkin;
if (vKind.y > 0.5 && (vBase.z > uHairB.x || (vBase.y > uHairB.z && vBase.z > uHairB.y))) col = uHair;
if (vKind.x > 0.5 && vBase.z < uBands.x && vBase.z > uBands.y) col = uShorts;
if (uFemale > 0.5 && vKind.z > 0.5 && vBase.z > uBands.z && vBase.z < uBands.w) col = uTop;
for (int i = 0; i < 8; i++) {
  if (uAreaSeg[i] < -1.5 ? vKind.x < 0.5 : abs(vSeg - uAreaSeg[i]) > 0.25) continue;
  float r = uArea[i].w; float d = distance(vBase, uArea[i].xyz);
  float inside = 1.0 - smoothstep(r - 0.003, r, d);
  float ring = inside * smoothstep(r - 0.008, r - 0.004, d);
  col = mix(col, vec3(1.0), inside * 0.35);
  col = mix(col, uAreaColor[i].rgb, inside * uAreaColor[i].a + ring * 0.85);
}
diffuseColor.rgb = col;`,
        );
    };
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    // The model is z up and faces -y; the scene is y up and the camera looks from +z.
    this.mesh.rotation.x = -Math.PI / 2;
    this.dots.rotation.x = -Math.PI / 2;
    this.pivot.add(this.mesh, this.dots);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.3, 48), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.1 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1, 0.55, 1);
    shadow.name = "shadow";
    this.scene.add(this.pivot, shadow);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9c9488, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(1.2, 2.2, 2.5);
    const rim = new THREE.DirectionalLight(0xffffff, 0.8);
    rim.position.set(-2, 1.5, -2);
    this.scene.add(key, rim);
    this.setPalette(palette);
  }

  setPalette(p: Palette) {
    this.palette = p;
    this.scene.background = new THREE.Color(p.background);
    (this.uniforms.uSkin!.value as THREE.Color).set(p.skin.mid).lerp(new THREE.Color(p.skin.edge), 0.25);
    (this.uniforms.uSkinEdge!.value as THREE.Color).set(p.skin.edge);
    (this.uniforms.uHair!.value as THREE.Color).set(p.skin.hair);
    this.applyHighlight();
  }

  setAvatar(a: AvatarParams) {
    this.avatar = a;
    this.sex = a.sex;
    const s = this.data.sexes[a.sex];
    const pos = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    bodyPositions(this.data, a, pos.array as Float32Array);
    pos.needsUpdate = true;
    const base = this.geometry.getAttribute("aBase") as THREE.BufferAttribute;
    (base.array as Float32Array).set(s.base);
    base.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingBox();
    this.geometry.computeBoundingSphere();
    const b = s.bands;
    (this.uniforms.uBands!.value as THREE.Vector4).set(b.shortsTop, b.shortsHem, b.topLow ?? 9, b.topHigh ?? 9);
    (this.uniforms.uHairB!.value as THREE.Vector3).set(b.hairTop, b.hairBack, b.hairBackY);
    this.uniforms.uFemale!.value = a.sex === "female" ? 1 : 0;
    s.areas.forEach((ar, i) => {
      (this.uniforms.uArea!.value as THREE.Vector4[])[i]!.set(ar.center[0], ar.center[1], ar.center[2], ar.radius);
      (this.uniforms.uAreaSeg!.value as number[])[i] = ar.seg;
    });
    this.frame();
    this.applyHighlight();
  }

  setHighlight(h: Highlight) {
    this.highlight = h;
    this.applyHighlight();
  }

  private applyHighlight() {
    if (!this.avatar) return;
    const s = this.data.sexes[this.sex];
    const primary = new THREE.Color(this.palette.primary), warning = new THREE.Color(this.palette.warning);
    this.dots.clear();
    const pos = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const nor = this.geometry.getAttribute("normal") as THREE.BufferAttribute;
    s.areas.forEach((ar, i) => {
      const warn = this.highlight.streak === ar.area;
      const c = warn ? warning : primary;
      const strength = this.highlight.busy === ar.area ? 0.75 : warn ? 0.55 : 0.28;
      (this.uniforms.uAreaColor!.value as THREE.Vector4[])[i]!.set(c.r, c.g, c.b, strength);
      // One dot per use among the last 3 injections, standing just off the skin at the middle of the area.
      const uses = this.highlight.uses[ar.area] ?? 0;
      const at = new THREE.Vector3().fromBufferAttribute(pos, ar.anchor);
      const n = new THREE.Vector3().fromBufferAttribute(nor, ar.anchor);
      const side = new THREE.Vector3(0, 0, 1).cross(n).normalize();
      for (let k = 0; k < uses; k++) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 16, 12), new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 }));
        dot.position.copy(at).addScaledVector(n, 0.006).addScaledVector(side, (k - (uses - 1) / 2) * 0.022);
        this.dots.add(dot);
      }
    });
  }

  /** Fits the camera to the body: the whole body fills about 90% of the height. */
  private frame() {
    const box = this.geometry.boundingBox!;
    const height = box.max.z - box.min.z;
    const midZ = (box.max.z + box.min.z) / 2;
    this.pivot.position.set(0, -box.min.z, 0);
    const dist = (height / 0.9 / 2) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.position.set(0, midZ - box.min.z, dist);
    this.camera.lookAt(0, midZ - box.min.z, 0);
    this.scene.getObjectByName("shadow")!.scale.set(Math.max(0.6, height * 0.55), Math.max(0.35, height * 0.3), 1);
  }

  setSize(width: number, height: number) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** True while the patient sees the front of the body. */
  get facingFront() {
    return Math.cos(this.yaw) >= 0;
  }

  render(renderer: THREE.WebGLRenderer) {
    this.pivot.rotation.y = this.yaw;
    renderer.render(this.scene, this.camera);
  }

  /** The injection area under a point of the view (0..1 from the top left), if any. */
  pick(x: number, y: number): InjectionArea | null {
    this.pivot.rotation.y = this.yaw;
    this.scene.updateMatrixWorld();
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
    this.geometry.dispose();
    this.material.dispose();
  }
}
