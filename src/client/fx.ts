// Pooled visual effects: tracers, impact particles, bullet holes, muzzle flashes, shell casings.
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
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

interface Particle { m: InstancedMesh; vx: number; vy: number; vz: number; life: number; max: number; grow: number; spin: number }
interface Tracer { m: InstancedMesh; from: Vector3; dir: Vector3; len: number; d: number }
interface Decal { m: InstancedMesh; life: number }
interface Flash { m: Mesh; life: number }

const TRACER_SPEED = 320; // m/s, slow enough to be seen
const TRACER_LEN = 2.4; // m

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

export class Fx {
  private tracers: Tracer[] = [];
  private particles: Particle[] = [];
  private decals: Decal[] = [];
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
    this.dustBase = base("dust", 0.1, 0.1, 0.1, new Color3(0.72, 0.68, 0.6));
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
    hm.useAlphaFromDiffuseTexture = false;
    hm.specularColor = Color3.Black();
    hm.transparencyMode = 1; // ALPHATEST
    hm.alphaCutOff = 0.25;
    hm.zOffset = -2;
    this.holeBase.material = hm;
    this.holeBase.isVisible = false;
    this.holeBase.isPickable = false;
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

  impact(p: Vector3, normal: [number, number, number] | null, blood: boolean) {
    if (blood) {
      for (let i = 0; i < 9; i++) this.spawnParticle(this.bloodBase, p, normal, 2.6, 0.5, 0, 0);
      return;
    }
    for (let i = 0; i < 5; i++) this.spawnParticle(this.sparkBase, p, normal, 6, 0.18, 0, 0);
    for (let i = 0; i < 4; i++) this.spawnParticle(this.dustBase, p, normal, 1.2, 0.55, 2.2, 3);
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
    const [nx, ny, nz] = n ?? [0, 1, 0];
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
    d.m.rotate(new Vector3(0, 0, 1), Math.random() * Math.PI);
    d.m.scaling.setAll(0.8 + Math.random() * 0.4);
  }

  /**
   * Star-shaped flash at the muzzle, oriented along `dir` when given.
   * `local` = the player's own gun (drawn over the world, and lights up the surroundings).
   */
  muzzleFlash(at: Vector3, size = 0.18, renderingGroupId = 0, dir?: Vector3) {
    let f = this.flashes.find((x) => x.life <= 0 && x.m.renderingGroupId === renderingGroupId);
    if (!f) {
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
      f = { m, life: 0 };
      this.flashes.push(f);
    }
    f.life = 0.045;
    f.m.isVisible = true;
    f.m.position.copyFrom(at);
    if (dir) { at.addToRef(dir, this.tmp); f.m.lookAt(this.tmp); }
    f.m.rotate(new Vector3(0, 0, 1), Math.random() * Math.PI);
    f.m.scaling.setAll(size * (0.8 + Math.random() * 0.45));
    if (renderingGroupId === 1) {
      this.flashLight.position.copyFrom(at);
      this.flashLight.intensity = 1.6;
      this.lightLife = 0.05;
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
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) f.m.isVisible = false;
    }
    if (this.lightLife > 0) {
      this.lightLife -= dt;
      this.flashLight.intensity = this.lightLife > 0 ? 1.6 * (this.lightLife / 0.05) : 0;
    }
  }
}
