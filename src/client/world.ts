// Builds the static arena as a handful of merged, frozen meshes.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { MAP_BOXES } from "../shared/map";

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

  // Floor as tiles for a readable sense of speed (visual only, the physics floor is one box).
  const tile = 4;
  for (let x = -32; x < 32; x += tile) {
    for (let z = -32; z < 32; z += tile) {
      const m = CreateBox("t", { width: tile, height: 0.2, depth: tile }, scene);
      m.position.set(x + tile / 2, -0.1, z + tile / 2);
      const even = ((x + z) / tile) % 2 === 0;
      paint(m, even ? "#e9d9b4" : "#dfcca2", 0.03);
      parts.push(m);
    }
  }

  for (const b of MAP_BOXES.slice(1)) {
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    const m = CreateBox("b", { width: sx, height: sy, depth: sz }, scene);
    m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    paint(m, b.color, 0.06);
    parts.push(m);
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

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
