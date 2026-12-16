// Finding the others: compass (gunshots, nearest enemy after a quiet while), footsteps, "Boussole" setting.
// Two real clients in one room, driven over the Chrome DevTools protocol: same set-up as test-weather-browser.mjs
// (headless Chrome, dev server, vite), then
//   [SHOTS=<dir>] node scripts/test-compass-browser.mjs [http://localhost:5192] [http://127.0.0.1:9412]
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
const lowRes = (tab) => tab.ev(`(() => { window.__game.engine.setHardwareScalingLevel(6); const st = document.createElement("style"); st.textContent = "#pause{backdrop-filter:none!important}"; document.head.append(st); })()`);
const create = (tab, name) => tab.ev(`(() => { const i = document.getElementById("nameInput"); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event("input")); document.getElementById("createBtn").click(); })()`);
const lobbyReady = (tab) => tab.until(`!!document.getElementById("roomList") && !document.getElementById("roomList").textContent.includes("Chargement")`, 40000, "lobby ready");


const A = await openTab(`${BASE}/?debug`);
await A.front(); await lobbyReady(A); await sleep(500);
check(await A.ev(`document.querySelector('#createSettings [data-k="compass"]')?.checked`) === true, "lobby form: Boussole is on by default");
await create(A, "Greg");
await A.until(IN_GAME, 60000, "owner in game"); await lowRes(A);
const roomId = await A.ev(`window.__game.room.roomId`);
const B = await openTab(`${BASE}/?debug&r=${roomId}`, A);
await B.until(`!!document.getElementById("joinInviteBtn") && document.getElementById("inviteMeta").textContent.length > 3`, 40000, "invitation shown");
await B.ev(`(() => { const i = document.getElementById("nameInput"); i.value = "Bob"; i.dispatchEvent(new Event("input")); document.getElementById("joinInviteBtn").click(); })()`);
await B.until(IN_GAME, 60000, "guest in game"); await lowRes(B);
const dev = (m) => A.ev(`window.__game.room.send("dev", ${JSON.stringify(m)})`);
const settings = (value) => dev({ action: "settings", value });
await settings({ map: "arena", weather: "clear", time: "day", timeLimitMin: 0, maxHp: 200, spawnProtectionSec: 0 });
for (const t of [A, B]) await t.until(`window.__game.mapId === "arena" && !!window.__game.world && window.__game.isAlive()`, 40000, "arena, alive");
await sleep(1500);

// the headless page has no pointer lock: the flag is set by hand
const ENEMY = `(() => { const g = window.__game; let e; g.room.state.players.forEach((p, id) => { if (id !== g.room.sessionId) e = p; }); return e; })()`;
const READ = `(() => { const g = window.__game, e = ${ENEMY}; const px = (el) => Number(/translateX\\((-?[\\d.]+)px/.exec(el.style.transform)?.[1]);
  let rel = (Math.atan2(e.x - g.body.x, e.z - g.body.z) - g.yaw) * 180 / Math.PI; rel = ((rel + 180) % 360 + 360) % 360 - 180;
  const h = document.querySelector("#compass .hint");
  return { shown: !document.getElementById("compass").classList.contains("hidden"), rel,
    marks: [...document.querySelectorAll("#compass .mark")].filter((m) => Number(m.style.opacity) > 0).map((m) => ({ px: px(m), c: m.style.getPropertyValue("--c"), level: m.dataset.level ?? "" })),
    hint: h.classList.contains("hidden") ? null : { px: px(h), text: h.textContent } }; })()`;
// software GL may take a good part of a second per frame: wait for frames, not for a fixed time
const FRAMES = (n) => `await new Promise((r) => { let n = ${n}; const g = window.__game; const o = g.scene.onAfterRenderObservable.add(() => { if (--n <= 0) { g.scene.onAfterRenderObservable.remove(o); r(); } }); });`;
const frames = (t, n = 2) => t.ev(`(async () => { ${FRAMES(n)} })()`);
for (const [n, t] of [["A", A], ["B", B]]) { const t0 = Date.now(); await frames(t, 20); console.log(`      client ${n}: ${((Date.now() - t0) / 20).toFixed(0)} ms per frame`); }
const fire = (t) => t.ev(`(async () => { const g = window.__game; g.locked = true; g.triggerReleased = true; g.nextFireAt = 0; g.reloadUntil = 0; g.ammo = 12; g.mouseDown = true; ${FRAMES(2)} g.mouseDown = false; })()`);
const face = (off) => A.ev(`(() => { const g = window.__game, e = ${ENEMY}; g.yaw = Math.atan2(e.x - g.body.x, e.z - g.body.z) - ${off} * Math.PI / 180; })()`);

console.log("\n# Tirs");
let r = await A.ev(READ);
check(r.shown && !r.marks.length, "compass shown, no mark before any shot", JSON.stringify(r));
for (const off of [0, 50, -50, 150, -150]) {
  await face(off); await fire(B); await A.until(`${READ}.marks.length > 0`, 1500, "mark").catch(() => undefined); await frames(A, 1);
  r = await A.ev(READ);
  const want = Math.max(-90, Math.min(90, off)) * 2;
  check(r.marks.length === 1 && Math.abs(r.marks[0].px - want) <= 4, `shot at ${off} degrees: one mark at ${want} px`, JSON.stringify(r.marks));
  if (off === 50) await A.shotRaw("compass-shot-small.png");
}
check(await A.ev(`(async () => { const { c } = ${READ}.marks[0]; return /^#/.test(c); })()`), "the mark wears a player colour");
await sleep(2300);
check(!(await A.ev(READ)).marks.length, "the mark is gone after 2 s");
check(!(await B.ev(READ)).marks.length, "no mark for one's own shots");
for (const [dy, want] of [[3.5, "▲"], [-3.5, "▼"], [0, ""]]) {
  await A.ev(`(() => { const g = window.__game; g.compass.shot("x", 2, g.body.x + 5, g.body.y + g.eyeHeight() + ${dy}, g.body.z + 5, performance.now()); })()`);
  await frames(A);
  r = await A.ev(READ);
  check(r.marks.length === 1 && r.marks[0].level === want, `height difference ${dy} m shows "${want}"`, JSON.stringify(r.marks));
}

console.log("\n# Pas");
await A.ev(`(() => { const s = window.__game.sfx; window.__steps = []; const o = s.remoteStep.bind(s); s.remoteStep = (...a) => { window.__steps.push(a); o(...a); }; })()`);
await dev({ action: "bringAll" }); await sleep(1000);
const run = async (extra) => {
  await A.ev(`window.__steps.length = 0`);
  await B.ev(`(async () => { const g = window.__game; g.locked = true; ${extra} g.actHeld.add("forward"); const t0 = performance.now(); while (performance.now() - t0 < 3000) { g.yaw += 0.08; window.__spd = Math.hypot(g.body.vx, g.body.vz); await new Promise((r) => setTimeout(r, 40)); } g.actHeld.delete("forward"); g.crouchDown = false; })()`);
  return A.ev(`window.__steps`);
};
let st = await run("");
check(st.length >= 4, "someone running nearby is heard", `${st.length} steps in 3 s, first ${JSON.stringify(st[0])}, runner ${await B.ev("window.__spd.toFixed(1)")} m/s, on A ${await A.ev(`[...window.__game.avatars.values()].map((a) => a.speed.toFixed(1)).join()`)} m/s`);
check(st.every(([g, p]) => g > 0 && g <= 0.35 && Math.abs(p) <= 0.8), "gain and pan in range");
await sleep(600);
st = await run("g.crouchDown = true; await new Promise((r) => setTimeout(r, 500));");
check(st.length <= 1, "someone crouched is silent", `${st.length} steps`);

console.log("\n# Aide après 12 s");
await face(0); await fire(A); await sleep(5000);
check(!(await A.ev(READ)).hint, "no band 5 s after a shot");
await A.until(`!!${READ}.hint`, 12000, "band shown");
for (const off of [0, 60, 150, -150]) {
  await face(off); await sleep(300); await frames(A);
  r = await A.ev(READ);
  const want = Math.max(-90, Math.min(90, off)) * 2;
  const text = off > 90 ? "Ennemi ›" : off < -90 ? "‹ Ennemi" : "Ennemi";
  check(r.hint && Math.abs(r.hint.px - want) <= 17 && r.hint.text === text, `band towards ${off} degrees, rough to 7.5`, JSON.stringify(r.hint));
}
await face(40); await fire(B); await A.shot("compass-hint.png");
await fire(A); await frames(A);
check(!(await A.ev(READ)).hint, "shooting hides the band");
await face(30); await A.ev(`window.__game.engine.setHardwareScalingLevel(1)`); await sleep(1500); await fire(B); await A.shotRaw("compass-shot.png");
await A.ev(`window.__game.engine.setHardwareScalingLevel(6)`);

console.log("\n# Option");
await settings({ compass: false }); await sleep(1000);
check(!(await A.ev(READ)).shown && !(await B.ev(READ)).shown, "Boussole off: hidden on both clients");
await settings({ compass: true }); await sleep(1000);
check((await A.ev(READ)).shown && (await B.ev(READ)).shown, "Boussole on again: shown on both clients");
for (const [n, t] of [["A", A], ["B", B]]) check(!t.logs.length, `no console error (${n})`, t.logs.slice(0, 5).join(" | "));
await A.close(); await B.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
