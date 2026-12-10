// Low-poly weapon models made of boxes. Gun points toward +Z, origin at the grip.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { Material } from "@babylonjs/core/Materials/material";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { WEAPONS, type WeaponDef } from "../shared/weapons";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";

type Part = [x: number, y: number, z: number, sx: number, sy: number, sz: number, c: "m" | "a" | "k"];

// m = main color, a = accent, k = black
const SHAPES: Record<string, Part[]> = {
  pistol: [
    [0, 0.05, 0.08, 0.05, 0.07, 0.24, "m"],
    [0, -0.04, 0.0, 0.045, 0.12, 0.06, "a"],
    [0, 0.06, 0.21, 0.025, 0.025, 0.04, "k"],
  ],
  revolver: [
    [0, 0.05, 0.16, 0.035, 0.035, 0.3, "a"],
    [0, 0.04, 0.03, 0.07, 0.07, 0.08, "a"],
    [0, -0.05, -0.03, 0.045, 0.13, 0.06, "m"],
  ],
  smg: [
    [0, 0.05, 0.08, 0.06, 0.09, 0.32, "m"],
    [0, 0.05, 0.28, 0.03, 0.03, 0.1, "k"],
    [0, -0.07, 0.12, 0.035, 0.16, 0.05, "a"],
    [0, -0.04, -0.02, 0.045, 0.1, 0.05, "m"],
  ],
  shotgun: [
    [0, 0.06, 0.25, 0.045, 0.045, 0.6, "k"],
    [0, 0.02, 0.28, 0.06, 0.05, 0.22, "m"],
    [0, 0.03, -0.05, 0.06, 0.09, 0.2, "k"],
    [0, -0.01, -0.22, 0.055, 0.12, 0.22, "m"],
  ],
  ar: [
    [0, 0.05, 0.12, 0.06, 0.09, 0.45, "m"],
    [0, 0.06, 0.42, 0.03, 0.03, 0.2, "a"],
    [0, -0.08, 0.14, 0.04, 0.16, 0.07, "a"],
    [0, -0.05, -0.02, 0.045, 0.11, 0.05, "a"],
    [0, 0.03, -0.2, 0.05, 0.1, 0.18, "m"],
    [0, 0.12, 0.1, 0.02, 0.04, 0.12, "a"],
  ],
  burst: [
    [0, 0.05, 0.1, 0.07, 0.11, 0.5, "m"],
    [0, 0.06, 0.4, 0.03, 0.03, 0.14, "a"],
    [0, 0.13, 0.12, 0.04, 0.04, 0.16, "a"],
    [0, -0.05, -0.04, 0.045, 0.1, 0.05, "a"],
    [0, -0.07, -0.16, 0.04, 0.14, 0.06, "a"],
  ],
  lmg: [
    [0, 0.05, 0.12, 0.08, 0.11, 0.55, "m"],
    [0, 0.06, 0.48, 0.035, 0.035, 0.28, "k"],
    [0.07, -0.02, 0.12, 0.08, 0.13, 0.14, "a"],
    [0, -0.05, -0.04, 0.045, 0.1, 0.05, "m"],
    [0, 0.03, -0.24, 0.06, 0.11, 0.2, "m"],
  ],
  sniper: [
    [0, 0.05, 0.15, 0.055, 0.08, 0.55, "m"],
    [0, 0.06, 0.58, 0.025, 0.025, 0.35, "k"],
    [0, 0.14, 0.12, 0.045, 0.045, 0.28, "a"],
    [0, -0.05, -0.02, 0.045, 0.1, 0.05, "a"],
    [0, 0.02, -0.25, 0.055, 0.12, 0.25, "m"],
  ],
  deagle: [
    [0, 0.06, 0.1, 0.055, 0.08, 0.3, "m"],
    [0, -0.04, 0.0, 0.05, 0.13, 0.065, "a"],
    [0, 0.11, 0.2, 0.02, 0.02, 0.03, "a"],
  ],
  knife: [
    [0, 0.0, 0.0, 0.035, 0.035, 0.12, "a"],
    [0, 0.01, 0.15, 0.008, 0.05, 0.2, "m"],
    [0, 0.0, 0.06, 0.05, 0.06, 0.015, "a"],
  ],
};

// ----------------------------------------------------------------- asset models
// Low-poly guns from Quaternius' "Ultimate Gun Pack" (CC0), converted by scripts/obj2weapons.mjs.
interface AssetGun { p: number[]; i: number[]; m: number[]; mats: string[]; muzzle: [number, number, number]; sightY: number; zMin: number }
// The JSON files (~80 KB gzip) live in their own chunk, fetched as soon as this module loads (app start).
// Until they arrive, the box models below stand in (caches are keyed on it, nothing stale is kept).
interface AssetMesh { p: number[]; i: number[]; m: number[]; mats: string[] }
let assets: Record<string, AssetGun> | null = null;
let grenadeAsset: AssetMesh | null = null;
/** Resolves once the weapon and grenade models are loaded (never rejects: falls back to box models). */
export const weaponAssetsReady: Promise<void> = Promise.all([
  import("./assets/weapons.json?raw"), import("./assets/grenade.json?raw"),
]).then(([w, g]) => {
  assets = JSON.parse(w.default) as Record<string, AssetGun>;
  grenadeAsset = JSON.parse(g.default) as AssetMesh;
}, (e) => console.warn("weapon models not loaded, using box models", e));
function asset(id: string): AssetGun | undefined {
  return assets?.[id];
}

/** Toggled by the lab page to compare with the old box models. */
export const modelStyle = { assets: true };

// Art-directed palette for the pack's material names (sRGB).
const PALETTE: Record<string, string> = {
  Black: "#2a2c31", Black2: "#1e1f23", DarkMetal: "#3d4047", Metal: "#585c64", Grey: "#6c7078",
  LightMetal: "#8b9099", LightMetal2: "#c3c8cf", Glass: "#24486b", Wood: "#a8744a", DarkWood: "#7c5034",
  Green: "#5d6e45", DarkGreen: "#414d31", DarkGrey: "#4b4e55",
};

function matColor(name: string, w: WeaponDef): Color3 {
  if (name.startsWith("Main")) {
    const c = Color3.FromHexString(w.color);
    return name === "MainDark" ? c.scale(0.72) : name === "MainLight" ? Color3.Lerp(c, Color3.White(), 0.18) : c;
  }
  return Color3.FromHexString(PALETTE[name] ?? "#555555");
}

function buildAssetMesh(scene: Scene, name: string, a: Pick<AssetGun, "p" | "i" | "m">, cols: Color3[], scale: number): Mesh {
  const nTri = a.i.length / 3;
  const pos = new Float32Array(nTri * 9);
  const nor = new Float32Array(nTri * 9);
  const col = new Float32Array(nTri * 12);
  const k = scale / 1e4;
  for (let t = 0; t < nTri; t++) {
    const v: number[] = [];
    for (let j = 0; j < 3; j++) {
      const vi = a.i[t * 3 + j] * 3;
      v.push(a.p[vi] * k, a.p[vi + 1] * k, a.p[vi + 2] * k);
    }
    // flat face normal (left-handed winding)
    const ux = v[3] - v[0], uy = v[4] - v[1], uz = v[5] - v[2];
    const wx = v[6] - v[0], wy = v[7] - v[1], wz = v[8] - v[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= -l; ny /= -l; nz /= -l;
    const c = cols[a.m[t]];
    for (let j = 0; j < 3; j++) {
      pos.set(v.slice(j * 3, j * 3 + 3), t * 9 + j * 3);
      nor.set([nx, ny, nz], t * 9 + j * 3);
      col.set([c.r, c.g, c.b, 1], t * 12 + j * 4);
    }
  }
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = nor;
  vd.colors = col;
  vd.indices = Array.from({ length: nTri * 3 }, (_, i) => i);
  const m = new Mesh(name, scene);
  vd.applyToMesh(m);
  return m;
}

// Frag grenade from Quaternius' "Toon Shooter Game Kit" (CC0), 820 triangles, 0.13 m tall, centred on
// its body. One hidden source per scene: callers make instances (world) or clones (first person).
const grenadeSources = new WeakMap<Scene, Mesh>();
export function grenadeSource(scene: Scene, material: Material): Mesh {
  let m = grenadeSources.get(scene);
  if (!m) {
    const g = grenadeAsset;
    if (g) m = buildAssetMesh(scene, "grenadeSrc", g, g.mats.map((n) => Color3.FromHexString(PALETTE[n] ?? "#555555")), 1);
    else { // fallback while the asset is not loaded (the game waits for it, the lab may not)
      m = CreateIcoSphere("grenadeSrc", { radius: 0.045, subdivisions: 1 }, scene);
      colorize(m, Color3.FromHexString(PALETTE.Green));
    }
    m.material = material;
    m.isPickable = false;
    m.isVisible = false;
    if (g) grenadeSources.set(scene, m); // the fallback is not cached: the real model replaces it once loaded
  }
  return m;
}

/** Sight line height and rear end of the gun (local frame), used to frame aim-down-sights. */
export function sightInfo(id: string): { y: number; zMin: number } {
  const a = modelStyle.assets ? asset(id) : undefined;
  if (a) return { y: a.sightY, zMin: a.zMin };
  return { y: 0.105, zMin: -0.36 };
}

/** Lowest point of the gun around depth z (local frame): where a support hand can hold it. */
export function bottomAt(id: string, z: number): number {
  const a = modelStyle.assets ? asset(id) : undefined;
  if (!a) return -0.02;
  // low-poly faces are long: intersect every triangle edge with the plane at depth z
  let y = Infinity;
  const P = a.p, I = a.i, zz = z * 1e4;
  for (let t = 0; t < I.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const p = I[t + e] * 3, q = I[t + ((e + 1) % 3)] * 3;
      const z1 = P[p + 2], z2 = P[q + 2];
      if ((z1 - zz) * (z2 - zz) > 0 || z1 === z2) continue;
      const k = (zz - z1) / (z2 - z1);
      y = Math.min(y, (P[p + 1] + (P[q + 1] - P[p + 1]) * k) / 1e4);
    }
  }
  return y === Infinity ? -0.02 : y;
}

/** Barrel tip in the weapon's local frame, used to place the muzzle flash. */
export function muzzlePos(id: string): [number, number, number] {
  const a = modelStyle.assets ? asset(id) : undefined;
  if (a) return a.muzzle;
  let z = 0;
  for (const p of SHAPES[id] ?? []) z = Math.max(z, p[2] + p[5] / 2);
  return [0, 0.06, z];
}

function colorize(mesh: Mesh, c: Color3) {
  const n = mesh.getTotalVertices();
  const colors = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    colors[i * 4] = c.r; colors[i * 4 + 1] = c.g; colors[i * 4 + 2] = c.b; colors[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
}

// One hidden source mesh per (weapon, scale, style, golden) and per scene. Weapons change at every kill, so
// what callers get is a clone sharing the source's geometry: no vertex buffers are built during a fight.
const sources = new WeakMap<Scene, Map<string, Mesh>>();

/**
 * golden: the gold variant shown on the last rung of the ladder (same geometry, gold vertex colours).
 * Use it with goldMaterial(scene), e.g. buildWeaponMesh(scene, level, goldMaterial(scene), scale, true).
 */
export function buildWeaponMesh(scene: Scene, level: number, material: Material, scale = 1, golden = false): Mesh {
  let cache = sources.get(scene);
  if (!cache) sources.set(scene, (cache = new Map()));
  const key = `${level}|${scale}|${modelStyle.assets && !!assets}|${golden}`;
  let src = cache.get(key);
  if (!src) {
    src = createWeaponMesh(scene, level, material, scale, golden);
    src.setEnabled(false);
    cache.set(key, src);
  }
  const m = src.clone(src.name);
  m.material = material;
  m.setEnabled(true);
  return m;
}

/** Builds every weapon once (normal and golden), so the first kill of a match does not pay for it. */
export function prewarmWeapons(scene: Scene, material: Material, scales: number[]) {
  for (let level = 0; level < WEAPONS.length; level++) {
    for (const s of scales) {
      buildWeaponMesh(scene, level, material, s).dispose();
      buildWeaponMesh(scene, level, goldMaterial(scene), s, true).dispose();
    }
  }
}

// ----------------------------------------------------------------- golden weapon
// Gold ramp by brightness: black parts become dark bronze, light metal becomes bright gold.
const GOLD_DARK = new Color3(0.32, 0.2, 0.05);
const GOLD_LIGHT = new Color3(1, 0.86, 0.45);
function gold(c: Color3): Color3 {
  const l = Math.sqrt(0.3 * c.r + 0.59 * c.g + 0.11 * c.b);
  return Color3.Lerp(GOLD_DARK, GOLD_LIGHT, Math.min(1, l * 1.45));
}

const goldMats = new WeakMap<Scene, StandardMaterial>();
/**
 * Shared material of golden weapons (one per scene, created on first use, i.e. at prewarm): strong warm
 * specular. animateGold() makes it glint; call it once per frame from one place (the first-person view).
 */
export function goldMaterial(scene: Scene): StandardMaterial {
  let m = goldMats.get(scene);
  if (!m) {
    m = new StandardMaterial("goldMat", scene);
    m.specularColor = new Color3(1, 0.85, 0.5);
    m.specularPower = 24;
    m.emissiveColor = new Color3(0.12, 0.08, 0.02);
    goldMats.set(scene, m);
  }
  return m;
}

/** Cheap animated shine: a short warm glint every ~2.4 s on top of a faint glow. No allocation. */
export function animateGold(scene: Scene, t: number) {
  const m = goldMats.get(scene);
  if (!m) return;
  const g = Math.pow(Math.max(0, Math.sin(t * 2.6)), 24);
  m.emissiveColor.set(0.12 + g * 0.42, 0.08 + g * 0.34, 0.02 + g * 0.14);
}

function createWeaponMesh(scene: Scene, level: number, material: Material, scale: number, golden: boolean): Mesh {
  const w = WEAPONS[level];
  const a = modelStyle.assets ? asset(w.id) : undefined;
  if (a) {
    const cols = a.mats.map((n) => (golden && n !== "Glass" ? gold(matColor(n, w)) : matColor(n, w)));
    const m = buildAssetMesh(scene, `weapon_${w.id}`, a, cols, scale);
    m.material = material;
    m.isPickable = false;
    return m;
  }
  const cols = { m: Color3.FromHexString(w.color), a: Color3.FromHexString(w.accent), k: new Color3(0.08, 0.08, 0.09) };
  if (golden) { cols.m = gold(cols.m); cols.a = gold(cols.a); cols.k = gold(cols.k); }
  const parts: Mesh[] = [];
  for (const [x, y, z, sx, sy, sz, c] of SHAPES[w.id]) {
    const b = CreateBox("wp", { width: sx * scale, height: sy * scale, depth: sz * scale }, scene);
    b.position.set(x * scale, y * scale, z * scale);
    colorize(b, cols[c]);
    parts.push(b);
  }
  const m = Mesh.MergeMeshes(parts, true, true)!;
  m.name = `weapon_${w.id}`;
  m.material = material;
  m.isPickable = false;
  return m;
}
