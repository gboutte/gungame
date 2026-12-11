// Browser flow of the map changes ("Aléatoire" map setting, F2 map change), driven over the Chrome DevTools protocol.
// 1. a headless Chrome of your own (pick a free port, check nobody else listens on it):
//      /opt/google/chrome/chrome --headless=new --user-data-dir=<scratch>/prof --enable-unsafe-swiftshader \
//        --use-angle=swiftshader --window-size=1280,720 --remote-debugging-port=9467 about:blank
// 2. a dev server and client:  PORT=2576 npm run dev:server  /  VITE_SERVER_PORT=2576 npx vite --port 5190 --strictPort
// 3. [N=15] [SHOTS=<dir>] node scripts/test-random-map-browser.mjs [http://localhost:5190] [http://127.0.0.1:9467]
// Checks that the client follows every map change, that the scene's mesh / material / texture / geometry counts
// do not grow over N changes, the podium on the map just played, a late joiner and the F2 map chips.
// It renders at a low resolution between screenshots: software GL is slow.
import fs from "node:fs";
const [BASE = "http://localhost:5190", CDP = "http://127.0.0.1:9467"] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, label, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? "  (" + detail + ")" : ""}`); };

async function openTab(url, via) {
  // a window of its own: a background tab does not render
  let t;
  if (via) { const r = await via.send("Target.createTarget", { url, newWindow: true }); t = (await (await fetch(`${CDP}/json`)).json()).find((x) => x.id === r.result.targetId); }
  else t = await (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const pending = new Map(); const logs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); }
    else if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) logs.push(m.params.type + ": " + m.params.args.map((a) => a.value ?? a.description).join(" "));
    else if (m.method === "Runtime.exceptionThrown") logs.push("EXCEPTION " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
  };
  const send = (method, params = {}) => new Promise((res) => { const id = ++n; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const tab = {
    logs, send, front: () => send("Page.bringToFront"),
    async ev(expr) {
      const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "eval error");
      return r.result?.result?.value;
    },
    async until(expr, ms = 20000, what = expr) {
      const t0 = Date.now();
      for (;;) {
        const v = await tab.ev(expr).catch(() => undefined);
        if (v) return v;
        if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}\n${logs.slice(-10).join("\n")}`);
        await sleep(100);
      }
    },
    key: async (code, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, code, key: code, windowsVirtualKeyCode: vk }); },
    close: () => fetch(`${CDP}/json/close/${t.id}`).then(() => ws.close()),
    shot: async (name) => {
      await tab.ev(`(() => { window.__game?.engine.setHardwareScalingLevel(1); if (window.__game && !window.__game.devMenu.open) document.querySelectorAll("#pause, #overlay").forEach((e) => (e.style.display = "none")); })()`); await sleep(3500);
      await tab.shotRaw(name);
      await tab.ev(`window.__game?.engine.setHardwareScalingLevel(6)`);
    },
    shotRaw: async (name) => { if (!SHOTS) return; const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${SHOTS}/${name}`, Buffer.from(r.result.data, "base64")); },
  };
  return tab;
}

const IN_GAME = `!!window.__game && document.getElementById("lobby").classList.contains("hidden") && !!window.__game.room.state.players?.get(window.__game.room.sessionId) && !!window.__game.world`;
// counts of everything a world build could leak
const COUNTS = `(() => { if (document.visibilityState !== "visible") throw new Error("tab hidden"); const g = window.__game, s = g.scene, e = g.engine; return { map: g.mapId, seq: g.mapSeq, amb: g.ambiance.id, srvMap: g.room.state.mapId,
  meshes: s.meshes.length, materials: s.materials.length, textures: s.textures.length, geometries: s.geometries.length,
  casters: g.shadows.getShadowMap().renderList.length, activeIdx: s.getActiveIndices(), draws: g.debug?.instr?.drawCallsCounter?.current,
  arenaAlive: !g.world.arena.isDisposed(), worldNamed: s.meshes.filter((m) => ["arena", "scenery"].includes(m.name)).length, skyMats: s.materials.filter((m) => m.name === "skyMat" || m.name === "worldMat").length,
  podium: [g.podium.root.position.x, g.podium.root.position.z].map((v) => +v.toFixed(1)).join(","), buildMs: window.__buildMs?.slice(-1)[0] }; })()`;
const fmt = (c) => `${c.map}/${c.amb} meshes=${c.meshes} mats=${c.materials} tex=${c.textures} geo=${c.geometries} casters=${c.casters} build=${c.buildMs ?? "-"}ms`;

const tab = await openTab(`${BASE}/?debug`);
await tab.front();
await tab.until(`!!document.getElementById("roomList") && !document.getElementById("roomList").textContent.includes("Chargement")`, 40000, "lobby ready");
await sleep(500);
// lobby: pick the "Aléatoire" map chip
const chips = await tab.ev(`[...document.querySelectorAll("#presets [data-map]")].map((b) => b.textContent).join("|")`);
check(chips.endsWith("|Aléatoire"), "lobby: map chips end with Aléatoire", chips);
await tab.ev(`document.querySelector('#presets [data-map="random"]').click()`);
check(await tab.ev(`document.querySelector('#createSettings [data-k="map"]').value === "random" && document.querySelector('#presets [data-map="random"]').classList.contains("on")`), "lobby: chip selected, setting = random");
await tab.ev(`document.getElementById("createCard").scrollIntoView({ block: "center" })`);
await sleep(300);
await tab.shot("1-lobby.png");
await tab.ev(`(() => { const i = document.getElementById("nameInput"); i.value = "Greg"; i.dispatchEvent(new Event("input")); document.getElementById("createBtn").click(); })()`);
await tab.until(IN_GAME, 40000, "in game");
await tab.ev(`window.__game.engine.setHardwareScalingLevel(6)`);
// time each world build
await tab.ev(`(() => { const g = window.__game, f = g.buildMapWorld.bind(g); window.__buildMs = []; g.buildMapWorld = () => { const t = performance.now(); f(); window.__buildMs.push(Math.round(performance.now() - t)); }; })()`);
const send = (m) => tab.ev(`window.__game.room.send("dev", ${JSON.stringify(m)})`);
for (let i = 0; i < 3; i++) await send({ action: "addDummy" });
await send({ action: "infiniteAmmo", value: true });
await send({ action: "fastRespawn", value: true });
// wait for the lazy loads (characters, weapons, decor) to settle before the baseline
for (let last = -1, stable = 0; stable < 4;) { await sleep(1000); const n = await tab.ev(`window.__game.scene.meshes.length + window.__game.scene.materials.length`); stable = n === last ? stable + 1 : 0; last = n; }
let c = await tab.ev(COUNTS);
check(c.map === c.srvMap && c.worldNamed === 2, "world built for the map in play", fmt(c));
console.log("start   ", fmt(c));

// --- many restarts: counts per ambiance must not grow
const byAmb = {};
let wrong = 0, same = 0;
const builds = [];
for (let i = 1; i <= Number(process.env.N ?? 15); i++) {
  const before = c.map;
  await send({ action: "restart" });
  await tab.until(`window.__game.room.state.mapSeq === ${i} && window.__game.mapSeq === ${i}`, 10000, "map change " + i);
  await sleep(400);
  c = await tab.ev(COUNTS);
  if (c.map === before) same++;
  if (c.map !== c.srvMap || c.worldNamed !== 2 || c.skyMats !== 2 || !c.arenaAlive) wrong++;
  builds.push(c.buildMs);
  (byAmb[c.amb] ??= []).push(c);
  console.log(`change ${String(i).padStart(2)}`, fmt(c), "podium@" + c.podium);
}
check(same === 0 && wrong === 0, "map changes: client follows each one, one world at a time");
for (const [amb, list] of Object.entries(byAmb)) {
  for (const k of ["meshes", "materials", "textures", "geometries", "casters"]) {
    const vals = [...new Set(list.map((x) => x[k]))];
    check(vals.length === 1, `no leak (${amb}, ${list.length} builds): ${k} stable`, vals.join(","));
  }
}
console.log("build times (ms):", builds.join(" "), "| JS heap (MB):", await tab.ev(`Math.round(performance.memory.usedJSHeapSize / 1048576)`));
await tab.shot("2-after-changes.png");

// --- a real match end: podium on the map just played, new map at the automatic restart
await send({ action: "settings", value: { map: "random", ladder: "only", onlyWeapon: "sniper", killTarget: 10, respawnSec: 0 } });
await sleep(800);
const SHOOT = `(() => { const r = window.__game.room, st = r.state, me = st.players.get(r.sessionId); let t; st.players.forEach((p) => { if (p.dummy && p.alive) t = p; });
  if (!me.alive || !t) return; const o = [me.x, me.y + 1.62, me.z]; r.send("shoot", { life: me.life, level: me.level, o, d: [[t.x - o[0], t.y + 1.64 - o[1], t.z - o[2]]], t: Date.now() }); })()`;
const t0 = Date.now();
while (Date.now() - t0 < 150000 && (await tab.ev(`window.__game.room.state.phase`)) === "playing") {
  await send({ action: "bringAll" }); await sleep(350); await tab.ev(SHOOT); await sleep(850);
}
const played = (await tab.ev(COUNTS)).map;
check((await tab.ev(`window.__game.room.state.phase`)) === "ended", "match played to the end");
await sleep(2500);
c = await tab.ev(COUNTS);
check(c.map === played && (await tab.ev(`window.__game.podium.active`)), "end screen: podium shown on the map just played", fmt(c));
await tab.shot("3-podium.png");
const spot = await tab.ev(`(() => { const m = window.__game.podium.root.position; return [m.x, m.z].map((v) => +v.toFixed(1)).join(","); })()`);
await tab.until(`window.__game.room.state.phase === "playing"`, 12000, "automatic restart");
await sleep(600);
c = await tab.ev(COUNTS);
check(c.map !== played && c.map === c.srvMap && c.worldNamed === 2, "automatic restart: another map, world rebuilt", `${played} -> ${fmt(c)}`);
const me = await tab.ev(`(() => { const g = window.__game, p = g.room.state.players.get(g.room.sessionId); return { alive: p.alive, d: Math.hypot(g.body.x - p.x, g.body.z - p.z), active: g.podium.active }; })()`);
check(me.alive && me.d < 0.5 && !me.active, "player alive at its new spawn, podium hidden", JSON.stringify(me));
console.log("podium spot during the end screen:", spot, "→ now", c.podium);
await sleep(1500);
await tab.shot("4-new-map.png");
const end1 = await tab.ev(COUNTS);

// --- late joiner
const roomId = await tab.ev(`window.__game.room.roomId`);
const tab2 = await openTab(`${BASE}/?debug&r=${roomId}`, tab);
await tab2.until(`!!document.getElementById("joinInviteBtn") && !document.getElementById("inviteBox").classList.contains("hidden")`, 40000, "invite shown");
await tab2.until(`!document.getElementById("inviteMeta").textContent.includes("Chargement")`, 20000, "invite loaded");
console.log("invitation:", await tab2.ev(`document.getElementById("inviteMeta").textContent`));
await tab2.ev(`(() => { const i = document.getElementById("nameInput"); i.value = "Bob"; i.dispatchEvent(new Event("input")); document.getElementById("joinInviteBtn").click(); })()`);
await tab2.until(IN_GAME, 120000, "tab 2 in game");
await tab2.ev(`window.__game.engine.setHardwareScalingLevel(6)`);
await sleep(800);
const c2 = await tab2.ev(COUNTS);
check(c2.map === end1.map && c2.amb === end1.amb && c2.seq === end1.seq, "late joiner: same map and ambiance", fmt(c2));
await tab2.front();
await sleep(1500);
await tab2.shot("5-late-joiner.png");

// --- F2: map chips in the menu, then a map change applied to both tabs
await tab.front();
await tab.ev(`window.__game.toggleDevMenu()`);
await sleep(800);
const f2 = await tab.ev(`[...document.querySelectorAll(".dm-presets [data-map]")].map((b) => b.textContent + (b.classList.contains("on") ? "*" : "")).join("|")`);
check(f2.includes("Aléatoire*"), "F2: map chips, Aléatoire selected", f2);
const target = end1.map === "desert" ? "docks" : "desert";
await tab.ev(`document.querySelector('.dm-presets [data-map="${target}"]').click()`);
await sleep(200);
await tab.shot("6-f2.png");
await tab.ev(`document.querySelector('[data-a="applySettings"]').click()`);
await tab.until(`window.__game.mapId === "${target}"`, 10000, "F2 map applied");
await tab2.until(`window.__game.mapId === "${target}"`, 10000, "F2 map applied on tab 2");
await sleep(500);
c = await tab.ev(COUNTS);
const c2b = await tab2.ev(COUNTS);
check(c.map === target && c2b.map === target && c.amb === c2b.amb && c.worldNamed === 2 && c2b.worldNamed === 2, "F2 map change followed by both clients", `${fmt(c)} | ${fmt(c2b)}`);
check(await tab.ev(`JSON.parse(window.__game.room.state.settings).map === "${target}"`), "setting is now the fixed map");
await tab.ev(`window.__game.toggleDevMenu()`);
await sleep(1500);
await tab.shot("7-after-f2.png");
// fixed map: restarts must not rebuild anything
const nBuilds = await tab.ev(`window.__buildMs.length`);
for (let i = 0; i < 3; i++) { await send({ action: "restart" }); await sleep(300); }
check((await tab.ev(`window.__buildMs.length`)) === nBuilds, "fixed map: a restart rebuilds nothing");

const errs = [...tab.logs, ...tab2.logs].filter((l) => !/favicon|AudioContext|pointer lock|Pointer/i.test(l));
check(errs.filter((l) => /^(error|EXCEPTION)/.test(l)).length === 0, "no console error", errs.slice(0, 8).join(" || "));
if (errs.length) console.log("console:", errs.slice(0, 12).join("\n"));
await tab2.close(); await tab.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
