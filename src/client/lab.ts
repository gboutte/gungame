// Dev-only art direction lab (not built for production): http://localhost:5173/lab.html
//   ?           : all weapons, old box models vs asset models, side view
//   ?fps=<id>   : first-person framing of one weapon (hold right click to aim)
//   ?scene      : a map in game conditions (see the section below for its parameters)
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Camera } from "@babylonjs/core/Cameras/camera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3, Matrix } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { WEAPONS } from "../shared/weapons";
import { buildWeaponMesh, modelStyle } from "./models";
import { ViewModel } from "./viewmodel";
import { Avatar } from "./avatar";
import { Fx } from "./fx";
import { buildWorld } from "./world";
import { pickAmbiance, applyAmbiance } from "./ambiance";
import { createPostFx } from "./postfx";
import { getMap, setActiveMap } from "../shared/map";
import { loadDecor } from "./props";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
// shaders bundled up front: headless Chrome screenshots fail on Babylon's lazy shader imports
import "@babylonjs/core/Shaders/default.vertex";
import "@babylonjs/core/Shaders/default.fragment";
import "@babylonjs/core/Shaders/shadowMap.vertex";
import "@babylonjs/core/Shaders/shadowMap.fragment";
import { BODY_HALF_WIDTH, BODY_TOP, HEAD_HALF_WIDTH, HEAD_TOP } from "../shared/constants";

const canvas = document.getElementById("c") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0.55, 0.7, 0.86, 1);

const hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
hemi.intensity = 0.75;
hemi.diffuse = new Color3(1, 0.97, 0.92);
hemi.groundColor = new Color3(0.45, 0.42, 0.5);
const sun = new DirectionalLight("sun", new Vector3(-0.45, -1, -0.3), scene);
sun.intensity = 0.85;
sun.diffuse = new Color3(1, 0.93, 0.82);

const weaponMat = new StandardMaterial("weaponMat", scene);
weaponMat.specularColor = new Color3(0.25, 0.25, 0.25);

const params = new URLSearchParams(location.search);
const bar = document.getElementById("bar")!;
const link = (label: string, q: string) => { const a = document.createElement("a"); a.href = "?" + q; a.textContent = label; bar.append(a); };
link("Toutes", "");
for (const w of WEAPONS) link(w.name, "fps=" + w.id);

const fps = params.get("fps");
if (params.has("scene")) {
  // A map as a player sees it, with or without the post-process (&nofx).
  //   &map=<id> (arena, docks, desert), &spawn=N, &yaw=<rad>, &amb=day|dusk|night
  //   &view=top : orthographic top-down of the whole map, spawns marked (red = spawn, blue = close spawn)
  //   &view=iso : high oblique view from the south-west corner
  //   &at=x,y,z,yaw,pitch : free camera position (eye height included)
  //   &noprops : bare map (no decor)
  // Writes triangle and draw call counts in #dbg.
  bar.style.display = "none";
  scene.lights.forEach((l) => l.dispose());
  const h = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
  const sn = new DirectionalLight("sun", new Vector3(-0.45, -1, -0.3), scene);
  const amb = pickAmbiance("lab");
  applyAmbiance(scene, h, sn, amb);
  const map = getMap(params.get("map") ?? undefined);
  setActiveMap(map);
  const decor = params.has("noprops") ? undefined : await loadDecor();
  const { arena, scenery } = buildWorld(scene, amb, map, decor);
  const shadows = new ShadowGenerator(2048, sn);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.0015;
  shadows.normalBias = 0.02;
  shadows.darkness = amb.shadowDarkness;
  shadows.addShadowCaster(arena, false);
  const view = params.get("view");
  const sp = map.spawns[Number(params.get("spawn") ?? 0) % map.spawns.length];
  const cam = new FreeCamera("cam", new Vector3(sp.x, sp.y + 1.62, sp.z), scene);
  cam.rotation.set(0.05, sp.yaw + Number(params.get("yaw") ?? 0), 0);
  cam.minZ = 0.03; cam.maxZ = 400;
  cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED; cam.fov = (95 * Math.PI) / 180;
  const at = params.get("at")?.split(",").map(Number);
  if (at && at.length >= 3) {
    cam.position.set(at[0], at[1], at[2]);
    cam.rotation.set(at[4] ?? 0.05, at[3] ?? 0, 0);
  }
  if (view === "top") {
    scene.fogMode = 0;
    cam.mode = Camera.ORTHOGRAPHIC_CAMERA;
    cam.position.set(0, 150, 0);
    cam.rotation.set(Math.PI / 2, 0, 0);
    cam.minZ = 1; cam.maxZ = 300;
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const half = Math.max(map.halfZ + 2, (map.halfX + 2) / aspect);
    cam.orthoTop = half; cam.orthoBottom = -half;
    cam.orthoLeft = -half * aspect; cam.orthoRight = half * aspect;
    const mark = (hex: string) => { const m = new StandardMaterial("mk" + hex, scene); m.emissiveColor = Color3.FromHexString(hex); m.disableLighting = true; return m; };
    const red = mark("#ff2030"), blue = mark("#2a7bff"), white = mark("#ffffff");
    const pin = (s: { x: number; y: number; z: number; yaw: number }, mat: StandardMaterial, size: number) => {
      const b = CreateBox("pin", { width: size, height: 4, depth: size }, scene);
      b.position.set(s.x, s.y + 6, s.z); b.material = mat;
      const tip = CreateBox("tip", { width: 0.35, height: 4, depth: 1.6 }, scene);
      tip.position.set(s.x + Math.sin(s.yaw) * (size / 2 + 0.8), s.y + 6, s.z + Math.cos(s.yaw) * (size / 2 + 0.8));
      tip.rotation.y = s.yaw; tip.material = white;
    };
    map.spawns.forEach((s) => pin(s, red, 1.3));
    map.closeSpawns.forEach((s) => pin(s, blue, 0.7));
  } else if (view === "iso") {
    cam.position.set(-map.halfX - 18, 55, -map.halfZ - 18);
    cam.setTarget(new Vector3(0, 0, 0));
    cam.fov = (70 * Math.PI) / 180;
  } else {
    const vm = new ViewModel(scene, cam, weaponMat);
    vm.setColor("#3aa0ff");
    vm.setWeapon(WEAPONS.findIndex((w) => w.id === (params.get("w") ?? "ar")));
    scene.onBeforeRenderObservable.add(() => vm.update(0.016, false, true, false, false));
    if (!params.has("noav")) {
      for (let i = 0; i < 3; i++) {
        const a = new Avatar(scene, "s" + i, "Joueur " + (i + 1), i + 1, weaponMat);
        a.setWeapon(i * 3);
        const d = 6 + i * 3;
        const s0 = { t: 0, x: sp.x + Math.sin(sp.yaw + (i - 1) * 0.25) * d, y: sp.y, z: sp.z + Math.cos(sp.yaw + (i - 1) * 0.25) * d, yaw: sp.yaw + Math.PI, pitch: 0 };
        scene.onBeforeRenderObservable.add(() => a.update(0.016, s0, false, true, false));
      }
    }
  }
  const fx = new Fx(scene);
  if (!params.has("nofx")) createPostFx(engine, scene, cam, amb.grade);
  const instr = new SceneInstrumentation(scene);
  instr.captureFrameTime = false;
  let frames = 0;
  engine.runRenderLoop(() => {
    fx.update(0.016);
    scene.render();
    if (++frames === 30) {
      const tris = (m: { getTotalIndices(): number } | null) => (m ? Math.round(m.getTotalIndices() / 3) : 0);
      const pre = document.createElement("pre"); pre.id = "dbg";
      pre.style.cssText = "position:fixed;top:0;left:0;margin:0;padding:4px 8px;background:#000a;font:12px monospace";
      const lamps = scene.meshes.filter((m) => m.material?.name === "lampMat" || (m.material?.name === "worldMat" && m !== arena && m !== scenery));
      pre.textContent = JSON.stringify({
        map: map.id, boxes: map.boxes.length, spawns: map.spawns.length,
        arenaTris: tris(arena), sceneryTris: tris(scenery), lampTris: lamps.reduce((n, m) => n + tris(m as Mesh), 0),
        drawCalls: instr.drawCallsCounter.current, amb: amb.id,
      });
      document.body.append(pre);
    }
  });
} else if (params.has("chars")) {
  // remote players: animations, tint, gun in hand, hitbox wireframes
  const cam = new ArcRotateCamera("cam", -Math.PI / 2 + 0.35, 1.3, 7.5, new Vector3(0, 1, 0), scene);
  cam.attachControl(canvas, true);
  const ground = CreateGround("g", { width: 40, height: 40 }, scene);
  const gm = new StandardMaterial("gm", scene); gm.diffuseColor = new Color3(0.55, 0.55, 0.5); ground.material = gm;
  const wire = new StandardMaterial("wire", scene); wire.wireframe = true; wire.emissiveColor = new Color3(1, 0.2, 0.2); wire.disableLighting = true;
  const states: { moving: boolean; alive: boolean; prot: boolean; label: string }[] = [
    { moving: false, alive: true, prot: false, label: "Idle" }, { moving: true, alive: true, prot: false, label: "Course" },
    { moving: false, alive: true, prot: false, label: "Tir" }, { moving: false, alive: true, prot: true, label: "Protégé" },
    { moving: false, alive: false, prot: false, label: "Mort" },
  ];
  const levels = [0, 4, 3, 7, 6];
  const avs = states.map((st, i) => {
    const a = new Avatar(scene, "lab" + i, st.label, i, weaponMat);
    a.setWeapon(levels[i]);
    const x = (i - 2) * 1.6;
    const y0 = params.has("stairs") ? i * 0.9 : 0;
    const body = CreateBox("hb", { width: BODY_HALF_WIDTH * 2, height: BODY_TOP, depth: BODY_HALF_WIDTH * 2 }, scene);
    body.position.set(x, y0 + BODY_TOP / 2, 0); body.material = wire;
    const head = CreateBox("hh", { width: HEAD_HALF_WIDTH * 2, height: HEAD_TOP - BODY_TOP, depth: HEAD_HALF_WIDTH * 2 }, scene);
    head.position.set(x, y0 + (HEAD_TOP + BODY_TOP) / 2, 0); head.material = wire;
    body.isVisible = head.isVisible = params.has("hitbox");
    return { a, st, x, y0 };
  });
  const pitch = Number(params.get("pitch") ?? 0);
  setTimeout(() => {
    const out: Record<string, unknown> = {};
    for (const m of scene.meshes) if (m.name.startsWith("weapon_")) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      out[m.name] = { size: b.extendSizeWorld.scale(2).asArray().map((v) => +v.toFixed(3)), c: b.centerWorld.asArray().map((v) => +v.toFixed(2)), abs: m.absoluteScaling.asArray().map((v) => +v.toFixed(4)), en: m.isEnabled(), vis: m.isVisible };
    }
    for (const n of scene.transformNodes) if (n.name.endsWith("Index1.R") || n.name.endsWith("Head") && n.name.startsWith("lab0")) {
      const r = scene.getTransformNodeByName("p_lab0")!;
      const inv = r.computeWorldMatrix(true).clone().invert();
      const av = avs[0].a;
      out.muzzleLocal = Vector3.TransformCoordinates(av.muzzle.getAbsolutePosition(), inv).asArray().map((v) => +v.toFixed(2));
      if (n.name.startsWith("lab0")) out[n.name] = Vector3.TransformCoordinates(n.getAbsolutePosition(), inv).asArray().map((v) => +v.toFixed(2));
    }
    const pre = document.createElement("pre"); pre.id = "dbg"; pre.textContent = JSON.stringify(out); document.body.append(pre);
  }, 1500);
  engine.runRenderLoop(() => {
    const dt = engine.getDeltaTime() / 1000;
    for (const { a, st, x, y0 } of avs) {
      if (st.label === "Tir" && Math.random() < dt * 4) a.fired();
      a.update(dt, { t: 0, x, y: y0, z: 0, yaw: Math.PI + Number(params.get("yaw") ?? 0), pitch }, st.moving, st.alive, st.prot);
    }
    scene.render();
  });
} else if (params.has("hud")) {
  // crosshair & scope gallery, using the game's real stylesheet
  import("./style.css");
  scene.clearColor = new Color4(0.62, 0.68, 0.6, 1);
  engine.runRenderLoop(() => scene.render());
  const styles: [string, string, number][] = [
    ["pistol", "Pistolet / Revolver / Magnum", 8], ["rifle", "Mitraillette / Fusil d'assaut", 12], ["burst", "Fusil rafale", 9],
    ["lmg", "Mitrailleuse", 14], ["shotgun", "Fusil à pompe", 34], ["sniper", "Sniper (hanche)", 6], ["knife", "Couteau", 6],
  ];
  const wrap = document.createElement("div");
  wrap.style.cssText = "position:fixed;inset:0 0 50% 0;display:grid;grid-template-columns:repeat(7,1fr);align-items:center;text-align:center";
  for (const [st, label, gap] of styles) {
    const cell = document.createElement("div");
    cell.style.cssText = "position:relative;height:100%";
    cell.innerHTML = `<div id="crosshair" data-style="${st}" style="--gap:${gap}px"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><b class="dot"></b><b class="ring"></b></div><div style="position:absolute;bottom:20%;width:100%;font-size:12px">${label}</div>`;
    wrap.append(cell);
  }
  document.body.append(wrap);
  const scope = document.createElement("div");
  scope.style.cssText = "position:fixed;left:0;right:0;top:50%;bottom:0;overflow:hidden";
  fetch("/index.html").then((r) => r.text()).then((html) => {
    const m = html.match(/<div id="scope"[\s\S]*?<\/svg>\s*<\/div>/);
    if (m) scope.innerHTML = m[0].replace(' class="hidden"', ' style="position:absolute;inset:0"');
  });
  document.body.append(scope);
} else if (fps) {
  // first-person framing, with a bit of floor and a wall for context
  const cam = new FreeCamera("cam", new Vector3(0, 1.62, 0), scene);
  cam.minZ = 0.03;
  cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
  cam.fov = (95 * Math.PI) / 180;
  const ground = CreateGround("g", { width: 40, height: 40 }, scene);
  const gm = new StandardMaterial("gm", scene); gm.diffuseColor = new Color3(0.55, 0.55, 0.5); ground.material = gm;
  const wall = CreateBox("w", { width: 6, height: 3, depth: 0.5 }, scene); wall.position.set(0, 1.5, 8);
  const wm = new StandardMaterial("wm", scene); wm.diffuseColor = Color3.FromHexString("#c9a37a"); wall.material = wm;
  const vm = new ViewModel(scene, cam, weaponMat);
  vm.setColor("#3aa0ff");
  vm.setWeapon(Math.max(0, WEAPONS.findIndex((w) => w.id === fps)));
  let aim = params.has("aim");
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => { if (e.button === 2) aim = true; });
  canvas.addEventListener("pointerup", (e) => { if (e.button === 2) aim = false; });
  addEventListener("keydown", (e) => { if (e.key === "r") vm.startReload(WEAPONS[vm.level].reloadMs); });
  const fx = new Fx(scene);
  const auto = params.has("auto");
  let t = 0;
  const shoot = () => {
    const w = WEAPONS[vm.level];
    if (!params.has("still")) vm.fire(w.recoil);
    const fwd = new Vector3(0, 0, 1);
    const muzzle = vm.muzzleWorld();
    fx.muzzleFlash(muzzle, 0.12, 1, fwd);
    fx.casing(muzzle.subtract(fwd.scale(0.3)).addInPlace(new Vector3(0.03, -0.02, 0)), new Vector3(1, 0, 0));
    const end = new Vector3((Math.random() - 0.5) * 3, 1.2 + Math.random() * 1.2, 7.75);
    fx.tracer(muzzle, end);
    fx.impact(end, [0, 0, -1], false);
  };
  canvas.addEventListener("pointerdown", (e) => { if (e.button === 0) shoot(); });
  setTimeout(() => {
    const out = scene.meshes.filter((m) => m.name === "pi" && m.isVisible && (m as unknown as { sourceMesh: { name: string } }).sourceMesh.name === "casing")
      .map((m) => [m.position.asArray().map((v) => +v.toFixed(2)), m.scaling.x.toFixed(2)]);
    const pre = document.createElement("pre"); pre.id = "dbg"; pre.textContent = JSON.stringify({ muzzle: vm.muzzleWorld().asArray().map((v) => +v.toFixed(2)), out }); document.body.append(pre);
  }, 1500);
  engine.runRenderLoop(() => {
    const dt = engine.getDeltaTime() / 1000;
    t += dt;
    if (auto && t > 0.09) { t = 0; shoot(); }
    if (params.has("still")) { shoot(); fx.update(0.012); vm.update(0.012, false, true, aim, false); scene.render(); return; }
    vm.update(dt, false, true, aim, false);
    fx.update(dt);
    scene.render();
  });
} else {
  // side view grid: row 1 = old box models, row 2 = asset models
  const cam = new ArcRotateCamera("cam", -Math.PI / 2, Math.PI / 2.1, 7, new Vector3(0, 0, 0), scene);
  cam.attachControl(canvas, true);
  cam.minZ = 0.05;
  const labels = document.getElementById("labels")!;
  const tags: { el: HTMLElement; p: Vector3 }[] = [];
  const tag = (text: string, p: Vector3, cls = "") => {
    const el = document.createElement("div"); el.textContent = text; if (cls) el.className = cls;
    labels.append(el); tags.push({ el, p });
  };
  const COLS = 5, DX = 1.45, SCALE = 1.4;
  for (const [row, assets] of [[0, false], [1, true]] as const) {
    modelStyle.assets = assets;
    const baseY = row === 0 ? 1.6 : -1.4;
    tag(assets ? "Assets CC0 (Quaternius)" : "Actuel (boîtes)", new Vector3(-3.6, baseY + 1.15, 0), "row");
    WEAPONS.forEach((w, i) => {
      const m = buildWeaponMesh(scene, i, weaponMat, SCALE);
      const x = ((i % COLS) - (COLS - 1) / 2) * DX;
      const y = baseY - Math.floor(i / COLS) * 1.0;
      m.position.set(x, y, 0);
      m.rotation.y = Math.PI / 2; // barrel to the right
      tag(w.name, new Vector3(x, y - 0.35, 0));
    });
  }
  engine.runRenderLoop(() => {
    scene.render();
    const vp = cam.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    const vt = scene.getTransformMatrix();
    for (const t of tags) {
      const s = Vector3.Project(t.p, Matrix.Identity(), vt, vp);
      t.el.style.left = `${s.x}px`;
      t.el.style.top = `${s.y}px`;
    }
  });
}
addEventListener("resize", () => engine.resize());
(window as unknown as { __lab: unknown }).__lab = { scene, engine };
