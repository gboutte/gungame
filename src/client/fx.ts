// Pooled visual effects: tracers, impact particles, bullet holes, muzzle flashes.
import type { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/instancedMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

interface Particle { m: InstancedMesh; vx: number; vy: number; vz: number; life: number; max: number }
interface Tracer { m: Mesh; life: number }
interface Decal { m: InstancedMesh; life: number }

function emissive(scene: Scene, name: string, c: Color3): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = c;
  m.emissiveColor = c;
  m.disableLighting = true;
  m.specularColor = Color3.Black();
  return m;
}

export class Fx {
  private tracers: Tracer[] = [];
  private particles: Particle[] = [];
  private decals: Decal[] = [];
  private flashes: { m: Mesh; life: number }[] = [];
  private dustBase: Mesh;
  private bloodBase: Mesh;
  private sparkBase: Mesh;
  private holeBase: Mesh;
  private tracerMat: StandardMaterial;
  private flashMat: StandardMaterial;
  private tmp = new Vector3();

  constructor(private scene: Scene) {
    this.tracerMat = emissive(scene, "tracer", new Color3(1, 0.9, 0.55));
    this.flashMat = emissive(scene, "flash", new Color3(1, 0.85, 0.4));

    const base = (name: string, size: number, c: Color3, lit = true) => {
      const b = CreateBox(name, { size }, scene);
      const m = lit ? new StandardMaterial(name + "m", scene) : emissive(scene, name + "m", c);
      if (lit) { m.diffuseColor = c; m.specularColor = Color3.Black(); }
      b.material = m;
      b.isPickable = false;
      b.isVisible = false;
      return b;
    };
    this.dustBase = base("dust", 0.09, new Color3(0.75, 0.7, 0.6));
    this.bloodBase = base("blood", 0.08, new Color3(0.85, 0.1, 0.12));
    this.sparkBase = base("spark", 0.05, new Color3(1, 0.85, 0.4), false);
    this.holeBase = CreateBox("hole", { width: 0.09, height: 0.09, depth: 0.01 }, scene);
    const hm = new StandardMaterial("holem", scene);
    hm.diffuseColor = new Color3(0.1, 0.1, 0.1);
    hm.specularColor = Color3.Black();
    hm.zOffset = -2;
    this.holeBase.material = hm;
    this.holeBase.isVisible = false;
    this.holeBase.isPickable = false;
  }

  tracer(from: Vector3, to: Vector3) {
    const len = Vector3.Distance(from, to);
    if (len < 0.5) return;
    let t = this.tracers.find((x) => x.life <= 0);
    if (!t) {
      if (this.tracers.length > 60) return;
      const m = CreateBox("tr", { size: 1 }, this.scene);
      m.material = this.tracerMat;
      m.isPickable = false;
      t = { m, life: 0 };
      this.tracers.push(t);
    }
    t.life = 0.07;
    t.m.isVisible = true;
    t.m.scaling.set(0.018, 0.018, len);
    Vector3.LerpToRef(from, to, 0.5, t.m.position);
    t.m.lookAt(to);
    t.m.visibility = 0.9;
  }

  impact(p: Vector3, normal: [number, number, number] | null, blood: boolean) {
    const n = blood ? 7 : 6;
    for (let i = 0; i < n; i++) {
      const base = blood ? this.bloodBase : i < 2 ? this.sparkBase : this.dustBase;
      this.spawnParticle(base, p, normal, blood ? 3 : 4, blood ? 0.45 : 0.35);
    }
    if (!blood && normal) this.hole(p, normal);
  }

  private spawnParticle(base: Mesh, p: Vector3, n: [number, number, number] | null, speed: number, life: number) {
    let part = this.particles.find((x) => x.life <= 0 && x.m.sourceMesh === base);
    if (!part) {
      if (this.particles.length > 180) return;
      const m = base.createInstance("pi");
      m.isPickable = false;
      part = { m, vx: 0, vy: 0, vz: 0, life: 0, max: 0 };
      this.particles.push(part);
    }
    const [nx, ny, nz] = n ?? [0, 1, 0];
    part.m.isVisible = true;
    part.m.position.copyFrom(p);
    part.vx = (nx + (Math.random() - 0.5) * 1.6) * speed;
    part.vy = (ny + Math.random() * 1.2) * speed;
    part.vz = (nz + (Math.random() - 0.5) * 1.6) * speed;
    part.life = part.max = life * (0.6 + Math.random() * 0.6);
    part.m.scaling.setAll(1);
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
    d.life = 8;
    d.m.isVisible = true;
    d.m.position.set(p.x + n[0] * 0.006, p.y + n[1] * 0.006, p.z + n[2] * 0.006);
    this.tmp.set(p.x + n[0], p.y + n[1], p.z + n[2]);
    d.m.lookAt(this.tmp);
  }

  muzzleFlash(at: Vector3, size = 0.18, renderingGroupId = 0) {
    let f = this.flashes.find((x) => x.life <= 0 && x.m.renderingGroupId === renderingGroupId);
    if (!f) {
      const m = CreateBox("mf", { size: 1 }, this.scene);
      m.material = this.flashMat;
      m.isPickable = false;
      m.renderingGroupId = renderingGroupId;
      f = { m, life: 0 };
      this.flashes.push(f);
    }
    f.life = 0.05;
    f.m.isVisible = true;
    f.m.position.copyFrom(at);
    f.m.scaling.setAll(size * (0.8 + Math.random() * 0.4));
    f.m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
  }

  update(dt: number) {
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.m.visibility = Math.max(0, t.life / 0.07) * 0.9;
      if (t.life <= 0) t.m.isVisible = false;
    }
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy -= 14 * dt;
      p.m.position.x += p.vx * dt;
      p.m.position.y += p.vy * dt;
      p.m.position.z += p.vz * dt;
      p.m.scaling.setAll(Math.max(0.05, p.life / p.max));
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
  }
}
