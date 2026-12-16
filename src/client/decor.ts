// Map dressing, kept out of the main bundle (lazy chunk, loaded once): kit props from
// scripts/convert-props.py (compact vertex-coloured data, baked into one mesh, no material per prop),
// floor marks, wall / roof fixtures, fake contact shadows. Everything ends in the static map mesh.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { DecorDef, MapDef } from "../shared/map";
import { paint, shade, type Add } from "./world";
import PROPS from "./assets/props.json";

interface PropGeo { c: string[]; p: number[]; m: number[]; i: number[] }
type PropPlace = Extract<DecorDef, { t: "prop" }>;

/**
 * Dress a map: every mesh made is pushed to `parts` (merged by the caller). In steps, like the rest of the
 * world build: thousands of pieces on the largest map, not to be made in one frame.
 */
export function* dress(scene: Scene, map: MapDef, parts: Mesh[], add: Add): Generator<void, void, void> {
  yield* contactShadows(scene, map, parts);
  yield* dressing(scene, map, parts, add);
  yield;
  const baked = bakeProps(scene, PROPS as unknown as Record<string, PropGeo>, map.decor.filter((d): d is PropPlace => d.t === "prop"));
  if (baked) parts.push(baked);
}

/** One mesh with every placed prop (null if none). */
function bakeProps(scene: Scene, props: Record<string, PropGeo>, list: readonly PropPlace[]): Mesh | null {
  let nv = 0, ni = 0;
  for (const d of list) { const g = props[d.p]; if (g) { nv += g.m.length; ni += g.i.length; } }
  if (!nv) return null;
  const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 4), ind = new Uint32Array(ni);
  let v = 0, k = 0;
  for (const d of list) {
    const g = props[d.p];
    if (!g) continue;
    const c = Math.cos(d.r), s = Math.sin(d.r);
    const pal = g.c.map((h) => Color3.FromHexString(h));
    const j = 1 + ((d.x * 7.3 + d.z * 3.1) % 1) * 0.08 - 0.04; // a little per-instance variation
    for (let i = 0; i < g.m.length; i++) {
      const px = g.p[i * 3] / 100 * d.s, py = g.p[i * 3 + 1] / 100 * d.s, pz = g.p[i * 3 + 2] / 100 * d.s;
      pos[(v + i) * 3] = d.x + px * c + pz * s;
      pos[(v + i) * 3 + 1] = d.y + py;
      pos[(v + i) * 3 + 2] = d.z - px * s + pz * c;
      const cc = pal[g.m[i]];
      col[(v + i) * 4] = Math.min(1, cc.r * j); col[(v + i) * 4 + 1] = Math.min(1, cc.g * j);
      col[(v + i) * 4 + 2] = Math.min(1, cc.b * j); col[(v + i) * 4 + 3] = 1;
    }
    for (let i = 0; i < g.i.length; i++) ind[k + i] = g.i[i] + v;
    v += g.m.length; k += g.i.length;
  }
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = ind;
  vd.colors = col;
  const normals = new Float32Array(pos.length);
  VertexData.ComputeNormals(pos, ind, normals);
  vd.normals = normals;
  vd.uvs = new Float32Array(nv * 2); // same attributes as the boxes it is merged with

  const mesh = new Mesh("props", scene);
  vd.applyToMesh(mesh);
  return mesh;
}

// ------------------------------------------------------------------- dressing
/** A horizontal quad facing up (2 triangles). */
function flat(scene: Scene, parts: Mesh[], x: number, y: number, z: number, w: number, d: number, hex: string, rotY = 0) {
  const p = CreatePlane("f", { width: w, height: d }, scene);
  p.position.set(x, y, z);
  p.rotation.set(Math.PI / 2, rotY, 0);
  paint(p, hex, 0.03);
  parts.push(p);
}

/**
 * Fake contact shadows: a darker band of floor around the foot of every grounded box, so blocks
 * sit on the ground instead of floating on a flat floor. Flat quads, visual only.
 */
function* contactShadows(scene: Scene, map: MapDef, parts: Mesh[]): Generator<void, void, void> {
  const W = 0.32;
  let n = 0;
  for (const b of map.boxes) {
    if (++n % 40 === 0) yield;
    if (b.min[1] > 0.01 || b.kind === "floor" || b.kind === "prop" || b.kind === "door") continue;
    const sx = b.max[0] - b.min[0], sz = b.max[2] - b.min[2];
    if (b.max[1] < 0.5 || (sx < 0.3 && sz < 0.3)) continue;
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    const tone = (x: number, z: number) => shade(map.floor.color(x, z, false), 0.72);
    flat(scene, parts, cx, 0.004, b.max[2] + W / 2, sx + W * 2, W, tone(cx, b.max[2] + W));
    flat(scene, parts, cx, 0.004, b.min[2] - W / 2, sx + W * 2, W, tone(cx, b.min[2] - W));
    flat(scene, parts, b.max[0] + W / 2, 0.0045, cz, W, sz, tone(b.max[0] + W, cz));
    flat(scene, parts, b.min[0] - W / 2, 0.0045, cz, W, sz, tone(b.min[0] - W, cz));
  }
}

/** Map decor (floor marks, wall and roof fixtures, small custom props). Kit props are baked apart. */
function* dressing(scene: Scene, map: MapDef, parts: Mesh[], add: Add): Generator<void, void, void> {
  const disc = (x: number, y: number, z: number, r: number, hex: string, tess: number, sx = 1, rotY = 0) => {
    const p = CreateDisc("dc", { radius: r, tessellation: tess }, scene);
    p.position.set(x, y, z);
    p.rotation.set(Math.PI / 2, rotY, 0);
    p.scaling.x = sx;
    paint(p, hex, 0.03);
    parts.push(p);
  };
  const cyl = (x: number, y: number, z: number, top: number, bottom: number, h: number, hex: string, tess = 8) => {
    const c = CreateCylinder("cy", { diameterTop: top, diameterBottom: bottom, height: h, tessellation: tess }, scene);
    c.position.set(x, y + h / 2, z);
    paint(c, hex, 0.05);
    parts.push(c);
  };
  /** Box set against a wall: `out` metres from the face along (nx, nz), `w` along the wall. */
  const onWall = (x: number, y: number, z: number, nx: number, nz: number, w: number, h: number, out: number, depth: number, hex: string) =>
    add(x + nx * out, y, z + nz * out, nx ? depth : w, h, nx ? w : depth, hex);

  let n = 0;
  for (const d of map.decor) {
    if (++n % 40 === 0) yield;
    switch (d.t) {
      case "prop": break;
      case "sign": break; // textured, made by the world
      case "oil": {
        const s = d.s ?? 0.8, r = d.r ?? (d.x * 1.7 + d.z) % Math.PI, y = (d.y ?? 0) + 0.007;
        disc(d.x, y, d.z, s, "#24211e", 9, 1.5, r);
        disc(d.x + Math.cos(r) * s * 1.1, y + 0.001, d.z - Math.sin(r) * s * 1.1, s * 0.45, "#2a2622", 7, 1.3, r + 1);
        break;
      }
      case "pad": {
        // trampoline: legs, a padded blue edge cut by white bands, a black mat with a light target in the middle
        cyl(d.x, d.y - 0.1, d.z, d.r * 2, d.r * 2, 0.09, "#2f6db5", 20);
        disc(d.x, d.y - 0.004, d.z, d.r * 0.8, "#1d1f23", 20);
        disc(d.x, d.y, d.z, d.r * 0.34, "#f1c232", 20);
        disc(d.x, d.y + 0.004, d.z, d.r * 0.22, "#1d1f23", 20);
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
          add(d.x + c * d.r * 0.9, d.y - 0.003, d.z - s * d.r * 0.9, d.r * 0.19, 0.012, 0.2, "#f4f2ea", a);
          add(d.x + c * d.r * 0.9, (d.y - 0.1) / 2, d.z - s * d.r * 0.9, 0.07, d.y - 0.1, 0.07, "#8d9499", a);
        }
        break;
      }
      case "manhole": {
        const y = (d.y ?? 0) + 0.006;
        disc(d.x, y, d.z, 0.46, "#46464a", 16);
        disc(d.x, y + 0.002, d.z, 0.38, "#5a5a5c", 16);
        for (const o of [-0.15, 0, 0.15]) add(d.x + o, y + 0.004, d.z, 0.05, 0.004, 0.42, "#3a3a3c");
        break;
      }
      case "grate": {
        const y = (d.y ?? 0) + 0.006, r = d.r ?? 0;
        add(d.x, y, d.z, 1.0, 0.012, 0.46, "#55575a", r);
        for (let i = -4; i <= 4; i++) {
          const u = i * 0.1;
          add(d.x + Math.cos(r) * u, y + 0.007, d.z - Math.sin(r) * u, 0.04, 0.004, 0.38, "#1d1e20", r);
        }
        break;
      }
      case "sand": {
        // drift of sand against a wall foot, mostly buried
        const s = d.s ?? 1.4;
        const m = CreateSphere("sd", { diameter: s * 2, segments: 4 }, scene);
        m.scaling.set(1.6, 0.09, 0.8);
        m.rotation.y = d.r ?? 0;
        m.position.set(d.x, d.y ?? 0, d.z);
        paint(m, shade(map.floor.color(d.x, d.z, false), 1.04), 0.03);
        parts.push(m);
        break;
      }
      case "box":
        if (d.tex) break; // textured walls are drawn by world.ts, in their own mesh
        add(d.x, d.y, d.z, d.w, d.h, d.d, d.color, d.r ?? 0, d.rz ?? 0);
        break;
      case "paint":
        add(d.x, (d.y ?? 0) + 0.005, d.z, d.w, 0.008, d.d, d.color ?? "#e8e4d8", d.r ?? 0);
        break;
      case "hazard": {
        // yellow / black bands across the long side
        const r = d.r ?? 0, n = Math.max(2, Math.round(d.w / 0.35));
        for (let i = 0; i < n; i++) {
          const u = -d.w / 2 + (i + 0.5) * (d.w / n);
          add(d.x + Math.cos(r) * u, (d.y ?? 0) + 0.005, d.z - Math.sin(r) * u, d.w / n, 0.008, d.d, i % 2 ? "#26262a" : "#e2b229", r);
        }
        break;
      }
      case "cable": {
        const [ax, ay, az] = d.a, [bx, by, bz] = d.b, sag = d.sag ?? 0.6, N = 10;
        const pt = (t: number): [number, number, number] =>
          [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
        for (let i = 0; i < N; i++) {
          const p0 = pt(i / N), p1 = pt((i + 1) / N);
          const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
          const len = Math.hypot(dx, dy, dz);
          add((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2, len + 0.02, 0.035, 0.035, "#26262a",
            Math.atan2(-dz, dx), Math.atan2(dy, Math.hypot(dx, dz)));
          if (d.lanterns && i % 2 === 1) {
            const q = p1;
            add(q[0], q[1] - 0.16, q[2], 0.16, 0.22, 0.16, ["#e2a23a", "#c8452f", "#2f8f8a", "#e8d27a"][(i >> 1) % 4]);
            add(q[0], q[1] - 0.04, q[2], 0.02, 0.08, 0.02, "#26262a");
          }
        }
        break;
      }
      case "flood": {
        // floodlight on a wall top: plate, arm, head tilted down
        onWall(d.x, d.y - 0.15, d.z, d.nx, d.nz, 0.3, 0.4, 0.03, 0.06, "#2d2f35");
        onWall(d.x, d.y + 0.05, d.z, d.nx, d.nz, 0.08, 0.08, 0.35, 0.7, "#2d2f35");
        onWall(d.x, d.y, d.z, d.nx, d.nz, 0.62, 0.36, 0.75, 0.3, "#3a3d44");
        onWall(d.x, d.y - 0.19, d.z, d.nx, d.nz, 0.52, 0.02, 0.75, 0.24, "#f4ecd2");
        break;
      }
      case "ac": {
        onWall(d.x, d.y, d.z, d.nx, d.nz, 0.95, 0.65, 0.25, 0.5, d.color ?? "#c9ccce");
        onWall(d.x - d.nz * 0.15, d.y, d.z + d.nx * 0.15, d.nx, d.nz, 0.48, 0.48, 0.505, 0.02, "#3b3e42");
        for (const o of [-0.12, 0.12]) onWall(d.x - d.nz * 0.15, d.y + o, d.z + d.nx * 0.15, d.nx, d.nz, 0.5, 0.03, 0.52, 0.02, "#9a9ea2");
        onWall(d.x, d.y - 0.36, d.z, d.nx, d.nz, 0.9, 0.05, 0.2, 0.4, "#8a8d90"); // bracket
        break;
      }
      case "rug": {
        // carpet hung over a wall, stripes and fringe
        const w = d.w ?? 1.4, h = d.h ?? 2, c = d.color ?? "#a8322a";
        onWall(d.x, d.y, d.z, d.nx, d.nz, w, h, 0.02, 0.03, c);
        for (const o of [-0.32, 0, 0.32]) onWall(d.x, d.y + o * h, d.z, d.nx, d.nz, w, 0.1, 0.04, 0.02, o ? "#e0b04a" : "#2d3e7a");
        onWall(d.x, d.y - h / 2 - 0.06, d.z, d.nx, d.nz, w - 0.1, 0.12, 0.03, 0.02, "#e8dcc0");
        break;
      }
      case "antenna": {
        const h = d.s ?? 2.4;
        add(d.x, d.y + h / 2, d.z, 0.06, h, 0.06, "#55585c");
        for (const [yy, w] of [[0.7, 1.1], [0.85, 0.8], [0.97, 0.5]]) add(d.x, d.y + h * yy, d.z, w, 0.04, 0.04, "#55585c");
        break;
      }
      case "vent": {
        add(d.x, d.y + 0.3, d.z, 0.6, 0.6, 0.6, "#9da3a8");
        add(d.x, d.y + 0.66, d.z, 0.78, 0.08, 0.78, "#7f858a");
        break;
      }
      case "jar": {
        // terracotta amphora
        const s = d.s ?? 1, c = d.color ?? "#b8653f";
        cyl(d.x, d.y, d.z, 0.5 * s, 0.3 * s, 0.45 * s, c);
        cyl(d.x, d.y + 0.45 * s, d.z, 0.22 * s, 0.5 * s, 0.25 * s, c);
        cyl(d.x, d.y + 0.7 * s, d.z, 0.24 * s, 0.2 * s, 0.12 * s, shade(c, 0.85));
        break;
      }
      case "goods": {
        // small piles of spices / fruit on a stall
        const cols = ["#c0392b", "#e0a21f", "#8a5a32", "#6b8e23"];
        for (let i = 0; i < 3; i++) {
          const zz = d.z + (i - 1) * 0.72;
          add(d.x, d.y + 0.05, zz, 0.55, 0.1, 0.55, "#c9b28a");
          cyl(d.x, d.y + 0.1, zz, 0.05, 0.45, 0.22, cols[(i + Math.abs(Math.round(d.z))) % 4], 6);
        }
        break;
      }
      case "palmTop": {
        const s = d.s ?? 1;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + 0.2;
          const leaf = CreateBox("pl", { width: 3.2 * s, height: 0.07, depth: 0.7 * s }, scene);
          leaf.position.set(d.x + Math.cos(a) * 1.45 * s, d.y - 0.3 * s, d.z + Math.sin(a) * 1.45 * s);
          leaf.rotation.set(0, -a, -0.42);
          paint(leaf, ["#4f8a3a", "#5f9a44", "#3f7a32"][k % 3], 0.08);
          parts.push(leaf);
        }
        add(d.x, d.y - 0.1, d.z, 0.5 * s, 0.35 * s, 0.5 * s, "#6b5a2a");
        break;
      }
    }
  }
}
