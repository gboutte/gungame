// Pooled visual effects: tracers, impact particles, bullet holes, blood splatters and pools, muzzle flashes,
// shell casings, soft sprites (dust, smoke, glows, rings) for running, hits, deaths, spawns and level-ups.
// Everything is created once and reused; materials are shared.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/instancedMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { raycastMap } from "../shared/physics";

interface Particle { m: InstancedMesh; vx: number; vy: number; vz: number; life: number; max: number; grow: number; spin: number }
interface Tracer { m: InstancedMesh; from: Vector3; dir: Vector3; len: number; d: number }
interface Decal { m: InstancedMesh; life: number }
/** Blood splatter on a wall or the floor: shrinks away over its last second. */
interface Splat { m: InstancedMesh; life: number; size: number }
/** Blood pool under a body: spreads, then shrinks away when its player is back or after a while. */
interface Pool { m: InstancedMesh; id: string; t: number; life: number; size: number }
interface Flash { m: Mesh; life: number }
/** Soft sprite (dust, smoke, glow, ring), tinted and faded through its instance colour. */
interface Sprite {
  m: InstancedMesh; c: Color4; life: number; max: number;
  vx: number; vy: number; vz: number; s0: number; s1: number; a: number; drag: number; rise: number;
}
/** What we remember of a remote player to derive its speed, grounding, life and level changes. */
interface Track {
  x: number; y: number; z: number; speed: number; ground: number; dustT: number; side: number;
  alive: boolean; level: number; seen: boolean;
  pend: number; // > = 0: came back to life, spawn effect waits for the rendered position to jump there
}

const TRACER_SPEED = 320; // m/s, slow enough to be seen
const TRACER_LEN = 2.4; // m

// Pool caps (perf-guidelines: every effect states its cap). All instances are created up front;
// when a pool is full the new effect is skipped (or the oldest flash recycled).
const MAX_PUFFS = 80; // alpha-blended dust / smoke / blood mist
const MAX_GLOWS = 40; // additive soft glows (hit pop, death flash, spawn and level-up motes)
const MAX_RINGS = 8; // additive rings (spawn-in on the ground, level-up above the head)
const MAX_SPLATS = 40; // blood splatters on walls and floors (alpha-tested, one draw call)
const MAX_POOLS = 8; // blood pools under the bodies (alpha-tested, one draw call)
const SPLAT_LIFE = 12; // s
const SPLAT_REACH = 2.6; // m behind the victim where a wall still gets blood
const POOL_SPREAD = 2.2; // s for a pool to reach its full size
const POOL_LIFE = 12; // s at most (its player usually respawns first)
const MAX_FLASHES_LOCAL = 2; // muzzle flashes of our own gun
const MAX_FLASHES_WORLD = 10; // muzzle flashes of other players
const Z_AXIS = new Vector3(0, 0, 1);

function emissive(scene: Scene, name: string, c: Color3): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = c;
  m.emissiveColor = c;
  m.disableLighting = true;
  m.specularColor = Color3.Black();
  return m;
}

/** Procedural additive texture (white on black). */
function glowTexture(scene: Scene, name: string, draw: (ctx: CanvasRenderingContext2D, s: number) => void): DynamicTexture {
  const s = 128;
  const t = new DynamicTexture(name, { width: s, height: s }, scene, true);
  const ctx = t.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, s, s);
  draw(ctx, s);
  t.update();
  return t;
}

function additive(scene: Scene, name: string, tex: DynamicTexture, tint: Color3): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = tint;
  m.emissiveTexture = tex;
  m.opacityTexture = tex;
  m.opacityTexture.getAlphaFromRGB = true;
  m.alphaMode = Constants.ALPHA_ADD;
  m.disableLighting = true;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  return m;
}

/** White texture whose alpha is a radial falloff (`ring` = hollow centre). */
function softTexture(scene: Scene, name: string, ring: boolean): DynamicTexture {
  const s = 64;
  const t = new DynamicTexture(name, { width: s, height: s }, scene, true);
  const ctx = t.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, s, s);
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2 - 1);
  if (ring) {
    g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.62, "rgba(255,255,255,0)");
    g.addColorStop(0.82, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)");
  } else {
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.35, "rgba(255,255,255,0.65)");
    g.addColorStop(1, "rgba(255,255,255,0)");
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  t.update();
  t.hasAlpha = true;
  return t;
}

/** Sprite material: colour and alpha = texture x instance colour. Dust is lit, glows are additive. */
function spriteMaterial(scene: Scene, name: string, tex: DynamicTexture, add: boolean): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseTexture = tex;
  m.useAlphaFromDiffuseTexture = true;
  m.diffuseColor = add ? Color3.Black() : new Color3(0.75, 0.75, 0.75);
  m.emissiveColor = add ? Color3.White() : new Color3(0.42, 0.42, 0.42); // dust stays readable in the shade
  m.specularColor = Color3.Black();
  m.disableLighting = add;
  if (add) m.alphaMode = Constants.ALPHA_ADD;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  return m;
}

export class Fx {
  private tracers: Tracer[] = [];
  private particles: Particle[] = [];
  private decals: Decal[] = [];
  private splats: Splat[] = [];
  private pools: Pool[] = [];
  private flashes: Flash[] = [];
  private dustBase: Mesh;
  private bloodBase: Mesh;
  private sparkBase: Mesh;
  private casingBase: Mesh;
  private holeBase: Mesh;
  private tracerBase: Mesh;
  private flashMat: StandardMaterial;
  private flashLight: PointLight;
  private lightLife = 0;
  private tmp = new Vector3();
  private puffs: Sprite[] = [];
  private glows: Sprite[] = [];
  private rings: Sprite[] = [];
  private tracks = new Map<string, Track>();

  constructor(private scene: Scene) {
    // tracers are instances of one hidden box: one draw call for all of them
    this.tracerBase = CreateBox("tr", { size: 1 }, scene);
    this.tracerBase.material = emissive(scene, "tracer", new Color3(1, 0.86, 0.5));
    this.tracerBase.isPickable = false;
    this.tracerBase.isVisible = false;

    // muzzle flash: a 4-point star with a hot core
    const star = glowTexture(scene, "flashTex", (ctx, s) => {
      const c = s / 2;
      ctx.translate(c, c);
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2 + (i % 2 ? 0.15 : -0.1));
        const g = ctx.createLinearGradient(0, 0, c, 0);
        g.addColorStop(0, "#fff"); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(0, -c * 0.16); ctx.lineTo(c * (i % 2 ? 0.75 : 1), 0); ctx.lineTo(0, c * 0.16); ctx.fill();
      }
      const r = ctx.createRadialGradient(0, 0, 0, 0, 0, c * 0.45);
      r.addColorStop(0, "#fff"); r.addColorStop(0.5, "#aaa"); r.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = r;
      ctx.beginPath(); ctx.arc(0, 0, c * 0.45, 0, Math.PI * 2); ctx.fill();
    });
    this.flashMat = additive(scene, "flash", star, new Color3(1, 0.78, 0.38));

    // one light for the local player's shots: short warm flash on the surroundings
    this.flashLight = new PointLight("muzzleLight", Vector3.Zero(), scene);
    this.flashLight.diffuse = new Color3(1, 0.75, 0.4);
    this.flashLight.specular = Color3.Black();
    this.flashLight.range = 7;
    this.flashLight.intensity = 0;

    const base = (name: string, w: number, h: number, d: number, c: Color3, lit = true) => {
      const b = CreateBox(name, { width: w, height: h, depth: d }, scene);
      const m = lit ? new StandardMaterial(name + "m", scene) : emissive(scene, name + "m", c);
      if (lit) { m.diffuseColor = c; m.specularColor = Color3.Black(); }
      b.material = m;
      b.isPickable = false;
      b.isVisible = false;
      return b;
    };
    this.dustBase = base("dust", 0.05, 0.05, 0.05, new Color3(0.6, 0.57, 0.52)); // now small chips; dust is soft sprites
    this.bloodBase = base("blood", 0.06, 0.06, 0.06, new Color3(0.62, 0.05, 0.07));
    this.sparkBase = base("spark", 0.015, 0.015, 0.09, new Color3(1, 0.8, 0.35), false);
    this.casingBase = base("casing", 0.012, 0.012, 0.035, new Color3(0.85, 0.65, 0.25));
    (this.casingBase.material as StandardMaterial).specularColor = new Color3(0.6, 0.5, 0.3);
    this.casingBase.renderingGroupId = 1; // drawn with the first-person gun

    // bullet hole: dark centre, soft scorched ring (alpha-tested, no sorting)
    const holeTex = new DynamicTexture("holeTex", { width: 64, height: 64 }, scene, true);
    const hctx = holeTex.getContext() as CanvasRenderingContext2D;
    const hg = hctx.createRadialGradient(32, 32, 0, 32, 32, 31);
    hg.addColorStop(0, "rgba(10,10,10,1)"); hg.addColorStop(0.28, "rgba(20,18,16,1)");
    hg.addColorStop(0.32, "rgba(60,55,50,0.85)"); hg.addColorStop(1, "rgba(60,55,50,0)");
    hctx.fillStyle = hg;
    hctx.fillRect(0, 0, 64, 64);
    holeTex.update();
    holeTex.hasAlpha = true;
    this.holeBase = CreatePlane("hole", { size: 0.13 }, scene);
    const hm = new StandardMaterial("holem", scene);
    hm.diffuseTexture = holeTex;
    hm.useAlphaFromDiffuseTexture = true; // Babylon 9 tests alpha after all alpha computations: the texture's must count
    hm.specularColor = Color3.Black();
    hm.transparencyMode = 1; // ALPHATEST
    hm.alphaCutOff = 0.25;
    hm.zOffset = -2;
    this.holeBase.material = hm;
    this.holeBase.isVisible = false;
    this.holeBase.isPickable = false;

    // blood: a splatter (blob, streaks and drops) on walls and floors, a rounder pool under the bodies
    const decal = (name: string, draw: (ctx: CanvasRenderingContext2D) => void, n: number) => {
      const tex = new DynamicTexture(name + "Tex", { width: 128, height: 128 }, scene, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 128, 128);
      draw(ctx);
      tex.update();
      tex.hasAlpha = true;
      const b = CreatePlane(name, { size: 1 }, scene);
      const m = new StandardMaterial(name + "m", scene);
      m.diffuseTexture = tex;
      m.useAlphaFromDiffuseTexture = true; // see the bullet hole
      m.diffuseColor = new Color3(0.9, 0.9, 0.9);
      m.specularColor = new Color3(0.25, 0.12, 0.12); // a little wet
      m.specularPower = 48;
      m.transparencyMode = 1; // ALPHATEST: no sorting, no blending
      m.alphaCutOff = 0.4;
      m.zOffset = -3;
      b.material = m;
      b.isVisible = false;
      b.isPickable = false;
      const out: InstancedMesh[] = [];
      for (let i = 0; i < n; i++) {
        const inst = b.createInstance(name + i);
        inst.isPickable = false;
        inst.isVisible = false;
        out.push(inst);
      }
      return out;
    };
    const RED = "rgb(112,10,14)", DARK = "rgb(78,4,8)";
    const blob = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c: string) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.splats = decal("splat", (ctx) => {
      for (let i = 0; i < 9; i++) { const a = rnd() * Math.PI * 2, d = rnd() * 16; blob(ctx, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 10 + rnd() * 12, i < 3 ? DARK : RED); }
      for (let i = 0; i < 7; i++) { // streaks thrown outwards, ending in a drop
        const a = rnd() * Math.PI * 2, len = 26 + rnd() * 30;
        ctx.strokeStyle = RED; ctx.lineCap = "round"; ctx.lineWidth = 3 + rnd() * 4;
        ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(64 + Math.cos(a) * len, 64 + Math.sin(a) * len); ctx.stroke();
        blob(ctx, 64 + Math.cos(a) * len, 64 + Math.sin(a) * len, 3 + rnd() * 3, RED);
      }
      for (let i = 0; i < 14; i++) { const a = rnd() * Math.PI * 2, d = 30 + rnd() * 30; blob(ctx, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1.5 + rnd() * 3, RED); }
    }, MAX_SPLATS).map((m) => ({ m, life: 0, size: 1 }));
    this.pools = decal("bloodPool", (ctx) => {
      for (let i = 0; i < 10; i++) { const a = rnd() * Math.PI * 2, d = rnd() * 22; blob(ctx, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d * 0.8, 18 + rnd() * 16, i < 4 ? DARK : RED); }
      for (let i = 0; i < 6; i++) { const a = rnd() * Math.PI * 2, d = 46 + rnd() * 10; blob(ctx, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 2 + rnd() * 4, RED); }
    }, MAX_POOLS).map((m) => ({ m, id: "", t: 0, life: 0, size: 1 }));

    // muzzle flash pools, built now (merging meshes mid-fight would stutter)
    for (let i = 0; i < MAX_FLASHES_LOCAL + MAX_FLASHES_WORLD; i++) this.flashes.push(this.makeFlash(i < MAX_FLASHES_LOCAL ? 1 : 0));

    // soft sprites: dust / smoke (blended, lit), glows and rings (additive). One draw call per pool.
    const soft = softTexture(scene, "softTex", false);
    const pool = (name: string, mat: StandardMaterial, flat: boolean, n: number, into: Sprite[]) => {
      const b = CreatePlane(name, { size: 1 }, scene);
      if (flat) { b.rotation.x = Math.PI / 2; b.bakeCurrentTransformIntoVertices(); }
      b.material = mat;
      b.isPickable = false;
      b.hasVertexAlpha = true;
      b.registerInstancedBuffer("color", 4);
      b.instancedBuffers.color = new Color4(1, 1, 1, 0);
      b.isVisible = false;
      for (let i = 0; i < n; i++) {
        const m = b.createInstance(name + i);
        m.isPickable = false;
        if (!flat) m.billboardMode = Mesh.BILLBOARDMODE_ALL;
        const c = new Color4(1, 1, 1, 0);
        m.instancedBuffers.color = c;
        m.isVisible = false;
        into.push({ m, c, life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, a: 1, drag: 0, rise: 0 });
      }
    };
    pool("puff", spriteMaterial(scene, "puffm", soft, false), false, MAX_PUFFS, this.puffs);
    pool("glow", spriteMaterial(scene, "glowm", soft, true), false, MAX_GLOWS, this.glows);
    pool("ring", spriteMaterial(scene, "ringm", softTexture(scene, "ringTex", true), true), true, MAX_RINGS, this.rings);

    // compile the sprite and flash shaders on the first frame (in view but invisible: alpha 0 / tiny),
    // so the first hit, death or spawn of the match does not stutter
    scene.onBeforeRenderObservable.addOnce(() => {
      const cam = scene.activeCamera;
      if (!cam) return;
      cam.getDirection(Z_AXIS).scaleToRef(2, this.tmp).addInPlace(cam.globalPosition);
      for (const p of [this.puffs[0], this.glows[0], this.rings[0]]) { p.m.position.copyFrom(this.tmp); p.m.isVisible = true; }
      for (const f of this.flashes) { f.m.position.copyFrom(this.tmp); f.m.scaling.setAll(0.0001); f.m.isVisible = true; }
      scene.onAfterRenderObservable.addOnce(() => {
        for (const p of [this.puffs[0], this.glows[0], this.rings[0]]) if (p.life <= 0) p.m.isVisible = false;
        for (const f of this.flashes) if (f.life <= 0) f.m.isVisible = false;
      });
    });
  }

  private makeFlash(renderingGroupId: number): Flash {
    // two crossed quads along the barrel + one facing forward
    const a = CreatePlane("mfa", { width: 1, height: 1 }, this.scene);
    a.rotation.y = Math.PI / 2; a.scaling.x = 2; a.position.z = 0.6;
    const b = a.clone("mfb"); b.rotation.z = Math.PI / 2;
    const c = CreatePlane("mfc", { size: 0.9 }, this.scene); c.position.z = 0.05;
    a.bakeCurrentTransformIntoVertices(); b.bakeCurrentTransformIntoVertices(); c.bakeCurrentTransformIntoVertices();
    const m = Mesh.MergeMeshes([a, b, c], true)!;
    m.material = this.flashMat;
    m.isPickable = false;
    m.renderingGroupId = renderingGroupId;
    m.isVisible = false;
    return { m, life: 0 };
  }

  /** A bright streak travelling from the muzzle to the hit point. */
  tracer(from: Vector3, to: Vector3) {
    const len = Vector3.Distance(from, to);
    if (len < 1) return;
    let t = this.tracers.find((x) => x.d >= x.len);
    if (!t) {
      if (this.tracers.length > 60) return;
      const m = this.tracerBase.createInstance("tri");
      m.isPickable = false;
      t = { m, from: new Vector3(), dir: new Vector3(), len: 0, d: 0 };
      this.tracers.push(t);
    }
    t.from.copyFrom(from);
    to.subtractToRef(from, t.dir).scaleInPlace(1 / len);
    t.len = len;
    t.d = 0;
    t.m.isVisible = true;
    this.placeTracer(t);
  }

  private placeTracer(t: Tracer) {
    const head = Math.min(t.len, t.d + TRACER_LEN);
    const tail = Math.max(0, Math.min(t.d, t.len));
    const segLen = Math.max(0.01, head - tail);
    t.m.scaling.set(0.012, 0.012, segLen);
    t.dir.scaleToRef((head + tail) / 2, t.m.position).addInPlace(t.from);
    t.m.position.addToRef(t.dir, this.tmp);
    t.m.lookAt(this.tmp);
  }

  /** `dir`: the shot's direction, for a hit on a player: blood lands on what is behind the victim. */
  impact(p: Vector3, normal: [number, number, number] | null, blood: boolean, dir?: Vector3) {
    if (blood) {
      // hit on a player: a short bright pop, a red mist and a few drops
      this.sprite(this.glows, p.x, p.y, p.z, 1, 0.45, 0.35, 0.9, 0.09, 0.25, 0.5);
      const mist = this.sprite(this.puffs, p.x, p.y, p.z, 0.55, 0.05, 0.06, 0.6, 0.35, 0.12, 0.45);
      if (mist) { mist.vy = 0.2; mist.drag = 4; }
      for (let i = 0; i < 7; i++) this.spawnParticle(this.bloodBase, p, normal, 2.6, 0.5, 0, 0);
      if (dir) this.spray(p, dir);
      return;
    }
    for (let i = 0; i < 5; i++) this.spawnParticle(this.sparkBase, p, normal, 6, 0.18, 0, 0);
    for (let i = 0; i < 3; i++) this.spawnParticle(this.dustBase, p, normal, 1.8, 0.45, 0, 9); // chips
    const nx = normal ? normal[0] : 0, ny = normal ? normal[1] : 1, nz = normal ? normal[2] : 0;
    for (let i = 0; i < 2; i++) {
      const d = this.sprite(this.puffs, p.x + nx * 0.05, p.y + ny * 0.05, p.z + nz * 0.05, 0.72, 0.7, 0.65, 0.6, 0.5 + i * 0.3, 0.08, 0.4 + i * 0.18);
      if (d) { const sp = 0.9 + i * 0.7; d.vx = nx * sp; d.vy = ny * sp + 0.15; d.vz = nz * sp; d.drag = 4; d.rise = 0.3; }
    }
    if (normal) this.hole(p, normal);
  }

  /** Brass ejected to the right of the shooter. */
  casing(at: Vector3, right: Vector3) {
    this.spawnParticle(this.casingBase, at, [right.x, right.y + 0.45, right.z], 1.3, 0.55, 0, 18);
  }

  private spawnParticle(base: Mesh, p: Vector3, n: [number, number, number] | null, speed: number, life: number, grow: number, spin: number) {
    let part = this.particles.find((x) => x.life <= 0 && x.m.sourceMesh === base);
    if (!part) {
      if (this.particles.length > 220) return null;
      const m = base.createInstance("pi");
      m.isPickable = false;
      part = { m, vx: 0, vy: 0, vz: 0, life: 0, max: 0, grow: 0, spin: 0 };
      this.particles.push(part);
    }
    const nx = n ? n[0] : 0, ny = n ? n[1] : 1, nz = n ? n[2] : 0;
    part.m.isVisible = true;
    part.m.position.copyFrom(p);
    part.vx = (nx + (Math.random() - 0.5) * 1.4) * speed;
    part.vy = (ny + Math.random() * 1.0) * speed;
    part.vz = (nz + (Math.random() - 0.5) * 1.4) * speed;
    part.life = part.max = life * (0.6 + Math.random() * 0.6);
    part.grow = grow;
    part.spin = spin;
    part.m.scaling.setAll(1);
    part.m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    // sparks fly along their velocity
    if (base === this.sparkBase) { this.tmp.set(p.x + part.vx, p.y + part.vy, p.z + part.vz); part.m.lookAt(this.tmp); }
    return part;
  }

  /** Removes every bullet hole and every blood stain at once (the map changed). */
  clearHoles() {
    for (const d of this.decals) { d.life = 0; d.m.isVisible = false; }
    for (const d of this.splats) { d.life = 0; d.m.isVisible = false; }
    for (const d of this.pools) { d.life = 0; d.m.isVisible = false; }
  }

  /** Blood thrown through the victim: on the wall behind it if one is close, and a few drops on the floor. */
  private spray(p: Vector3, dir: Vector3) {
    const wall = raycastMap(p.x, p.y, p.z, dir.x, dir.y, dir.z, SPLAT_REACH);
    if (wall) this.splat(p.x + dir.x * wall.dist, p.y + dir.y * wall.dist, p.z + dir.z * wall.dist, wall.normal, 0.75 + 0.6 * (1 - wall.dist / SPLAT_REACH));
    // the floor, a little further along the shot
    const ahead = 0.35 + Math.random() * 0.5;
    const fx = p.x + dir.x * ahead, fz = p.z + dir.z * ahead;
    const floor = raycastMap(fx, p.y, fz, 0, -1, 0, 2.2);
    if (floor && floor.normal[1] > 0.7) this.splat(fx, p.y - floor.dist, fz, floor.normal, 0.45 + Math.random() * 0.3);
  }

  private splat(x: number, y: number, z: number, n: readonly number[], size: number) {
    let d = this.splats.find((s) => s.life <= 0);
    if (!d) d = this.splats.reduce((a, b) => (a.life < b.life ? a : b)); // all in use: the oldest goes
    d.life = SPLAT_LIFE;
    d.size = size * (0.85 + Math.random() * 0.3);
    d.m.isVisible = true;
    d.m.position.set(x + n[0] * 0.008, y + n[1] * 0.008, z + n[2] * 0.008);
    this.tmp.set(x - n[0], y - n[1], z - n[2]); // planes face -Z: look away from the surface
    d.m.lookAt(this.tmp);
    d.m.rotate(Z_AXIS, Math.random() * Math.PI * 2);
    d.m.scaling.setAll(d.size);
  }

  /** A pool spreading under a body lying at (x, y, z) (feet height). */
  pool(id: string, x: number, y: number, z: number) {
    const floor = raycastMap(x, y + 0.4, z, 0, -1, 0, 3);
    if (!floor || floor.normal[1] < 0.7) return;
    let d = this.pools.find((p) => p.id === id && p.life > 0) ?? this.pools.find((p) => p.life <= 0);
    if (!d) d = this.pools.reduce((a, b) => (a.life < b.life ? a : b));
    d.id = id; d.t = 0; d.life = POOL_LIFE; d.size = 1.1 + Math.random() * 0.4;
    d.m.isVisible = true;
    d.m.position.set(x, y + 0.4 - floor.dist + 0.012, z);
    d.m.rotation.set(Math.PI / 2, Math.random() * Math.PI * 2, 0);
    d.m.scaling.setAll(0.01);
  }

  private hole(p: Vector3, n: [number, number, number]) {
    let d = this.decals.find((x) => x.life <= 0);
    if (!d) {
      if (this.decals.length >= 80) d = this.decals.reduce((a, b) => (a.life < b.life ? a : b));
      else {
        const m = this.holeBase.createInstance("hi");
        m.isPickable = false;
        d = { m, life: 0 };
        this.decals.push(d);
      }
    }
    d.life = 10;
    d.m.isVisible = true;
    d.m.position.set(p.x + n[0] * 0.006, p.y + n[1] * 0.006, p.z + n[2] * 0.006);
    // planes face -Z: look away from the wall
    this.tmp.set(p.x - n[0], p.y - n[1], p.z - n[2]);
    d.m.lookAt(this.tmp);
    d.m.rotate(Z_AXIS, Math.random() * Math.PI);
    d.m.scaling.setAll(0.8 + Math.random() * 0.4);
  }

  /**
   * Star-shaped flash at the muzzle, oriented along `dir` when given.
   * `renderingGroupId` 1 = the player's own gun (drawn over the world, and lights up the surroundings).
   */
  muzzleFlash(at: Vector3, size = 0.18, renderingGroupId = 0, dir?: Vector3) {
    let f: Flash | null = null;
    for (const x of this.flashes) {
      if (x.m.renderingGroupId !== renderingGroupId) continue;
      if (x.life <= 0) { f = x; break; }
      if (!f || x.life < f.life) f = x; // all busy: recycle the oldest
    }
    if (!f) return;
    f.life = 0.045;
    f.m.isVisible = true;
    f.m.position.copyFrom(at);
    if (dir) { at.addToRef(dir, this.tmp); f.m.lookAt(this.tmp); }
    f.m.rotate(Z_AXIS, Math.random() * Math.PI);
    f.m.scaling.setAll(size * (0.8 + Math.random() * 0.45));
    if (renderingGroupId === 1) {
      this.flashLight.position.copyFrom(at);
      this.flashLight.intensity = 1.6;
      this.lightLife = 0.05;
    }
  }

  // ------------------------------------------------------------ soft sprites

  /** Free sprite of a pool, or null when the pool is full (the effect is skipped). */
  private sprite(pool: Sprite[], x: number, y: number, z: number, r: number, g: number, b: number, a: number,
    life: number, s0: number, s1: number): Sprite | null {
    let p: Sprite | null = null;
    for (let i = 0; i < pool.length; i++) if (pool[i].life <= 0) { p = pool[i]; break; }
    if (!p) return null;
    p.m.position.set(x, y, z);
    p.c.set(r, g, b, 0);
    p.a = a;
    p.life = p.max = life;
    p.s0 = s0; p.s1 = s1;
    p.vx = p.vy = p.vz = 0;
    p.drag = 3; p.rise = 0;
    p.m.scaling.setAll(s0);
    p.m.isVisible = true;
    return p;
  }

  private dust(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, a = 0.5) {
    const p = this.sprite(this.puffs, x, y, z, 0.74, 0.7, 0.62, a, life * (0.8 + Math.random() * 0.4), size * 0.35, size);
    if (!p) return;
    p.vx = vx; p.vy = vy; p.vz = vz; p.rise = 0.35;
  }

  /**
   * Called every frame for each remote player with its rendered position. Derives its speed and
   * grounding itself (no dependency on what the avatar exposes) and emits: dust at the feet while it
   * runs faster than `walkSpeed` on the ground, a burst when it dies, a spawn-in effect when it comes
   * back, a burst above its head when it reaches the next weapon (`level`, `last` = final level).
   * `emit = false` (killcam replay) keeps the tracking up to date without effects.
   */
  remote(id: string, x: number, y: number, z: number, alive: boolean, level: number, last: boolean, dt: number, walkSpeed: number, emit: boolean) {
    let t = this.tracks.get(id);
    if (!t) {
      t = { x, y, z, speed: 0, ground: 0, dustT: 0, side: 1, alive, level, seen: false, pend: -1 };
      this.tracks.set(id, t);
    }
    if (dt > 0 && t.seen) {
      const dx = x - t.x, dz = z - t.z;
      const dist = Math.hypot(dx, dz);
      const inst = dist / dt;
      const vy = (y - t.y) / dt;
      const jumped = dist > 3; // teleport (respawn): the interpolation jumps to the spawn point
      if (jumped) t.speed = 0;
      else t.speed += (inst - t.speed) * Math.min(1, dt * 12);
      if (t.pend >= 0) {
        t.pend += dt;
        if (!alive) t.pend = -1;
        else if (jumped || t.pend > 0.35) { t.pend = -1; if (emit) this.spawnIn(x, y, z); }
      }
      t.ground = Math.abs(vy) < 0.9 ? t.ground + dt : 0;
      if (emit && alive && t.alive && t.ground > 0.12 && t.speed > walkSpeed * 1.08 && dist > 1e-4 && !jumped) {
        t.dustT -= dt;
        if (t.dustT <= 0) {
          t.dustT = 0.07 + Math.random() * 0.04;
          t.side = -t.side;
          const ux = dx / dist, uz = dz / dist; // run direction
          const k = Math.min(1, (t.speed - walkSpeed) / walkSpeed + 0.4);
          this.dust(x - ux * 0.25 + uz * 0.14 * t.side, y + 0.08, z - uz * 0.25 - ux * 0.14 * t.side,
            -ux * 0.8 + (Math.random() - 0.5) * 0.4, 0.35 + Math.random() * 0.3, -uz * 0.8 + (Math.random() - 0.5) * 0.4,
            0.8 + 0.45 * k, 0.75, 0.55 + 0.2 * k);
        }
      }
    }
    if (emit && t.seen) {
      if (alive !== t.alive) {
        if (alive) { t.pend = 0; this.dryPool(id); } else { this.deathBurst(x, y, z); this.pool(id, x, y, z); }
      }
      else if (alive && level > t.level) this.levelUp(x, y, z, last);
    }
    t.x = x; t.y = y; t.z = z; t.alive = alive; t.level = level; t.seen = true;
  }

  forget(id: string) { this.tracks.delete(id); this.dryPool(id); }

  /** Its player is back (or gone): the pool shrinks away. */
  private dryPool(id: string) {
    for (const p of this.pools) if (p.id === id && p.life > 1) p.life = 1;
  }

  /** Someone died: a warm flash at the chest, a few drops, and a ring of dust at the feet. */
  deathBurst(x: number, y: number, z: number) {
    this.sprite(this.glows, x, y + 1.1, z, 1, 0.55, 0.4, 0.8, 0.16, 0.5, 1.3);
    this.tmp.set(x, y + 1.1, z);
    for (let i = 0; i < 6; i++) this.spawnParticle(this.bloodBase, this.tmp, null, 2.2, 0.55, 0, 0);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.4;
      this.dust(x + Math.sin(a) * 0.25, y + 0.1, z + Math.cos(a) * 0.25, Math.sin(a) * 2.4, 0.25 + Math.random() * 0.3, Math.cos(a) * 2.4, 0.95, 0.85, 0.5);
    }
  }

  /** Someone (re)appeared: a ring sweeping out on the ground and a few motes rising through the body. */
  spawnIn(x: number, y: number, z: number) {
    const r1 = this.sprite(this.rings, x, y + 0.04, z, 0.55, 0.85, 1, 0.9, 0.55, 0.3, 2.4);
    if (r1) r1.drag = 0;
    const r2 = this.sprite(this.rings, x, y + 0.05, z, 0.55, 0.85, 1, 0.55, 0.8, 0.2, 1.6);
    if (r2) r2.drag = 0;
    this.sprite(this.glows, x, y + 1, z, 0.5, 0.8, 1, 0.28, 0.35, 1.0, 1.8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const p = this.sprite(this.glows, x + Math.sin(a) * 0.45, y + 0.1 + Math.random() * 0.4, z + Math.cos(a) * 0.45,
        0.6, 0.9, 1, 0.9, 0.7 + Math.random() * 0.3, 0.14, 0.06);
      if (p) { p.vy = 2.2 + Math.random() * 1.2; p.drag = 1.5; p.vx = -Math.sin(a) * 0.3; p.vz = -Math.cos(a) * 0.3; }
    }
  }

  /** A player reached the next weapon: a golden pop above the head (bigger, red-gold, on the last one). */
  levelUp(x: number, y: number, z: number, last: boolean) {
    const r = 1, g = last ? 0.55 : 0.82, b = last ? 0.25 : 0.35;
    const h = y + 2.35;
    this.sprite(this.glows, x, h, z, r, g, b, 0.9, 0.3, 0.3, last ? 1.4 : 0.9);
    const ring = this.sprite(this.rings, x, h - 0.2, z, r, g, b, 0.9, last ? 0.7 : 0.5, 0.2, last ? 2.2 : 1.4);
    if (ring) { ring.drag = 0; ring.vy = 0.6; }
    const n = last ? 10 : 6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p = this.sprite(this.glows, x, h, z, r, g, b, 1, 0.55 + Math.random() * 0.25, 0.16, 0.05);
      if (p) { p.vx = Math.sin(a) * 2.2; p.vz = Math.cos(a) * 2.2; p.vy = 1.4 + Math.random(); p.drag = 3.5; }
    }
  }

  update(dt: number) {
    for (const t of this.tracers) {
      if (t.d >= t.len) continue;
      t.d += TRACER_SPEED * dt;
      if (t.d >= t.len) { t.m.isVisible = false; continue; }
      this.placeTracer(t);
    }
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      const k = p.life / p.max;
      if (p.grow) {
        // dust: drifts, swells and fades
        p.vx *= 1 - dt * 4; p.vy = p.vy * (1 - dt * 4) + dt * 0.4; p.vz *= 1 - dt * 4;
        p.m.scaling.setAll((1 + (1 - k) * p.grow) * Math.min(1, k * 3));
      } else {
        p.vy -= 14 * dt;
        p.m.scaling.setAll(p.spin ? 1 : Math.max(0.05, k));
      }
      if (p.spin) { p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * 0.7 * dt; }
      p.m.position.x += p.vx * dt;
      p.m.position.y += p.vy * dt;
      p.m.position.z += p.vz * dt;
      if (p.life <= 0) p.m.isVisible = false;
    }
    for (const d of this.decals) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) d.m.isVisible = false;
    }
    for (const d of this.splats) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) d.m.isVisible = false;
      else if (d.life < 1) d.m.scaling.setAll(d.size * d.life);
    }
    for (const d of this.pools) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.t += dt;
      if (d.life <= 0) { d.m.isVisible = false; continue; }
      const k = Math.min(1, d.t / POOL_SPREAD);
      d.m.scaling.setAll(d.size * (1 - (1 - k) * (1 - k)) * Math.min(1, d.life)); // eases out, shrinks at the end
    }
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) f.m.isVisible = false;
    }
    this.updateSprites(this.puffs, dt);
    this.updateSprites(this.glows, dt);
    this.updateSprites(this.rings, dt);
    if (this.lightLife > 0) {
      this.lightLife -= dt;
      this.flashLight.intensity = this.lightLife > 0 ? 1.6 * (this.lightLife / 0.05) : 0;
    }
  }

  private updateSprites(pool: Sprite[], dt: number) {
    for (const p of pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.m.isVisible = false; p.c.a = 0; continue; }
      const k = 1 - p.life / p.max; // 0 -> 1 over the lifetime
      const damp = Math.max(0, 1 - dt * p.drag);
      p.vx *= damp; p.vz *= damp; p.vy = p.vy * damp + p.rise * dt;
      p.m.position.x += p.vx * dt;
      p.m.position.y += p.vy * dt;
      p.m.position.z += p.vz * dt;
      const e = 1 - (1 - k) * (1 - k); // ease-out growth
      p.m.scaling.setAll(p.s0 + (p.s1 - p.s0) * e);
      p.c.a = p.a * Math.min(1, k * 8) * (1 - k); // quick fade-in, long fade-out
    }
  }
}
