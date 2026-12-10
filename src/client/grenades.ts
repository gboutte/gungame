// Grenades on the client: flying grenades (replaying the shared deterministic trajectory),
// the trajectory preview while G is held, and the explosion. Visuals are functional placeholders.
import type { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreateDashedLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { simulateGrenade, type GrenadePath } from "../shared/grenade";
import type { Fx } from "./fx";

const PREVIEW_POINTS = 48;

interface Flying { id: string; mesh: Mesh; path: GrenadePath; t: number; fuse: number }
interface Blast { mesh: Mesh; t: number; r: number }

export class Grenades {
  private flying: Flying[] = [];
  private blasts: Blast[] = [];
  private bodyMat: StandardMaterial;
  private blastMat: StandardMaterial;
  private preview: LinesMesh | null = null;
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
    this.marker = CreateTorus("nadeMarker", { diameter: 0.6, thickness: 0.05, tessellation: 24 }, scene);
    this.marker.material = markerMat;
    this.marker.isPickable = false;
    this.marker.isVisible = false;
  }

  /** A grenade was thrown (by us or someone else): replay its trajectory. */
  spawn(id: string, o: [number, number, number], v: [number, number, number], fuse: number, gravity: number, bounce: number) {
    const mesh = CreateSphere("nade", { diameter: 0.24, segments: 6 }, this.scene);
    mesh.material = this.bodyMat;
    mesh.isPickable = false;
    mesh.position.set(o[0], o[1], o[2]);
    this.flying.push({ id, mesh, path: simulateGrenade(o, v, fuse, gravity, bounce), t: 0, fuse });
  }

  /** Server says a grenade from `id` exploded: remove its flying mesh, show the blast. */
  explode(id: string, x: number, y: number, z: number, r: number) {
    let best = -1, bestD = Infinity;
    this.flying.forEach((f, i) => {
      if (f.id !== id) return;
      const d = Vector3.DistanceSquared(f.mesh.position, new Vector3(x, y, z));
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best >= 0) { this.flying[best].mesh.dispose(); this.flying.splice(best, 1); }

    const mesh = CreateSphere("blast", { diameter: 1, segments: 8 }, this.scene);
    mesh.material = this.blastMat;
    mesh.isPickable = false;
    mesh.position.set(x, y, z);
    this.blasts.push({ mesh, t: 0, r });
    const p = new Vector3(x, y + 0.1, z);
    for (let i = 0; i < 4; i++) this.fx.impact(p, [0, 1, 0], false);
  }

  /** Trajectory preview while aiming a throw (null hides it). */
  setPreview(path: GrenadePath | null) {
    if (!path) {
      if (this.preview) this.preview.isVisible = false;
      this.marker.isVisible = false;
      return;
    }
    const pts: Vector3[] = [];
    const n = path.points.length;
    for (let i = 0; i < PREVIEW_POINTS; i++) {
      const p = path.points[Math.min(n - 1, Math.round((i / (PREVIEW_POINTS - 1)) * (n - 1)))];
      pts.push(new Vector3(p[0], p[1], p[2]));
    }
    this.preview = CreateDashedLines("nadePreview", {
      points: pts, dashNb: 60, dashSize: 2, gapSize: 1, updatable: true, instance: this.preview ?? undefined,
    }, this.scene);
    this.preview.color = new Color3(1, 0.85, 0.3);
    this.preview.isPickable = false;
    this.preview.isVisible = true;
    this.marker.isVisible = true;
    this.marker.position.set(path.end[0], path.end[1] + 0.03, path.end[2]);
  }

  update(dt: number) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      const pts = f.path.points;
      const k = Math.min(pts.length - 1, f.t * 30);
      const a = pts[Math.floor(k)], b = pts[Math.min(pts.length - 1, Math.floor(k) + 1)];
      const u = k - Math.floor(k);
      f.mesh.position.set(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
      f.mesh.rotation.x += dt * 8;
      if (f.t > f.fuse + 1.5) { f.mesh.dispose(); this.flying.splice(i, 1); } // explosion message lost
    }
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      b.t += dt;
      const k = b.t / 0.35;
      b.mesh.scaling.setAll(b.r * 0.9 * Math.min(1, k * 1.6));
      b.mesh.visibility = Math.max(0, 1 - k);
      if (k >= 1) { b.mesh.dispose(); this.blasts.splice(i, 1); }
    }
  }

  clear() {
    for (const f of this.flying) f.mesh.dispose();
    for (const b of this.blasts) b.mesh.dispose();
    this.flying = [];
    this.blasts = [];
  }

  dispose() {
    this.clear();
    this.preview?.dispose();
    this.marker.dispose();
  }
}
