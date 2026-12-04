"""
Bakes the 3D body of the injection map (task B9) into features/zone-b/patient/body3d/bodyData.ts.

The body comes from Anny (NAVER Corp., https://pypi.org/project/anny/): Apache-2.0 code, MakeHuman-derived body
data under CC0 1.0. Only the free topology is used (not the SMPL-X one, which is non-commercial).

    python -m venv .venv && . .venv/bin/activate
    pip install anny trimesh            # also installs torch; runs on CPU
    python tooling/bake-anny-body.py body.bin
    python tooling/bake-anny-body.py --ts body.bin   # writes features/zone-b/patient/body3d/bodyData.ts

The binary holds a woman's and a man's average adult body (arms lowered), shape targets the app blends from the
patient's height, weight and sex, the body part of each vertex, the injection areas and the clothing bands.
"""
import anny, torch, roma, math, numpy as np, json, struct, sys
m = anny.Anny(local_changes="default").to(dtype=torch.float32)
B = m.bone_labels
def rot(deg):
    T = torch.eye(4); T[:3,:3] = roma.rotvec_to_rotmat(torch.tensor([0,math.radians(deg),0])); return T[None]
POSE = {"upperarm01.L": rot(25), "upperarm01.R": rot(-25)}
def body(**kw):
    ph = {k: 0.5 for k in m.phenotype_labels}; ph.update(kw)
    ph = {k: torch.tensor([float(v)]) for k,v in ph.items()}
    o = m(pose_parameters=POSE, phenotype_kwargs=ph)
    return o["vertices"][0].detach().numpy().astype(np.float64), o["bone_poses"][0].detach().numpy()
ADULT=dict(age=.67, height=.4, weight=.5, muscle=.5)
CHILD=dict(age=.3, height=.5, weight=.5, muscle=.5)
TARGETS = [  # name, phenotype, relative to
  ("tall", dict(height=1.0), ADULT), ("short", dict(height=0.0), ADULT),
  ("heavy", dict(weight=1.0), ADULT), ("slim", dict(weight=0.0), ADULT),
  ("soft", dict(weight=1.0, muscle=0.0), {**ADULT, "weight":1.0}),
  ("child", {}, None), ("childHeavy", dict(weight=1.0), CHILD), ("childSlim", dict(weight=0.0), CHILD),
]
faces = np.asarray(m.faces, dtype=np.int64)
weights = m.vertex_bone_weights.detach().numpy(); idx = m.vertex_bone_indices.detach().numpy()
dom = np.array([B[idx[i, np.argmax(weights[i])]] for i in range(len(weights))])
out = {}
for sex, g in (("female",1.0),("male",0.0)):
    base, bones = body(gender=g, **ADULT)
    deltas = {}
    for name, ph, rel in TARGETS:
        if name == "child":
            v,_ = body(gender=g, **CHILD); deltas[name] = v - base
        else:
            v,_ = body(gender=g, **{**rel, **ph}); r,_ = body(gender=g, **rel); deltas[name] = v - r
    out[sex] = (base, bones, deltas)

def normals(v):
    n = np.zeros_like(v); a,b,c = v[faces[:,0]],v[faces[:,1]],v[faces[:,2]]
    fn = np.cross(b-a, c-a)
    for k in range(3): np.add.at(n, faces[:,k], fn)
    return n / (np.linalg.norm(n,axis=1,keepdims=True)+1e-12)

AREAS = ["abdomen-left","abdomen-right","thigh-left","thigh-right","arm-left","arm-right","buttock-left","buttock-right"]
SEGS = ["torso", "arm-left", "arm-right", "leg-left", "leg-right", "head"]
def seg_of(d):
    side = "left" if d.endswith(".L") else "right"
    if any(k in d for k in ("arm","wrist","finger","metacarpal","shoulder")): return SEGS.index(f"arm-{side}")
    if any(k in d for k in ("upperleg","lowerleg","foot","toe")): return SEGS.index(f"leg-{side}")
    if d in ("head","eye.L","eye.R") or d.startswith("neck"): return SEGS.index("head")
    return 0
seg = np.array([seg_of(d) for d in dom], np.uint8)

def regions(sex):
    """Injection areas as spheres on the base body (each kept to one body part), and the clothing and hair bands."""
    v, bones, _ = out[sex]
    bh = lambda name: bones[B.index(name),:3,3]
    def surface(seg_i, guess, direction, reach=0.05):
        # The vertex of that body part that sticks out furthest in `direction` near the guessed point.
        cand = np.where(seg == seg_i)[0]
        if direction[1] and direction[0] == 0: cand = cand[(v[cand, 1] - bones[0, 1, 3]) * direction[1] > 0.03]
        near = cand[np.linalg.norm((v[cand] - guess) * np.array([1, 0 if direction[1] else 1, 1]), axis=1) < reach]
        if reach < 0.02: near = cand[np.argsort(np.linalg.norm((v[cand] - guess)[:, [0, 2]], axis=1))[:1]]
        if len(near) == 0: near = cand[np.argsort(np.linalg.norm(v[cand] - guess, axis=1))[:20]]
        return int(near[np.argmax(v[near] @ np.asarray(direction, float))])
    navel_z = float(bh("spine03")[2] - 0.05); crotch_z = float(bh("upperleg02.L")[2] - 0.02); knee_z = float(bh("lowerleg01.L")[2])
    areas = []
    for name in AREAS:
        kind, side = name.split("-"); sg = 1 if side == "left" else -1; S_ = side[0].upper()
        if kind == "abdomen":
            a = surface(0, np.array([sg*0.08, 0, navel_z]), (0,-1,0), 0.012); r = 0.045; sgi = -2  # torso, or a leg where the belly meets it
        elif kind == "thigh":
            c = (bh(f"upperleg02.{S_}") + bh(f"lowerleg01.{S_}")) / 2; c[2] = crotch_z + (knee_z - crotch_z) * 0.45
            a = surface(SEGS.index(f"leg-{side}"), c, (sg*0.35,-1,0)); r = 0.065; sgi = SEGS.index(f"leg-{side}")
        elif kind == "arm":
            c = bh(f"upperarm01.{S_}") + (bh(f"lowerarm01.{S_}") - bh(f"upperarm01.{S_}")) * 0.5
            a = surface(SEGS.index(f"arm-{side}"), c, (sg*0.8,0.6,0)); r = 0.05; sgi = SEGS.index(f"arm-{side}")
        else:
            a = surface(0, np.array([sg*0.085, 0, -0.02]), (0,1,0), 0.012); r = 0.055; sgi = -2  # torso or the top of the leg
        areas.append({"area": name, "anchor": a, "center": [round(float(t),4) for t in v[a]], "radius": r, "seg": sgi})
    eye_z = float(bh("eye.L")[2]); head_y = float(bh("head")[1])
    bands = {"shortsTop": round(navel_z - 0.065, 4), "shortsHem": round(crotch_z - 0.09, 4),
             "hairTop": round(eye_z + 0.045, 4), "hairBack": round(eye_z - (0.06 if sex == "female" else 0.03), 4), "hairBackY": round(head_y + 0.01, 4)}
    if sex == "female":
        chest = float(bh("spine01")[2]); bands.update(topLow=round(chest - 0.11, 4), topHigh=round(chest + 0.06, 4))
    return areas, bands

# Binary: header JSON, then arrays. Positions int16 at 0.1 mm; deltas int8 with a scale per target.
blobs = []; meta = {"vertices": int(len(dom)), "faces": int(len(faces)), "segments": SEGS, "targets": [t[0] for t in TARGETS], "sexes": {},
        "source": "Anny body model (NAVER Corp., Apache-2.0 code, CC0 MakeHuman data), baked by tooling/bake-anny-body.py"}
def add(arr, kind):
    off = sum(len(b) for b in blobs); data = arr.tobytes(); blobs.append(data + b"\0" * ((-len(data)) % 4)); return {"offset": off, "kind": kind}
meta["index"] = add(faces.astype(np.uint16).ravel(), "uint16")
meta["segment"] = add(seg, "uint8")
for sex in ("female","male"):
    base, bones, deltas = out[sex]
    areas, bands = regions(sex)
    s = {"base": add(np.round(base*10000).astype(np.int16).ravel(), "int16:0.0001"), "targets": {}}
    for name in meta["targets"]:
        d = deltas[name]; sc = max(np.abs(d).max(), 1e-6) / 127
        s["targets"][name] = {**add(np.round(d/sc).astype(np.int8).ravel(), "int8"), "scale": float(sc)}
    s["areas"] = areas; s["bands"] = bands
    meta["sexes"][sex] = s
    print(sex, [(a["area"], a["center"]) for a in areas], bands)
head = json.dumps(meta).encode(); head += b" " * ((-len(head)) % 4)
blob = struct.pack("<I", len(head)) + head + b"".join(blobs)
open(sys.argv[-1], "wb").write(blob)
if "--ts" in sys.argv:
    import base64, pathlib
    b = base64.b64encode(blob).decode(); lines = [b[i:i + 120] for i in range(0, len(b), 120)]
    out = pathlib.Path(__file__).resolve().parent.parent / "features/zone-b/patient/body3d/bodyData.ts"
    out.write_text("""/**
 * Generated by tooling/bake-anny-body.py. Do not edit by hand.
 * Body shapes from the Anny model (NAVER Corp., Apache License 2.0); its MakeHuman-derived body data is CC0 1.0.
 * Decoded only when the injection screen shows the 3D body.
 */
export const BODY_BIN_BASE64 = [
""" + "\n".join(f'  "{l}",' for l in lines) + '\n].join("");\n')
print("bytes", len(blob))
