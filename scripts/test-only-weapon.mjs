// End-to-end check of the "Une seule arme" mode against a running server.
//   PORT=2572 npm run dev:server
//   node scripts/test-only-weapon.mjs [ws://localhost:2572]
// Plays real matches with the Colyseus client (dummies as targets) and prints PASS/FAIL lines.
import { Client } from "@colyseus/sdk";

const url = process.argv[2] ?? "ws://localhost:2572";
const http = url.replace(/^ws/, "http");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, label, extra = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  (" + extra + ")" : ""}`);
};

const EYE = 1.62, HEAD = 1.64;

async function join(settings, name = "Testeur", roomId) {
  const client = new Client(url);
  const room = roomId ? await client.joinById(roomId, { name }) : await client.create("arena", { name, isPublic: true, settings, roomName: "test only" });
  const log = { kill: [], levelup: [], progress: [], win: [], hit: [], spawn: [] };
  for (const k of Object.keys(log)) room.onMessage(k, (m) => log[k].push(m));
  for (const k of ["shot", "damaged", "devlog", "restart", "pong", "correct", "nade", "boom", "nadeBonus", "faaah"]) room.onMessage(k, () => {});
  await new Promise((r) => room.onStateChange.once(r));
  await sleep(300);
  const me = () => room.state.players.get(room.sessionId);
  return { room, log, me, id: room.sessionId };
}

/** One shot (or knife hit) from `c` at the head of player `targetId`. */
function shootAt(c, targetId) {
  const me = c.me(), t = c.room.state.players.get(targetId);
  if (!me?.alive || !t?.alive) return false;
  const o = [me.x, me.y + EYE, me.z];
  const d = [t.x - o[0], t.y + HEAD - o[1], t.z - o[2]];
  c.room.send("shoot", { life: me.life, level: me.level, o, d: [d], t: Date.now() });
  return true;
}

/** Walks `c` to `dist` metres from player `targetId` (one input message, as the game client sends). */
async function moveNear(c, targetId, dist = 1.4) {
  const me = c.me(), t = c.room.state.players.get(targetId);
  const dx = me.x - t.x, dz = me.z - t.z, len = Math.hypot(dx, dz) || 1;
  const x = t.x + (dx / len) * dist, z = t.z + (dz / len) * dist;
  c.room.send("input", { life: me.life, x, y: t.y, z, yaw: Math.atan2(t.x - x, t.z - z), pitch: 0, moving: false });
  await sleep(200);
}

const dummyId = (c) => { let id = ""; c.room.state.players.forEach((p, k) => { if (p.dummy) id = k; }); return id; };

/** Shoots the dummy until `c` has `n` kills, the match ends or `maxMs` passes. */
async function killDummies(c, n, gapMs, maxMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs && c.room.state.phase === "playing" && c.me().kills < n) {
    shootAt(c, dummyId(c));
    await sleep(gapMs);
  }
}

async function setup(c, dist = 3) {
  c.room.send("dev", { action: "infiniteAmmo", value: true });
  c.room.send("dev", { action: "fastRespawn", value: true });
  c.room.send("dev", { action: "addDummy" });
  await sleep(300);
  c.room.send("dev", { action: "bringAll" });
  await sleep(400);
  return dist;
}

// ---------------------------------------------------------------- 1. only sniper, first to 10
if (!process.env.SKIP_LONG) {
  console.log("\n# Only sniper, 10 kills");
  const c = await join({ ladder: "only", onlyWeapon: "sniper", killTarget: 10 });
  const st = c.room.state;
  const cfg = JSON.parse(st.settings);
  check(cfg.ladder === "only" && cfg.onlyWeapon === "sniper" && cfg.killTarget === 10, "settings kept by the server", st.settings);
  check(st.ladder.length === 1 && st.ladder[0] === 7, "ladder is the sniper alone", JSON.stringify([...st.ladder]));
  check(c.me().weapon === 7 && c.me().level === 0, "player holds the sniper");
  const rooms = await (await fetch(`${http}/api/rooms`)).json();
  const mine = rooms.find((r) => r.roomId === c.room.roomId);
  check(mine?.summary.includes("Une seule arme : Fusil de précision"), "room list summary", mine?.summary);

  await setup(c);
  const weapons = new Set();
  const watch = setInterval(() => weapons.add(c.me()?.weapon), 50);
  await killDummies(c, 9, 1000);
  check(c.me().kills === 9 && st.phase === "playing", "9 kills: match still running", `kills=${c.me().kills} phase=${st.phase}`);
  check(c.log.kill.at(-1)?.killerOnLast === true && c.log.kill.slice(0, -1).every((k) => !k.killerOnLast), "'one kill left' flag on the 9th kill only");
  await killDummies(c, 10, 1000);
  await sleep(300);
  clearInterval(watch);
  check(st.phase === "ended" && st.winner === "Testeur", "10th kill ends the match", `phase=${st.phase} winner=${st.winner}`);
  check(weapons.size === 1 && weapons.has(7), "weapon never changed", [...weapons].join(","));
  check(c.log.levelup.length === 0 && c.log.progress.length === 0, "no level-up / progress message");
  const win = c.log.win[0];
  check(win?.id === c.id && win.stats[0]?.kills === 10 && win.stats[0]?.favWeapon === 7, "win message and stats", JSON.stringify(win?.stats?.[0]));
  console.log("  waiting for the automatic restart (10 s)…");
  await sleep(10500);
  check(st.phase === "playing" && c.me().kills === 0 && c.me().weapon === 7, "restart: kills reset, same weapon", `phase=${st.phase} kills=${c.me().kills} weapon=${c.me().weapon}`);
  await c.room.leave();
}

// ---------------------------------------------------------------- 2. only knife + quick knife + leader hunt
{
  console.log("\n# Only knife, leader hunt, 2 players");
  const a = await join({ ladder: "only", onlyWeapon: "knife", killTarget: 10, leaderHunt: true, spawnProtectionSec: 0, respawnSec: 0 }, "Alice");
  const b = await join(undefined, "Bob", a.room.roomId);
  const st = a.room.state;
  check(st.ladder.length === 1 && st.ladder[0] === 9 && b.me().weapon === 9, "everyone holds the knife (late joiner too)");
  await setup(a);
  // Bob kills the dummy 3 times with the knife -> he is the leader
  // (a dead dummy comes back where it was first placed: bring everyone together again before each kill)
  for (let k = 1; k <= 3; k++) {
    a.room.send("dev", { action: "bringAll" });
    await sleep(400);
    await moveNear(b, dummyId(b));
    await killDummies(b, k, 450, 5000);
  }
  await sleep(200);
  check(b.me().kills === 3, "Bob: 3 knife kills", `kills=${b.me().kills}`);
  check(st.leaderId === b.id, "leader hunt: Bob (most kills) is the leader", `leader=${st.leaderId}`);
  // Alice takes the leader down with the quick knife (V): counts as 2 kills
  await moveNear(a, b.id);
  const me = a.me(), t = b.me();
  const o = [me.x, me.y + EYE, me.z];
  check(Math.hypot(me.x - t.x, me.z - t.z) < 2, "players in knife range", Math.hypot(me.x - t.x, me.z - t.z).toFixed(2));
  for (let i = 0; i < 4 && a.me().kills === 0; i++) {
    a.room.send("melee", { life: a.me().life, o, d: [t.x - o[0], t.y + 1 - o[1], t.z - o[2]], t: Date.now() });
    await sleep(700);
  }
  check(a.me().kills === 2, "killing the leader counts as 2 kills", `kills=${a.me().kills}`);
  check(a.log.kill.at(-1)?.leaderKill === true && a.log.kill.at(-1)?.weapon === 9, "kill message: leaderKill, knife");
  check(a.me().weapon === 9 && a.me().level === 0 && b.me().level === 0, "nobody changed weapon or level");
  await a.room.leave(); await b.room.leave();
}

// ---------------------------------------------------------------- 3. random weapon, redrawn each match
{
  console.log("\n# Only weapon: random");
  const c = await join({ ladder: "only", onlyWeapon: "random", killTarget: 15 });
  const st = c.room.state;
  const first = st.ladder[0];
  check(st.ladder.length === 1 && first >= 0 && first <= 9, "one weapon drawn", `weapon=${first}`);
  const rooms = await (await fetch(`${http}/api/rooms`)).json();
  const sum = async () => (await (await fetch(`${http}/api/rooms`)).json()).find((r) => r.roomId === c.room.roomId)?.summary ?? "";
  check(/(^| · )Une seule arme : (?!aléatoire).+ · 15 kills pour gagner/.test(rooms.find((r) => r.roomId === c.room.roomId)?.summary), "summary names the drawn weapon", rooms.find((r) => r.roomId === c.room.roomId)?.summary);
  const before = await sum();
  c.room.send("dev", { action: "restart" });
  await sleep(400);
  check((await sum()) !== before && !(await sum()).includes("aléatoire"), "room list follows the redraw", `${before} -> ${await sum()}`);
  check(st.ladder.length === 1 && st.ladder[0] !== first && c.me().weapon === st.ladder[0], "restart draws another weapon", `${first} -> ${st.ladder[0]}`);
  // back to a normal ladder from F2, then to "only shotgun"
  c.room.send("dev", { action: "settings", value: { ladder: "normal" } });
  await sleep(400);
  check(st.ladder.length === 10 && c.me().weapon === 0, "F2 back to the normal ladder");
  c.room.send("dev", { action: "settings", value: { ladder: "only", onlyWeapon: "shotgun", killTarget: 25 } });
  await sleep(400);
  check(st.ladder.length === 1 && st.ladder[0] === 3 && c.me().weapon === 3, "F2 to only shotgun");
  await c.room.leave();
}

// ---------------------------------------------------------------- 4. old settings (no new fields) and a normal match
{
  console.log("\n# Old settings without the new fields; normal ladder untouched");
  const c = await join({ ladder: "short", killsPerWeapon: 1, timeLimitMin: 5 });
  const st = c.room.state;
  const cfg = JSON.parse(st.settings);
  check(cfg.onlyWeapon === "sniper" && cfg.killTarget === 20 && cfg.ladder === "short", "defaults filled in", `${cfg.onlyWeapon} ${cfg.killTarget}`);
  await setup(c);
  await killDummies(c, 1, 400, 8000);
  await sleep(300);
  check(c.me().level === 1 && c.me().weapon === 3 && c.log.levelup.length === 1, "ladder match: a kill still gives the next weapon", `level=${c.me().level} weapon=${c.me().weapon}`);
  await c.room.leave();
}

console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
