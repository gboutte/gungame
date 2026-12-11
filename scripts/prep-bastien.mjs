// Prepares the "Bastien" character (Blender export, 27k vertices, 2048 px atlas, 3.1 MB) for the game:
// - drops its two placeholder clips (the game retargets the kit's clips onto it at load time, see
//   client/retarget.ts), the normal and surface maps, the tangents and the specular extension
// - welds and simplifies the mesh down to the kit's scale of detail
// - splits the faces drawn with the purple cloth into their own material ("Bastien_Main"), and turns that
//   purple into a light grey in the atlas, so the game tints it with the player's colour like the kit's
//   "main" materials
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
