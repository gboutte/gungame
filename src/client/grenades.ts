// Grenades on the client: flying grenades (replaying the shared deterministic trajectory),
// the trajectory preview while G is held, and the explosion. Visuals are functional placeholders.
import type { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/instancedMesh";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { simulateGrenade, type GrenadePath } from "../shared/grenade";
import type { Fx } from "./fx";

const DOT_SPACING = 0.45; // m between two preview dots
const MAX_DOTS = 120;
const MAX_FLYING = 8; // pool caps: created once, never during a fight
const MAX_BLASTS = 4;

interface Flying { id: string; mesh: Mesh; path: GrenadePath; t: number; fuse: number; live: boolean }
interface Blast { mesh: Mesh; t: number; r: number; live: boolean }

export class Grenades {
  private flying: Flying[] = [];
  private blasts: Blast[] = [];
  private bodyMat: StandardMaterial;
  private blastMat: StandardMaterial;
  private dotBase: Mesh;
  private dots: InstancedMesh[] = [];
  private marker: Mesh;

  constructor(private scene: Scene, private fx: Fx) {
    this.bodyMat = new StandardMaterial("nadeMat", scene);
    this.bodyMat.diffuseColor = new Color3(0.25, 0.32, 0.18);
    this.bodyMat.specularColor = new Color3(0.2, 0.2, 0.2);
    this.blastMat = new StandardMaterial("blastMat", scene);
    this.blastMat.diffuseColor = this.blastMat.emissiveColor = new Color3(1, 0.6, 0.2);
    this.blastMat.disableLighting = true;
    const markerMat = new StandardMaterial("nadeMarkerMat", scene);
    markerMat.diffuseColor = markerMat.emissiveColor = new Color3(1, 0.85, 0.3);
    markerMat.disableLighting = true;
    this.dotBase = CreateSphere("nadeDot", { diameter: 0.08, segments: 4 }, scene);
    this.dotBase.material = markerMat;
    this.dotBase.isPickable = false;
    this.dotBase.isVisible = false;
    this.marker = CreateTorus("nadeMarker", { diameter: 0.6, thickness: 0.05, tessellation: 24 }, scene);
    this.marker.material = markerMat;
    this.marker.isPickable = false;
    this.marker.isVisible = false;

    for (let i = 0; i < MAX_FLYING; i++) {
      const mesh = CreateSphere("nade" + i, { diameter: 0.24, segments: 6 }, scene);
      mesh.material = this.bodyMat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.flying.push({ id: "", mesh, path: { points: [], end: [0, 0, 0] }, t: 0, fuse: 0, live: false });
    }
    for (let i = 0; i < MAX_BLASTS; i++) {
      const mesh = CreateSphere("blast" + i, { diameter: 1, segments: 8 }, scene);
      mesh.material = this.blastMat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.blasts.push({ mesh, t: 0, r: 0, live: false });
    }
    // warm up the shaders (grenade body, translucent blast) on the first frame, out of sight,
    // so the first throw / explosion of the match does not stutter
    const warm = [this.flying[0].mesh, this.blasts[0].mesh];
    for (const m of warm) { m.position.set(0, -50, 0); m.setEnabled(true); }
    this.blasts[0].mesh.visibility = 0.5;
    scene.onAfterRenderObservable.addOnce(() => {
      for (const m of warm) if (!this.flying.some((f) => f.live && f.mesh === m) && !this.blasts.some((b) => b.live && b.mesh === m)) m.setEnabled(false);
    });
  }

  /** A grenade was thrown (by us or someone else): replay its trajectory. */
  spawn(id: string, o: [number, number, number], v: [number, number, number], fuse: number, gravity: number, bounce: number) {
    // free slot, else recycle the oldest one
    let f = this.flying.find((x) => !x.live);
    if (!f) f = this.flying.reduce((a, b) => (b.t > a.t ? b : a));
    f.id = id; f.t = 0; f.fuse = fuse; f.live = true;
    simulateGrenade(o, v, fuse, gravity, bounce, undefined, f.path);
    f.mesh.position.set(o[0], o[1], o[2]);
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

    let b = this.blasts.find((x) => !x.live);
    if (!b) b = this.blasts.reduce((a, c) => (c.t > a.t ? c : a));
    b.t = 0; b.r = r; b.live = true;
    b.mesh.position.set(x, y, z);
    b.mesh.scaling.setAll(0.01);
    b.mesh.setEnabled(true);
    const p = new Vector3(x, y + 0.1, z);
    for (let i = 0; i < 4; i++) this.fx.impact(p, [0, 1, 0], false);
  }

  /** Trajectory preview while aiming a throw (null hides it): a string of dots along the arc. */
  setPreview(path: GrenadePath | null) {
    let used = 0;
    if (path) {
      const pts = path.points;
      let carry = DOT_SPACING - 1.2; // first dot ~1.2 m from the hand (closer ones fill the screen)
      for (let i = 1; i < pts.length && used < MAX_DOTS; i++) {
        const a = pts[i - 1], b = pts[i];
        const seg = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        let t = DOT_SPACING - carry;
        while (t <= seg && used < MAX_DOTS) {
          const k = t / seg;
          const d = this.dot(used++);
          d.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
          t += DOT_SPACING;
        }
        carry = seg - (t - DOT_SPACING);
      }
      this.marker.isVisible = true;
      this.marker.position.set(path.end[0], path.end[1] + 0.03, path.end[2]);
    } else {
      this.marker.isVisible = false;
    }
    for (let i = 0; i < this.dots.length; i++) this.dots[i].isVisible = i < used;
  }

  private dot(i: number): InstancedMesh {
    while (this.dots.length <= i) {
      const d = this.dotBase.createInstance("nadeDot" + this.dots.length);
      d.isPickable = false;
      this.dots.push(d);
    }
    return this.dots[i];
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
      f.mesh.rotation.x += dt * 8;
      if (f.t > f.fuse + 1.5) this.free(f); // explosion message lost
    }
    for (const b of this.blasts) {
      if (!b.live) continue;
      b.t += dt;
      const k = b.t / 0.35;
      b.mesh.scaling.setAll(b.r * 0.9 * Math.min(1, k * 1.6));
      b.mesh.visibility = Math.max(0, 1 - k);
      if (k >= 1) { b.live = false; b.mesh.setEnabled(false); }
    }
  }

  private free(f: Flying) {
    f.live = false;
    f.mesh.setEnabled(false);
  }

  clear() {
    for (const f of this.flying) this.free(f);
    for (const b of this.blasts) { b.live = false; b.mesh.setEnabled(false); }
  }

  dispose() {
    for (const f of this.flying) f.mesh.dispose();
    for (const b of this.blasts) b.mesh.dispose();
    for (const d of this.dots) d.dispose();
    this.dotBase.dispose();
    this.marker.dispose();
  }
}
