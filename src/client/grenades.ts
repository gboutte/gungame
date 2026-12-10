// Grenades on the client: flying grenades (replaying the shared deterministic trajectory),
// the trajectory preview while G is held, and the explosion.
//
// Everything is created once in the constructor, nothing during a fight. Caps:
//   flying grenades  MAX_FLYING instances of the frag model (820 tris each, 1 draw call for all)
//   preview          MAX_DOTS instanced dots (80 tris each, 1 draw call) + 1 landing marker (2 tris)
//   explosions       MAX_BLASTS flash billboards and shockwave rings (2 tris each),
//                    MAX_SCORCH scorch marks (2 tris each, fade out after SCORCH_LIFE s),
//                    MAX_PUFFS fire/smoke puffs (80 tris each) and MAX_CHIPS sparks/debris (12 tris each),
//                    both as thin instances: 1 draw call each whatever the number of blasts.
// When a pool is full the oldest element is recycled. No dynamic light.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { simulateGrenade, type GrenadePath } from "../shared/grenade";
import { raycastMap } from "../shared/physics";
import { MAP_BOXES, type MapBox } from "../shared/map";
import { grenadeSource } from "./models";
import type { Fx } from "./fx";

const DOT_SPACING = 0.42; // m between two preview dots
const DOT_SPEED = 1.1; // m/s: the dots slowly march along the arc
const MAX_DOTS = 90;
const MAX_FLYING = 8;
const MAX_BLASTS = 4;
const MAX_SCORCH = 6;
const MAX_PUFFS = 72; // 10 fire + 8 smoke per blast
const MAX_CHIPS = 96; // 16 sparks + 8 debris per blast
const SCORCH_LIFE = 14; // s
const NADE_SCALE = 1.35; // the model is 0.13 m tall: a bit bigger so it reads at a distance

interface Flying { id: string; mesh: InstancedMesh; path: GrenadePath; t: number; fuse: number; live: boolean; spin: number }
interface Blast { flash: Mesh; ring: Mesh; t: number; r: number; live: boolean }
interface Scorch { m: Mesh; t: number }

// particle records in flat arrays (no object per particle)
const P = 12; // puffs: x y z vx vy vz age life size kind(0 fire, 1 smoke) yaw pitch
const C = 12; // chips: x y z vx vy vz age life kind(0 spark, 1 debris) groundY spin size

function canvasTexture(scene: Scene, name: string, draw: (ctx: CanvasRenderingContext2D, s: number) => void, bg = "#000"): DynamicTexture {
  const s = 128;
  const t = new DynamicTexture(name, { width: s, height: s }, scene, true);
  const ctx = t.getContext() as CanvasRenderingContext2D;
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, s, s); } else ctx.clearRect(0, 0, s, s);
  draw(ctx, s);
  t.update();
  return t;
}

/** Glowing material: colour from a white-on-black texture, blended (additive or normal). */
function glowMat(scene: Scene, name: string, tex: DynamicTexture, tint: Color3, add: boolean): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = tint;
  m.emissiveTexture = tex;
  m.opacityTexture = tex;
  tex.getAlphaFromRGB = true;
  m.alphaMode = add ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
  m.disableLighting = true;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  return m;
}

export class Grenades {
  private flying: Flying[] = [];
  private blasts: Blast[] = [];
  private scorches: Scorch[] = [];
  private dots: InstancedMesh[] = [];
  private dotBase: Mesh;
  private marker: Mesh;
  private preview: GrenadePath | null = null;
  private previewT = 0;
  private warming = true; // first frame: everything is drawn once out of sight

  private puffMesh: Mesh;
  private puffs = new Float32Array(MAX_PUFFS * P);
  private puffMat = new Float32Array(MAX_PUFFS * 16);
  private puffCol = new Float32Array(MAX_PUFFS * 4);
  private puffNext = 0;
  private chipMesh: Mesh;
  private chips = new Float32Array(MAX_CHIPS * C);
  private chipMat = new Float32Array(MAX_CHIPS * 16);
  private chipCol = new Float32Array(MAX_CHIPS * 4);
  private chipNext = 0;

  // temporaries (no allocation per frame)
  private tS = new Vector3();
  private tT = new Vector3();
  private tQ = new Quaternion();
  private tM = new Matrix();
  private tV = new Vector3();

  /** boxes: level geometry for the floor tests (the lab passes its own). */
  constructor(private scene: Scene, private fx: Fx, private boxes: readonly MapBox[] = MAP_BOXES) {
    // --- flying grenades: instances of the frag model
    const nadeMat = new StandardMaterial("nadeMat", scene);
    nadeMat.specularColor = new Color3(0.3, 0.3, 0.3);
    const src = grenadeSource(scene, nadeMat);
    for (let i = 0; i < MAX_FLYING; i++) {
      const mesh = src.createInstance("nade" + i);
      mesh.scaling.setAll(NADE_SCALE);
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.flying.push({ id: "", mesh, path: { points: [], end: [0, 0, 0] }, t: 0, fuse: 0, live: false, spin: 1 });
    }

    // --- trajectory preview: marching dots and a landing marker
    const dotMat = new StandardMaterial("nadeDotMat", scene);
    dotMat.diffuseColor = Color3.Black();
    dotMat.specularColor = Color3.Black();
    dotMat.emissiveColor = new Color3(1, 0.9, 0.55);
    dotMat.disableLighting = true;
    this.dotBase = CreateIcoSphere("nadeDot", { radius: 0.035, subdivisions: 1 }, scene);
    this.dotBase.material = dotMat;
    this.dotBase.isPickable = false;
    this.dotBase.isVisible = false;
    for (let i = 0; i < MAX_DOTS; i++) {
      const d = this.dotBase.createInstance("nadeDot" + i);
      d.isPickable = false;
      d.isVisible = false;
      this.dots.push(d);
    }
    const markTex = canvasTexture(scene, "nadeMarkTex", (ctx, s) => {
      const c = s / 2;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = s * 0.06;
      ctx.beginPath(); ctx.arc(c, c, s * 0.4, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = s * 0.03;
      ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.arc(c, c, s * 0.24, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(c, c, s * 0.07, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 4; i++) { // four ticks pointing inward
        ctx.save(); ctx.translate(c, c); ctx.rotate((i * Math.PI) / 2);
        ctx.fillRect(-s * 0.025, -s * 0.5, s * 0.05, s * 0.12);
        ctx.restore();
      }
    });
    this.marker = CreateGround("nadeMarker", { width: 0.95, height: 0.95 }, scene);
    this.marker.material = glowMat(scene, "nadeMarkerMat", markTex, new Color3(1, 0.85, 0.35), false);
    this.marker.isPickable = false;
    this.marker.setEnabled(false);

    // --- explosions: flash, shockwave ring, scorch marks
    const flashTex = canvasTexture(scene, "blastFlashTex", (ctx, s) => {
      const c = s / 2;
      const g = ctx.createRadialGradient(c, c, 0, c, c, c);
      g.addColorStop(0, "#fff"); g.addColorStop(0.2, "#eee"); g.addColorStop(0.5, "#555"); g.addColorStop(1, "#000");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    });
    const flashMat = glowMat(scene, "blastFlashMat", flashTex, new Color3(1, 0.78, 0.45), true);
    const ringTex = canvasTexture(scene, "blastRingTex", (ctx, s) => {
      const c = s / 2;
      const g = ctx.createRadialGradient(c, c, 0, c, c, c);
      g.addColorStop(0, "#000"); g.addColorStop(0.62, "#111"); g.addColorStop(0.86, "#fff"); g.addColorStop(0.93, "#888"); g.addColorStop(1, "#000");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    });
    const ringMat = glowMat(scene, "blastRingMat", ringTex, new Color3(1, 0.9, 0.72), false);
    for (let i = 0; i < MAX_BLASTS; i++) {
      const flash = CreatePlane("blastFlash" + i, { size: 1 }, scene);
      flash.billboardMode = Mesh.BILLBOARDMODE_ALL;
      flash.material = flashMat;
      flash.isPickable = false;
      flash.setEnabled(false);
      const ring = CreateGround("blastRing" + i, { width: 1, height: 1 }, scene);
      ring.material = ringMat;
      ring.isPickable = false;
      ring.setEnabled(false);
      this.blasts.push({ flash, ring, t: 0, r: 0, live: false });
    }
    // scorch: an irregular dark blotch (alpha blended, drawn just over the floor)
    const scorchTex = canvasTexture(scene, "scorchTex", (ctx, s) => {
      const c = s / 2;
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 14; i++) {
        const a = rnd() * Math.PI * 2, d = rnd() * s * 0.2, r = s * (0.14 + rnd() * 0.16);
        const x = c + Math.cos(a) * d, y = c + Math.sin(a) * d;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(14,12,10,0.55)"); g.addColorStop(1, "rgba(14,12,10,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
      }
      for (let i = 0; i < 22; i++) { // radial streaks
        const a = rnd() * Math.PI * 2, l = s * (0.3 + rnd() * 0.18);
        ctx.strokeStyle = "rgba(20,16,12,0.35)";
        ctx.lineWidth = 1 + rnd() * 3;
        ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(c + Math.cos(a) * l, c + Math.sin(a) * l); ctx.stroke();
      }
    }, "");
    scorchTex.hasAlpha = true;
    const scorchMat = new StandardMaterial("scorchMat", scene);
    scorchMat.diffuseTexture = scorchTex;
    scorchMat.useAlphaFromDiffuseTexture = true;
    scorchMat.specularColor = Color3.Black();
    scorchMat.disableDepthWrite = true;
    scorchMat.zOffset = -2;
    for (let i = 0; i < MAX_SCORCH; i++) {
      const m = CreateGround("scorch" + i, { width: 1, height: 1 }, scene);
      m.material = scorchMat;
      m.isPickable = false;
      m.setEnabled(false);
      this.scorches.push({ m, t: SCORCH_LIFE });
    }

    // --- fire / smoke puffs and sparks / debris: thin instances, colour per instance
    const puffMat = new StandardMaterial("puffMat", scene);
    puffMat.diffuseColor = Color3.White();
    puffMat.specularColor = Color3.Black();
    puffMat.emissiveColor = new Color3(0.3, 0.3, 0.3); // partly self-lit; fire colours go over 1 to glow
    this.puffMesh = CreateIcoSphere("puffs", { radius: 0.5, subdivisions: 1, flat: true }, scene);
    this.chipMesh = CreateBox("chips", { size: 1 }, scene);
    const chipMat = puffMat.clone("chipMat");
    for (const [m, mat, mats, cols] of [
      [this.puffMesh, puffMat, this.puffMat, this.puffCol], [this.chipMesh, chipMat, this.chipMat, this.chipCol],
    ] as const) {
      m.material = mat;
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true; // bounds are not recomputed when the particles move
      m.thinInstanceSetBuffer("matrix", mats, 16, false);
      m.thinInstanceSetBuffer("color", cols, 4, false);
      m.thinInstanceCount = 1;
      m.setEnabled(false);
    }

    // warm up every shader (grenade, dots, marker, flash, ring, scorch, puffs, chips) on the first frame,
    // out of sight, so the first throw / explosion of the match does not stutter
    const warm: AbstractMesh[] = [this.flying[0].mesh, this.dots[0], this.marker, this.blasts[0].flash, this.blasts[0].ring,
      this.scorches[0].m, this.puffMesh, this.chipMesh];
    Matrix.TranslationToRef(0, -50, 0, this.tM);
    this.tM.copyToArray(this.puffMat, 0);
    this.tM.copyToArray(this.chipMat, 0);
    for (const m of warm) {
      if (m !== this.puffMesh && m !== this.chipMesh) m.position.set(0, -50, 0);
      m.alwaysSelectAsActiveMesh = true;
      m.isVisible = true;
      m.setEnabled(true);
    }
    this.blasts[0].flash.visibility = this.blasts[0].ring.visibility = this.scorches[0].m.visibility = 0.5;
    scene.onAfterRenderObservable.addOnce(() => {
      for (const m of warm) {
        if (m === this.puffMesh || m === this.chipMesh) continue;
        m.alwaysSelectAsActiveMesh = false;
        if (!this.flying.some((f) => f.live && f.mesh === m) && !this.blasts.some((b) => b.live && (b.flash === m || b.ring === m))
          && !this.scorches.some((s) => s.t < SCORCH_LIFE && s.m === m) && !(m === this.marker && this.preview)) m.setEnabled(false);
      }
      this.dots[0].isVisible = false;
      this.warming = false;
      this.syncThin();
    });
  }

  /** A grenade was thrown (by us or someone else): replay its trajectory. */
  spawn(id: string, o: [number, number, number], v: [number, number, number], fuse: number, gravity: number, bounce: number) {
    // free slot, else recycle the oldest one
    let f = this.flying.find((x) => !x.live);
    if (!f) f = this.flying.reduce((a, b) => (b.t > a.t ? b : a));
    f.id = id; f.t = 0; f.fuse = fuse; f.live = true;
    f.spin = Math.random() < 0.5 ? -1 : 1;
    simulateGrenade(o, v, fuse, gravity, bounce, undefined, f.path);
    f.mesh.position.set(o[0], o[1], o[2]);
    f.mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    f.mesh.setEnabled(true);
  }

  /** Server says a grenade from `id` exploded: remove its flying mesh, show the blast. */
  explode(id: string, x: number, y: number, z: number, r: number) {
    let best: Flying | null = null, bestD = Infinity;
    for (const f of this.flying) {
      if (!f.live || f.id !== id) continue;
      const p = f.mesh.position, d = (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2;
      if (d < bestD) { bestD = d; best = f; }
    }
    if (best) this.free(best);

    // floor under the blast (scorch mark, shockwave, debris bounce)
    const hit = raycastMap(x, y + 0.2, z, 0, -1, 0, 1.6, this.boxes);
    const gy = hit && hit.normal[1] > 0.5 ? y + 0.2 - hit.dist : NaN;

    let b = this.blasts.find((q) => !q.live);
    if (!b) b = this.blasts.reduce((a, c) => (c.t > a.t ? c : a));
    b.t = 0; b.r = r; b.live = true;
    b.flash.position.set(x, y + 0.4, z);
    b.flash.scaling.setAll(0.01);
    b.flash.setEnabled(true);
    b.ring.position.set(x, (gy === gy ? gy : y) + 0.04, z);
    b.ring.scaling.setAll(0.01);
    b.ring.setEnabled(true);

    if (gy === gy) {
      let s = this.scorches[0];
      for (const q of this.scorches) if (q.t > s.t) s = q;
      s.t = 0;
      s.m.position.set(x, gy + 0.012, z);
      s.m.rotation.y = Math.random() * Math.PI * 2;
      s.m.scaling.setAll(2.4 + Math.random() * 0.6);
      s.m.visibility = 1;
      s.m.setEnabled(true);
    }

    const cy = (gy === gy ? Math.max(gy + 0.35, y) : y);
    for (let i = 0; i < 10; i++) { // fireball
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.2) * 1.2, sp = 3 + Math.random() * 4;
      this.addPuff(x, cy, z, Math.cos(a) * Math.cos(e) * sp, Math.abs(Math.sin(e)) * sp + 1.5, Math.sin(a) * Math.cos(e) * sp,
        0.4 + Math.random() * 0.3, 0.8 + Math.random() * 0.7, 0, 0);
    }
    for (let i = 0; i < 8; i++) { // smoke, rising after the fire
      const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 2;
      this.addPuff(x + Math.cos(a) * 0.4, cy + 0.2, z + Math.sin(a) * 0.4, Math.cos(a) * sp, 1 + Math.random() * 1.5, Math.sin(a) * sp,
        1.4 + Math.random() * 1.0, 0.7 + Math.random() * 0.7, 1, 0.12 + Math.random() * 0.25);
    }
    const floor = gy === gy ? gy : y - 50;
    for (let i = 0; i < 16; i++) { // sparks
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2 - 0.1, sp = 9 + Math.random() * 10;
      this.addChip(x, cy, z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 2, Math.sin(a) * Math.cos(e) * sp,
        0.35 + Math.random() * 0.45, 0, floor);
    }
    for (let i = 0; i < 8; i++) { // debris
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 5;
      this.addChip(x, cy, z, Math.cos(a) * sp, 4 + Math.random() * 5, Math.sin(a) * sp, 1.3 + Math.random() * 0.8, 1, floor);
    }
    this.tV.set(x, (gy === gy ? gy : y) + 0.1, z);
    this.fx.impact(this.tV, [0, 1, 0], false);
    this.fx.impact(this.tV, [0, 1, 0], false);
  }

  private addPuff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind: number, delay: number) {
    const o = this.puffNext * P;
    this.puffNext = (this.puffNext + 1) % MAX_PUFFS;
    const a = this.puffs;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = vx; a[o + 4] = vy; a[o + 5] = vz;
    a[o + 6] = -delay; a[o + 7] = life; a[o + 8] = size; a[o + 9] = kind;
    a[o + 10] = Math.random() * 6.28; a[o + 11] = Math.random() * 6.28;
  }

  private addChip(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, kind: number, floor: number) {
    const o = this.chipNext * C;
    this.chipNext = (this.chipNext + 1) % MAX_CHIPS;
    const a = this.chips;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = vx; a[o + 4] = vy; a[o + 5] = vz;
    a[o + 6] = 0; a[o + 7] = life; a[o + 8] = kind; a[o + 9] = floor;
    a[o + 10] = (Math.random() - 0.5) * 30; a[o + 11] = kind ? 0.05 + Math.random() * 0.07 : 0.022;
  }

  /** Trajectory preview while aiming a throw (null hides it). The dots are placed in update(). */
  setPreview(path: GrenadePath | null) {
    this.preview = path;
    if (path) {
      this.marker.position.set(path.end[0], path.end[1] - 0.1, path.end[2]);
      // stand on the floor under the resting point (the path stops at the grenade's centre)
      const hit = raycastMap(path.end[0], path.end[1], path.end[2], 0, -1, 0, 0.6, this.boxes);
      if (hit) this.marker.position.y = path.end[1] - hit.dist + 0.03;
      this.marker.setEnabled(true);
    } else {
      this.marker.setEnabled(false);
      for (const d of this.dots) d.isVisible = false;
    }
  }

  private placeDots() {
    const path = this.preview!;
    const pts = path.points;
    let used = 0;
    // first dot ~1 m from the hand (closer ones fill the screen); the phase makes them march
    let carry = DOT_SPACING - 1.0 + ((this.previewT * DOT_SPEED) % DOT_SPACING);
    let dist = 0;
    for (let i = 1; i < pts.length && used < MAX_DOTS; i++) {
      const a = pts[i - 1], b = pts[i];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (seg < 1e-4) continue;
      let t = DOT_SPACING - carry;
      while (t <= seg && used < MAX_DOTS) {
        const k = t / seg;
        const d = this.dots[used++];
        d.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
        // grow in over the first metres
        d.scaling.setAll(Math.min(1, 0.35 + (dist + t) * 0.18));
        d.isVisible = true;
        t += DOT_SPACING;
      }
      carry = seg - (t - DOT_SPACING);
      dist += seg;
    }
    for (let i = used; i < MAX_DOTS; i++) { if (!this.dots[i].isVisible) break; this.dots[i].isVisible = false; }
  }

  update(dt: number) {
    for (const f of this.flying) {
      if (!f.live) continue;
      f.t += dt;
      const pts = f.path.points;
      const k = Math.min(pts.length - 1, f.t * 30);
      const a = pts[Math.floor(k)], b = pts[Math.min(pts.length - 1, Math.floor(k) + 1)];
      const u = k - Math.floor(k);
      f.mesh.position.set(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
      // tumble while it flies, roll while it slides, rest when it stops
      const speed = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 30;
      f.mesh.rotation.x += dt * f.spin * Math.min(12, speed * 1.2);
      f.mesh.rotation.z += dt * f.spin * Math.min(5, speed * 0.4);
      if (f.t > f.fuse + 1.5) this.free(f); // explosion message lost
    }

    if (this.preview) {
      this.previewT += dt;
      this.placeDots();
      const s = 1 + Math.sin(this.previewT * 6) * 0.07;
      this.marker.scaling.set(s, 1, s);
      this.marker.rotation.y += dt * 0.8;
    }

    for (const b of this.blasts) {
      if (!b.live) continue;
      b.t += dt;
      // flash: pops in 40 ms, gone at 0.2 s
      const kf = b.t / 0.2;
      if (kf < 1) {
        b.flash.scaling.setAll(b.r * 0.85 * (0.35 + 0.65 * Math.min(1, b.t / 0.04)));
        b.flash.visibility = 1 - kf * kf;
      } else if (b.flash.isEnabled()) b.flash.setEnabled(false);
      // shockwave: a ring racing out to the blast radius
      const kr = b.t / 0.45;
      if (kr < 1) {
        const e = 1 - (1 - kr) * (1 - kr) * (1 - kr);
        b.ring.scaling.setAll(Math.max(0.01, b.r * 2 * e));
        b.ring.visibility = 0.9 * (1 - kr);
      } else if (b.ring.isEnabled()) b.ring.setEnabled(false);
      if (kf >= 1 && kr >= 1) b.live = false;
    }

    for (const s of this.scorches) {
      if (s.t >= SCORCH_LIFE) continue;
      s.t += dt;
      if (s.t >= SCORCH_LIFE) { s.m.setEnabled(false); continue; }
      const left = SCORCH_LIFE - s.t;
      s.m.visibility = left < 3 ? left / 3 : 1;
    }

    this.updateParticles(dt);
  }

  private updateParticles(dt: number) {
    const a = this.puffs;
    let n = 0;
    for (let i = 0; i < MAX_PUFFS; i++) {
      const o = i * P;
      if (a[o + 6] >= a[o + 7]) continue;
      a[o + 6] += dt;
      const age = a[o + 6];
      if (age < 0) continue; // delayed (smoke)
      const life = a[o + 7], k = age / life, smoke = a[o + 9] === 1;
      if (k >= 1) continue;
      const drag = Math.exp(-dt * (smoke ? 2 : 5));
      a[o + 3] *= drag; a[o + 5] *= drag;
      a[o + 4] = a[o + 4] * drag + dt * (smoke ? 1.4 : 0.8);
      a[o] += a[o + 3] * dt; a[o + 1] += a[o + 4] * dt; a[o + 2] += a[o + 5] * dt;
      let s: number, r: number, g: number, bl: number;
      if (smoke) {
        s = a[o + 8] * (0.45 + 0.75 * Math.min(1, k * 2.5)) * (k > 0.7 ? (1 - k) / 0.3 : 1);
        const l = 0.5 + k * 0.25; // sooty, lightening as it rises
        r = l; g = l * 0.96; bl = l * 0.92;
      } else {
        s = a[o + 8] * (k < 0.12 ? 0.3 + 0.7 * (k / 0.12) : 1 + (k - 0.12) * 0.3) * (k > 0.5 ? (1 - k) / 0.5 : 1);
        // white-hot -> orange -> dark red -> soot; over 1 while it burns (self-lit glow)
        const hot = 1 + 1.2 * Math.max(0, 1 - k * 2.2);
        if (k < 0.18) { const u = k / 0.18; r = 1; g = 0.95 - 0.4 * u; bl = 0.7 - 0.58 * u; }
        else if (k < 0.45) { const u = (k - 0.18) / 0.27; r = 1 - 0.4 * u; g = 0.55 - 0.35 * u; bl = 0.12 - 0.05 * u; }
        else { const u = (k - 0.45) / 0.55; r = 0.6 - 0.32 * u; g = 0.2 + 0.06 * u; bl = 0.07 + 0.17 * u; }
        r *= hot; g *= hot; bl *= hot;
      }
      this.tS.setAll(Math.max(0.001, s));
      Quaternion.RotationYawPitchRollToRef(a[o + 10] + age * 0.6, a[o + 11], 0, this.tQ);
      this.tT.set(a[o], a[o + 1], a[o + 2]);
      Matrix.ComposeToRef(this.tS, this.tQ, this.tT, this.tM);
      this.tM.copyToArray(this.puffMat, n * 16);
      const c = n * 4;
      this.puffCol[c] = r; this.puffCol[c + 1] = g; this.puffCol[c + 2] = bl; this.puffCol[c + 3] = 1;
      n++;
    }
    this.puffN = n;

    const ch = this.chips;
    n = 0;
    for (let i = 0; i < MAX_CHIPS; i++) {
      const o = i * C;
      if (ch[o + 6] >= ch[o + 7]) continue;
      ch[o + 6] += dt;
      const k = ch[o + 6] / ch[o + 7];
      if (k >= 1) continue;
      const spark = ch[o + 8] === 0;
      ch[o + 4] -= (spark ? 9 : 16) * dt;
      if (spark) { const d = Math.exp(-dt * 1.5); ch[o + 3] *= d; ch[o + 4] *= d; ch[o + 5] *= d; }
      ch[o] += ch[o + 3] * dt; ch[o + 1] += ch[o + 4] * dt; ch[o + 2] += ch[o + 5] * dt;
      if (ch[o + 1] < ch[o + 9]) { // bounce on the floor, losing most of the energy
        ch[o + 1] = ch[o + 9];
        ch[o + 4] = Math.abs(ch[o + 4]) * 0.3;
        ch[o + 3] *= 0.5; ch[o + 5] *= 0.5; ch[o + 10] *= 0.5;
      }
      const vx = ch[o + 3], vy = ch[o + 4], vz = ch[o + 5];
      let r: number, g: number, bl: number;
      if (spark) {
        // a streak along its velocity
        const sp = Math.hypot(vx, vy, vz);
        this.tS.set(ch[o + 11], ch[o + 11], Math.max(0.03, Math.min(0.3, sp * 0.02)) * (1 - k * 0.6));
        Quaternion.RotationYawPitchRollToRef(Math.atan2(vx, vz), -Math.atan2(vy, Math.hypot(vx, vz)), 0, this.tQ);
        r = 1; g = 0.9 - k * 0.45; bl = 0.55 - k * 0.45;
      } else {
        const s = ch[o + 11] * (k > 0.8 ? (1 - k) / 0.2 : 1);
        this.tS.setAll(Math.max(0.001, s));
        const t = ch[o + 6] * ch[o + 10];
        Quaternion.RotationYawPitchRollToRef(t, t * 0.7, i, this.tQ);
        r = 0.2; g = 0.17; bl = 0.14;
      }
      this.tT.set(ch[o], ch[o + 1], ch[o + 2]);
      Matrix.ComposeToRef(this.tS, this.tQ, this.tT, this.tM);
      this.tM.copyToArray(this.chipMat, n * 16);
      const c = n * 4;
      this.chipCol[c] = r; this.chipCol[c + 1] = g; this.chipCol[c + 2] = bl; this.chipCol[c + 3] = 1;
      n++;
    }
    this.chipN = n;
    this.syncThin();
  }

  private puffN = 0;
  private chipN = 0;
  private syncThin() {
    if (this.warming) return;
    for (const [m, n] of [[this.puffMesh, this.puffN], [this.chipMesh, this.chipN]] as const) {
      if (n === 0) { if (m.isEnabled()) m.setEnabled(false); continue; }
      m.thinInstanceCount = n;
      m.thinInstanceBufferUpdated("matrix");
      m.thinInstanceBufferUpdated("color");
      if (!m.isEnabled()) m.setEnabled(true);
    }
  }

  private free(f: Flying) {
    f.live = false;
    f.mesh.setEnabled(false);
  }

  clear() {
    for (const f of this.flying) this.free(f);
    for (const b of this.blasts) { b.live = false; b.flash.setEnabled(false); b.ring.setEnabled(false); }
    for (const s of this.scorches) { s.t = SCORCH_LIFE; s.m.setEnabled(false); }
    for (let i = 0; i < MAX_PUFFS; i++) this.puffs[i * P + 6] = this.puffs[i * P + 7];
    for (let i = 0; i < MAX_CHIPS; i++) this.chips[i * C + 6] = this.chips[i * C + 7];
    this.puffN = this.chipN = 0;
    this.syncThin();
    this.setPreview(null);
  }

  dispose() {
    for (const f of this.flying) f.mesh.dispose();
    for (const b of this.blasts) { b.flash.dispose(); b.ring.dispose(); }
    for (const s of this.scorches) s.m.dispose();
    for (const d of this.dots) d.dispose();
    this.dotBase.dispose();
    this.marker.dispose();
    this.puffMesh.dispose();
    this.chipMesh.dispose();
  }
}
