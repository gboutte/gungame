// Prepares a custom avatar (a Blender export from the same avatar tool: ~30k to 50k vertices, 2048 px atlas,
// about 3 MB) for the game. One entry of AVATARS per character; what differs between them is listed there.
// - renames the bones the way client/retarget.ts expects them (Unity-like humanoid names) when the export
//   uses others (Mixamo-like: LeftArm, LeftForeArm, LeftUpLeg...)
// - drops its placeholder clips (the game retargets the kit's clips onto it at load time, see
//   client/retarget.ts), the normal and surface maps, the tangents and the specular extension
// - welds and simplifies the mesh down to the kit's scale of detail
// - splits the faces drawn with the clothing that takes the player's colour into their own material
//   ("<Name>_Main"), and turns that clothing into a light grey in the atlas, so the game tints it like the
//   kit's "main" materials
// - bulks the body up (see `bulk`): every character shares the same hitboxes, sized for the kit's stocky
//   models, and a realistic build left most of them empty, so hits beside him looked like misses
// - atlas resized to 1024 px (JPEG), normals, UVs and weights quantized (KHR_mesh_quantization)
//
// The tools are not dependencies of the game. Install them anywhere and run the script from there:
//   mkdir /tmp/gltf-tools && cd /tmp/gltf-tools
//   npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
//   node <repo>/scripts/prep-avatar.mjs bastien <path>/Bastien.glb
//   node <repo>/scripts/prep-avatar.mjs theophile <path>/teto-Avatar.glb
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { statSync } from "node:fs";

const ATLAS = 1024;
const JPEG_QUALITY = 82;
const env = (k, d) => Number(process.env[k] ?? d);

/** Mixamo-like bone names to the ones client/retarget.ts reads. */
const MIXAMO = { Spine1: "Chest", Spine2: "UpperChest" };
for (const s of ["Left", "Right"]) {
  Object.assign(MIXAMO, {
    [s + "Arm"]: s + "UpperArm", [s + "ForeArm"]: s + "LowerArm",
    [s + "UpLeg"]: s + "UpperLeg", [s + "Leg"]: s + "LowerLeg", [s + "ToeBase"]: s + "Toes",
  });
  for (const [from, to] of [["Thumb", "Thumb"], ["Index", "Index"], ["Middle", "Middle"], ["Ring", "Ring"], ["Pinky", "Little"]])
    ["Proximal", "Intermediate", "Distal"].forEach((part, i) => { MIXAMO[`${s}Hand${from}${i + 1}`] = s + to + part; });
}

const AVATARS = {
  bastien: {
    name: "Bastien",
    ratio: 0.15, // triangles kept
    // Bulk: how much each part grows, written into the mesh and the skeleton's rest pose (no scale on any
    // bone, so the animations and what the hands hold are untouched). The height stays the game's business.
    bulk: { width: 1.35, depth: 1.75, head: 1.7, arm: 1.35, hand: 1.25 },
    // the purple jacket takes the player's colour: hue around 265°, saturated
    tint: { pick: (r, g, b) => { const max = Math.max(r, g, b), min = Math.min(r, g, b); return b === max && max - min > 28 && r > g + 8 && (max - min) / max > 0.3; }, value: (r, g, b) => b, ref: 132 },
  },
  theophile: {
    name: "Theophile",
    bones: MIXAMO,
    // T-pose, and every bone's frame is the world's: the arms are lowered like Bastien's and the bones turned
    // the way client/retarget.ts reads them (see `repose`)
    repose: { arm: [0.48, -0.88, 0] },
    ratio: 0.085, // the source is twice as dense as Bastien's; this brings it to the same count
    bulk: { width: 1.35, depth: 1.75, head: 1.7, arm: 1.35, hand: 1.25 },
    // the dark hoodie takes the player's colour: its front and back, and its sleeves, are two blocks of the
    // atlas (u, v from the top left); the rest of the atlas is the face, the trousers and a white texel that
    // the shoes, hands and drawstrings use with vertex colours
    tint: { area: (u, v) => (u >= 0.516 && v < 0.405) || (u >= 0.594 && v >= 0.405 && v < 0.757), value: (r, g, b) => Math.max(r, g, b), ref: 0 },
  },
};

const [key, src] = process.argv.slice(2);
const A = AVATARS[key];
if (!A || !src) { console.error(`usage: node scripts/prep-avatar.mjs <${Object.keys(AVATARS).join("|")}> <export.glb>   (from a folder where the tools are installed)`); process.exit(1); }
const out = fileURLToPath(new URL(`../src/client/assets/characters/${key}.glb`, import.meta.url));
const RATIO = env("RATIO", A.ratio);
const ERROR = env("ERROR", 0.02); // simplification error limit (fraction of the mesh size)
const MAIN = A.name + "_Main";
const BULK = {
  width: env("WIDTH", A.bulk.width), // trunk, shoulders and legs, left to right
  depth: env("DEPTH", A.bulk.depth), // trunk and legs, front to back
  head: env("HEAD", A.bulk.head), // head, in every direction
  arm: env("ARM", A.bulk.arm), // arm thickness (their length is kept)
  hand: env("HAND", A.bulk.hand), // hands and fingers, in every direction
};

const req = createRequire(join(process.cwd(), "noop.js"));
const load = (name) => import(pathToFileURL(req.resolve(name)).href);
const { NodeIO } = await load("@gltf-transform/core");
const { KHRMaterialsSpecular, KHRMeshQuantization } = await load("@gltf-transform/extensions");
const { weld, simplify, prune, quantize } = await load("@gltf-transform/functions");
const { MeshoptSimplifier } = await load("meshoptimizer");
const sharp = (await load("sharp")).default;

const io = new NodeIO().registerExtensions([KHRMaterialsSpecular, KHRMeshQuantization]);
const doc = await io.read(src);
const root = doc.getRoot();
const count = () => {
  const v = new Set();
  let t = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { v.add(p.getAttribute("POSITION")); t += p.getIndices().getCount() / 3; }
  return `${[...v].reduce((s, a) => s + a.getCount(), 0)} vertices, ${t} triangles`;
};
console.log("source   ", (statSync(src).size / 1024).toFixed(0) + " KB,", count());

// 0. bone names
if (A.bones) for (const n of root.listNodes()) { const to = A.bones[n.getName()]; if (to) n.setName(to); }

// 0b. rest pose (`repose`): arms lowered, bone frames like a Blender export's. client/retarget.ts reads a bone's
// local y axis as the direction of the limb and a leg's local x axis as the knee's hinge; it reads the arms'
// rest pose as hanging down. The mesh follows the arms (linear blend skinning, the same as an animation would
// do), then the frames turn with no visible change.
if (A.repose) {
  const skin = root.listSkins()[0];
  const joints = skin.listJoints();
  const index = new Map(joints.map((j, i) => [j, i]));
  const byName = new Map(joints.map((j) => [j.getName(), j]));
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
  const scale = (a, k) => a.map((x) => x * k);
  const mulM = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]]; // 3x3 column-major
  const pos = joints.map((j) => { const w = j.getWorldMatrix(); return [w[12], w[13], w[14]]; });
  for (const j of joints) { const w = j.getWorldMatrix(); if (Math.abs(w[0] - 1) + Math.abs(w[5] - 1) + Math.abs(w[10] - 1) > 1e-3) throw new Error("repose expects bone frames aligned with the world: " + j.getName()); }
  const below = (j) => { const out = new Set([j]); for (const n of out) for (const c of n.listChildren()) if (index.has(c)) out.add(c); return out; };

  // arms: each one turns around the front-back axis through its shoulder joint, until it points like `arm`
  const turn = new Array(joints.length).fill(null); // per joint: [3x3 rotation, pivot]
  for (const [side, sx] of [["Left", 1], ["Right", -1]]) {
    const up = byName.get(side + "UpperArm"), low = byName.get(side + "LowerArm");
    const pivot = pos[index.get(up)], from = norm(sub(pos[index.get(low)], pivot)), to = norm([sx * A.repose.arm[0], A.repose.arm[1], A.repose.arm[2]]);
    const axis = norm(cross(from, to)), ang = Math.acos(Math.min(1, dot(from, to)));
    const c = Math.cos(ang), s1 = Math.sin(ang), [x, y, z] = axis, t = 1 - c;
    const R = [t * x * x + c, t * x * y + s1 * z, t * x * z - s1 * y, t * x * y - s1 * z, t * y * y + c, t * y * z + s1 * x, t * x * z + s1 * y, t * y * z - s1 * x, t * z * z + c];
    for (const n of below(up)) turn[index.get(n)] = [R, pivot];
  }
  const done = new Set();
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute("POSITION"), N = prim.getAttribute("NORMAL"), J = prim.getAttribute("JOINTS_0"), W = prim.getAttribute("WEIGHTS_0");
    if (done.has(P)) continue;
    done.add(P);
    for (let v = 0; v < P.getCount(); v++) {
      const p = P.getElement(v, []), n = N.getElement(v, []), js = J.getElement(v, []), ws = W.getElement(v, []);
      const total = ws.reduce((a, b) => a + b, 0);
      let q = [0, 0, 0], m = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const w = ws[k] / total, tr = turn[js[k]];
        if (!w) continue;
        q = add(q, scale(tr ? add(tr[1], mulM(tr[0], sub(p, tr[1]))) : p, w));
        m = add(m, scale(tr ? mulM(tr[0], n) : n, w));
      }
      P.setElement(v, q); N.setElement(v, norm(m));
    }
  }
  joints.forEach((j, i) => { const tr = turn[i]; if (tr) pos[i] = add(tr[1], mulM(tr[0], sub(pos[i], tr[1]))); });

  // frames: y towards the bone's child (the main one where there are several), x across: the world's x for
  // the trunk and legs (the knee's hinge), z backwards along the arms (fingers curl around it)
  const next = { Hips: "Spine", UpperChest: "Neck", LeftHand: "LeftMiddleProximal", RightHand: "RightMiddleProximal" };
  const frame = new Array(joints.length); // columns x, y, z
  joints.forEach((j, i) => {
    const kids = j.listChildren().filter((c) => index.has(c));
    const child = next[j.getName()] ? byName.get(next[j.getName()]) : kids[0];
    if (!child || j.getName() === "Head") { frame[i] = null; return; }
    const Y = norm(sub(pos[index.get(child)], pos[i]));
    if (/Shoulder|Arm|Hand|Thumb|Index|Middle|Ring|Little/.test(j.getName())) {
      const Z = norm(sub([0, 0, -1], scale(Y, -Y[2])));
      frame[i] = [cross(Y, Z), Y, Z];
    } else {
      const X = norm(sub([1, 0, 0], scale(Y, Y[0])));
      frame[i] = [X, Y, cross(X, Y)];
    }
  });
  const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const resolve = (i) => frame[i] ?? (j => { const p = j.getParentNode(); return p && index.has(p) ? resolve(index.get(p)) : I3; })(joints[i]);
  joints.forEach((_, i) => { if (!frame[i] && joints[i].getName() !== "Head") frame[i] = resolve(i); if (!frame[i]) frame[i] = I3; });
  // quaternion of a rotation given by its columns
  const quat = ([X, Y, Z]) => {
    const m00 = X[0], m11 = Y[1], m22 = Z[2], tr = m00 + m11 + m22;
    let q;
    if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; q = [(Y[2] - Z[1]) / S, (Z[0] - X[2]) / S, (X[1] - Y[0]) / S, 0.25 * S]; }
    else if (m00 > m11 && m00 > m22) { const S = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * S, (Y[0] + X[1]) / S, (Z[0] + X[2]) / S, (Y[2] - Z[1]) / S]; }
    else if (m11 > m22) { const S = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(Y[0] + X[1]) / S, 0.25 * S, (Z[1] + Y[2]) / S, (Z[0] - X[2]) / S]; }
    else { const S = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(Z[0] + X[2]) / S, (Z[1] + Y[2]) / S, 0.25 * S, (X[1] - Y[0]) / S]; }
    return norm(q);
  };
  const tmul = ([X, Y, Z], v) => [dot(X, v), dot(Y, v), dot(Z, v)]; // inverse rotation (transpose) times v
  const relRot = (P, C) => [tmul(P, C[0]), tmul(P, C[1]), tmul(P, C[2])]; // P^-1 C
  joints.forEach((j, i) => {
    const p = j.getParentNode(), pi = p ? index.get(p) : undefined;
    if (pi === undefined) { // the skeleton's root: its parent (if any) is left as it is, with no rotation
      if (p) { const w = p.getWorldMatrix(); if (Math.abs(w[0] - 1) + Math.abs(w[5] - 1) + Math.abs(w[10] - 1) > 1e-3) throw new Error("repose: rotated parent above the skeleton"); }
      j.setRotation(quat(frame[i]));
      const pw = p ? p.getWorldMatrix() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
      j.setTranslation(sub(pos[i], [pw[12], pw[13], pw[14]]));
    } else {
      j.setRotation(quat(relRot(frame[pi], frame[i])));
      j.setTranslation(tmul(frame[pi], sub(pos[i], pos[pi])));
    }
    j.setScale([1, 1, 1]);
  });
  skin.setSkeleton(null); // like Bastien's export: Babylon then takes the joints' common root itself
  const ibm = skin.getInverseBindMatrices();
  joints.forEach((j, i) => {
    const [X, Y, Z] = frame[i], t = tmul(frame[i], pos[i]).map((x) => -x);
    ibm.setElement(i, [X[0], Y[0], Z[0], 0, X[1], Y[1], Z[1], 0, X[2], Y[2], Z[2], 0, t[0], t[1], t[2], 1]);
  });
}

// 1. clips, maps and extension we do not use
for (const a of root.listAnimations()) a.dispose();
const mat = root.listMaterials()[0];
const atlasTex = mat.getBaseColorTexture();
mat.setNormalTexture(null).setMetallicRoughnessTexture(null).setExtension("KHR_materials_specular", null);
mat.setMetallicFactor(0).setRoughnessFactor(0.9).setName(A.name + "_Skin");
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.setAttribute("TANGENT", null);
for (const e of root.listExtensionsUsed()) if (e.extensionName === "KHR_materials_specular") e.dispose();

// 2. fewer triangles (vertices at a UV seam stay apart: the atlas patches keep their borders)
await MeshoptSimplifier.ready;
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: RATIO, error: ERROR }));

// ---- bulk
{
  const skin = root.listSkins()[0];
  const joints = skin.listJoints();
  const index = new Map(joints.map((j, i) => [j, i]));
  const world = joints.map((j) => j.getWorldMatrix()); // column-major 4x4
  const at = (m) => [m[12], m[13], m[14]];
  const mul3 = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
  const inv3 = (m) => {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
    return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
  };
  const transpose3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  const rot3 = (m) => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  // the mesh must sit in model space as it is (bind matrix = identity), which is how Blender exports it
  const ibm = skin.getInverseBindMatrices();
  joints.forEach((j, i) => {
    const b = ibm.getElement(i, []), w = world[i];
    for (let k = 0; k < 3; k++) {
      const x = w[k] * b[12] + w[4 + k] * b[13] + w[8 + k] * b[14] + w[12 + k];
      if (Math.abs(x) > 1e-3) throw new Error(`bind matrix of ${j.getName()} is not the identity`);
    }
  });
  // each joint's growth, a 3x3 in model space, around the joint
  const uniform = (k) => [k, 0, 0, 0, k, 0, 0, 0, k];
  const body = [BULK.width, 0, 0, 0, 1, 0, 0, 0, BULK.depth];
  const around = (axis, k) => { // k across the axis, 1 along it
    const l = Math.hypot(...axis), a = axis.map((v) => v / l), m = [];
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m.push((r === c ? k : 0) + (1 - k) * a[r] * a[c]);
    return m;
  };
  const growth = joints.map((j, i) => {
    const n = j.getName();
    if (n === "Head") return uniform(BULK.head);
    if (/Hand|Thumb|Index|Middle|Ring|Little/.test(n)) return uniform(BULK.hand);
    if (/(Upper|Lower)Arm/.test(n)) {
      const child = j.listChildren().find((c) => index.has(c));
      return around(sub3(at(world[index.get(child)]), at(world[i])), BULK.arm);
    }
    return body;
  });
  // where the joints go: each one follows the part it hangs from
  const moved = new Array(joints.length);
  const place = (i) => {
    if (moved[i]) return moved[i];
    const parent = index.get(joints[i].getParentNode());
    moved[i] = parent === undefined ? mul3(body, at(world[i])) : add3(place(parent), mul3(growth[parent], sub3(at(world[i]), at(world[parent]))));
    return moved[i];
  };
  joints.forEach((_, i) => place(i));
  // the mesh: every vertex follows its joints
  const normalGrowth = growth.map((m) => transpose3(inv3(m)));
  const done = new Set();
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute("POSITION"), nor = prim.getAttribute("NORMAL"), ji = prim.getAttribute("JOINTS_0"), wt = prim.getAttribute("WEIGHTS_0");
    if (done.has(pos)) continue;
    done.add(pos);
    for (let v = 0; v < pos.getCount(); v++) {
      const p = pos.getElement(v, []), n = nor.getElement(v, []), js = ji.getElement(v, []), ws = wt.getElement(v, []);
      const total = ws.reduce((a, b) => a + b, 0);
      let q = [0, 0, 0], m = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const w = ws[k] / total, j = js[k];
        if (!w) continue;
        const a = add3(moved[j], mul3(growth[j], sub3(p, at(world[j])))), b = mul3(normalGrowth[j], n);
        q = add3(q, a.map((x) => x * w)); m = add3(m, b.map((x) => x * w));
      }
      const l = Math.hypot(...m) || 1;
      pos.setElement(v, q); nor.setElement(v, m.map((x) => x / l));
    }
  }
  // the skeleton: same rotations, new places
  const before = new Map(joints.map((j, i) => [j, world[i]]));
  joints.forEach((j, i) => {
    const parent = j.getParentNode(), pw = parent ? before.get(parent) ?? parent.getWorldMatrix() : null;
    const from = parent ? (index.has(parent) ? moved[index.get(parent)] : at(pw)) : [0, 0, 0];
    j.setTranslation(pw ? mul3(inv3(rot3(pw)), sub3(moved[i], from)) : moved[i]);
  });
  joints.forEach((j, i) => {
    const w = j.getWorldMatrix(), r = inv3(rot3(w)), t = mul3(r, at(w)).map((x) => -x);
    ibm.setElement(i, [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, t[0], t[1], t[2], 1]);
  });
}

// 3. atlas: resized, the tinted cloth becomes a light grey (value kept: folds and darker hems stay)
const { data: px, info } = await sharp(Buffer.from(atlasTex.getImage())).resize(ATLAS, ATLAS).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const T = A.tint;
const picked = new Uint8Array(ATLAS * ATLAS); // texels of the tinted cloth
for (let i = 0; i < ATLAS * ATLAS; i++) {
  const r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2];
  picked[i] = (T.area ? T.area(((i % ATLAS) + 0.5) / ATLAS, (Math.floor(i / ATLAS) + 0.5) / ATLAS) : T.pick(r, g, b)) ? 1 : 0;
}
// the cloth's usual value maps to near white (`ref`: given, or the median of the cloth)
let ref = T.ref;
if (!ref) {
  const vals = [];
  for (let i = 0; i < ATLAS * ATLAS; i++) if (picked[i]) vals.push(T.value(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]));
  ref = vals.sort((x, y) => x - y)[vals.length >> 1];
  console.log("cloth     median value", ref);
}
const grey = Buffer.from(px);
for (let i = 0; i < ATLAS * ATLAS; i++) if (picked[i]) {
  const v = Math.min(255, Math.round((T.value(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]) / ref) * 240));
  grey[i * 3] = grey[i * 3 + 1] = grey[i * 3 + 2] = v;
}
atlasTex.setImage(await sharp(grey, { raw: { width: ATLAS, height: ATLAS, channels: 3 } }).jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer()).setMimeType("image/jpeg");
for (const t of root.listTextures()) if (t !== atlasTex) t.dispose();

// 4. faces drawn with that cloth get their own material: the one the game tints
const main = mat.clone().setName(MAIN);
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const uv = prim.getAttribute("TEXCOORD_0"), idx = prim.getIndices().getArray();
  const at = (i, o) => { uv.getElement(i, o); return o; };
  const a = [0, 0], b = [0, 0], c = [0, 0];
  const keep = [], tint = [];
  for (let i = 0; i < idx.length; i += 3) {
    at(idx[i], a); at(idx[i + 1], b); at(idx[i + 2], c);
    const u = (a[0] + b[0] + c[0]) / 3, v = (a[1] + b[1] + c[1]) / 3;
    const x = Math.min(ATLAS - 1, Math.max(0, Math.floor(u * ATLAS))), y = Math.min(ATLAS - 1, Math.max(0, Math.floor(v * ATLAS)));
    (picked[y * ATLAS + x] ? tint : keep).push(idx[i], idx[i + 1], idx[i + 2]);
  }
  const Arr = idx.constructor;
  prim.getIndices().setArray(new Arr(keep));
  const p2 = prim.clone().setMaterial(main).setIndices(doc.createAccessor().setType("SCALAR").setArray(new Arr(tint)).setBuffer(root.listBuffers()[0]));
  mesh.addPrimitive(p2);
  console.log("faces    ", keep.length / 3, "skin / other cloth,", tint.length / 3, "tinted cloth");
}

// 5. compact
// (positions stay floats: quantized ones would move the mesh's scale into the skin, and the game measures
// the model's height from the raw positions; no dedup: the two materials differ by name only)
await doc.transform(prune(), quantize({ pattern: /^(NORMAL|TEXCOORD|WEIGHTS)/, quantizeNormal: 10, quantizeTexcoord: 12 }), prune());
if (!root.listExtensionsUsed().some((e) => e.extensionName === "KHR_mesh_quantization")) doc.createExtension(KHRMeshQuantization).setRequired(true);
await io.write(out, doc);
console.log(`${key}.glb`, (statSync(out).size / 1024).toFixed(0) + " KB,", count(), `(atlas ${info.width} px)`);
