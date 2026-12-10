// Builds the static arena as a handful of merged, frozen meshes.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { MAP_BOXES, MAP_COLORS, type MapBox } from "../shared/map";

function paint(mesh: Mesh, hex: string, jitter = 0) {
  const c = Color3.FromHexString(hex);
  if (jitter) {
    const j = 1 + (Math.random() - 0.5) * jitter;
    c.r = Math.min(1, c.r * j); c.g = Math.min(1, c.g * j); c.b = Math.min(1, c.b * j);
  }
  const n = mesh.getTotalVertices();
  const colors = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    colors[i * 4] = c.r; colors[i * 4 + 1] = c.g; colors[i * 4 + 2] = c.b; colors[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
}

export function buildWorld(scene: Scene): { arena: Mesh; scenery: Mesh } {
  const parts: Mesh[] = [];
  const decor: Mesh[] = [];

  // Floor as concrete slabs with dark joints (visual only, the physics floor is one box).
  const tile = 4;
  const grout = CreateBox("grout", { width: 64, height: 0.2, depth: 64 }, scene);
  grout.position.y = -0.13;
  paint(grout, "#a8977a");
  parts.push(grout);
  for (let x = -32; x < 32; x += tile) {
    for (let z = -32; z < 32; z += tile) {
      const m = CreateBox("t", { width: tile - 0.06, height: 0.2, depth: tile - 0.06 }, scene);
      m.position.set(x + tile / 2, -0.1, z + tile / 2);
      const even = ((x + z) / tile) % 2 === 0;
      paint(m, even ? "#e9d9b4" : "#dfcca2", 0.04);
      parts.push(m);
    }
  }

  for (const b of MAP_BOXES.slice(1)) {
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    const m = CreateBox("b", { width: sx, height: sy, depth: sz }, scene);
    m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    paint(m, b.color, 0.06);
    parts.push(m);
    detail(b, (x, y, z, w, h, d, hex, rotY = 0, rotZ = 0) => {
      const p = CreateBox("d", { width: w, height: h, depth: d }, scene);
      p.position.set(x, y, z);
      p.rotation.set(0, rotY, rotZ);
      paint(p, hex, 0.03);
      parts.push(p);
    });
    // a darker cap on tall walls/containers gives a nice low-poly silhouette
    if (sy > 2 && (sx > 1.2 || sz > 1.2)) {
      const cap = CreateBox("c", { width: sx + 0.12, height: 0.18, depth: sz + 0.12 }, scene);
      cap.position.set(m.position.x, b.max[1] + 0.09, m.position.z);
      const c = Color3.FromHexString(b.color).scale(0.72);
      paint(cap, c.toHexString());
      parts.push(cap);
    }
  }

  // Scenery outside the walls: low-poly mountains & trees.
  const rand = mulberry32(7);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand() * 0.2;
    const r = 70 + rand() * 40;
    const h = 18 + rand() * 30;
    const m = CreateCylinder("mtn", { diameterTop: 0, diameterBottom: 30 + rand() * 30, height: h, tessellation: 5 }, scene);
    m.position.set(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r);
    m.rotation.y = rand() * Math.PI;
    paint(m, ["#7d8fb3", "#8fa1c4", "#6f80a6"][i % 3], 0.08);
    decor.push(m);
  }
  for (let i = 0; i < 40; i++) {
    const a = rand() * Math.PI * 2;
    const r = 38 + rand() * 22;
    const s = 0.8 + rand() * 0.8;
    const trunk = CreateCylinder("tr", { diameter: 0.5 * s, height: 2 * s, tessellation: 5 }, scene);
    trunk.position.set(Math.cos(a) * r, s, Math.sin(a) * r);
    paint(trunk, "#7a5232");
    const crown = CreateCylinder("cr", { diameterTop: 0, diameterBottom: 3.2 * s, height: 5 * s, tessellation: 6 }, scene);
    crown.position.set(trunk.position.x, 2 * s + 2.4 * s, trunk.position.z);
    paint(crown, ["#3f8f5a", "#4fa36a", "#2f7a4c"][i % 3], 0.1);
    decor.push(trunk, crown);
  }
  const ground = CreateBox("g", { width: 400, height: 1, depth: 400 }, scene);
  ground.position.y = -0.7;
  paint(ground, "#a7c47a");
  decor.push(ground);

  const mat = new StandardMaterial("worldMat", scene);
  mat.specularColor = new Color3(0.04, 0.04, 0.04);
  mat.diffuseColor = new Color3(1, 1, 1);
  mat.freeze();
  const merge = (list: Mesh[], name: string) => {
    const m = Mesh.MergeMeshes(list, true, true, undefined, false, false)!;
    m.name = name;
    m.material = mat;
    m.isPickable = false;
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
    return m;
  };
  const arena = merge(parts, "arena");
  arena.receiveShadows = true;
  const scenery = merge(decor, "scenery");

  scene.clearColor = new Color4(0.55, 0.78, 0.95, 1);
  scene.fogMode = 3; // FOGMODE_LINEAR
  scene.fogColor = new Color3(0.6, 0.8, 0.95);
  scene.fogStart = 60;
  scene.fogEnd = 160;

  return { arena, scenery };
}

// ------------------------------------------------------------------- box details
// Purely visual trims added around a collision box. They hug its faces (protruding a few cm at most),
// so what you see is what you collide with and what stops bullets.
type Add = (x: number, y: number, z: number, w: number, h: number, d: number, hex: string, rotY?: number, rotZ?: number) => void;

const shade = (hex: string, k: number) => {
  const c = Color3.FromHexString(hex);
  return new Color3(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k)).toHexString();
};

function detail(b: MapBox, add: Add) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  const C = MAP_COLORS;
  const P = 0.03; // protrusion

  if (C.containers.includes(b.color)) {
    // corrugated long sides, dark frame, lock bars on the doors
    const along = sx >= sz ? "x" : "z";
    const L = along === "x" ? sx : sz, T = along === "x" ? sz : sx;
    const rib = shade(b.color, 0.82);
    for (let u = -L / 2 + 0.35; u <= L / 2 - 0.3; u += 0.36) {
      for (const side of [-1, 1]) {
        if (along === "x") add(cx + u, cy, cz + side * (T / 2 + P / 2), 0.13, sy - 0.24, P, rib);
        else add(cx + side * (T / 2 + P / 2), cy, cz + u, P, sy - 0.24, 0.13, rib);
      }
    }
    const frame = shade(b.color, 0.55);
    add(cx, y1 - 0.06, cz, sx + 2 * P, 0.12, sz + 2 * P, frame);
    add(cx, y0 + 0.06, cz, sx + 2 * P, 0.12, sz + 2 * P, frame);
    for (const end of [-1, 1]) {
      for (const k of [-0.25, -0.08, 0.08, 0.25]) {
        if (along === "x") add(cx + end * (L / 2 + P / 2), cy, cz + k * T, P, sy - 0.3, 0.05, "#3a3d42");
        else add(cx + k * T, cy, cz + end * (L / 2 + P / 2), 0.05, sy - 0.3, P, "#3a3d42");
      }
    }
    return;
  }

  if (b.color === C.crate || b.color === C.crateDark) {
    // plank frame on every edge + a diagonal brace on the sides
    const e = 0.09, fr = shade(b.color, 0.72);
    for (const yy of [y0 + e / 2, y1 - e / 2]) {
      for (const zz of [z0 + e / 2 - P, z1 - e / 2 + P]) add(cx, yy, zz, sx + 2 * P, e, e, fr);
      for (const xx of [x0 + e / 2 - P, x1 - e / 2 + P]) add(xx, yy, cz, e, e, sz + 2 * P, fr);
    }
    for (const xx of [x0 + e / 2 - P, x1 - e / 2 + P]) for (const zz of [z0 + e / 2 - P, z1 - e / 2 + P]) add(xx, cy, zz, e, sy, e, fr);
    const diag = (len: number, h: number) => Math.hypot(len, h);
    const ang = (len: number, h: number) => Math.atan2(h, len);
    add(cx, cy, z1 + P / 2, diag(sx - 2 * e, sy - 2 * e), e * 0.8, P, fr, 0, ang(sx - 2 * e, sy - 2 * e));
    add(cx, cy, z0 - P / 2, diag(sx - 2 * e, sy - 2 * e), e * 0.8, P, fr, 0, -ang(sx - 2 * e, sy - 2 * e));
    add(x1 + P / 2, cy, cz, diag(sz - 2 * e, sy - 2 * e), e * 0.8, P, fr, Math.PI / 2, ang(sz - 2 * e, sy - 2 * e));
    add(x0 - P / 2, cy, cz, diag(sz - 2 * e, sy - 2 * e), e * 0.8, P, fr, Math.PI / 2, -ang(sz - 2 * e, sy - 2 * e));
    return;
  }

  if (b.color === C.outer || b.color === C.building) {
    // skirting + pilasters along the long faces
    const dark = shade(b.color, 0.7);
    add(cx, y0 + 0.17, cz, sx + 2 * P, 0.34, sz + 2 * P, dark);
    const along = sx >= sz ? "x" : "z";
    const L = along === "x" ? sx : sz, T = along === "x" ? sz : sx;
    const step = b.color === C.outer ? 8 : 2.75;
    const pil = shade(b.color, 0.88);
    for (let u = -L / 2 + step / 2; u < L / 2; u += step) {
      for (const side of [-1, 1]) {
        if (along === "x") add(cx + u, cy, cz + side * (T / 2 + 0.04), 0.45, sy, 0.08, pil);
        else add(cx + side * (T / 2 + 0.04), cy, cz + u, 0.08, sy, 0.45, pil);
      }
    }
    return;
  }

  if (b.color === C.platform || b.color === C.stairs) {
    // light nosing on the top edges: steps and ledges read clearly
    const nose = shade(b.color, 1.22), w = 0.08;
    add(cx, y1 + 0.005, z0 + w / 2, sx, 0.02, w, nose);
    add(cx, y1 + 0.005, z1 - w / 2, sx, 0.02, w, nose);
    add(x0 + w / 2, y1 + 0.005, cz, w, 0.02, sz, nose);
    add(x1 - w / 2, y1 + 0.005, cz, w, 0.02, sz, nose);
    if (b.color === C.platform) add(cx, y0 + 0.15, cz, sx + 2 * P, 0.3, sz + 2 * P, shade(b.color, 0.7));
    return;
  }

  if (b.color === C.pillar) {
    const d = shade(b.color, 0.7);
    add(cx, y0 + 0.2, cz, sx + 0.16, 0.4, sz + 0.16, d);
    add(cx, y1 - 0.15, cz, sx + 0.16, 0.3, sz + 0.16, d);
    return;
  }

  if (b.color === C.cover) {
    // painted concrete barrier: dark foot, light rounded-looking top
    add(cx, y0 + 0.08, cz, sx + 2 * P, 0.16, sz + 2 * P, "#5b5750");
    add(cx, y1 - 0.04, cz, sx + 2 * P, 0.08, sz + 2 * P, shade(b.color, 1.15));
  }
}

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
