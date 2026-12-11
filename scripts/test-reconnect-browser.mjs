// Browser flow of the reconnection, driven over the Chrome DevTools protocol.
// 1. a headless Chrome:  /opt/google/chrome/chrome --headless=new --user-data-dir=<scratch>/prof \
//      --enable-unsafe-swiftshader --use-angle=swiftshader --remote-debugging-port=9347 about:blank
// 2. a server with short timings, serving the built client (npm run build first):
//      PORT=2579 RECONNECT_BODY_S=3 RECONNECT_GRACE_S=30 node dist/server/index.js
// 3. node scripts/test-reconnect-browser.mjs http://localhost:2579 3 30 [scenario,...]
// Against the dev client (real timings), run only reload,rejoin,duplicate: the others wait for the grace period.
const [BASE = "http://localhost:5187", BODY_S = "3", GRACE_S = "12", ONLY] = process.argv.slice(2);
const CDP = "http://127.0.0.1:9347";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (ok, label, detail = "") => { ok ? passed++ : failed++; console.log(`    ${ok ? "ok  " : "FAIL"} ${label}${ok || !detail ? "" : " — " + detail}`); };

async function openTab(url) {
  const t = await (await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const pending = new Map(); const logs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); }
    else if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
    else if (m.method === "Runtime.exceptionThrown") logs.push("EXCEPTION " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
  };
  const send = (method, params = {}) => new Promise((res) => { const id = ++n; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
  const tab = {
    id: t.id, logs, send,
    async ev(expr) {
      const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "eval error");
      return r.result?.result?.value;
    },
    async until(expr, ms = 15000, what = expr) {
      const t0 = Date.now();
      for (;;) {
        const v = await tab.ev(expr).catch(() => undefined);
        if (v) return v;
        if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
        await sleep(150);
      }
    },
    offline: (off) => send("Network.emulateNetworkConditions", { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    reload: () => send("Page.reload"),
    goto: (url) => send("Page.navigate", { url }),
    close: () => fetch(`${CDP}/json/close/${t.id}`).then(() => ws.close()),
    shot: async (name) => { // screenshots only when SHOTS=<dir> is set
      if (!process.env.SHOTS) return;
      const r = await send("Page.captureScreenshot", { format: "png" });
      (await import("node:fs")).writeFileSync(`${process.env.SHOTS}/${name}`, Buffer.from(r.result.data, "base64"));
    },
  };
  return tab;
}

const IN_GAME = `!!window.__game && document.getElementById("lobby").classList.contains("hidden") && !!window.__game.room.state.players?.get(window.__game.room.sessionId)`;
const ME = `(() => { const r = window.__game.room, p = r.state.players.get(r.sessionId); return { sid: r.sessionId, name: p.name, color: p.color, level: p.level, kills: p.kills, alive: p.alive, away: p.away, owner: r.state.ownerId === r.sessionId, roomId: r.roomId }; })()`;
const OVERLAY = `(() => { const c = document.getElementById("connecting"); return c.classList.contains("hidden") ? "" : document.getElementById("connectingText").textContent; })()`;
const LOBBY = `(() => ({ lobby: !document.getElementById("lobby").classList.contains("hidden"), error: document.getElementById("lobbyError").textContent, invite: !document.getElementById("inviteBox").classList.contains("hidden"), inviteMeta: document.getElementById("inviteMeta").textContent, joinDisabled: document.getElementById("joinInviteBtn").disabled, url: location.search }))()`;

async function createGame(name) {
  const tab = await openTab(`${BASE}/?debug`);
  await tab.until(`!!document.getElementById("roomList") && !document.getElementById("roomList").textContent.includes("Chargement")`, 30000, "lobby ready"); // main.ts has run
  await sleep(300);
  await tab.ev(`(() => { const i = document.getElementById("nameInput"); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event("input")); document.getElementById("createBtn").click(); })()`);
  await tab.until(IN_GAME, 30000, "in game").catch(async (e) => { console.log(JSON.stringify(await tab.ev(LOBBY)), await tab.ev(`"game=" + !!window.__game + " name=" + document.getElementById("nameInput").value + " connecting=" + !document.getElementById("connecting").classList.contains("hidden")`), "\n" + tab.logs.slice(-10).join("\n")); throw e; });
  await tab.ev(`window.__game.room.send("dev", { action: "setLevel", value: 3 })`);
  await tab.until(`${ME}.level === 3`, 12000, "level 3").catch(async (e) => { console.log(JSON.stringify(await tab.ev(ME)), JSON.stringify(await tab.ev(LOBBY)), "\n" + tab.logs.slice(-20).join("\n")); throw e; });
  return tab;
}

const scenarios = {
  async reload() {
    const tab = await createGame("Rita");
    const before = await tab.ev(ME);
    await tab.reload();
    await sleep(300);
    await tab.until(IN_GAME, 30000, "back in game after reload");
    const after = await tab.ev(ME);
    check(after.sid === before.sid, "reload: same session id", `${before.sid} -> ${after.sid}`);
    check(after.level === 3 && after.name === "Rita" && after.color === before.color && after.owner, "reload: level, name, colour, owner kept", JSON.stringify(after));
    check((await tab.ev(`location.search`)).includes(before.roomId), "reload: URL still points at the room");
    // second reload: the renewed token was stored
    await tab.reload();
    await sleep(300);
    await tab.until(IN_GAME, 30000, "back in game after 2nd reload");
    check((await tab.ev(ME)).sid === before.sid, "second reload: same session id again");
    await tab.close();
  },

  async drop() {
    const tab = await createGame("Sam");
    const before = await tab.ev(ME);
    await sleep(5200); // SDK: no automatic retry in the first 5 s of a connection
    await tab.offline(true);
    await tab.ev(`window.__game.room.connection.close()`);
    await tab.until(`${OVERLAY} !== ""`, 4000, "overlay shown");
    check((await tab.ev(OVERLAY)).includes("Reconnexion"), "drop: « Reconnexion… » shown", await tab.ev(OVERLAY));
    check(!(await tab.ev(`document.getElementById("reconnectQuit").classList.contains("hidden")`)), "drop: quit button offered");
    await tab.shot("reconnecting.png");
    await sleep(Number(BODY_S) * 1000 + 1500); // long enough to be parked
    check((await tab.ev(OVERLAY)).includes("Reconnexion"), `drop: still retrying after ${BODY_S} s`);
    await tab.offline(false);
    await tab.until(`!window.__game.room.reconnection.isReconnecting`, 25000, "SDK reconnected");
    await tab.until(`${OVERLAY} === ""`, 3000, "overlay hidden after reconnection");
    await tab.ev(`window.__game.room.send("dev", { action: "setLevel", value: 4 })`);
    await tab.until(`${ME}.level === 4`, 4000, "live link after the reconnection (level change seen)");
    await tab.ev(`window.__game.room.send("dev", { action: "setLevel", value: 3 })`);
    await tab.until(`${ME}.alive && ${ME}.level === 3`, 4000, "alive again");
    const after = await tab.ev(ME);
    check(after.sid === before.sid && after.level === 3 && after.owner && !after.away, "drop: back with the same session, level and owner rights", JSON.stringify(after));
    const lb = await tab.ev(LOBBY);
    check(!lb.lobby, "drop: still in the game, no lobby", JSON.stringify(lb) + "\n" + tab.logs.slice(-25).join("\n"));
    await tab.close();
  },

  async giveup() {
    const tab = await createGame("Tom");
    const before = await tab.ev(ME);
    await sleep(5200);
    await tab.offline(true);
    await tab.ev(`window.__game.room.connection.close()`);
    await tab.until(`${OVERLAY} !== ""`, 4000, "overlay shown");
    await sleep(Number(GRACE_S) * 1000 + 3000); // the seat expires on the server
    await tab.offline(false);
    await tab.until(`${LOBBY}.lobby`, 12000, "lobby after giving up");
    const l = await tab.ev(LOBBY);
    check(l.error.includes("Connexion au serveur perdue"), "give up: the player is told", l.error);
    check(l.invite && l.url.includes(before.roomId), "give up: the room is offered again (invite card)", JSON.stringify(l));
    await tab.shot("giveup.png");
    await sleep(3500);
    const l2 = await tab.ev(LOBBY);
    if (l2.joinDisabled) { check(l2.inviteMeta.includes("n'existe plus"), "give up: room closed meanwhile (it was empty) → said so", l2.inviteMeta); }
    else {
      await tab.ev(`document.getElementById("joinInviteBtn").click()`);
      await tab.until(IN_GAME, 30000, "rejoined");
      const after = await tab.ev(ME);
      check(after.sid !== before.sid && after.kills === 0, "give up then « Rejoindre »: fresh join", JSON.stringify(after));
    }
    await tab.close();
  },

  /** Give up while the seat is still held: « Rejoindre » takes it back. */
  async rejoin() {
    const tab = await createGame("Uma");
    const before = await tab.ev(ME);
    await sleep(5200);
    await tab.ev(`window.__game.room.reconnection.maxRetries = 2`); // give up fast
    await tab.offline(true);
    await tab.ev(`window.__game.room.connection.close()`);
    await tab.until(`${LOBBY}.lobby`, 12000, "lobby after giving up");
    await tab.offline(false);
    await tab.until(`!${LOBBY}.joinDisabled && !${LOBBY}.inviteMeta.includes("injoignable") && !${LOBBY}.inviteMeta.includes("Chargement")`, 8000, "invite card ready");
    await tab.ev(`document.getElementById("joinInviteBtn").click()`);
    await tab.until(IN_GAME, 30000, "rejoined");
    const after = await tab.ev(ME);
    check(after.sid === before.sid && after.level === 3 && after.owner, "gave up, then « Rejoindre » within the grace period: same seat, level, owner", JSON.stringify(after));
    await tab.close();
  },

  /** Tab closed, then the invite link opened in a new tab. */
  async newtab() {
    const tab = await createGame("Vic");
    const before = await tab.ev(ME);
    await tab.goto("about:blank"); // the page goes away (pagehide), like a closed tab
    await tab.until(`location.href === "about:blank"`, 10000, "old page gone");
    await tab.close();
    const tab2 = await openTab(`${BASE}/?r=${before.roomId}&debug`);
    await tab2.until(`${LOBBY}.invite && !${LOBBY}.inviteMeta.includes("Chargement")`, 15000, "invite card");
    check(!(await tab2.ev(LOBBY)).joinDisabled, "new tab: « Rejoindre » available");
    const stored = await tab2.ev(`localStorage.getItem("gungame.seats")`);
    check(String(stored).includes(before.roomId), "new tab: the closed tab left its seat in localStorage", String(stored));
    await tab2.ev(`(() => { const i = document.getElementById("nameInput"); i.value = "Vic"; i.dispatchEvent(new Event("input")); document.getElementById("joinInviteBtn").click(); })()`);
    await tab2.until(IN_GAME, 30000, "in game from the new tab");
    const after = await tab2.ev(ME);
    check(after.sid === before.sid && after.level === 3 && after.owner, "new tab + invite link: same seat, level, owner", JSON.stringify(after));

    // after the grace period: a fresh join
    await tab2.goto("about:blank");
    await sleep(Number(GRACE_S) * 1000 + 3000);
    await tab2.close();
    // keep the room alive with nobody in it? it is closed once the seat expires: so check the token is not used
    const tab3 = await openTab(`${BASE}/?r=${before.roomId}&debug`);
    await tab3.until(`${LOBBY}.invite && !${LOBBY}.inviteMeta.includes("Chargement")`, 15000, "invite card");
    const l = await tab3.ev(LOBBY);
    check(l.joinDisabled && l.inviteMeta.includes("n'existe plus"), "after the grace period (room was empty): closed, said so", JSON.stringify(l));
    await tab3.close();
  },

  /** A second tab holding the live tab's token (duplicated tab) must not kick it. */
  async duplicate() {
    const tab = await createGame("Walt");
    const before = await tab.ev(ME);
    const seat = await tab.ev(`sessionStorage.getItem("gungame.seat")`);
    const tab2 = await openTab(`${BASE}/?nothing`);
    await tab2.until(`!!document.getElementById("roomList") && !document.getElementById("roomList").textContent.includes("Chargement")`, 30000, "lobby ready");
    await tab2.ev(`sessionStorage.setItem("gungame.seat", ${JSON.stringify(seat)})`);
    await tab2.goto(`${BASE}/?r=${before.roomId}&debug`);
    await tab2.until(`${LOBBY}.error !== ""`, 15000, "second tab told").catch(async (e) => { console.log(JSON.stringify(await tab2.ev(LOBBY)), await tab2.ev(`sessionStorage.getItem("gungame.seat") + " | " + location.href + " | game=" + !!window.__game`), "\nTAB1 " + JSON.stringify(await tab.ev(LOBBY)) + (await tab.ev(OVERLAY)), "\n" + tab2.logs.slice(-8).join("\n")); throw e; });
    const l = await tab2.ev(LOBBY);
    check(l.lobby && l.error.includes("plus gardée"), "duplicated tab: stays in the lobby", l.error);
    await sleep(1000);
    const still = await tab.ev(ME);
    const ov = await tab.ev(OVERLAY), lb0 = await tab.ev(LOBBY);
    check(still.sid === before.sid && ov === "" && !lb0.lobby, "duplicated tab: the live tab was not disturbed", JSON.stringify([ov, lb0]) + tab.logs.slice(-6).join("\n"));
    // …and it can join as someone else
    await tab2.ev(`(() => { const i = document.getElementById("nameInput"); i.value = "Xena"; i.dispatchEvent(new Event("input")); document.getElementById("joinInviteBtn").click(); })()`);
    await tab2.until(IN_GAME, 30000, "second tab in game");
    const other = await tab2.ev(ME);
    check(other.sid !== before.sid && other.name === "Xena" && !other.owner, "second tab joins as a new player", JSON.stringify(other));
    await sleep(1500);
    const end = await tab.ev(ME), endLobby = await tab.ev(LOBBY);
    check(end.sid === before.sid && end.owner && !endLobby.lobby && (await tab.ev(OVERLAY)) === "" && (await tab.ev(`window.__game.room.connection.isOpen`)), "two tabs in the same room: the first one keeps its seat and connection");
    await tab.close(); await tab2.close();
  },
};

for (const [name, run] of Object.entries(scenarios)) {
  if (ONLY && !ONLY.split(",").includes(name)) continue;
  console.log(`\n== ${name}`);
  try { await run(); } catch (e) { failed++; console.log(`    FAIL ${e.message}`); }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
