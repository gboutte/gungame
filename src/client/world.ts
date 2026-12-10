// Builds the static arena as a handful of merged, frozen meshes.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MAP_BOXES, MAP_COLORS, type MapBox } from "../shared/map";
import { AMBIANCES, type Ambiance } from "./ambiance";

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

export function buildWorld(scene: Scene, amb: Ambiance = AMBIANCES.day): { arena: Mesh; scenery: Mesh } {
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
  const land = Color3.FromHexString(amb.land);
  for (const d of decor) {
    const c = d.getVerticesData(VertexBuffer.ColorKind)!;
    for (let i = 0; i < c.length; i += 4) { c[i] *= land.r; c[i + 1] *= land.g; c[i + 2] *= land.b; }
    d.setVerticesData(VertexBuffer.ColorKind, c);
  }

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

  buildSky(scene, amb);
  if (amb.lamps) buildLamps(scene, mat);

  return { arena, scenery };
}

// ------------------------------------------------------------------------- sky
// One unlit mesh: a vertex-coloured gradient dome + the sun/moon disc (+ stars at night).
function buildSky(scene: Scene, amb: Ambiance) {
  const R = 320;
  const parts: Mesh[] = [];
  const dome = CreateSphere("sky", { diameter: R * 2, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene);
  const top = Color3.FromHexString(amb.skyTop), hor = Color3.FromHexString(amb.skyHorizon);
  const pos = dome.getVerticesData(VertexBuffer.PositionKind)!;
  const col = new Float32Array((pos.length / 3) * 4);
  for (let i = 0; i < pos.length / 3; i++) {
    const t = Math.max(0, pos[i * 3 + 1] / R); // 0 at horizon, 1 at zenith
    const k = Math.pow(t, 0.55);
    const c = Color3.Lerp(hor, top, k);
    col.set([c.r, c.g, c.b, 1], i * 4);
  }
  dome.setVerticesData(VertexBuffer.ColorKind, col);
  parts.push(dome);

  const sunDir = new Vector3(...amb.sun.dir).normalize().scale(-1);
  const disc = CreateDisc("disc", { radius: amb.disc.size / 2, tessellation: 24, sideOrientation: Mesh.DOUBLESIDE }, scene);
  disc.position = sunDir.scale(R * 0.9);
  disc.lookAt(Vector3.Zero());
  paint(disc, amb.disc.color);
  parts.push(disc);

  if (amb.stars) {
    const rand = mulberry32(11);
    for (let i = 0; i < 220; i++) {
      const a = rand() * Math.PI * 2, y = 0.12 + rand() * 0.88;
      const r = Math.sqrt(1 - y * y);
      const p = CreatePlane("star", { size: 0.6 + rand() * 1.1, sideOrientation: Mesh.DOUBLESIDE }, scene);
      p.position.set(Math.cos(a) * r * R * 0.95, y * R * 0.95, Math.sin(a) * r * R * 0.95);
      p.lookAt(Vector3.Zero());
      const b = 0.55 + rand() * 0.45;
      paint(p, new Color3(b, b, Math.min(1, b * 1.1)).toHexString());
      parts.push(p);
    }
  }

  const sky = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
  const m = new StandardMaterial("skyMat", scene);
  m.disableLighting = true;
  m.emissiveColor = new Color3(1, 1, 1);
  m.fogEnabled = false;
  m.freeze();
  sky.material = m;
  sky.infiniteDistance = true;
  sky.isPickable = false;
  sky.applyFog = false;
  sky.freezeWorldMatrix();
}

// ---------------------------------------------------------------------- lamps
// Night only. Wall lamps on the outer walls, all baked: the fixtures join the lit world material,
// the light itself is additive quads (bulb glow, wall wash, floor pool) merged into one mesh.
function buildLamps(scene: Scene, worldMat: StandardMaterial) {
  const fixtures: Mesh[] = [];
  const light: Mesh[] = [];
  const warm = new Color3(1, 0.72, 0.38);
  const quad = (w: number, h: number, at: Vector3, normal: Vector3, k: number) => {
    const p = CreatePlane("l", { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE }, scene);
    p.position = at;
    p.lookAt(at.add(normal));
    paint(p, warm.scale(k).toHexString());
    light.push(p);
  };
  const Y = 4.4;
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    for (const u of [-24, -8, 8, 24]) {
      const n = new Vector3(nx, 0, nz);
      const t = new Vector3(nz, 0, nx); // along the wall
      const wall = n.scale(-32); // inner face
      const base = wall.add(t.scale(u));
      const box = (w: number, h: number, d: number, out: number, y: number, hex: string) => {
        const b = CreateBox("lf", { width: nx ? d : w, height: h, depth: nx ? w : d }, scene);
        b.position = base.add(n.scale(out)).add(new Vector3(0, y, 0));
        paint(b, hex);
        fixtures.push(b);
      };
      box(0.34, 0.5, 0.06, 0.03, Y + 0.05, "#2d2f35"); // wall plate
      box(0.08, 0.08, 0.5, 0.28, Y + 0.2, "#2d2f35"); // arm
      box(0.56, 0.14, 0.42, 0.55, Y + 0.18, "#3a3d44"); // shade
      const bulb = base.add(n.scale(0.55)).add(new Vector3(0, Y + 0.06, 0));
      // bulb face + crossed glow quads
      const b = CreatePlane("bulb", { width: 0.46, height: 0.34 }, scene);
      b.position = bulb.clone();
      b.rotation.x = -Math.PI / 2; // facing down
      b.rotation.y = nx ? Math.PI / 2 : 0;
      paint(b, "#fff2d6");
      light.push(b);
      quad(1.8, 1.8, bulb, n, 0.85);
      quad(1.8, 1.8, bulb, t, 0.6);
      // wall wash and floor pool
      quad(6, 7, base.add(n.scale(0.04)).add(new Vector3(0, Y - 0.6, 0)), n, 0.42);
      const pool = CreatePlane("pool", { size: 9 }, scene);
      pool.position = base.add(n.scale(3)).add(new Vector3(0, 0.02, 0));
      pool.rotation.x = Math.PI / 2;
      paint(pool, warm.scale(0.5).toHexString());
      light.push(pool);
    }
  }
  const fx = Mesh.MergeMeshes(fixtures, true, true, undefined, false, false)!;
  fx.material = worldMat;
  fx.isPickable = false;
  fx.freezeWorldMatrix();

  const glow = Mesh.MergeMeshes(light, true, true, undefined, false, false)!;
  const tex = new DynamicTexture("lampGlow", 128, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.55)");
  g.addColorStop(0.6, "rgba(255,255,255,0.15)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  tex.update();
  const m = new StandardMaterial("lampMat", scene);
  m.diffuseTexture = tex;
  m.opacityTexture = tex;
  m.emissiveColor = new Color3(1, 1, 1);
  m.disableLighting = true;
  m.alphaMode = Constants.ALPHA_ADD;
  m.disableDepthWrite = true;
  m.fogEnabled = false;
  m.backFaceCulling = false;
  m.freeze();
  glow.material = m;
  glow.isPickable = false;
  glow.freezeWorldMatrix();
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
