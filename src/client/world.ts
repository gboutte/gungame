// Builds the selected map as a handful of merged, frozen meshes: arena (boxes + trims + floor),
// scenery (outside the walls), sky, and at night the baked lamps (fixtures + additive glow).
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { DataBuffer } from "@babylonjs/core/Buffers/dataBuffer";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { getMap, type BoxKind, type LampDef, type MapBox, type MapDef, type SceneryKind } from "../shared/map";
import type { SurfaceTex } from "../shared/maps/builder";
import { NANTES_SCALE } from "../shared/maps/nantes";
import { AMBIANCES, type Ambiance } from "./ambiance";
import type { Decor } from "./props";

export function paint(mesh: Mesh, hex: string, jitter = 0) {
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

export interface World {
  arena: Mesh; scenery: Mesh;
  /** Textured walls (one mesh per texture, floors left out): cast shadows like the arena. */
  walls: Mesh[];
  /** Shows or hides the whole world (a world built ahead stays hidden until its match starts). */
  setEnabled(on: boolean): void;
  /**
   * Another time of day on the same map: new sky, night lamps added or removed, the land outside the
   * walls tinted again. The arena itself is not rebuilt. Makes a few meshes: not for every frame.
   */
  setAmbiance(amb: Ambiance): void;
  dispose(): void;
}

/** `dressing`: the dressing module (props.ts `loadDecor`, lazy chunk); without it the map is bare. */
export function buildWorld(scene: Scene, amb: Ambiance = AMBIANCES.day, map: MapDef = getMap(undefined), dressing?: Decor): World {
  const steps = buildWorldSteps(scene, amb, map, dressing);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * The same build cut in small steps, for a world built ahead over several frames (next map of a
 * "random map" room, during the end screen). `hidden`: nothing of it is ever drawn, neither the
 * pieces between two steps nor the finished world, until `setEnabled(true)`.
 */
export function* buildWorldSteps(
  scene: Scene, amb: Ambiance = AMBIANCES.day, map: MapDef = getMap(undefined), dressing?: Decor, hidden = false,
): Generator<void, World, void> {
  // The thousands of pieces are only read back by the merge: while they are made, the engine hands out
  // buffers that hold no GPU resource (creating and deleting real ones was most of the build time).
  const engine = scene.getEngine();
  const st = { pieces: true };
  const steps = worldSteps(scene, amb, map, dressing, hidden, st);
  for (;;) {
    const real = st.pieces ? { v: engine.createVertexBuffer, i: engine.createIndexBuffer } : null;
    if (real) engine.createVertexBuffer = engine.createIndexBuffer = cpuBuffer;
    let r: IteratorResult<void, World>;
    try { r = steps.next(); } finally {
      if (real) { engine.createVertexBuffer = real.v; engine.createIndexBuffer = real.i; }
    }
    if (r.done) return r.value;
    yield;
  }
}

/** Stands for a vertex / index buffer of a piece that is never drawn: its data stays on the CPU side. */
function cpuBuffer(): DataBuffer {
  const b = new DataBuffer();
  b.references = 1;
  return b;
}

function* worldSteps(
  scene: Scene, amb: Ambiance, map: MapDef, dressing: Decor | undefined, hidden: boolean, st: { pieces: boolean },
): Generator<void, World, void> {
  const parts: Mesh[] = [];
  const decor: Mesh[] = [];
  const textured = new Map<SurfaceTex, Mesh[]>();
  const theme = map.scenery;
  const addTextured = (m: Mesh, tex: SurfaceTex, color: string) => { // no jitter: neighbouring pieces of one wall must be the same colour
    paint(m, color);
    surfaceUVs(m, SURFACES[tex].repeat);
    if (hidden) m.setEnabled(false);
    const list = textured.get(tex);
    if (list) list.push(m); else textured.set(tex, [m]);
  };
  let hp = 0, hd = 0;
  /** Hidden build: the pieces made since the last call must not be drawn while they wait for the merge. */
  const hide = () => {
    if (!hidden) return;
    for (; hp < parts.length; hp++) parts[hp].setEnabled(false);
    for (; hd < decor.length; hd++) decor[hd].setEnabled(false);
  };

  // Floor as slabs with dark joints (visual only, the physics floor is one box).
  const { tile } = map.floor;
  const hx = map.halfX, hz = map.halfZ;
  const grout = CreateBox("grout", { width: hx * 2, height: 0.2, depth: hz * 2 }, scene);
  grout.position.y = -0.13;
  paint(grout, map.floor.grout);
  parts.push(grout);
  for (let x = -hx; x < hx - 1e-6; x += tile) {
    for (let z = -hz; z < hz - 1e-6; z += tile) {
      const w = Math.min(tile, hx - x), d = Math.min(tile, hz - z);
      const m = CreateBox("t", { width: w - 0.06, height: 0.2, depth: d - 0.06 }, scene);
      m.position.set(x + w / 2, -0.1, z + d / 2);
      const odd = Math.abs(Math.round((x + z) / tile)) % 2 === 1;
      paint(m, map.floor.color(x + w / 2, z + d / 2, odd), 0.04);
      parts.push(m);
    }
    hide();
    yield;
  }

  const add: Add = (x, y, z, w, h, d, hex, rotY = 0, rotZ = 0) => {
    const p = CreateBox("d", { width: w, height: h, depth: d }, scene);
    p.position.set(x, y, z);
    p.rotation.set(0, rotY, rotZ);
    paint(p, hex, 0.03);
    parts.push(p);
  };
  for (const b of map.boxes) {
    if (b.kind === "floor" || b.kind === "prop") continue;
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    const m = CreateBox("b", { width: sx, height: sy, depth: sz }, scene);
    m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    if (b.tex) {
      addTextured(m, b.tex, b.color);
      continue;
    }
    paint(m, b.color, 0.06);
    parts.push(m);
    detail(b, add, theme);
    // a darker cap on tall walls/containers gives a nice low-poly silhouette
    if (CAPPED.has(b.kind) && sy > 2 && (sx > 1.2 || sz > 1.2)) {
      const cap = CreateBox("c", { width: sx + 0.12, height: 0.18, depth: sz + 0.12 }, scene);
      cap.position.set(m.position.x, b.max[1] + 0.09, m.position.z);
      paint(cap, shade(b.color, theme === "desert" ? 0.86 : 0.72));
      parts.push(cap);
    }
    hide();
    yield;
  }

  for (const d of map.decor) {
    if (d.t !== "box" || !d.tex) continue;
    const m = CreateBox("w", { width: d.w, height: d.h, depth: d.d }, scene);
    m.position.set(d.x, d.y, d.z);
    addTextured(m, d.tex, d.color);
  }
  hide();
  yield;

  if (dressing) for (const _ of dressing.dress(scene, map, parts, add)) { hide(); yield; }
  hide();
  yield;

  // Scenery outside the walls.
  const rand = mulberry32(7);
  const deco: Deco = (m, hex, jitter = 0) => { paint(m, hex, jitter); decor.push(m); return m; };
  if (theme === "harbor") harborScenery(scene, map, deco, rand);
  else if (theme === "desert") desertScenery(scene, map, deco, rand);
  else if (theme === "bizpark") bizparkScenery(scene, map, deco, rand);
  else hillsScenery(scene, map, deco, rand);
  const land = Color3.FromHexString(amb.land);
  for (const d of decor) {
    const c = d.getVerticesData(VertexBuffer.ColorKind)!;
    for (let i = 0; i < c.length; i += 4) { c[i] *= land.r; c[i + 1] *= land.g; c[i + 2] *= land.b; }
    d.setVerticesData(VertexBuffer.ColorKind, c);
  }
  hide();
  st.pieces = false; // from here on, what is made is drawn: real buffers
  yield;

  const mat = new StandardMaterial("worldMat", scene);
  mat.specularColor = new Color3(0.04, 0.04, 0.04);
  mat.diffuseColor = new Color3(1, 1, 1);
  mat.freeze();
  // The pieces are freed after the merge, a few per step: thousands of them at once is the long part.
  const merge = function* (list: Mesh[], name: string): Generator<void, Mesh, void> {
    const m = Mesh.MergeMeshes(list, false, true, undefined, false, false)!;
    m.name = name;
    m.material = mat;
    m.isPickable = false;
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
    if (hidden) m.setEnabled(false);
    yield;
    for (let i = 0; i < list.length; i++) {
      list[i].dispose();
      if (i % 16 === 15) yield;
    }
    list.length = 0;
    return m;
  };
  const arena = yield* merge(parts, "arena");
  arena.receiveShadows = true;
  const scenery = yield* merge(decor, "scenery");
  const surfaces: Mesh[] = [], walls: Mesh[] = [];
  for (const [tex, list] of textured) {
    const sm = new StandardMaterial("surfaceMat", scene);
    sm.specularColor = new Color3(0.04, 0.04, 0.04);
    sm.diffuseTexture = surfaceTexture(scene, tex);
    sm.freeze();
    const m = yield* merge(list, "surface-" + tex);
    m.material = sm;
    m.receiveShadows = true;
    surfaces.push(m);
    if (SURFACES[tex].wall) walls.push(m);
  }

  // Pictures on walls (company signs): one small textured quad each.
  const signs: Mesh[] = [];
  for (const d of map.decor) {
    if (d.t !== "sign") continue;
    const url = SIGN_URLS[d.img];
    if (!url) continue;
    const p = CreatePlane("sign", { width: d.w, height: d.h }, scene);
    p.position.set(d.x, d.y, d.z);
    p.rotation.y = d.r ?? 0;
    const sm = new StandardMaterial("signMat", scene);
    const tex = new Texture(url, scene);
    tex.hasAlpha = true;
    sm.diffuseTexture = tex;
    sm.useAlphaFromDiffuseTexture = false;
    sm.transparencyMode = 1; // alpha test
    sm.specularColor = new Color3(0, 0, 0);
    if (d.glow) { // indoor picture: lit by itself so its white stays white on a wall the sun never reaches
      const em = new Texture(url, scene);
      em.level = d.glow;
      sm.emissiveTexture = em;
    }
    p.material = sm;
    p.isPickable = false;
    p.freezeWorldMatrix();
    if (hidden) p.setEnabled(false);
    signs.push(p);
  }

  // What depends on the time of day apart from the land tint: the sky and the night lamps.
  let shown = !hidden;
  const lampColor = theme === "harbor" ? new Color3(1, 0.62, 0.3) : new Color3(1, 0.72, 0.38); // sodium orange on the docks, warm tungsten elsewhere
  const skyOf = (a: Ambiance): Mesh[] => {
    const list = [buildSky(scene, a)];
    if (a.lamps && map.lamps.length) list.push(...buildLamps(scene, mat, map.lamps, lampColor));
    if (!shown) for (const m of list) m.setEnabled(false);
    return list;
  };
  const free = (list: Mesh[]) => {
    const mats = new Set(list.map((m) => m.material));
    for (const m of list) m.dispose();
    for (const m of mats) if (m !== mat) m?.dispose(false, true);
  };
  let sky = skyOf(amb);
  yield;

  const setAmbiance = (next: Ambiance) => {
    if (next === amb) return;
    const was = Color3.FromHexString(amb.land), now = Color3.FromHexString(next.land);
    const c = scenery.getVerticesData(VertexBuffer.ColorKind);
    if (c) {
      const r = now.r / was.r, g = now.g / was.g, b = now.b / was.b;
      for (let i = 0; i < c.length; i += 4) { c[i] *= r; c[i + 1] *= g; c[i + 2] *= b; }
      scenery.setVerticesData(VertexBuffer.ColorKind, c);
    }
    free(sky);
    amb = next;
    sky = skyOf(next);
  };
  /** Frees the meshes, materials and textures of this world. Compiled shaders stay cached for the next one. */
  const dispose = () => {
    free(sky);
    free(signs);
    arena.dispose();
    scenery.dispose();
    free(surfaces);
    mat.dispose(false, true);
  };
  const setEnabled = (on: boolean) => { shown = on; for (const m of [arena, scenery, ...sky, ...signs, ...surfaces]) m.setEnabled(on); };
  return { arena, scenery, walls, setEnabled, setAmbiance, dispose };
}

type Ctx = CanvasRenderingContext2D;
/**
 * Tiling textures: metres covered by one repeat, canvas size, whether it goes on walls (then it casts
 * shadows) and how it is drawn. All in light greys, multiplied by the colour of each box, and faint on
 * purpose: they must read as a grain, not as a pattern.
 */
const SURFACES: Record<SurfaceTex, { repeat: number; size: number; wall: boolean; draw: (c: Ctx, n: number, rand: () => number) => void }> = {
  weave: { repeat: 0.4, size: 128, wall: true, draw: drawWeave },
  plaster: { repeat: 1.5, size: 256, wall: true, draw: drawPlaster },
  block: { repeat: 0.8, size: 256, wall: true, draw: drawBlocks },
  concrete: { repeat: 4, size: 512, wall: false, draw: drawConcrete },
  tiles: { repeat: 1.2, size: 256, wall: false, draw: drawTiles },
  carpet: { repeat: 1, size: 256, wall: false, draw: drawCarpet },
  parquet: { repeat: 1.6, size: 512, wall: false, draw: drawParquet },
};

/** UVs of an unrotated box taken from its world position, so a texture runs on across neighbouring pieces. */
function surfaceUVs(m: Mesh, repeat: number) {
  const p = m.getVerticesData(VertexBuffer.PositionKind)!, n = m.getVerticesData(VertexBuffer.NormalKind)!;
  const uv = new Float32Array(p.length / 3 * 2);
  const { x, y, z } = m.position;
  for (let i = 0; i < p.length / 3; i++) {
    const wx = (p[i * 3] + x) / repeat, wy = (p[i * 3 + 1] + y) / repeat, wz = (p[i * 3 + 2] + z) / repeat;
    const ax = Math.abs(n[i * 3]), ay = Math.abs(n[i * 3 + 1]);
    uv[i * 2] = ax > 0.5 ? wz : wx;
    uv[i * 2 + 1] = ay > 0.5 ? wz : wy;
  }
  m.setVerticesData(VertexBuffer.UVKind, uv);
}

function surfaceTexture(scene: Scene, kind: SurfaceTex): DynamicTexture {
  const { size, draw } = SURFACES[kind];
  const tex = new DynamicTexture(kind, size, scene, true);
  draw(tex.getContext() as Ctx, size, mulberry32(11));
  tex.update();
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE; // a DynamicTexture clamps by default
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

const grey = (v: number) => { const g = Math.round(v); return `rgb(${g},${g},${g})`; };
/** Fine grain: `count` specks, darker or lighter, over what is already drawn. */
function speckle(c: Ctx, n: number, rand: () => number, count: number, alpha: number, size = 1.5) {
  for (let i = 0; i < count; i++) {
    c.fillStyle = rand() < 0.6 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
    c.fillRect(rand() * n, rand() * n, size, size);
  }
}

/** Woven glass-fibre wall covering: a basket weave, two strands per cell, lit on their middle. */
function drawWeave(c: Ctx, n: number) {
  const C = 16, H = C / 2;
  c.fillStyle = "#ebebeb";
  c.fillRect(0, 0, n, n);
  for (let i = 0; i < n / C; i++) {
    for (let j = 0; j < n / C; j++) {
      const across = (i + j) % 2 === 0;
      for (let s = 0; s < 2; s++) {
        const g = across ? c.createLinearGradient(0, j * C + s * H, 0, j * C + s * H + H) : c.createLinearGradient(i * C + s * H, 0, i * C + s * H + H, 0);
        g.addColorStop(0, "#eeeeee"); g.addColorStop(0.45, "#ffffff"); g.addColorStop(1, "#f1f1f1");
        c.fillStyle = g;
        if (across) c.fillRect(i * C + 1, j * C + s * H, C - 2, H); else c.fillRect(i * C + s * H, j * C + 1, H, C - 2);
      }
    }
  }
}

/** Paint laid with a roller: an even, barely visible grain. */
function drawPlaster(c: Ctx, n: number, rand: () => number) {
  c.fillStyle = grey(250);
  c.fillRect(0, 0, n, n);
  speckle(c, n, rand, 9000, 0.03, 2);
}

/** Painted breeze blocks, 40 x 20 cm in running bond. */
function drawBlocks(c: Ctx, n: number, rand: () => number) {
  const W = n / 2, H = n / 4;
  c.fillStyle = grey(205);
  c.fillRect(0, 0, n, n);
  for (let row = 0; row < 4; row++) {
    for (let k = 0; k < 2; k++) {
      const v = 238 + rand() * 12, x0 = k * W + (row % 2) * W / 2;
      for (const x of [x0, x0 - n]) { // the block cut by the edge comes back on the other side
        c.fillStyle = grey(v);
        c.fillRect(x + 2, row * H + 2, W - 4, H - 4);
        c.fillStyle = "rgba(255,255,255,0.5)"; // lit upper edge
        c.fillRect(x + 2, row * H + 2, W - 4, 2);
      }
    }
  }
  speckle(c, n, rand, 1500, 0.045);
}

/** Worn concrete slab: soft stains, grain, a saw-cut joint every 4 m. */
function drawConcrete(c: Ctx, n: number, rand: () => number) {
  c.fillStyle = grey(236);
  c.fillRect(0, 0, n, n);
  for (let i = 0; i < 46; i++) {
    const x = rand() * n, y = rand() * n, r = n * (0.05 + rand() * 0.16), dark = rand() < 0.6;
    for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { // stains run over the edges
      const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, dark ? "rgba(0,0,0,0.055)" : "rgba(255,255,255,0.16)");
      g.addColorStop(1, dark ? "rgba(0,0,0,0)" : "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
  speckle(c, n, rand, 7000, 0.05);
  c.fillStyle = grey(176);
  c.fillRect(0, 0, n, 2); c.fillRect(0, 0, 2, n);
}

/** Square tiles of 60 cm with a thin joint, each of a slightly different tone. */
function drawTiles(c: Ctx, n: number, rand: () => number) {
  const C = n / 2, tone = [249, 243, 241, 247];
  c.fillStyle = grey(196);
  c.fillRect(0, 0, n, n);
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * C, y = (i >> 1) * C;
    const g = c.createLinearGradient(x, y, x + C, y + C);
    g.addColorStop(0, grey(Math.min(255, tone[i] + 5))); g.addColorStop(1, grey(tone[i] - 4));
    c.fillStyle = g;
    c.fillRect(x + 1.5, y + 1.5, C - 3, C - 3);
  }
  speckle(c, n, rand, 900, 0.03);
}

/** Carpet tiles of 50 cm laid quarter-turned: fine ribs, across then along. */
function drawCarpet(c: Ctx, n: number, rand: () => number) {
  const C = n / 2, RIB = 8;
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      const across = (i + j) % 2 === 0;
      for (let k = 0; k < C; k += RIB) {
        c.fillStyle = grey((across ? 244 : 236) + (k / RIB % 2) * 7);
        if (across) c.fillRect(i * C, j * C + k, C, RIB); else c.fillRect(i * C + k, j * C, RIB, C);
      }
    }
  }
  speckle(c, n, rand, 6000, 0.05);
}

/** Parquet: strips of 10 cm in staggered lengths, each with its own tone and a light grain along it. */
function drawParquet(c: Ctx, n: number, rand: () => number) {
  const ROWS = 16, h = n / ROWS;
  for (let r = 0; r < ROWS; r++) {
    const y = r * h, shift = ((r * 5) % 8) * n / 8;
    for (let b = 0; b < 2; b++) { // two boards per row, wrapped around the edge of the texture
      const x = (shift + b * n / 2) % n, tone = 226 + rand() * 26;
      for (const ox of [x, x - n]) {
        c.fillStyle = grey(tone);
        c.fillRect(ox, y, n / 2, h);
        c.fillStyle = grey(176);
        c.fillRect(ox, y, 1.5, h);
      }
    }
    for (let k = 0; k < 5; k++) { // grain
      c.fillStyle = `rgba(0,0,0,${0.02 + rand() * 0.035})`;
      c.fillRect(0, y + 3 + rand() * (h - 6), n, 1 + rand());
    }
    c.fillStyle = grey(184);
    c.fillRect(0, y, n, 1.5);
  }
  speckle(c, n, rand, 2500, 0.025);
}

/** Kinds that get the dark top cap. */
const CAPPED = new Set<BoxKind>(["wall", "building", "container", "pillar", "block"]);

// -------------------------------------------------------------------- scenery
type Deco = (m: Mesh, hex: string, jitter?: number) => Mesh;

/** Original arena look: green land, low-poly blue mountains and pine trees. */
function hillsScenery(scene: Scene, map: MapDef, deco: Deco, rand: () => number) {
  const r0 = Math.max(map.halfX, map.halfZ) + 6;
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand() * 0.2;
    const r = 70 + rand() * 40;
    const h = 18 + rand() * 30;
    const m = CreateCylinder("mtn", { diameterTop: 0, diameterBottom: 30 + rand() * 30, height: h, tessellation: 5 }, scene);
    m.position.set(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r);
    m.rotation.y = rand() * Math.PI;
    deco(m, ["#7d8fb3", "#8fa1c4", "#6f80a6"][i % 3], 0.08);
  }
  for (let i = 0; i < 40; i++) {
    const a = rand() * Math.PI * 2;
    const r = r0 + rand() * 22;
    const s = 0.8 + rand() * 0.8;
    const trunk = CreateCylinder("tr", { diameter: 0.5 * s, height: 2 * s, tessellation: 5 }, scene);
    trunk.position.set(Math.cos(a) * r, s, Math.sin(a) * r);
    deco(trunk, "#7a5232");
    const crown = CreateCylinder("cr", { diameterTop: 0, diameterBottom: 3.2 * s, height: 5 * s, tessellation: 6 }, scene);
    crown.position.set(trunk.position.x, 2 * s + 2.4 * s, trunk.position.z);
    deco(crown, ["#3f8f5a", "#4fa36a", "#2f7a4c"][i % 3], 0.1);
  }
  const ground = CreateBox("g", { width: 400, height: 1, depth: 400 }, scene);
  ground.position.y = -0.7;
  deco(ground, map.land);
}

const CONTAINER_COLORS = ["#c8552f", "#2f6db5", "#2e8b80", "#d9a032", "#7d3f8c", "#b83a3a", "#3f7f4a", "#8a8f96"];

/** Container terminal: sea to the east with ships, quay cranes, container stacks, city and hills inland. */
function harborScenery(scene: Scene, map: MapDef, deco: Deco, rand: () => number) {
  const hx = map.halfX, hz = map.halfZ;
  const boxAt = (x: number, y: number, z: number, w: number, h: number, d: number, hex: string, jit = 0.05, rotY = 0) => {
    const b = CreateBox("hb", { width: w, height: h, depth: d }, scene);
    b.position.set(x, y + h / 2, z);
    b.rotation.y = rotY;
    return deco(b, hex, jit);
  };
  boxAt(-200 + hx + 3, -1.2, 0, 400, 1, 400, map.land, 0); // land
  boxAt(hx + 3 + 200, -2.1, 0, 400, 1, 400, "#2c6684", 0.04); // sea, a metre below the quay
  boxAt(hx + 1.5, -1.4, 0, 3, 1.4, 400, "#9a9893", 0.02); // outer quay edge
  // ship-to-shore cranes on the outer quay, booms over the sea
  for (const [cz, hex] of [[-hz + 8, "#d0402f"], [-2, "#e8e4da"], [hz - 7, "#d0402f"]] as [number, string][]) {
    const x = hx + 9;
    for (const dx of [-3, 3]) for (const dz of [-4, 4]) boxAt(x + dx, 0, cz + dz, 0.9, 24, 0.9, hex, 0.02);
    boxAt(x + 14, 23, cz - 4, 56, 1.6, 1.2, hex, 0.02);
    boxAt(x + 14, 23, cz + 4, 56, 1.6, 1.2, hex, 0.02);
    boxAt(x, 17, cz, 7.5, 1.2, 9, hex, 0.02);
    boxAt(x - 7, 22, cz, 6, 4.5, 9.6, "#d8d5cc", 0.02); // machine house
    boxAt(x + 3, 19.8, cz, 2.4, 2.2, 2.4, "#3b4b5c", 0.02); // cabin
  }
  // ships at berth
  const ship = (x: number, z: number, len: number, hull: string) => {
    boxAt(x, -2.5, z, 14, 8, len, hull, 0.03);
    boxAt(x, 5.5, z, 14.4, 0.5, len, "#c84a3a", 0.02);
    boxAt(x, 5.5, z + len / 2 - 8, 11, 9, 7, "#ecebe6", 0.02);
    boxAt(x, 14.5, z + len / 2 - 8, 12, 2.2, 5, "#ecebe6", 0.02);
    for (let k = -len / 2 + 6; k < len / 2 - 14; k += 6.5) {
      for (let row = 0; row < 3; row++) boxAt(x - 4.4 + row * 4.4, 6, z + k, 4, 2.6 + (row % 2) * 2.6, 6, CONTAINER_COLORS[Math.floor(rand() * 8)], 0.06);
    }
  };
  ship(hx + 34, -14, 90, "#2a3542");
  ship(hx + 95, 70, 110, "#6b2b2b");
  // container stacks behind the other walls (tops visible over them)
  const stacks = (x0: number, z0: number, alongX: boolean, n: number) => {
    for (let i = 0; i < n; i++) {
      const tiers = 1 + Math.floor(rand() * 3.4);
      for (let t = 0; t < tiers; t++) {
        const c = CONTAINER_COLORS[Math.floor(rand() * CONTAINER_COLORS.length)];
        if (alongX) boxAt(x0 + i * 6.6, t * 2.6, z0, 6.1, 2.6, 2.44, c, 0.06);
        else boxAt(x0, t * 2.6, z0 + i * 6.6, 2.44, 2.6, 6.1, c, 0.06);
      }
    }
  };
  for (let row = 0; row < 3; row++) {
    stacks(-hx + 2, hz + 4 + row * 3, true, Math.floor((hx * 2) / 6.6));
    stacks(-hx + 2, -hz - 4 - row * 3, true, Math.floor((hx * 2) / 6.6));
    stacks(-hx - 4 - row * 3, -hz + 2, false, Math.floor((hz * 2) / 6.6));
  }
  // warehouses and town inland, then hills
  for (let i = 0; i < 18; i++) {
    const a = Math.PI * 0.55 + (i / 18) * Math.PI * 0.9 + rand() * 0.05;
    const r = 75 + rand() * 30;
    boxAt(Math.cos(a) * r, -0.5, Math.sin(a) * r, 12 + rand() * 18, 8 + rand() * 18, 10 + rand() * 10,
      ["#9aa3ad", "#b6aa98", "#8c7f74", "#a8b4bb"][i % 4], 0.05, a);
  }
  for (let i = 0; i < 16; i++) {
    const a = Math.PI * 0.5 + (i / 16) * Math.PI + rand() * 0.1;
    const r = 130 + rand() * 30;
    const h = 20 + rand() * 25;
    const m = CreateCylinder("mtn", { diameterTop: 0, diameterBottom: 40 + rand() * 30, height: h, tessellation: 5 }, scene);
    m.position.set(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r);
    m.rotation.y = rand() * Math.PI;
    deco(m, ["#7d8fb3", "#8fa1c4", "#6f80a6"][i % 3], 0.08);
  }
  // lighthouse at the end of the breakwater
  const lh = CreateCylinder("lh", { diameterTop: 3, diameterBottom: 4.5, height: 20, tessellation: 8 }, scene);
  lh.position.set(hx + 70, 9, -hz - 50);
  deco(lh, "#f1eee6");
  const lt = CreateCylinder("lt", { diameter: 3.4, height: 3, tessellation: 8 }, scene);
  lt.position.set(hx + 70, 20.5, -hz - 50);
  deco(lt, "#c84a3a");
  boxAt(hx + 40, -1.6, -hz - 50, 60, 1.6, 5, "#8f8b83", 0.03);
}

/**
 * Business park around the "nantes" map (no walls there, so all of this is in view): the street to the
 * west, the neighbours' sheds as plain boxes where the satellite view shows them, woods to the east,
 * then more sheds and trees far away to close the horizon.
 */
/** Wall pictures by name: `assets/signs/<name>.<ext>`. */
const SIGN_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob("./assets/signs/*.{png,webp,jpg}", { eager: true, query: "?url&no-inline", import: "default" }) as Record<string, string>)
    .map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, path.lastIndexOf(".")), url]),
);

function bizparkScenery(scene: Scene, map: MapDef, deco: Deco, rand: () => number) {
  const hx = map.halfX, hz = map.halfZ;
  const NK = NANTES_SCALE; // the plot's own coordinates below are in the units of its first plan
  const boxAt = (x: number, y: number, z: number, w: number, h: number, d: number, hex: string, jit = 0.03, rotY = 0) => {
    const b = CreateBox("hb", { width: w, height: h, depth: d }, scene);
    b.position.set(x, y + h / 2, z);
    b.rotation.y = rotY;
    return deco(b, hex, jit);
  };
  const ASPHALT = "#5f6267", PAVE = "#a9a79e";
  boxAt(0, -1.2, 0, 500, 1, 500, map.land, 0.02);
  /** A shed: walls, a roof slab in another colour, a dark band of doors and windows on the side facing the map. */
  const shed = (x: number, z: number, w: number, d: number, h: number, wall: string, roof: string, face: "n" | "s" | "e" | "w") => {
    boxAt(x, -0.2, z, w, h + 0.2, d, wall);
    boxAt(x, h, z, w + 0.4, 0.35, d + 0.4, roof, 0.02);
    const band = shade(wall, 0.55);
    if (face === "s") boxAt(x, 1, z - d / 2 - 0.03, w * 0.7, 1.6, 0.06, band, 0.02);
    if (face === "n") boxAt(x, 1, z + d / 2 + 0.03, w * 0.7, 1.6, 0.06, band, 0.02);
    if (face === "e") boxAt(x + w / 2 + 0.03, 1, z, 0.06, 1.6, d * 0.7, band, 0.02);
    if (face === "w") boxAt(x - w / 2 - 0.03, 1, z, 0.06, 1.6, d * 0.7, band, 0.02);
  };
  const tree = (x: number, z: number, s: number) => {
    const t = CreateCylinder("tr", { diameter: 0.5 * s, height: 3 * s, tessellation: 5 }, scene);
    t.position.set(x, 1.5 * s - 0.2, z);
    deco(t, "#6b4f38");
    const c = CreateSphere("cr", { diameter: 5 * s, segments: 3 }, scene);
    c.scaling.y = 0.85;
    c.position.set(x, 4.4 * s, z);
    c.rotation.y = rand() * 3;
    deco(c, ["#4e7a40", "#5c8a47", "#467238", "#6a9650"][Math.floor(rand() * 4)], 0.08);
  };
  const parked = (x: number, z: number, alongX: boolean) => {
    const c = ["#dedcd4", "#3a3d42", "#8a8f96", "#b83a3a", "#2f5f9e", "#b4b9bd"][Math.floor(rand() * 6)];
    boxAt(x, -0.2, z, alongX ? 4.2 : 1.8, 1.1, alongX ? 1.8 : 4.2, c);
    boxAt(x, 0.9, z, alongX ? 2.1 : 1.6, 0.5, alongX ? 1.6 : 2.1, "#2c3640", 0.02);
  };

  // the street along the west side: pavement, roadway with centre dashes, the far pavement
  const sx = -hx - 8.5;
  boxAt(-hx - 2, -0.2, 0, 3.6, 0.2, 500, PAVE, 0.02);
  boxAt(sx, -0.25, 0, 9.4, 0.2, 500, ASPHALT, 0.02);
  boxAt(sx - 6.4, -0.2, 0, 3.4, 0.2, 500, PAVE, 0.02);
  for (let z = -120; z <= 120; z += 7) boxAt(sx, -0.05, z, 0.16, 0.012, 3, "#e8e4d8", 0);
  boxAt(-hx - 2, -0.19, -13.4 * NK, 3.7, 0.2, 6.9, ASPHALT, 0.02); // the way in, behind the container
  for (let z = -8 * NK; z < 23 * NK; z += 3.2) { // wooden post-and-rail fence in front of the street hedge
    boxAt(-hx - 0.5, 0, z, 0.16, 0.9, 0.16, "#8a6a4a", 0.04);
    boxAt(-hx - 0.5, 0.62, z + 1.6, 0.08, 0.12, 3.2, "#8a6a4a", 0.04);
  }
  for (const z of [-40, -6, 30, 64]) { // street lights
    boxAt(sx - 5.2, 0, z, 0.2, 8, 0.2, "#6c7075", 0.02);
    boxAt(sx - 4, 7.9, z, 2.4, 0.14, 0.3, "#6c7075", 0.02);
  }
  parked(sx + 1.6, -20, false); parked(sx - 1.8, 41, false);
  // the roundabout south-west of the plot, where a side street leaves to the west
  {
    const rz = -hz - 14;
    const disc = (r: number, y: number, h: number, hex: string) => {
      const c = CreateCylinder("rb", { diameter: r * 2, height: h, tessellation: 20 }, scene);
      c.position.set(sx, y + h / 2, rz);
      return deco(c, hex, 0.02);
    };
    boxAt(sx - 30, -0.25, rz, 52, 0.2, 8, ASPHALT, 0.02); // the side street
    for (let x = sx - 12; x > sx - 54; x -= 7) boxAt(x, -0.05, rz, 3, 0.012, 0.16, "#e8e4d8", 0);
    disc(9, -0.19, 0.2, ASPHALT); // ring road, over the pavements and the centre dashes
    disc(3.4, -0.1, 0.24, "#c9c7be"); // kerb of the central island
    disc(2.9, -0.1, 0.34, "#73a154");
    disc(1.1, 0.2, 0.5, "#4e7a40");
    for (let i = 0; i < 5; i++) { // zebra crossings on the two street arms
      boxAt(sx - 3.6 + i * 1.8, 0.012, rz + 11.5, 0.9, 0.012, 3, "#e8e4d8", 0);
      boxAt(sx - 3.6 + i * 1.8, 0.012, rz - 11.5, 0.9, 0.012, 3, "#e8e4d8", 0);
    }
    for (const a of [0.9, 2.6, 4.2, 5.6]) { // blue roundabout signs
      const x = sx + Math.cos(a) * 3, z = rz + Math.sin(a) * 3;
      boxAt(x, 0.2, z, 0.08, 1.1, 0.08, "#6c7075", 0.02);
      boxAt(x, 1.3, z, 0.6, 0.6, 0.06, "#2f5f9e", 0.02, -a + Math.PI / 2);
    }
    parked(sx - 6.5, rz + 2, false);
  }

  // north: the neighbour's yard, a pale shed with a lower grey wing, a small rusty-roofed building
  boxAt(4, -0.22, hz + 6.5, hx * 2 + 30, 0.2, 13, ASPHALT, 0.02);
  // the sheds stand close to the plot: 7 m behind its north hedge (z 28), inside the map rectangle
  shed(-6, 50, 46, 30, 8.5, "#d3d3ce", "#bfc2c2", "s");
  shed(-34, 46, 9, 22, 4.6, "#8f959b", "#767c82", "s");
  shed(36, 49, 22, 9, 5, "#d5d2c8", "#a5523d", "s");
  for (const x of [-40, -36.5, -33]) parked(x, 32.5, false);
  // company open day in the yard east of the pale shed: marquees, barbecues with sausages, tables, bunting
  {
    const Z = 36; // just behind the north hedge of the plot (z 28)
    const marquee = (x: number, z: number, w: number, d: number, top: string) => {
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) boxAt(x + dx * (w / 2 - 0.1), -0.2, z + dz * (d / 2 - 0.1), 0.12, 2.7, 0.12, "#c9ccd0", 0.02);
      boxAt(x, 2.5, z, w + 0.2, 0.35, d + 0.2, top, 0.02);
      boxAt(x, 2.85, z, w * 0.7, 0.4, d * 0.7, "#f4f2ea", 0.02);
      boxAt(x, 3.25, z, w * 0.35, 0.4, d * 0.35, "#f4f2ea", 0.02);
      boxAt(x, 0.55, z, w * 0.6, 0.06, 0.8, "#e9e6dc", 0.02); // trestle table
      boxAt(x, -0.2, z, w * 0.5, 0.75, 0.08, "#8a6a4a", 0.03);
    };
    const barbecue = (x: number, z: number) => {
      for (const dx of [-0.5, 0.5]) boxAt(x + dx, -0.2, z, 0.08, 0.9, 0.5, "#2a2c30", 0.02);
      boxAt(x, 0.7, z, 1.3, 0.3, 0.7, "#1f2023", 0.02);
      boxAt(x, 1.0, z, 1.2, 0.03, 0.6, "#6c7075", 0.02); // grill
      for (let i = 0; i < 6; i++) boxAt(x - 0.45 + i * 0.18, 1.03, z + (i % 2 ? 0.08 : -0.08), 0.09, 0.08, 0.34, i % 3 ? "#a8452c" : "#7a2f1e", 0.05); // sausages
      for (let i = 0; i < 4; i++) boxAt(x + (rand() - 0.5) * 0.7, 1.7 + i * 0.75, z + (rand() - 0.5) * 0.5, 0.5 + i * 0.2, 0.4, 0.5 + i * 0.2, "#c9c9c6", 0.03); // smoke
    };
    marquee(20, Z + 1, 5, 4, "#f4f2ea"); marquee(27.5, Z + 2.5, 6, 4, "#c8452f"); marquee(36, Z + 1, 5, 4, "#f4f2ea");
    barbecue(23.6, Z - 1.6); barbecue(31.8, Z - 1.2);
    boxAt(25.2, -0.2, Z - 1.7, 0.45, 0.9, 0.45, "#3f6fb0", 0.03); // gas bottle
    for (const x of [22, 30, 38]) { // picnic tables
      boxAt(x, 0.5, Z - 4, 1.8, 0.08, 0.8, "#8a6a4a", 0.04);
      for (const dz of [-0.7, 0.7]) boxAt(x, -0.2, Z - 4 + dz, 1.8, 0.62, 0.3, "#8a6a4a", 0.04);
    }
    // bunting between two masts, high enough to be seen over the hedge
    for (const x of [16.5, 40]) boxAt(x, -0.2, Z - 5.2, 0.14, 4.6, 0.14, "#c9ccd0", 0.02);
    boxAt(28.25, 4.25, Z - 5.2, 23.5, 0.04, 0.04, "#e8e4d8", 0);
    for (let i = 0; i < 22; i++) boxAt(17.5 + i * 1.03, 3.85, Z - 5.2, 0.5, 0.4, 0.03, ["#c8452f", "#f1c232", "#3f6fb0", "#5c8a47"][i % 4], 0);
    for (const [x, c] of [[17, "#c8452f"], [39.6, "#f1c232"], [28, "#3f6fb0"]] as const) { // balloons
      boxAt(x, 2.2, Z + 4.2, 0.03, 1.6, 0.03, "#e8e4d8", 0);
      boxAt(x, 3.8, Z + 4.2, 0.6, 0.7, 0.6, c, 0.02);
    }
  }
  // east: the dark workshop right behind the hedge, its yard, the second orange container, parked cars
  shed(hx + 20, 9, 30, 36, 8, "#5a5f67", "#3f434a", "w");
  boxAt(hx + 4.2, 3.2, 9, 0.2, 0.5, 36.4, "#e6e4dc", 0.02);
  boxAt(hx + 20.5, -0.22, -22, 41, 0.2, 26, ASPHALT, 0.02);
  boxAt(hx + 12, -0.2, -14, 2.44, 2.8, 12.2, "#c8552f", 0.04, 0.5);
  for (let i = 0; i < 9; i++) parked(hx + 44 + (i % 3) * 3, -6 + Math.floor(i / 3) * 9 + rand() * 2, true);
  // south: the neighbour's lane, then the long grey shed with its rusty red roof and blue-grey end
  boxAt(10, -0.22, -hz - 5.5, hx * 2 + 60, 0.2, 9, ASPHALT, 0.02);
  shed(8, -hz - 25, 62, 28, 8.5, "#b4b7b9", "#a5523d", "n");
  shed(49, -hz - 25, 20, 28, 8.5, "#a9b0b8", "#7f8ea3", "n");
  shed(-29, -hz - 19, 13, 14, 5.5, "#7a8088", "#4a4f55", "n");
  // caravans and their trucks parked along that lane, right behind the south hedge (which runs 10° off the axes)
  {
    const A = 0.178, laneZ = (x: number) => (-5.7 - 38 * Math.tan(A) - 12.8) * NK - x * Math.tan(A) - 6.5;
    const caravan = (x: number, len: number, dz = 0) => {
      const z = laneZ(x) + dz, c = Math.cos(A), s = Math.sin(A);
      boxAt(x, 0.35, z, len, 2.15, 2.3, "#eeece4", 0.02, A);
      boxAt(x, 1.05, z, len + 0.04, 0.25, 2.34, ["#7f8ea3", "#a3553d", "#5c8a47"][Math.floor(rand() * 3)], 0.02, A); // stripe
      boxAt(x, 2.5, z, len - 0.5, 0.12, 2, "#dcdad2", 0.02, A); // roof
      boxAt(x + 0.5 * c, 1.45, z - 0.5 * s, 1.3, 0.6, 2.36, "#2c3640", 0.02, A); // windows
      boxAt(x, -0.2, z, 0.7, 0.7, 2.2, "#1c1d20", 0.02, A); // wheels
      boxAt(x + (len / 2 + 0.7) * c, 0.25, z - (len / 2 + 0.7) * s, 1.4, 0.1, 0.5, "#6c7075", 0.02, A); // drawbar
    };
    const truck = (x: number, flatbed: boolean, dz = 0) => {
      const z = laneZ(x) + dz, c = Math.cos(A), s = Math.sin(A);
      boxAt(x + 2 * c, 0.1, z - 2 * s, 1.9, 1.9, 2.1, "#e6e4dc", 0.03, A); // cab
      boxAt(x + 2.5 * c, 1.15, z - 2.5 * s, 0.95, 0.6, 2.14, "#2c3640", 0.02, A);
      if (flatbed) {
        boxAt(x - 0.6 * c, 0.75, z + 0.6 * s, 3.6, 0.18, 2.2, "#6c7075", 0.02, A);
        boxAt(x - 0.6 * c, 0.9, z + 0.6 * s, 3.6, 0.45, 0.08, "#8d9499", 0.02, A);
        boxAt(x - 1 * c, 0.93, z + 1 * s, 1.8, 0.7, 1.6, ["#8a6a4a", "#5a5f67"][Math.floor(rand() * 2)], 0.05, A); // load
      } else boxAt(x - 0.7 * c, 0.3, z + 0.7 * s, 3.6, 2.2, 2.1, "#e6e4dc", 0.03, A);
      for (const d of [1.9, -1.7]) boxAt(x + d * c, -0.2, z - d * s, 0.75, 0.75, 2.2, "#1c1d20", 0.02, A);
    };
    caravan(-30, 5.6); truck(-22.5, false);
    caravan(-13, 6.8, -0.6); truck(-4.5, true, 0.4);
    caravan(4.5, 5.2, 0.3); caravan(12.5, 6.4, -0.5); truck(20.5, false);
    caravan(29, 7, 0.2); truck(37, true, -0.4); caravan(44, 5.4);
    for (const x of [-9, 8.5, 33]) { // gas bottles and a folding table by the doors
      boxAt(x, -0.2, laneZ(x) - 2.2, 0.35, 0.75, 0.35, "#3f6fb0", 0.03);
      boxAt(x + 1.4, 0.45, laneZ(x + 1.4) - 2.4, 1.1, 0.06, 0.7, "#dcdad2", 0.02, A);
    }
  }
  parked(60, -hz - 7, true);
  // across the street: a wide grey shed and a dark office building
  shed(sx - 30, 26, 38, 56, 9, "#8c9198", "#6f747a", "e");
  shed(sx - 24, -30, 26, 26, 7, "#4d5258", "#383c41", "e");
  shed(sx - 26, -72, 30, 30, 8, "#c9c6bd", "#8d9499", "e");
  for (const z of [-22, -19, -16, 4, 10]) parked(sx - 9.5, z, true);

  // woods east and south-east (the plots themselves have very few trees)
  for (let i = 0; i < 46; i++) tree(hx + 42 + rand() * 80, -90 + rand() * 150, 1.3 + rand() * 0.9);
  for (const [x, z] of [[hx + 6, -hz - 2], [hx + 12, -hz - 12], [hx - 8, -hz - 1]]) tree(x, z, 1.2 + rand() * 0.4); // the clump south-east of the gate
  // far away: more sheds, then a belt of trees, so the horizon is never empty
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand() * 0.15;
    const r = 120 + rand() * 45;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (x > hx + 30 && z > -100 && z < 70) continue; // the woods
    boxAt(x, -0.3, z, 24 + rand() * 30, 6 + rand() * 6, 18 + rand() * 22,
      ["#b4b7b9", "#d3d3ce", "#8c9198", "#c9c6bd", "#7a8088"][i % 5], 0.04, rand() < 0.5 ? 0 : Math.PI / 2);
  }
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2, r = 150 + rand() * 70;
    tree(Math.cos(a) * r, Math.sin(a) * r, 1.8 + rand() * 1.4);
  }
}

/** Desert village: sand, more flat-roofed houses beyond the walls, palms, dunes and mesas. */
function desertScenery(scene: Scene, map: MapDef, deco: Deco, rand: () => number) {
  const hx = map.halfX, hz = map.halfZ;
  const boxAt = (x: number, y: number, z: number, w: number, h: number, d: number, hex: string, jit = 0.05) => {
    const b = CreateBox("hb", { width: w, height: h, depth: d }, scene);
    b.position.set(x, y + h / 2, z);
    return deco(b, hex, jit);
  };
  boxAt(0, -1.2, 0, 400, 1, 400, map.land, 0.02);
  const WALLS = ["#e3c99a", "#d9b98a", "#efe2c8", "#d49b72", "#c9a46e", "#e8d6b4"];
  // the village goes on beyond the walls: a ring of houses, some tall enough to show over them
  const ring = (side: "n" | "s" | "e" | "w") => {
    const alongX = side === "n" || side === "s";
    const len = alongX ? hx * 2 + 6 : hz * 2 + 6;
    const sgn = side === "n" || side === "e" ? 1 : -1;
    for (let u = -len / 2; u < len / 2;) {
      const w = 5 + rand() * 6, d = 6 + rand() * 6, h = 6 + rand() * 6;
      const along = u + w / 2;
      const out = (alongX ? hz : hx) + 1.5 + d / 2 + rand() * 3;
      const px = alongX ? along : sgn * out, pz = alongX ? sgn * out : along;
      const c = WALLS[Math.floor(rand() * WALLS.length)];
      const bw = alongX ? w : d, bd = alongX ? d : w;
      boxAt(px, 0, pz, bw, h, bd, c);
      boxAt(px, h, pz, bw + 0.2, 0.45, bd + 0.2, shade(c, 0.85), 0.02); // parapet
      if (rand() < 0.35) boxAt(px + (rand() - 0.5) * 2, h, pz + (rand() - 0.5) * 2, 2.4, 2.3, 2.4, c); // roof room
      u += w + 0.4;
    }
  };
  ring("n"); ring("s"); ring("e"); ring("w");
  // watch tower beyond the north-west corner (landmark)
  boxAt(-hx - 14, 0, hz + 14, 5, 22, 5, "#d7b98c", 0.02);
  boxAt(-hx - 14, 22, hz + 14, 6.2, 1, 6.2, "#b9966a", 0.02);
  boxAt(-hx - 14, 23, hz + 14, 3, 3, 3, "#d7b98c", 0.02);
  // palms between the houses and the dunes
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.max(hx, hz) + 24 + rand() * 30;
    palm(scene, deco, Math.cos(a) * r, Math.sin(a) * r, 0.9 + rand() * 0.5, rand);
  }
  // dunes, then mesas on the horizon
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + rand() * 0.2;
    const r = 100 + rand() * 40;
    const d = CreateSphere("dune", { diameter: 34 + rand() * 30, segments: 4 }, scene);
    d.scaling.y = 0.22 + rand() * 0.15;
    d.position.set(Math.cos(a) * r, -1, Math.sin(a) * r);
    deco(d, ["#e2bd83", "#d8ae72", "#e8c995"][i % 3], 0.05);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + rand() * 0.4;
    const r = 155 + rand() * 30;
    const h = 22 + rand() * 26;
    const w = 40 + rand() * 40;
    const m = CreateCylinder("mesa", { diameterTop: w * 0.7, diameterBottom: w, height: h, tessellation: 7 }, scene);
    m.position.set(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r);
    m.rotation.y = rand() * Math.PI;
    deco(m, ["#c27a4f", "#b56c45", "#cf8c5c"][i % 3], 0.06);
  }
}

function palm(scene: Scene, deco: Deco, x: number, z: number, s: number, rand: () => number) {
  const tilt = (0.08 + rand() * 0.12), dir = rand() * Math.PI * 2;
  const tx = Math.cos(dir), tz = Math.sin(dir);
  let px = x, py = 0, pz = z;
  for (let k = 0; k < 3; k++) {
    const t = tilt * (k + 1);
    const seg = CreateCylinder("pt", { diameterTop: 0.36 * s, diameterBottom: 0.5 * s, height: 2.5 * s, tessellation: 5 }, scene);
    seg.position.set(px + tx * Math.sin(t) * 1.25 * s, py + Math.cos(t) * 1.25 * s, pz + tz * Math.sin(t) * 1.25 * s);
    seg.rotation.set(tz * t, 0, -tx * t);
    deco(seg, k % 2 ? "#8a6845" : "#7a5a3a");
    px += tx * Math.sin(t) * 2.4 * s; pz += tz * Math.sin(t) * 2.4 * s; py += Math.cos(t) * 2.4 * s;
  }
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + rand() * 0.3;
    const leaf = CreateBox("pl", { width: 3.4 * s, height: 0.08, depth: 0.7 * s }, scene);
    leaf.position.set(px + Math.cos(a) * 1.5 * s, py - 0.35 * s, pz + Math.sin(a) * 1.5 * s);
    leaf.rotation.set(0, -a, -0.45);
    deco(leaf, ["#4f8a3a", "#5f9a44", "#3f7a32"][k % 3], 0.08);
  }
}

// ------------------------------------------------------------------------- sky
// One unlit mesh: a vertex-coloured gradient dome + the sun/moon disc (+ stars at night).
function buildSky(scene: Scene, amb: Ambiance): Mesh {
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
  return sky;
}

// ---------------------------------------------------------------------- lamps
// Night only. Wall lamps placed by the map, all baked: the fixtures are one mesh with the lit world
// material, the light itself is additive quads (bulb glow, wall wash, floor pool) merged into one mesh.
function buildLamps(scene: Scene, worldMat: StandardMaterial, lamps: readonly LampDef[], warm: Color3): Mesh[] {
  const fixtures: Mesh[] = [];
  const light: Mesh[] = [];
  const quad = (w: number, h: number, at: Vector3, normal: Vector3, k: number) => {
    const p = CreatePlane("l", { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE }, scene);
    p.position = at;
    p.lookAt(at.add(normal));
    paint(p, warm.scale(k).toHexString());
    light.push(p);
  };
  for (const L of lamps) {
    const { nx, nz } = L, Y = L.y;
    const n = new Vector3(nx, 0, nz);
    const t = new Vector3(nz, 0, nx); // along the wall
    const base = new Vector3(L.x, 0, L.z); // on the wall face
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
    const top = Y + (Y >= 4.4 ? 2.9 : 1), bottom = Math.max(0.1, Y - 4.1); // low lamps: stay on the wall
    quad(6, top - bottom, base.add(n.scale(0.04)).add(new Vector3(0, (top + bottom) / 2, 0)), n, 0.42);
    const size = L.pool ?? 9;
    const pool = CreatePlane("pool", { size }, scene);
    pool.position = base.add(n.scale(size / 3)).add(new Vector3(0, 0.02, 0));
    pool.rotation.x = Math.PI / 2;
    paint(pool, warm.scale(0.5).toHexString());
    light.push(pool);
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
  return [fx, glow];
}

// ------------------------------------------------------------------- box details
// Purely visual trims added around a collision box, chosen by its kind (and the map's theme).
// They hug its faces (protruding a few cm at most), so what you see is what you collide with and
// what stops bullets.
export type Add = (x: number, y: number, z: number, w: number, h: number, d: number, hex: string, rotY?: number, rotZ?: number) => void;

export const shade = (hex: string, k: number) => {
  const c = Color3.FromHexString(hex);
  return new Color3(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k)).toHexString();
};

function detail(b: MapBox, add: Add, theme: SceneryKind) {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  const P = 0.03; // protrusion
  const along = sx >= sz ? "x" : "z";
  const L = along === "x" ? sx : sz, T = along === "x" ? sz : sx;
  /** Strip on both long faces at position u along the box. */
  const onLongFaces = (u: number, y: number, w: number, h: number, depth: number, hex: string) => {
    for (const side of [-1, 1]) {
      if (along === "x") add(cx + u, y, cz + side * (T / 2 + depth / 2), w, h, depth, hex);
      else add(cx + side * (T / 2 + depth / 2), y, cz + u, depth, h, w, hex);
    }
  };

  switch (b.kind) {
    case "container": {
      // corrugated long sides, dark frame, lock bars on the doors
      const rib = shade(b.color, 0.82);
      for (let u = -L / 2 + 0.35; u <= L / 2 - 0.3; u += 0.36) onLongFaces(u, cy, 0.13, sy - 0.24, P, rib);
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
    case "crate": {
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
    case "wall":
    case "building": {
      if (theme === "desert") {
        // lime plaster: darker base band, light cornice on top, small dark windows high on long walls
        add(cx, y0 + 0.25, cz, sx + 2 * P, 0.5, sz + 2 * P, shade(b.color, 0.8));
        add(cx, y1 - 0.12, cz, sx + 0.1, 0.24, sz + 0.1, shade(b.color, 1.08));
        if (sy >= 4 && T >= 1.5 && L >= 4) {
          for (let u = -L / 2 + 2.4; u <= L / 2 - 2.4; u += 4.2) {
            onLongFaces(u, y0 + 3.3, 0.7, 0.9, 0.04, "#4a3b30");
            onLongFaces(u, y0 + 2.8, 0.9, 0.08, 0.07, shade(b.color, 1.1)); // sill
          }
        }
        return;
      }
      if (theme === "harbor") {
        // brick warehouse / concrete fence: dark skirting, panel joints, a light band near the top
        add(cx, y0 + 0.2, cz, sx + 2 * P, 0.4, sz + 2 * P, shade(b.color, 0.65));
        const step = b.kind === "wall" ? 4 : 3;
        for (let u = -L / 2 + step; u < L / 2 - 0.5; u += step) onLongFaces(u, cy, 0.08, sy, 0.03, shade(b.color, 0.7));
        if (sy > 3) onLongFaces(0, y1 - 0.6, L, 0.18, 0.03, shade(b.color, 1.18));
        return;
      }
      // skirting + pilasters along the long faces
      add(cx, y0 + 0.17, cz, sx + 2 * P, 0.34, sz + 2 * P, shade(b.color, 0.7));
      const step = b.kind === "wall" ? 8 : 2.75;
      const pil = shade(b.color, 0.88);
      for (let u = -L / 2 + step / 2; u < L / 2; u += step) onLongFaces(u, cy, 0.45, sy, 0.08, pil);
      return;
    }
    case "platform":
    case "stairs": {
      // light nosing on the top edges: steps and ledges read clearly
      const nose = shade(b.color, 1.22), w = 0.08;
      add(cx, y1 + 0.005, z0 + w / 2, sx, 0.02, w, nose);
      add(cx, y1 + 0.005, z1 - w / 2, sx, 0.02, w, nose);
      add(x0 + w / 2, y1 + 0.005, cz, w, 0.02, sz, nose);
      add(x1 - w / 2, y1 + 0.005, cz, w, 0.02, sz, nose);
      if (b.kind === "platform") {
        if (y0 > 0.5) add(cx, y0 + 0.08, cz, sx + 2 * P, 0.16, sz + 2 * P, shade(b.color, 0.7)); // slab edge (gallery)
        else add(cx, y0 + 0.15, cz, sx + 2 * P, 0.3, sz + 2 * P, shade(b.color, 0.7));
      }
      return;
    }
    case "pillar": {
      const d = shade(b.color, 0.7);
      add(cx, y0 + 0.2, cz, sx + 0.16, 0.4, sz + 0.16, d);
      add(cx, y1 - 0.15, cz, sx + 0.16, 0.3, sz + 0.16, d);
      return;
    }
    case "cover": {
      // painted concrete barrier: dark foot, light rounded-looking top
      add(cx, y0 + 0.08, cz, sx + 2 * P, 0.16, sz + 2 * P, "#5b5750");
      add(cx, y1 - 0.04, cz, sx + 2 * P, 0.08, sz + 2 * P, shade(b.color, 1.15));
      return;
    }
    case "rail": {
      // steel parapet: light top bar, posts every metre or so, kick plate
      add(cx, y1 - 0.04, cz, sx + 0.06, 0.08, sz + 0.06, shade(b.color, 1.25));
      add(cx, y0 + 0.08, cz, sx + 2 * P, 0.16, sz + 2 * P, shade(b.color, 0.6));
      const n = Math.max(1, Math.round(L / 1.2));
      for (let i = 0; i <= n; i++) {
        const u = -L / 2 + (i * L) / n;
        if (along === "x") add(cx + u, cy, cz, 0.07, sy, T + 0.06, shade(b.color, 0.7));
        else add(cx, cy, cz + u, T + 0.06, sy, 0.07, shade(b.color, 0.7));
      }
      return;
    }
    case "arch": {
      // lintel over a passage: darker soffit, light frame bands, a keystone
      add(cx, y0 + 0.05, cz, sx + 2 * P, 0.1, sz + 2 * P, shade(b.color, 0.72));
      add(cx, y1 - 0.1, cz, sx + 0.1, 0.2, sz + 0.1, shade(b.color, 1.08));
      onLongFaces(0, cy, 0.5, sy * 0.8, 0.05, shade(b.color, 0.9));
      return;
    }
    case "door": {
      // wooden door: vertical boards, frame, iron studs
      const fr = shade(b.color, 0.65);
      const w = along === "x" ? sx : sz;
      for (let u = -w / 2 + 0.22; u < w / 2 - 0.1; u += 0.22) onLongFaces(u, cy, 0.03, sy - 0.1, 0.02, shade(b.color, 0.8));
      onLongFaces(0, y1 - 0.05, w + 0.12, 0.1, 0.04, fr);
      onLongFaces(-w / 2 - 0.03, cy, 0.1, sy, 0.04, fr);
      onLongFaces(w / 2 + 0.03, cy, 0.1, sy, 0.04, fr);
      onLongFaces(0, y0 + sy * 0.3, w - 0.1, 0.06, 0.03, "#3b3a38");
      onLongFaces(0, y0 + sy * 0.72, w - 0.1, 0.06, 0.03, "#3b3a38");
      onLongFaces(w * 0.32, y0 + 1.05, 0.08, 0.12, 0.05, "#c9a24a"); // handle
      return;
    }
    case "roof": {
      // awning or flat roof slab: darker edge band and stripes on top
      add(cx, y0 + 0.03, cz, sx + 0.04, 0.06, sz + 0.04, shade(b.color, 0.7));
      for (let u = -L / 2 + 0.5; u < L / 2 - 0.2; u += 1) {
        if (along === "x") add(cx + u, y1 + 0.004, cz, 0.45, 0.01, T, shade(b.color, 1.15));
        else add(cx, y1 + 0.004, cz + u, T, 0.01, 0.45, shade(b.color, 1.15));
      }
      return;
    }
    default:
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
