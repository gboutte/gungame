// Low-poly weapon models made of boxes. Gun points toward +Z, origin at the grip.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { Material } from "@babylonjs/core/Materials/material";
import { WEAPONS } from "../shared/weapons";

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

/** Local Z of the barrel tip, used to place the muzzle flash. */
export function muzzleZ(id: string): number {
  let z = 0;
  for (const p of SHAPES[id] ?? []) z = Math.max(z, p[2] + p[5] / 2);
  return z;
}

function colorize(mesh: Mesh, c: Color3) {
  const n = mesh.getTotalVertices();
  const colors = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    colors[i * 4] = c.r; colors[i * 4 + 1] = c.g; colors[i * 4 + 2] = c.b; colors[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors);
}

export function buildWeaponMesh(scene: Scene, level: number, material: Material, scale = 1): Mesh {
  const w = WEAPONS[level];
  const cols = { m: Color3.FromHexString(w.color), a: Color3.FromHexString(w.accent), k: new Color3(0.08, 0.08, 0.09) };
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
