// Dev-only art direction lab (not built for production): http://localhost:5173/lab.html
//   ?           : all weapons, old box models vs asset models, side view
//   ?fps=<id>   : first-person framing of one weapon (hold right click to aim, R reload, V quick knife,
//                 G hold / release to throw, B explosion, U level up). Options:
//                 &aim &auto &still, &gold (golden variant), &nade (grenade held + trajectory preview),
//                 &throw, &strike (quick knife), &slash (knife swing), &reload, &levelup, &blast (explosion
//                 in front), &t=<s>: fixed 60 Hz steps, frozen <s> seconds after the action (screenshots)
//   ?scene      : a map in game conditions (see the section below for its parameters)
//   ?podium     : end-of-match podium (&map=<id>, &n=1..3 players, &t=<s> start time, &amb=day|dusk|night)
//   ?chars      : remote players (see the options below)
//   ?anims      : every clip of the character pack, frozen at &t=; &clip=<name> shows one clip over time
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
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { WEAPONS } from "../shared/weapons";
import { buildWeaponMesh, modelStyle, weaponAssetsReady } from "./models";
import { ViewModel } from "./viewmodel";
import { Avatar, preloadCharacters } from "./avatar";
import { Fx } from "./fx";
import { Hud } from "./hud";
import { Grenades } from "./grenades";
import { simulateGrenade, throwVelocity, type GrenadePath } from "../shared/grenade";
import type { MapBox } from "../shared/map";
import { buildWorld } from "./world";
import { pickAmbiance, applyAmbiance } from "./ambiance";
import { WeatherFx, weatherFromUrl } from "./weather";
import { createPostFx } from "./postfx";
import { getMap, setActiveMap } from "../shared/map";
import { loadDecor } from "./props";
import { Podium, ARM } from "./podium";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
// shaders bundled up front: headless Chrome screenshots fail on Babylon's lazy shader imports
import "@babylonjs/core/Shaders/default.vertex";
import "@babylonjs/core/Shaders/default.fragment";
import "@babylonjs/core/Shaders/shadowMap.vertex";
import "@babylonjs/core/Shaders/shadowMap.fragment";
import { BODY_HALF_WIDTH, BODY_TOP, HEAD_HALF_WIDTH, HEAD_TOP, CROUCH_DROP, OUTFIT_COUNT } from "../shared/constants";

await weaponAssetsReady;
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
link("Podium", "podium");

const fps = params.get("fps");
if (params.has("scene")) {
  // A map as a player sees it, with or without the post-process (&nofx).
  //   &map=<id> (arena, docks, desert, nantes, nantes-visit), &spawn=N, &yaw=<rad>, &amb=day|dusk|night
  //   &view=top : orthographic top-down of the whole map, spawns marked (red = spawn, blue = close spawn)
  //   &view=iso : high oblique view from the south-west corner
  //   &at=x,y,z,yaw,pitch : free camera position (eye height included)
  //   &noprops : bare map (no decor)
  // Writes triangle and draw call counts in #dbg. FX preview parameters: see below.
  bar.style.display = "none";
  scene.lights.forEach((l) => l.dispose());
  const h = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
  const sn = new DirectionalLight("sun", new Vector3(-0.45, -1, -0.3), scene);
  const amb = pickAmbiance("lab");
  applyAmbiance(scene, h, sn, amb);
  const map = getMap(params.get("map") ?? undefined);
  setActiveMap(map);
  const decor = params.has("noprops") ? undefined : await loadDecor();
  const { arena, scenery, walls } = buildWorld(scene, amb, map, decor);
  const shadows = new ShadowGenerator(2048, sn);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.0015;
  shadows.normalBias = 0.02;
  shadows.darkness = amb.shadowDarkness;
  shadows.addShadowCaster(arena, false);
  for (const m of walls) shadows.addShadowCaster(m, false);
  const view = params.get("view");
  let vm: ViewModel | null = null;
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
    vm = new ViewModel(scene, cam, weaponMat);
    vm.setColor("#3aa0ff");
    vm.setWeapon(WEAPONS.findIndex((w) => w.id === (params.get("w") ?? "ar")));
    if (!params.has("noav")) {
      const avd = params.get("avd")?.split(",").map(Number); // &avd=15,30,45 : distances of the three players
      for (let i = 0; i < 3; i++) {
        const a = new Avatar(scene, "s" + i, "Joueur " + (i + 1), i + 1, (i + 1) % 3, weaponMat);
        a.setWeapon(i * 3);
        const d = avd?.[i] ?? 6 + i * 3;
        // with &at and &avd: in front of the free camera (floor level), a little apart
        const o = at && avd ? { x: at[0], y: 0, z: at[2], yaw: at[3] ?? 0 } : sp, da = avd ? (i - 1) * 0.07 : (i - 1) * 0.25;
        const s0 = { t: 0, x: o.x + Math.sin(o.yaw + da) * d, y: o.y, z: o.z + Math.cos(o.yaw + da) * d, yaw: o.yaw + Math.PI, pitch: 0 };
        scene.onBeforeRenderObservable.add(() => a.update(0.016, s0, false, true, false));
      }
    }
  }
  const fx = new Fx(scene);
  // &weather=rain|fog|snow|sand (prototype, see weather.ts)
  const wdef = weatherFromUrl();
  if (wdef && wdef.id !== "clear" && view !== "top") new WeatherFx(scene, cam, wdef, amb, { hemi: h, sun: sn, shadows });
  if (!params.has("nofx")) createPostFx(engine, scene, cam, amb.grade);
  // FX preview (fixed 60 Hz steps, so screenshots are reproducible):
  //   &run     a player sprinting across the view (running dust)
  //   &death / &spawnfx / &lvl / &hit  3D effect fired at frame 20 in front of the camera
  //   &blood   hits shot straight ahead (splatters on what is behind) and a pool under a body
  //   &k=N     freeze the 3D effects N frames after they fired (default: never)
  //   &sprint &lvlhud[=final] &dmg &spawnhud   screen overlays (HUD), &pause=<s> pauses their animation at s seconds
  const fwdX = Math.sin(sp.yaw), fwdZ = Math.cos(sp.yaw), rtX = Math.cos(sp.yaw), rtZ = -Math.sin(sp.yaw);
  const ahead = (d: number, side: number) => new Vector3(sp.x + fwdX * d + rtX * side, sp.y, sp.z + fwdZ * d + rtZ * side);
  const runner = params.has("run") ? new Avatar(scene, "run", "Coureur", 5, 2, weaponMat) : null;
  runner?.setWeapon(2);
  const freezeK = params.has("k") ? Number(params.get("k")) : Infinity;
  let hud: Hud | null = null;
  if (["sprint", "lvlhud", "dmg", "spawnhud"].some((k) => params.has(k))) {
    import("./style.css");
    const h = document.createElement("div");
    h.id = "hud";
    h.innerHTML = `<div id="crosshair" data-style="rifle" style="--gap:6px"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><b class="dot"></b><b class="ring"></b></div>
      <div id="sprintFx"><div class="lines"></div></div><div id="spawnFx"></div>
      <div id="lvlFx"><i class="flash"></i><i class="ring"></i><i class="ring r2"></i></div>
      <div id="vignette"></div><div id="dmgDir"></div><div id="toast"></div>
      <div id="ammoBox"><div id="weaponName">Fusil d'assaut · 5/10</div><div id="ammoText">30 / 30</div></div>`;
    document.body.append(h);
    hud = new Hud();
    const pauseAt = params.get("pause");
    if (pauseAt) {
      const st = document.createElement("style");
      st.textContent = `#hud *, #hud *::before, #hud *::after { animation-play-state: paused !important; animation-delay: -${pauseAt}s !important; }`;
      document.head.append(st);
    }
    const final = params.get("lvlhud") === "final";
    if (params.has("lvlhud")) hud.levelUp(final ? "Couteau" : "Fusil d'assaut", final ? "Dernière arme : un kill pour gagner !" : "Encore 6 kills pour gagner", final ? 9 : 4, final, final);
    if (params.has("dmg")) { hud.damage(-0.9, 45); hud.damage(2.4, 20); }
    if (params.has("spawnhud")) hud.spawnIn();
    if (pauseAt) setInterval(() => document.getElementById("toast")!.classList.add("show"), 200); // keep the toast for the screenshot
  }
  let frame = 0, runS = -6, renders = 0;
  const step = () => {
    frame++;
    if (frame === 20) {
      if (params.has("death")) fx.deathBurst(ahead(5, -1.5).x, sp.y, ahead(5, -1.5).z);
      if (params.has("spawnfx")) { const p = ahead(5, 1.5); fx.spawnIn(p.x, p.y, p.z); }
      if (params.has("lvl")) { const p = ahead(7, -1.2), q = ahead(7, 1.2); fx.levelUp(p.x, p.y, p.z, false); fx.levelUp(q.x, q.y, q.z, true); }
      if (params.has("hit")) for (let i = 0; i < 3; i++) fx.impact(ahead(4 + i, -1 + i).addInPlaceFromFloats(0, 1.2, 0), null, true);
      if (params.has("blood")) {
        const dir = new Vector3(fwdX, -0.08, fwdZ).normalize();
        for (let i = 0; i < 4; i++) fx.impact(ahead(3 + i, -1.2 + i * 0.8).addInPlaceFromFloats(0, 1.3, 0), null, true, dir);
        const b = ahead(3.2, -0.6);
        fx.deathBurst(b.x, b.y, b.z); fx.pool("lab", b.x, b.y, b.z);
      }
    }
    if (runner) {
      runS += 0.016 * 9.5;
      if (runS > 6) runS = -6;
      const p = ahead(Number(params.get("d") ?? 4), runS);
      runner.update(0.016, { t: 0, x: p.x, y: p.y, z: p.z, yaw: sp.yaw + Math.PI / 2, pitch: 0 }, true, true, false);
      fx.remote("run", p.x, p.y, p.z, true, 0, false, 0.016, 7, true);
    }
    fx.update(0.016);
  };
  const instr = new SceneInstrumentation(scene);
  instr.captureFrameTime = false;
  let frames = 0;
  engine.runRenderLoop(() => {
    renders++;
    // with &k: wait for the models, then jump straight to the frozen moment (headless screenshots)
    if (Number.isFinite(freezeK)) { if (renders === 4) while (frame < 20 + freezeK) step(); }
    else step();
    if (vm && params.has("flash")) fx.muzzleFlash(vm.muzzleWorld(), 0.12, 1, cam.getDirection(Vector3.Forward()));
    hud?.sprint(0.016, params.has("sprint"));
    vm?.update(0.016, false, true, false, false);
    scene.render();
    if (++frames === 30) {
      const tris = (m: { getTotalIndices(): number } | null) => (m ? Math.round(m.getTotalIndices() / 3) : 0);
      const pre = document.createElement("pre"); pre.id = "dbg";
      pre.style.cssText = "position:fixed;top:0;left:0;margin:0;padding:4px 8px;background:#000a;font:12px monospace";
      const lamps = scene.meshes.filter((m) => m.material?.name === "lampMat" || (m.material?.name === "worldMat" && m !== arena && m !== scenery));
      pre.textContent = JSON.stringify({
        map: map.id, boxes: map.boxes.length, spawns: map.spawns.length,
        arenaTris: tris(arena), sceneryTris: tris(scenery), lampTris: lamps.reduce((n, m) => n + tris(m as Mesh), 0),
        drawCalls: instr.drawCallsCounter.current, amb: amb.id, weather: wdef?.id ?? "clear",
      });
      document.body.append(pre);
    }
  });
} else if (params.has("anims")) {
  // every clip of the character pack, frozen at &t=<0..1> of its length (side view with &yaw)
  const cam = new ArcRotateCamera("cam", -Math.PI / 2, 1.45, 16, new Vector3(0, 2, 2), scene);
  cam.attachControl(canvas, true);
  const ground = CreateGround("g", { width: 40, height: 40 }, scene);
  const gm = new StandardMaterial("gm", scene); gm.diffuseColor = new Color3(0.55, 0.55, 0.5); ground.material = gm;
  const labels = document.getElementById("labels")!;
  preloadCharacters(scene).then((c) => {
    const clip = params.get("clip");
    const names = clip ? Array.from({ length: 9 }, () => clip) : c.animationGroups.map((g) => g.name);
    names.forEach((name, i) => {
      const frac = clip ? i / 8 : Number(params.get("t") ?? 0.5);
      const inst = c.instantiateModelsToScene((n) => `${i}_${n}`, false, { doNotInstantiate: true });
      const root = new TransformNode("r" + i, scene);
      for (const n of inst.rootNodes) n.parent = root;
      const col = i % 9, row = Math.floor(i / 9);
      root.position.set((col - 4) * 1.5, row ? 2.6 : 0, row * 6);
      root.rotation.y = Math.PI + Number(params.get("yaw") ?? 0);
      for (const g of inst.animationGroups) {
        if (g.name === `${i}_${name}`) { g.start(false, 1, g.from, g.to); g.goToFrame(g.from + (g.to - g.from) * frac); g.pause(); }
        else g.stop();
      }
      const el = document.createElement("div"); el.textContent = clip ? frac.toFixed(2) : name; labels.append(el);
      tags.push({ el, p: root.position.add(new Vector3(0, -0.15, 0)) });
    });
  });
  const tags: { el: HTMLElement; p: Vector3 }[] = [];
  engine.runRenderLoop(() => {
    scene.render();
    const vp = cam.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    for (const t of tags) {
      const s = Vector3.Project(t.p, Matrix.Identity(), scene.getTransformMatrix(), vp);
      t.el.style.left = `${s.x}px`; t.el.style.top = `${s.y}px`;
    }
  });
} else if (params.has("podium")) {
  // end-of-match celebration on a map (&map=<id>, its podium spot): &n players, &t start time (s), &freeze, &close (winner close-up)
  scene.lights.forEach((l) => l.dispose());
  const h = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
  const sn = new DirectionalLight("sun", new Vector3(-0.45, -1, -0.3), scene);
  const amb = pickAmbiance("lab");
  applyAmbiance(scene, h, sn, amb);
  const map = getMap(params.get("map") ?? undefined);
  setActiveMap(map);
  buildWorld(scene, amb, map, params.has("noprops") ? undefined : await loadDecor());
  const cam = new FreeCamera("cam", new Vector3(0, 4, 8), scene);
  cam.minZ = 0.03; cam.maxZ = 400;
  cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
  const podium = new Podium(scene, weaponMat);
  podium.place(map.podium);
  const all = [
    { name: "Greg", color: 1, outfit: 1, weapon: WEAPONS.length - 1 }, { name: "Mannequin 2", color: 0, outfit: 0, weapon: 7 }, { name: "xX_Sniper_Xx", color: 3, outfit: 0, weapon: 4 },
  ];
  const ws = (params.get("w") ?? "").split(",").filter(Boolean).map(Number);
  ws.forEach((w, i) => { if (all[i]) all[i].weapon = w; });
  (params.get("o") ?? "").split(",").filter(Boolean).map(Number).forEach((o, i) => { if (all[i]) all[i].outfit = o; }); // &o=3,0,1 : outfits
  const top = all.slice(0, Math.max(1, Math.min(3, Number(params.get("n") ?? 3))));
  (params.get("arm") ?? "").split(",").filter(Boolean).forEach((v, i) => { (ARM as Record<string, number>)[["upZ", "upX", "lowX", "lowZ", "gun"][i]] = Number(v); });
  const t0 = Number(params.get("t") ?? 0) * 1000;
  // &card: the stats card as the game lays it out beside the podium (mock stats)
  let card: (() => void) | null = null;
  if (params.has("card")) {
    import("./style.css");
    const h = document.createElement("div");
    h.id = "hud";
    h.innerHTML = `<div id="endScreen" class="hidden"><div class="end-title"><span id="winnerName"></span> remporte la partie !</div>
      <div id="podium"></div><div id="endStats"></div><div id="restartIn"></div></div><div id="dmgDir"></div>`;
    document.body.append(h);
    const hud = new Hud();
    const rows = all.map((p, i) => ({ id: "p" + i, name: p.name, color: p.color, outfit: p.outfit, level: 9 - i * 2, weapon: p.weapon, kills: 14 - i * 3, deaths: 3 + i * 2, alive: true }));
    rows.push({ id: "p3", name: "Mannequin 4", color: 4, outfit: 1, level: 3, weapon: 3, kills: 5, deaths: 11, alive: true });
    const stats = rows.map((r, i) => ({ id: r.id, name: r.name, color: r.color, level: r.level, kills: r.kills, deaths: r.deaths,
      shots: 180 - i * 20, hits: 70 - i * 12, heads: 6 - i, bestStreak: 5 - i, dmg: 1900 - i * 300, knifeKills: i === 0 ? 1 : 0, leaderKills: i === 1 ? 2 : 0, favWeapon: 4 - i }));
    card = () => {
      const side = engine.getAspectRatio(cam) >= 1.6;
      podium.shift = side ? -0.4 : 0; podium.zoom = side ? 1.3 : 1;
      hud.end(true, all[0].name, rows, 7, stats, "p0", side);
    };
  }
  if (!params.has("nofx")) createPostFx(engine, scene, cam, amb.grade);
  // &sim=<s>: seconds simulated before the first frame (headless captures render only a few frames)
  card?.();
  for (let i = 0, n = Number(params.get("sim") ?? 0) * 30; i < n; i++) podium.sync(true, top, 1 / 30, cam, t0);
  engine.runRenderLoop(() => {
    const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
    card?.();
    podium.sync(true, top, params.has("freeze") ? 0 : dt, cam, t0);
    if (params.has("close")) { // &close=x,z : winner close-up from a fixed camera
      const [x, z] = (params.get("close") || "1.6,3.6").split(",").map(Number);
      cam.position.set(x, 4.9, z); cam.setTarget(new Vector3(0, 4.6, 0)); cam.fov = 1.2;
    }
    scene.render();
  });
} else if (params.has("chars")) {
  // remote players: animations, outfits, tint, gun in hand, hitbox wireframes
  //   default  : states row (idle, walk, sprint, crouch, crouch walk, shooting, protected, dead)
  //   &weapons : idle pose with each of the 10 weapons
  //   &prot    : spawn protection bubble (steady, toggling on/off, crouched) + leader crown
  //   &side    : side view; &yaw= &pitch= : aim; &hitbox : hitbox wireframes; &stairs; &leader
  //   &outfit= : every character in that outfit (index in KINDS); &dist= &height= &alpha= : camera
  const side = params.has("side");
  const cam = new ArcRotateCamera("cam", -Math.PI / 2 + (side ? 0 : 0.35) + Number(params.get("alpha") ?? 0), 1.3, Number(params.get("dist") ?? 9.5), new Vector3(0, Number(params.get("height") ?? 1), 0), scene);
  cam.attachControl(canvas, true);
  const ground = CreateGround("g", { width: 40, height: 40 }, scene);
  const gm = new StandardMaterial("gm", scene); gm.diffuseColor = new Color3(0.55, 0.55, 0.5); ground.material = gm;
  const wire = new StandardMaterial("wire", scene); wire.wireframe = true; wire.emissiveColor = new Color3(1, 0.2, 0.2); wire.disableLighting = true;
  type St = { label: string; speed?: number; alive?: boolean; prot?: boolean | "toggle"; crouch?: boolean; shoot?: boolean; level?: number; leader?: boolean };
  const walk = Avatar.walkSpeed;
  let states: St[] = [
    { label: "Idle" }, { label: "Marche", speed: walk }, { label: "Sprint", speed: walk * 1.4 },
    { label: "Accroupi", crouch: true }, { label: "Accroupi marche", crouch: true, speed: walk / 2 },
    { label: "Tir", shoot: true }, { label: "Protégé", prot: true }, { label: "Mort", alive: false },
  ];
  if (params.has("weapons")) states = WEAPONS.map((w, i) => ({ label: w.name, level: i }));
  if (params.has("prot")) states = [
    { label: "Protégé", prot: true }, { label: "On / off", prot: "toggle" }, { label: "Accroupi", prot: true, crouch: true },
    { label: "Marche", prot: true, speed: walk }, { label: "Leader", leader: true },
  ];
  if (params.has("leader")) states[0].leader = true;
  const only = params.get("only")?.split(",");
  if (only) states = states.filter((st) => only.includes(st.label));
  const n = states.length;
  const DX = n > 8 ? 1.25 : 1.6;
  const avs = states.map((st, i) => {
    const a = new Avatar(scene, "lab" + i, st.label, i, params.has("outfit") ? Number(params.get("outfit")) : i % OUTFIT_COUNT, weaponMat);
    a.setWeapon(st.level ?? [0, 4, 3, 7, 6, 2, 5, 9][i % 8]);
    if (st.leader) a.setLeader(true);
    const x = (i - (n - 1) / 2) * DX;
    const y0 = params.has("stairs") ? i * 0.9 : 0;
    const body = CreateBox("hb", { width: BODY_HALF_WIDTH * 2, height: BODY_TOP, depth: BODY_HALF_WIDTH * 2 }, scene);
    body.material = wire;
    const head = CreateBox("hh", { width: HEAD_HALF_WIDTH * 2, height: HEAD_TOP - BODY_TOP, depth: HEAD_HALF_WIDTH * 2 }, scene);
    head.material = wire;
    body.isVisible = head.isVisible = params.has("hitbox");
    return { a, st, x, y0, body, head, z: 0 };
  });
  const pitch = Number(params.get("pitch") ?? 0);
  const yaw = Math.PI + (side ? -Math.PI / 2 : 0) + Number(params.get("yaw") ?? 0);
  setTimeout(() => {
    const out: Record<string, unknown> = {};
    for (const { a, st } of avs) {
      const r = a.root.computeWorldMatrix(true).clone().invert();
      const head = scene.transformNodes.find((t) => t.name === `${a.id}_Head`);
      out[st.label] = { speed: +a.speed.toFixed(2), sprint: a.sprinting, headBone: head ? +Vector3.TransformCoordinates(head.getAbsolutePosition(), r).y.toFixed(2) : null };
    }
    const pre = document.createElement("pre"); pre.id = "dbg"; pre.textContent = JSON.stringify(out); document.body.append(pre);
  }, 3000);
  let t = 0;
  engine.runRenderLoop(() => {
    const dt = Math.min(0.1, engine.getDeltaTime() / 1000 || 0.016);
    t += dt;
    for (const o of avs) {
      const { a, st, x, y0, body, head } = o;
      if (st.shoot && Math.random() < dt * 4) a.fired();
      // treadmill: walks towards the camera over 3 m, then jumps back (seen as a teleport)
      if (st.speed) { o.z -= st.speed * dt; if (o.z < -1.5) o.z += 3; }
      const fx = side ? -o.z : 0, fz = side ? 0 : o.z; // along the facing direction
      const crouch = !!st.crouch;
      const prot = st.prot === "toggle" ? t % 2 < 1.2 : !!st.prot;
      a.update(dt, { t: 0, x: x + fx, y: y0, z: fz + 1, yaw, pitch }, !!st.speed, st.alive ?? true, prot, crouch);
      const drop = crouch ? CROUCH_DROP : 0;
      body.scaling.y = (BODY_TOP - drop) / BODY_TOP;
      body.position.set(x + fx, y0 + (BODY_TOP - drop) / 2, fz + 1);
      head.position.set(x + fx, y0 + (HEAD_TOP + BODY_TOP) / 2 - drop, fz + 1);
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
  const lvl = Math.max(0, WEAPONS.findIndex((w) => w.id === fps));
  vm.setWeapon(lvl, true, params.has("gold"));
  const fx = new Fx(scene);
  const labBoxes = [{ min: [-20, -1, -20], max: [20, 0, 20], color: "#000" }, { min: [-3, 0, 7.75], max: [3, 3, 8.25], color: "#000" }] as unknown as MapBox[];
  const nades = new Grenades(scene, fx, labBoxes);
  const nadePath: GrenadePath = { points: [], end: [0, 0, 0] };
  const throwFrom = (): [[number, number, number], [number, number, number]] => {
    const d = cam.getDirection(Vector3.Forward());
    return [[0.3 + d.x * 0.3, 1.37 + d.y * 0.3, d.z * 0.3], throwVelocity([d.x, d.y, d.z], [0, 0, 0], 22)];
  };
  let gHeld = params.has("nade");
  const doThrow = () => { const [o, v] = throwFrom(); vm.throwNade(); nades.spawn("me", o, v, 2.5, 18, 0.35); };
  const blast = () => nades.explode("x", -1.3, 0.12, 5, 6);
  const actions = () => {
    if (params.has("throw")) doThrow();
    if (params.has("strike")) vm.quickStrike();
    if (params.has("slash")) vm.fire(0);
    if (params.has("reload")) vm.startReload(WEAPONS[vm.level].reloadMs);
    if (params.has("blast")) blast();
    if (params.has("levelup")) { vm.present(); vm.setWeapon(lvl, true, !params.has("gold")); }
  };
  addEventListener("keydown", (e) => {
    if (e.key === "v") vm.quickStrike();
    if (e.key === "b") blast();
    if (e.key === "g") gHeld = true;
    if (e.key === "u") { vm.present(); vm.setWeapon((vm.level + 1) % WEAPONS.length); }
  });
  addEventListener("keyup", (e) => { if (e.key === "g" && gHeld) { gHeld = false; doThrow(); } });
  let aim = params.has("aim");
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => { if (e.button === 2) aim = true; });
  canvas.addEventListener("pointerup", (e) => { if (e.button === 2) aim = false; });
  addEventListener("keydown", (e) => { if (e.key === "r") vm.startReload(WEAPONS[vm.level].reloadMs); });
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
    const pre = document.createElement("pre"); pre.id = "dbg"; pre.textContent = JSON.stringify({ muzzle: vm.muzzleWorld().asArray().map((v) => +v.toFixed(2)), out,
      vm: scene.meshes.filter((m) => m.name.startsWith("vm") || m.name === "merged" || m.parent?.name?.startsWith("vm")).map((m) => [m.name, m.parent?.name, m.isEnabled(), m.isVisible, m.getAbsolutePosition().asArray().map((v) => +v.toFixed(2))]) }); document.body.append(pre);
  }, params.has("t") ? 6000 : 1500);
  const freezeAt = params.has("t") ? Number(params.get("t")) : Infinity;
  let frame = 0;
  const step = (dt: number) => {
    t += dt;
    if (auto && t > 0.09) { t = 0; shoot(); }
    vm.nadeHeld = gHeld;
    if (gHeld) {
      const [o, v] = throwFrom();
      simulateGrenade(o, v, 2.5, 18, 0.35, labBoxes, nadePath);
      nades.setPreview(nadePath);
    } else nades.setPreview(null);
    vm.update(dt, false, true, aim, false);
    fx.update(dt);
    nades.update(dt);
  };
  engine.runRenderLoop(() => {
    frame++;
    if (frame === 3) actions(); // after the warm-up frame
    if (params.has("still")) { shoot(); fx.update(0.012); vm.update(0.012, false, true, aim, false); scene.render(); return; }
    if (freezeAt < Infinity) {
      // screenshots: the whole <t> seconds simulated at once in 60 Hz steps, then frozen
      if (frame === 3) for (let c = 0; c < freezeAt - 1e-6; c += 1 / 60) step(Math.min(1 / 60, freezeAt - c));
      else step(0);
    } else step(engine.getDeltaTime() / 1000);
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
