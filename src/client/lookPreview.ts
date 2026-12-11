// Lobby preview of the chosen character (outfit + colour): a small canvas with its own engine, loaded on
// demand (separate chunk) and disposed when a match starts, so it costs nothing in game.
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Material } from "@babylonjs/core/Materials/material";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { KINDS, applyTint, borrowClips } from "./avatar";

interface Model { root: TransformNode; mat: Material | null }

export class LookPreview {
  private engine: Engine;
  private scene: Scene;
  private models: (Promise<Model> | undefined)[] = [];
  private kit: Promise<AssetContainer> | null = null; // clips lent to a model that has none of its own
  private shown: Model | null = null;
  private outfit = -1;
  private hex = "";
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { stencil: false, audioEngine: false, alpha: true, premultipliedAlpha: false }, true);
    const scene = (this.scene = new Scene(this.engine));
    scene.clearColor = new Color4(0, 0, 0, 0); // the page shows through
    const cam = new FreeCamera("cam", new Vector3(0, 1.0, 4.6), scene);
    cam.setTarget(new Vector3(0, 0.95, 0));
    cam.fov = 0.47;
    cam.minZ = 0.1; cam.maxZ = 20;
    const hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
    hemi.intensity = 0.85;
    hemi.groundColor = new Color3(0.45, 0.42, 0.5);
    const sun = new DirectionalLight("sun", new Vector3(-0.45, -1, -0.6), scene);
    sun.intensity = 0.9;
    let t = 0;
    this.engine.runRenderLoop(() => {
      t += this.engine.getDeltaTime() / 1000;
      if (this.shown) this.shown.root.rotation.y = 0.3 + Math.sin(t * 0.7) * 0.45; // seen from the front, turning a little
      scene.render();
    });
  }

  /** Shows this outfit in this colour (the model is fetched the first time its outfit is asked for). */
  set(outfit: number, hex: string) {
    this.outfit = outfit;
    this.hex = hex;
    (this.models[outfit] ??= this.load(outfit)).then((m) => {
      if (this.disposed || this.outfit !== outfit) return;
      if (this.shown && this.shown !== m) this.shown.root.setEnabled(false);
      m.root.setEnabled(true);
      if (m.mat) applyTint(m.mat, this.hex);
      this.shown = m;
    }).catch(() => { /* no preview: the pickers still work */ });
  }

  private async load(outfit: number): Promise<Model> {
    const kind = KINDS[outfit];
    await import("@babylonjs/loaders/glTF/2.0");
    const c = await LoadAssetContainerAsync(kind.url, this.scene, { pluginExtension: ".glb" });
    for (const m of c.materials) if ("albedoColor" in m) { (m as any).metallic = 0; (m as any).roughness = 0.9; }
    if (kind.retarget) await borrowClips(await (this.kit ??= LoadAssetContainerAsync(KINDS[0].url, this.scene, { pluginExtension: ".glb" })), c);
    c.addAllToScene();
    const root = new TransformNode("preview" + outfit, this.scene);
    const top = c.meshes[0];
    top.computeWorldMatrix(true);
    for (const n of top.getDescendants(false)) (n as TransformNode).computeWorldMatrix?.(true);
    const { min, max } = top.getHierarchyBoundingVectors(true);
    const scale = 1.84 / (max.y - min.y);
    top.parent = root;
    root.scaling.setAll(scale);
    root.position.y = -min.y * scale;
    root.setEnabled(false);
    for (const g of c.animationGroups) g.stop();
    c.animationGroups.find((g) => g.name === "Idle")?.start(true);
    return { root, mat: c.materials.find((m) => m.name === kind.main) ?? null };
  }

  /**
   * The scene and the engine are freed once nothing is in flight any more. A model still loading, or
   * Babylon still decoding the BRDF lookup texture of the PBR materials (fire-and-forget: a dynamic
   * import, then a shader), would otherwise finish on a disposed engine: Babylon then counts the
   * decode shader as ready, draws with it and throws "Cannot read properties of null (reading
   * 'program')", through the post-process manager of the last scene created, which is the game's.
   */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.engine.stopRenderLoop();
    const free = () => { this.scene.dispose(); this.engine.dispose(); };
    const decoding = () => { const t = this.scene.environmentBRDFTexture; return !!t && !t.isReady(); };
    const loading = [...this.models, this.kit].filter((p) => !!p);
    if (!loading.length && !decoding()) { free(); return; }
    void Promise.allSettled(loading).then(async () => {
      const t0 = performance.now();
      while (decoding() && performance.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 50));
      free();
    });
  }
}
