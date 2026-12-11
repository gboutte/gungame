// Browser flow of the weather and time-of-day settings, driven over the Chrome DevTools protocol.
// 1. a headless Chrome of your own (pick a free port, check nobody else listens on it):
//      /opt/google/chrome/chrome --headless=new --user-data-dir=<scratch>/prof --enable-unsafe-swiftshader \
//        --use-angle=swiftshader --window-size=1280,720 --remote-debugging-port=9412 about:blank
// 2. a dev server and client:  PORT=2580 npm run dev:server  /  VITE_SERVER_PORT=2580 npx vite --host --port 5192 --strictPort
// 3. [SHOTS=<dir>] node scripts/test-weather-browser.mjs [http://localhost:5192] [http://127.0.0.1:9412]
// Checks that `?weather=` / `?amb=` survive the join, that two clients of a room show the weather and the
// time of day drawn by the server, that an F2 change reaches both without restarting the match nor rebuilding
// the arena, that nothing leaks over the changes (mesh / material / texture / geometry counts), a map change
// together with a weather change, random draws over several matches and the console of both clients.
// It renders at a low resolution between screenshots: software GL is slow.
import fs from "node:fs";
const [BASE = "http://localhost:5192", CDP = "http://127.0.0.1:9412"] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, label, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? "  (" + detail + ")" : ""}`); };

// a run that stops on an error must not leave its tabs behind: they keep rendering and slow down the next runs
const opened = [];
process.on("uncaughtException", async (e) => { console.error(e); await Promise.all(opened.map((id) => fetch(`${CDP}/json/close/${id}`).catch(() => undefined))); process.exit(1); });

async function openTab(url, via) {
  // a window of its own: a background tab does not render
  let t;
  if (via) { const r = await via.send("Target.createTarget", { url, newWindow: true }); t = (await (await fetch(`${CDP}/json`)).json()).find((x) => x.id === r.result.targetId); }
  else t = await (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
  opened.push(t.id);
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
// what the client shows, what the server says, and the counts of everything a change could leak
const LOOK = `(() => { if (document.visibilityState !== "visible") throw new Error("tab hidden"); const g = window.__game, s = g.scene, st = g.room.state; return {
  map: g.mapId, amb: g.ambiance.id, weather: g.weather?.def.id ?? "clear", wanted: g.weatherShown, srv: st.mapId + "/" + st.weather + "/" + st.amb,
  meshes: s.meshes.length, materials: s.materials.length, textures: s.textures.length, geometries: s.geometries.length,
  sky: s.materials.filter((m) => m.name === "skyMat").length, lamps: s.materials.filter((m) => m.name === "lampMat").length,
  arena: g.world.arena.uniqueId, life: st.players.get(g.room.sessionId).life, fogEnd: Math.round(s.fogEnd), clear: s.clearColor.toHexString() }; })()`;
const fmt = (c) => `${c.map}/${c.weather}/${c.amb} meshes=${c.meshes} mats=${c.materials} tex=${c.textures} geo=${c.geometries}`;
const sameCounts = (a, b) => a.meshes === b.meshes && a.materials === b.materials && a.textures === b.textures && a.geometries === b.geometries;
/** Waits until the client shows what the server says (the weather chunk is lazy), then reads it. */
const settled = async (tab, ms = 30000) => {
  await tab.until(`(() => { const g = window.__game, st = g.room.state; return g.mapId === st.mapId && !!g.world && g.ambiance.id === st.amb && (g.weather?.def.id ?? "clear") === st.weather; })()`, ms, "client shows the server's map, weather and time");
  await sleep(600);
  return tab.ev(LOOK);
};
const lowRes = (tab) => tab.ev(`(() => { window.__game.engine.setHardwareScalingLevel(6); const st = document.createElement("style"); st.textContent = "#pause{backdrop-filter:none!important}"; document.head.append(st); })()`);
const create = (tab, name) => tab.ev(`(() => { const i = document.getElementById("nameInput"); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event("input")); document.getElementById("createBtn").click(); })()`);
const lobbyReady = (tab) => tab.until(`!!document.getElementById("roomList") && !document.getElementById("roomList").textContent.includes("Chargement")`, 40000, "lobby ready");

// ---------------------------------------------------------------- 1. URL overrides survive the join
console.log("\n# ?weather= et ?amb= dans l'URL");
{
  const tab = await openTab(`${BASE}/?debug&weather=rain&amb=night`);
  await tab.front();
  await lobbyReady(tab);
  await sleep(500);
  await create(tab, "Url");
  await tab.until(IN_GAME, 60000, "in game");
  await lowRes(tab);
  const search = await tab.ev(`location.search`);
  check(/weather=rain/.test(search) && /amb=night/.test(search), "the URL keeps weather and amb after the join", search);
  await tab.until(`window.__game.weather?.def.id === "rain"`, 30000, "rain shown from the URL");
  const c = await tab.ev(LOOK);
  check(c.weather === "rain" && c.amb === "night", "this client shows rain at night whatever the server drew", `${fmt(c)}  server ${c.srv}`);
  await tab.shot("url-rain-night.png");
  check(!tab.logs.length, "no console error", tab.logs.slice(0, 5).join(" | "));
  await tab.close();
}

// ---------------------------------------------------------------- 2. two clients, F2 changes
console.log("\n# Deux clients, changements en F2");
const A = await openTab(`${BASE}/?debug`);
await A.front();
await lobbyReady(A);
await sleep(500);
const opts = await A.ev(`["weather", "time"].map((k) => [...document.querySelectorAll('#createSettings [data-k="' + k + '"] option')].map((o) => (o.selected ? "*" : "") + o.textContent).join("|")).join("  ")`);
check(opts === "*Aléatoire|Temps clair|Pluie|Brouillard|Neige|Vent de sable  *Aléatoire|Jour|Crépuscule|Nuit", "lobby form: Météo and Heure, Aléatoire by default", opts);
await create(A, "Greg");
await A.until(IN_GAME, 60000, "owner in game");
await lowRes(A);
const roomId = await A.ev(`window.__game.room.roomId`);
const B = await openTab(`${BASE}/?debug&r=${roomId}`, A);
await B.until(`!!document.getElementById("joinInviteBtn") && document.getElementById("inviteMeta").textContent.length > 3`, 40000, "invitation shown");
const invite = await B.ev(`document.getElementById("inviteMeta").textContent`);
await B.ev(`(() => { const i = document.getElementById("nameInput"); i.value = "Bob"; i.dispatchEvent(new Event("input")); document.getElementById("joinInviteBtn").click(); })()`);
await B.until(IN_GAME, 60000, "guest in game");
await lowRes(B);
let a = await settled(A), b = await settled(B);
check(a.srv === b.srv && a.weather === b.weather && a.amb === b.amb, "both clients show the server's draw", `A ${fmt(a)}  B ${fmt(b)}  server ${a.srv}`);
console.log(`      invitation: ${invite}`);

// the real F2 menu: pick a weather and a time, apply
await A.key("F2", 113);
await A.until(`!!document.querySelector('.dm-settings [data-k="weather"]')`, 10000, "F2 menu open");
const pick = (k, v) => A.ev(`(() => { const s = document.querySelector('.dm-settings [data-k="${k}"]'); s.value = "${v}"; s.dispatchEvent(new Event("change", { bubbles: true })); return document.querySelector(".dm-settings .apply").textContent; })()`);
await pick("weather", "snow");
const label = await pick("time", "dusk");
check(/sans relancer/.test(label), "F2: the button says the match is not restarted", label);
await A.ev(`document.querySelector('.dm-settings [data-k="weather"]').scrollIntoView({ block: "center" })`);
await A.shot("f2-menu.png");
const before = await A.ev(LOOK);
await A.ev(`document.querySelector(".dm-settings .apply").click()`);
await A.until(`window.__game.room.state.weather === "snow" && window.__game.room.state.amb === "dusk"`, 10000, "server applied snow at dusk");
a = await settled(A); b = await settled(B);
check(a.weather === "snow" && a.amb === "dusk" && b.weather === "snow" && b.amb === "dusk", "F2 change shown by both clients", `A ${fmt(a)}  B ${fmt(b)}`);
check(a.life === before.life && a.arena === before.arena, "match not restarted, arena not rebuilt", `life ${before.life}>${a.life} arena ${before.arena}>${a.arena}`);
await A.key("F2", 113);
await A.shot("arena-snow-dusk-owner.png");
await B.front();
await B.shot("arena-snow-dusk-guest.png");
await A.front();

// every weather x time, twice: the counts of a combination must come back the same
console.log("\n# Fuites : toutes les combinaisons, deux tours");
// sends the settings as the F2 form does, waits for the server's answer (the forced values in the state), then for the client
const set = async (value) => {
  await A.ev(`window.__game.room.send("dev", { action: "settings", value: ${JSON.stringify(value)} })`);
  const want = [["map", "mapId"], ["weather", "weather"], ["time", "amb"]].filter(([k]) => value[k] && value[k] !== "random").map(([k, f]) => `st.${f} === ${JSON.stringify(value[k])}`).join(" && ") || "true";
  await A.until(`(() => { const st = window.__game.room.state; return JSON.parse(st.settings).weather === ${JSON.stringify(value.weather)} && ${want}; })()`, 10000, "server applied " + JSON.stringify(value));
  return settled(A);
};
const first = {}; let leak = 0, wrong = 0, rebuilt = 0;
const arena0 = a.arena;
for (let round = 0; round < 2; round++) {
  for (const time of ["day", "dusk", "night"]) for (const weather of ["clear", "rain", "fog", "snow", "sand"]) {
    const c = await set({ weather, time }), k = weather + "/" + time;
    if (c.weather !== weather || c.amb !== time || c.sky !== 1 || c.lamps !== (time === "night" ? 1 : 0)) { wrong++; console.log(`      wrong: asked ${k}, got ${fmt(c)} sky=${c.sky} lamps=${c.lamps}`); }
    if (c.arena !== arena0) rebuilt++;
    if (!round) first[k] = c;
    else if (!sameCounts(first[k], c)) { leak++; console.log(`      leak ${k}: ${fmt(first[k])} -> ${fmt(c)}`); }
  }
}
check(!wrong, "15 combinations shown as asked (one sky, lamps only at night)");
check(!leak, "same counts the second time around", `clear/day ${fmt(first["clear/day"])}  rain/night ${fmt(first["rain/night"])}`);
check(!rebuilt, "the arena was never rebuilt");
b = await settled(B);
check(b.srv === (await A.ev(LOOK)).srv && b.weather === "sand" && b.amb === "night", "the guest followed all of it", fmt(b));

// ---------------------------------------------------------------- 3. map change + weather together
console.log("\n# Carte + météo ensemble");
for (const [map, weather, time, file] of [["docks", "rain", "night", "docks-rain-night.png"], ["desert", "sand", "day", "desert-sand-day.png"], ["arena", "fog", "dusk", "arena-fog-dusk.png"]]) {
  const c = await set({ map, weather, time });
  b = await settled(B);
  check(c.map === map && c.weather === weather && c.amb === time && b.map === map && b.weather === weather && b.amb === time, `${map} + ${weather} + ${time} on both clients`, `A ${fmt(c)}  B ${fmt(b)}`);
  await A.shot(file);
}
const back = await set({ map: "arena", weather: "clear", time: "day" });
check(sameCounts(back, first["clear/day"]), "back on the arena, clear, day: same counts as the first time", `${fmt(first["clear/day"])} -> ${fmt(back)}`);

// ---------------------------------------------------------------- 4. random over several matches
console.log("\n# Aléatoire sur plusieurs parties");
await set({ map: "random", weather: "random", time: "random" });
const seen = new Set(); let agree = true;
const N = Number(process.env.N ?? 8);
for (let i = 0; i < N; i++) {
  await A.ev(`window.__game.room.send("dev", { action: "restart" })`);
  await sleep(400);
  a = await settled(A, 60000); b = await settled(B, 60000);
  if (a.srv !== b.srv || a.weather !== b.weather || a.amb !== b.amb || a.map !== b.map) { agree = false; console.log(`      differ: A ${fmt(a)}  B ${fmt(b)}`); }
  seen.add(a.srv);
}
check(agree, `both clients agree over ${N} random matches`, [...seen].join(" "));
check(seen.size > 2, "the draws vary");
const end = await set({ map: "arena", weather: "clear", time: "day" });
check(sameCounts(end, first["clear/day"]), "after the random matches: same counts on the arena, clear, day", `${fmt(first["clear/day"])} -> ${fmt(end)}`);

check(!A.logs.length, "owner: no console error", A.logs.slice(0, 5).join(" | "));
check(!B.logs.length, "guest: no console error", B.logs.slice(0, 5).join(" | "));
await A.close(); await B.close();
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
