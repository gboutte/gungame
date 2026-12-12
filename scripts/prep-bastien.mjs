// Prepares the "Bastien" character (Blender export, 27k vertices, 2048 px atlas, 3.1 MB) for the game:
// - drops its two placeholder clips (the game retargets the kit's clips onto it at load time, see
//   client/retarget.ts), the normal and surface maps, the tangents and the specular extension
// - welds and simplifies the mesh down to the kit's scale of detail
// - splits the faces drawn with the purple cloth into their own material ("Bastien_Main"), and turns that
//   purple into a light grey in the atlas, so the game tints it with the player's colour like the kit's
//   "main" materials
// - bulks the body up (see BULK below): every character shares the same hitboxes, sized for the kit's stocky
//   models, and a realistic build left most of them empty, so hits beside him looked like misses
// - atlas resized to 1024 px (JPEG), normals, UVs and weights quantized (KHR_mesh_quantization)
//
// The tools are not dependencies of the game. Install them anywhere and run the script from there:
//   mkdir /tmp/gltf-tools && cd /tmp/gltf-tools
//   npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
//   node <repo>/scripts/prep-bastien.mjs <path>/Bastien.glb
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { statSync } from "node:fs";

const src = process.argv[2];
if (!src) { console.error("usage: node scripts/prep-bastien.mjs <Bastien.glb>   (from a folder where the tools are installed)"); process.exit(1); }
const out = fileURLToPath(new URL("../src/client/assets/characters/bastien.glb", import.meta.url));

const RATIO = Number(process.env.RATIO ?? 0.15); // triangles kept
const ERROR = Number(process.env.ERROR ?? 0.02); // simplification error limit (fraction of the mesh size)
const ATLAS = 1024;
const JPEG_QUALITY = 82;
const MAIN = "Bastien_Main";
// Bulk: how much each part grows, written into the mesh and the skeleton's rest pose (no scale on any bone, so
// the animations and what the hands hold are untouched). The height stays the game's business (it fits it).
const BULK = {
  width: Number(process.env.WIDTH ?? 1.35), // trunk, shoulders and legs, left to right
  depth: Number(process.env.DEPTH ?? 1.75), // trunk and legs, front to back
  head: Number(process.env.HEAD ?? 1.7), // head, in every direction
  arm: Number(process.env.ARM ?? 1.35), // arm thickness (their length is kept)
  hand: Number(process.env.HAND ?? 1.25), // hands and fingers, in every direction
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

// 1. clips, maps and extension we do not use
for (const a of root.listAnimations()) a.dispose();
const mat = root.listMaterials()[0];
const atlasTex = mat.getBaseColorTexture();
mat.setNormalTexture(null).setMetallicRoughnessTexture(null).setExtension("KHR_materials_specular", null);
mat.setMetallicFactor(0).setRoughnessFactor(0.9).setName("Bastien_Skin");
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

// 3. atlas: resized, the purple cloth becomes a light grey (value kept: folds and darker hems stay)
const { data: px, info } = await sharp(Buffer.from(atlasTex.getImage())).resize(ATLAS, ATLAS).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const isPurple = (r, g, b) => {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return b === max && max - min > 28 && r > g + 8 && (max - min) / max > 0.3; // hue around 265°, saturated
};
const PURPLE_VALUE = 132; // blue channel of the main cloth: maps to near white
const purple = new Uint8Array(ATLAS * ATLAS);
for (let i = 0; i < ATLAS * ATLAS; i++) purple[i] = isPurple(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]) ? 1 : 0;
const grey = Buffer.from(px);
for (let i = 0; i < ATLAS * ATLAS; i++) if (purple[i]) {
  const v = Math.min(255, Math.round((px[i * 3 + 2] / PURPLE_VALUE) * 240));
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
    (purple[y * ATLAS + x] ? tint : keep).push(idx[i], idx[i + 1], idx[i + 2]);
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
console.log("bastien.glb", (statSync(out).size / 1024).toFixed(0) + " KB,", count(), `(atlas ${info.width} px)`);
