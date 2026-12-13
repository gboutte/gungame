// Converts Quaternius' "Ultimate Gun Pack" (CC0) OBJ files into one compact JSON
// used by src/client/models.ts. Run: node scripts/obj2weapons.mjs "<pack>/OBJ" ["<toon kit>/Guns/OBJ"]
// Output frame: barrel toward +Z, Y up, origin at the grip, units in metres.
// With the second argument, also converts the frag grenade of Quaternius' "Toon Shooter Game Kit" (CC0)
// into src/client/assets/grenade.json (Y up, origin at the centre of the body, units in metres).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const src = process.argv[2];
const toonSrc = process.argv[3];
if (!src) { console.error("usage: node scripts/obj2weapons.mjs <OBJ dir>"); process.exit(1); }

// files: OBJ parts merged together (with an optional offset in source units).
// length: real length in metres. grip: where the hand is, as a fraction of the length from the rear
// (z) and of the height from the bottom (y).
const WEAPONS = {
  pistol: { files: ["Pistol_1"], length: 0.22, grip: [0.22, 0.75] },
  revolver: { files: ["Revolver_2"], length: 0.3, grip: [0.15, 0.75] },
  smg: { files: ["SubmachineGun_1"], length: 0.42, grip: [0.3, 0.68] },
  shotgun: { files: ["Shotgun_1"], length: 1.0, grip: [0.3, 0.7] },
  ar: { files: ["AssaultRifle_1"], length: 0.88, grip: [0.3, 0.72] },
  burst: { files: ["Bullpup_1"], length: 0.75, grip: [0.55, 0.68] },
  lmg: { files: ["AssaultRifle2_1"], length: 1.0, grip: [0.36, 0.68] },
  sniper: { files: ["SniperRifle_1"], length: 1.15, grip: [0.36, 0.62] },
  deagle: { files: ["Pistol_5"], length: 0.27, grip: [0.22, 0.75] },
  knife: { files: ["Accessories/Bayonet"], length: 0.3, grip: [0.15, 0.5] },
};

function parse(file, off = [0, 0, 0], dir = src) {
  const txt = readFileSync(join(dir, file + ".obj"), "utf8");
  const v = [];
  const tris = []; // [a, b, c, material]
  let mat = "Black";
  for (const line of txt.split("\n")) {
    const t = line.trim().split(/\s+/);
    if (t[0] === "v") v.push([+t[1] + off[0], +t[2] + off[1], +t[3] + off[2]]);
    else if (t[0] === "usemtl") mat = t[1];
    else if (t[0] === "f") {
      const idx = t.slice(1).map((s) => parseInt(s, 10) - 1);
      for (let i = 1; i < idx.length - 1; i++) tris.push([idx[0], idx[i], idx[i + 1], mat]);
    }
  }
  return { v, tris };
}

const out = {};
for (const [id, cfg] of Object.entries(WEAPONS)) {
  const verts = [];
  const tris = [];
  for (const f of cfg.files) {
    const [name, off] = Array.isArray(f) ? f : [f, undefined];
    const { v, tris: t } = parse(name, off);
    const base = verts.length;
    verts.push(...v);
    for (const [a, b, c, m] of t) tris.push([a + base, b + base, c + base, m]);
  }
  // source: +X forward, +Y up. Game: +Z forward. (x, y, z) -> (-z, y, x)
  const p = verts.map(([x, y, z]) => [-z, y, x]);
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (const q of p) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], q[i]); max[i] = Math.max(max[i], q[i]); }
  const s = cfg.length / (max[2] - min[2]);
  const ox = (min[0] + max[0]) / 2;
  const oy = min[1] + (max[1] - min[1]) * cfg.grip[1];
  const oz = min[2] + (max[2] - min[2]) * cfg.grip[0];
  const pos = [];
  for (const [x, y, z] of p) pos.push(Math.round((x - ox) * s * 1e4), Math.round((y - oy) * s * 1e4), Math.round((z - oz) * s * 1e4));
  const mats = [];
  const idx = [];
  const mi = [];
  for (const [a, b, c, m] of tris) {
    let k = mats.indexOf(m);
    if (k < 0) { k = mats.length; mats.push(m); }
    idx.push(a, c, b); // flip winding: OBJ is right-handed, Babylon left-handed
    mi.push(k);
  }
  // muzzle: average height of the frontmost vertices
  const zMax = (max[2] - oz) * s;
  let my = 0, n = 0;
  for (let i = 0; i < pos.length; i += 3) if (pos[i + 2] / 1e4 > zMax - 0.01) { my += pos[i + 1] / 1e4; n++; }
  // sight line height: centre of the scope glass if any, else the highest point (iron sights: the tip of
  // the sights sits exactly on the crosshair, so a shot lands where the sights point)
  const zMin = (min[2] - oz) * s;
  let sy = -1e9;
  const glass = mats.indexOf("Glass");
  if (glass >= 0) {
    let a = 0, b = 0;
    tris.forEach(([x, y, z, m], t) => { if (m === "Glass") for (const vi of [x, y, z]) { a += pos[vi * 3 + 1] / 1e4; b++; } });
    sy = a / b;
  } else {
    for (let i = 0; i < pos.length; i += 3) sy = Math.max(sy, pos[i + 1] / 1e4);
  }
  out[id] = {
    p: pos, i: idx, m: mi, mats, muzzle: [0, +(my / n).toFixed(4), +zMax.toFixed(4)],
    sightY: +sy.toFixed(4), zMin: +zMin.toFixed(4),
  };
  console.log(id.padEnd(9), `${tris.length} tris`, mats.join(","));
}
writeFileSync(new URL("../src/client/assets/weapons.json", import.meta.url), JSON.stringify(out));
console.log("written", JSON.stringify(out).length, "bytes");

if (toonSrc) {
  // frag grenade: 0.13 m tall (body + fuse), centred on the body (its "Green" material)
  const { v, tris } = parse("Grenade", undefined, toonSrc);
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (const q of v) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], q[i]); max[i] = Math.max(max[i], q[i]); }
  const bmin = [1e9, 1e9, 1e9], bmax = [-1e9, -1e9, -1e9];
  for (const [a, b, c, m] of tris) if (m === "Green") for (const vi of [a, b, c]) for (let i = 0; i < 3; i++) {
    bmin[i] = Math.min(bmin[i], v[vi][i]); bmax[i] = Math.max(bmax[i], v[vi][i]);
  }
  const s = 0.13 / (max[1] - min[1]);
  const o = [0, 1, 2].map((i) => (bmin[i] + bmax[i]) / 2);
  const p = [];
  for (const q of v) for (let i = 0; i < 3; i++) p.push(Math.round((q[i] - o[i]) * s * 1e4));
  const mats = [], idx = [], mi = [];
  for (const [a, b, c, m] of tris) {
    let k = mats.indexOf(m);
    if (k < 0) { k = mats.length; mats.push(m); }
    idx.push(a, c, b); // flip winding, as above
    mi.push(k);
  }
  const g = { p, i: idx, m: mi, mats };
  writeFileSync(new URL("../src/client/assets/grenade.json", import.meta.url), JSON.stringify(g));
  console.log("grenade  ", `${tris.length} tris`, mats.join(","), "written", JSON.stringify(g).length, "bytes");
}
