// Prepares Quaternius' "Toon Shooter Game Kit" (CC0) characters for the game:
// removes the 14 guns attached to the right hand, keeps only the animations we use,
// drops unused buffer data and writes one compact .glb per character.
// Run: node scripts/prep-characters.mjs "<kit>/Characters/glTF"
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const src = process.argv[2];
if (!src) { console.error("usage: node scripts/prep-characters.mjs <glTF dir>"); process.exit(1); }

const CHARACTERS = ["Character_Soldier", "Character_Enemy", "Character_Hazmat"];
const KEEP_ANIMS = new Set(["Idle", "Idle_Shoot", "Run_Gun", "Run_Shoot", "Walk", "Walk_Shoot", "Jump_Idle", "Death", "HitReact"]);
const outDir = new URL("../src/client/assets/characters/", import.meta.url);
mkdirSync(outDir, { recursive: true });

for (const name of CHARACTERS) {
  const g = JSON.parse(readFileSync(join(src, name + ".gltf"), "utf8"));
  const bin = Buffer.from(g.buffers[0].uri.split(",")[1], "base64");

  // 1. detach the guns held in the right hand
  const guns = new Set();
  g.nodes.forEach((n) => {
    if (n.name === "Index1.R") {
      for (const c of n.children ?? []) if (g.nodes[c].mesh !== undefined) guns.add(c);
      n.children = (n.children ?? []).filter((c) => !guns.has(c));
      if (!n.children.length) delete n.children;
    }
  });
  for (const i of guns) delete g.nodes[i].mesh; // keep the node (indices stay valid), drop its mesh

  // 2. keep only the animations we use
  g.animations = g.animations.filter((a) => KEEP_ANIMS.has(a.name));

  // 3. collect the accessors still referenced
  const used = new Set();
  const usedMeshes = new Set(g.nodes.filter((n) => n.mesh !== undefined).map((n) => n.mesh));
  for (const mi of usedMeshes) for (const p of g.meshes[mi].primitives) {
    used.add(p.indices);
    for (const a of Object.values(p.attributes)) used.add(a);
  }
  for (const s of g.skins ?? []) if (s.inverseBindMatrices !== undefined) used.add(s.inverseBindMatrices);
  for (const a of g.animations) for (const s of a.samplers) { used.add(s.input); used.add(s.output); }

  // 4. rebuild: one bufferView per used accessor, packed in a new buffer
  const chunks = [];
  let offset = 0;
  const views = [];
  const accMap = new Map();
  const accessors = [];
  for (const ai of [...used].sort((a, b) => a - b)) {
    const acc = g.accessors[ai];
    const bv = g.bufferViews[acc.bufferView];
    const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const compSize = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[acc.componentType];
    const nComp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
    const elem = compSize * nComp;
    const stride = bv.byteStride ?? elem;
    const data = Buffer.alloc(elem * acc.count);
    for (let i = 0; i < acc.count; i++) bin.copy(data, i * elem, start + i * stride, start + i * stride + elem);
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    const view = { buffer: 0, byteOffset: offset, byteLength: data.length };
    if (bv.target) view.target = bv.target;
    views.push(view);
    chunks.push(data);
    offset += data.length;
    accMap.set(ai, accessors.length);
    accessors.push({ ...acc, bufferView: views.length - 1, byteOffset: undefined });
  }
  const remap = (i) => accMap.get(i);
  const meshMap = new Map();
  const meshes = [];
  for (const mi of [...usedMeshes].sort((a, b) => a - b)) {
    const m = g.meshes[mi];
    meshMap.set(mi, meshes.length);
    meshes.push({ ...m, primitives: m.primitives.map((p) => ({
      ...p, indices: remap(p.indices),
      attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, remap(v)])),
    })) });
  }
  for (const n of g.nodes) if (n.mesh !== undefined) n.mesh = meshMap.get(n.mesh);
  for (const s of g.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = remap(s.inverseBindMatrices);
  for (const a of g.animations) for (const s of a.samplers) { s.input = remap(s.input); s.output = remap(s.output); }
  g.accessors = accessors;
  g.bufferViews = views;
  g.meshes = meshes;
  const body = Buffer.concat(chunks);
  g.buffers = [{ byteLength: body.length }];

  // 5. write GLB
  let json = Buffer.from(JSON.stringify(g));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const binPad = Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + binPad.length, 8);
  const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  const glb = Buffer.concat([header, ch(json.length, 0x4e4f534a), json, ch(binPad.length, 0x004e4942), binPad]);
  const file = name.replace("Character_", "").toLowerCase() + ".glb";
  writeFileSync(new URL(file, outDir), glb);
  const tris = meshes.reduce((s, m) => s + m.primitives.reduce((t, p) => t + accessors[p.indices].count / 3, 0), 0);
  console.log(file.padEnd(12), `${(glb.length / 1024).toFixed(0)} KB`, `${tris} tris`, g.animations.map((a) => a.name).join(","));
}
