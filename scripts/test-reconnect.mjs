// Reconnection test: joins real rooms with the Colyseus SDK, scores, drops the socket, comes back.
//
//   node scripts/test-reconnect.mjs            starts its own server (port 2579, short timings) and stops it
//   URL=http://localhost:2571 BODY_S=15 GRACE_S=120 node scripts/test-reconnect.mjs   against a running server
//   ONLY=drop,reload node scripts/test-reconnect.mjs                                   a subset of the scenarios
//
// BODY_S / GRACE_S must match the server's RECONNECT_BODY_S / RECONNECT_GRACE_S.
import { spawn } from "node:child_process";
import { Client } from "@colyseus/sdk";

const OWN_PORT = 2579;
const ownServer = !process.env.URL;
const URL_ = process.env.URL ?? `http://localhost:${OWN_PORT}`;
const BODY_S = Number(process.env.BODY_S ?? (ownServer ? 2 : 15));
const GRACE_S = Number(process.env.GRACE_S ?? (ownServer ? 8 : 120));
const ONLY = process.env.ONLY?.split(",");
const EYE = 1.62;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000, what = "condition") {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${what}`);
    await sleep(25);
  }
}
const info = console.info;
console.info = (...a) => { if (!String(a[0]).includes("[Colyseus reconnection]")) info(...a); }; // SDK chatter

let failed = 0, passed = 0;
function check(ok, label, detail = "") {
  if (ok) { passed++; console.log(`    ok   ${label}`); }
  else { failed++; console.log(`    FAIL ${label}${detail ? " — " + detail : ""}`); }
}
const eq = (a, b, label) => check(JSON.stringify(a) === JSON.stringify(b), label, `got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);

// ------------------------------------------------------------------ helpers

const me = (room) => room.state.players?.get(room.sessionId);
const snap = (room, id = room.sessionId) => {
  const p = room.state.players.get(id);
  return p && { name: p.name, color: p.color, level: p.level, weapon: p.weapon, progress: p.progress, kills: p.kills, deaths: p.deaths, spectator: p.spectator };
};

const quiet = (room) => (room.onMessage("*", () => {}), room); // no "onMessage() not registered" noise

async function create(name, settings = {}, extra = {}) {
  const room = quiet(await new Client(URL_).create("arena", { name, roomName: `test ${name}`, isPublic: false, settings, ...extra }));
  await until(() => me(room), 4000, "own player in state");
  return room;
}
async function joinById(id, name, extra = {}) {
  const room = quiet(await new Client(URL_).joinById(id, { name, ...extra }));
  await until(() => me(room), 4000, "own player in state");
  return room;
}
const reconnect = async (token) => quiet(await new Client(URL_).reconnect(token));

/** Like a closed tab: the socket goes away without consent and nothing retries. */
async function hardDrop(room) {
  const token = room.reconnectionToken;
  room.reconnection.enabled = false;
  await room.leave(false);
  return token;
}

/** Owner only: kills a dummy `n` times with real "shoot" messages. */
async function killDummy(room, n = 1) {
  const st = room.state;
  const dummyId = () => { let id; st.players.forEach((p, k) => { if (p.dummy) id = k; }); return id; };
  if (!dummyId()) { room.send("dev", { action: "addDummy" }); await until(dummyId, 3000, "dummy"); }
  room.send("dev", { action: "infiniteAmmo", value: true });
  for (let i = 0; i < n; i++) {
    const before = me(room).kills;
    const t0 = Date.now();
    let broughtLife = -1; // "bringAll" respawns the dummy (full hp): once per dummy life
    while (me(room).kills === before) {
      if (Date.now() - t0 > 8000) throw new Error("could not kill the dummy");
      const p = me(room), d = st.players.get(dummyId());
      if (!p.alive) { room.send("dev", { action: "respawnMe" }); await sleep(150); continue; }
      if (d.alive && d.life !== broughtLife) {
        const life = d.life;
        room.send("dev", { action: "bringAll" });
        await until(() => d.life !== life, 2000, "dummy brought");
        broughtLife = d.life;
        continue;
      }
      if (d.alive) {
        const o = [p.x, p.y + EYE, p.z];
        room.send("shoot", { life: p.life, level: p.level, o, d: [[d.x - o[0], d.y + 1 - o[1], d.z - o[2]]], t: Date.now() });
      }
      await sleep(110);
    }
  }
}

async function roomInfo(id) {
  const res = await fetch(`${URL_}/api/rooms/${id}`);
  return res.ok ? res.json() : null;
}

// ---------------------------------------------------------------- scenarios

const scenarios = {
  /** 1. Network drop: the SDK reconnects by itself, same session, same score. */
  async drop() {
    const a = await create("Alice", { killsPerWeapon: 2 });
    await killDummy(a, 3); // one weapon up + 1 kill of progress
    const before = snap(a), sid = a.sessionId, token = a.reconnectionToken;
    check(before.level === 1 && before.progress === 1 && before.kills === 3, "scored before the drop", JSON.stringify(before));
    await sleep(Math.max(0, 5200 - (Date.now() - a.joinedAtTime))); // the SDK only retries after 5 s of uptime
    let dropped = 0, back = 0, left = null;
    a.onDrop(() => dropped++); a.onReconnect(() => back++); a.onLeave((c) => (left = c));
    a.connection.close();
    await until(() => back || left !== null, 8000, "reconnection");
    check(dropped >= 1 && back === 1 && left === null, "onDrop then onReconnect, no onLeave", `drop=${dropped} back=${back} leave=${left}`);
    eq(a.sessionId, sid, "same session id");
    check(a.reconnectionToken !== token, "the reconnection token was renewed");
    await sleep(300);
    eq(snap(a), before, "name, colour, level, progress, kills, deaths kept");
    eq(a.state.ownerId, sid, "still the room owner");
    check(me(a).alive && !me(a).away, "alive after the reconnection");
    await killDummy(a, 1);
    eq(me(a).kills, before.kills + 1, "can score again after the reconnection (kill counted)");
    await a.leave();
  },

  /** 2. Page reload: a new client comes back with the stored token. */
  async reload() {
    const a = await create("Bob", { killsPerWeapon: 2 });
    await killDummy(a, 5);
    const before = snap(a), sid = a.sessionId, roomId = a.roomId;
    const token = await hardDrop(a);
    await sleep(400);
    const b = await reconnect(token);
    await until(() => me(b), 3000, "state after reload");
    eq(b.sessionId, sid, "same session id after the reload");
    eq(snap(b), before, "name, colour, level, progress, kills, deaths kept");
    eq(b.state.ownerId, sid, "still the room owner");
    check(me(b).alive, "alive (body was still in the world)");
    let dummies = 0; b.state.players.forEach((p) => p.dummy && dummies++);
    eq(dummies, 1, "the dummy is still there");
    // the old token is dead, a random one too
    const replay = await reconnect(token).then((r) => (r.leave(), "accepted"), () => "refused");
    eq(replay, "refused", "the previous token cannot be replayed");
    const guess = await reconnect(`${roomId}:${"x".repeat(9)}`).then((r) => (r.leave(), "accepted"), () => "refused");
    eq(guess, "refused", "a guessed token is refused");
    await sleep(200);
    check(b.connection.isOpen && !!me(b), "the bad tokens did not disturb the real player");
    await b.leave();
  },

  /** Away for longer than the body window: parked (out of the world), then back with the score. */
  async park() {
    const owner = await create("Owner", { killsPerWeapon: 2, leaderHunt: true });
    const a = await joinById(owner.roomId, "Carl");
    await killDummy(owner, 4);
    owner.send("dev", { action: "restart" }); // everyone back to 0, so that Carl is not a late joiner below
    await sleep(200);
    const sid = a.sessionId, color = me(a).color;
    const token = await hardDrop(a);
    await sleep(500);
    const seen = () => owner.state.players.get(sid);
    check(seen() && seen().alive && !seen().away, "right after the drop: body still in the world");
    await until(() => seen()?.away, BODY_S * 1000 + 1500, "player parked");
    check(!seen().alive, `after ${BODY_S} s: parked (away, not alive)`);
    await killDummy(owner, 2); // the match goes on
    await sleep(300);
    eq(owner.state.leaderId, owner.sessionId, "leader hunt: the leader is someone present");
    check(seen() && seen().away && !seen().alive, "parked players are not respawned");
    const b = await reconnect(token);
    await until(() => me(b)?.alive, 3000, "respawn after parking");
    eq(b.sessionId, sid, "same session id");
    check(!me(b).away, "no longer away");
    eq(me(b).color, color, "same colour");
    await owner.leave(); await b.leave();
  },

  /** 3. After the grace period: the seat is gone, joining again is a fresh join. */
  async expiry() {
    const owner = await create("Owner2", { killsPerWeapon: 2 });
    const a = await joinById(owner.roomId, "Dora");
    const sid = a.sessionId;
    const token = await hardDrop(a);
    await until(() => !owner.state.players.get(sid), GRACE_S * 1000 + 2500, "player removed after the grace period");
    check(true, `player removed after ${GRACE_S} s`);
    const late = await reconnect(token).then((r) => (r.leave(), "accepted"), () => "refused");
    eq(late, "refused", "the expired token is refused");
    const b = await joinById(owner.roomId, "Dora");
    check(b.sessionId !== sid, "fresh join: new session id");
    eq([me(b).kills, me(b).deaths], [0, 0], "fresh join: score at zero");
    await owner.leave(); await b.leave();
  },

  /** A restart while the player is away applies to them like to everyone else. */
  async restart() {
    const owner = await create("Owner3", { killsPerWeapon: 1 });
    const g = await joinById(owner.roomId, "Gus");
    owner.send("dev", { action: "restart" });
    await sleep(150);
    const gid = g.sessionId;
    const gtoken = await hardDrop(g);
    const seen = () => owner.state.players.get(gid);
    await until(() => seen()?.away, BODY_S * 1000 + 1500, "Gus parked");
    await killDummy(owner, 2);
    owner.send("dev", { action: "restart" });
    await until(() => me(owner).kills === 0, 2000, "restart applied");
    await sleep(300);
    check(seen() && seen().away && !seen().alive, "restart while away: still parked, not respawned");
    const g2 = await reconnect(gtoken);
    await until(() => me(g2)?.alive, 3000, "Gus back");
    eq([me(g2).level, me(g2).progress, me(g2).kills, me(g2).deaths], [0, 0, 0, 0], "back after a restart: score reset like everyone else");
    await owner.leave(); await g2.leave();
  },

  /** The only player drops: the room waits for them, then closes. */
  async empty() {
    const a = await create("Hugo");
    await killDummy(a, 2);
    const roomId = a.roomId, sid = a.sessionId;
    const token = await hardDrop(a);
    await sleep(BODY_S * 1000 + 800);
    check(!!(await roomInfo(roomId)), "empty room kept alive while a player can come back");
    const b = await reconnect(token);
    await until(() => me(b)?.alive, 3000, "back in the empty room");
    eq([b.sessionId, me(b).kills, b.state.ownerId], [sid, 2, sid], "same session, score and owner rights");
    await hardDrop(b);
    await sleep(GRACE_S * 1000 + 2500);
    eq(await roomInfo(roomId), null, "room closed once the grace period is over");
  },

  /** Owner rights: kept while away, handed over when the seat expires. */
  async owner() {
    const a = await create("Ines");
    const b = await joinById(a.roomId, "Jo");
    const sid = a.sessionId;
    await hardDrop(a);
    await sleep(BODY_S * 1000 + 500);
    eq(b.state.ownerId, sid, "owner away: rights kept during the grace period");
    await until(() => !b.state.players.get(sid), GRACE_S * 1000 + 2500, "owner removed");
    eq(b.state.ownerId, b.sessionId, "owner gone for good: rights handed to the next player");
    await b.leave();
  },

  /** Max players: a held seat counts, and frees itself when it expires. */
  async full() {
    const a = await create("Kim", { maxPlayers: 2 });
    const b = await joinById(a.roomId, "Leo");
    const token = await hardDrop(b);
    await sleep(300);
    const c = await joinById(a.roomId, "Max").then((r) => (r.leave(), "accepted"), () => "refused");
    eq(c, "refused", "full room: a held seat cannot be taken by someone else");
    const b2 = await reconnect(token);
    await until(() => me(b2), 3000, "Leo back");
    check(true, "the player gets their seat back in the full room");
    await hardDrop(b2);
    await sleep(GRACE_S * 1000 + 2500);
    const d = await joinById(a.roomId, "Max").then((r) => (r.leave(), "accepted"), (e) => `refused: ${e.message}`);
    eq(d, "accepted", "seat free again after the grace period");
    await a.leave();
  },

  /** Spectators come back as spectators. */
  async spectator() {
    const a = await create("Nina");
    const s = await joinById(a.roomId, "Oz", { spectator: true });
    const sid = s.sessionId;
    const token = await hardDrop(s);
    await until(() => a.state.players.get(sid)?.away, BODY_S * 1000 + 1500, "spectator parked");
    const s2 = await reconnect(token);
    await until(() => me(s2) && !me(s2).away, 3000, "spectator back");
    await sleep(300);
    check(me(s2).spectator && !me(s2).alive, "still a spectator, not spawned");
    await a.leave(); await s2.leave();
  },
};

// --------------------------------------------------------------------- main

let server;
if (ownServer) {
  server = spawn("node_modules/.bin/tsx", ["src/server/index.ts"], {
    env: { ...process.env, PORT: String(OWN_PORT), RECONNECT_BODY_S: String(BODY_S), RECONNECT_GRACE_S: String(GRACE_S) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  await until(() => log.includes("listening"), 15000, "test server start").catch((e) => { console.error(log); throw e; });
}
console.log(`server ${URL_} · body ${BODY_S} s · grace ${GRACE_S} s`);

try {
  for (const [name, run] of Object.entries(scenarios)) {
    if (ONLY && !ONLY.includes(name)) continue;
    console.log(`\n== ${name}`);
    try { await run(); } catch (e) { failed++; console.log(`    FAIL ${e?.message ?? e}`); }
  }
} finally {
  server?.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
