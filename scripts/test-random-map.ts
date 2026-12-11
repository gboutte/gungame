// End-to-end check of the "Aléatoire" map setting against a running server.
//   PORT=2576 npm run dev:server
//   npx tsx scripts/test-random-map.ts [ws://localhost:2576]
// Plays real matches with the Colyseus client (a dummy as target) and prints PASS/FAIL lines.
import { Client, type Room } from "@colyseus/sdk";
import { MAP_IDS, getMap } from "../src/shared/map";

const url = process.argv[2] ?? "ws://localhost:2576";
const http = url.replace(/^ws/, "http");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok: boolean, label: string, extra = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  (" + extra + ")" : ""}`);
};

const EYE = 1.62, HEAD = 1.64;
/* eslint-disable @typescript-eslint/no-explicit-any */
type C = { room: Room<any>; log: Record<string, any[]>; me: () => any; id: string };

async function join(settings: unknown, name = "Testeur", roomId?: string): Promise<C> {
  const client = new Client(url);
  const room: Room<any> = roomId ? await client.joinById(roomId, { name }) : await client.create("arena", { name, isPublic: true, settings, roomName: "test carte" });
  const log: Record<string, any[]> = { win: [], spawn: [], correct: [], restart: [] };
  for (const k of Object.keys(log)) room.onMessage(k, (m: unknown) => log[k].push(m));
  for (const k of ["kill", "levelup", "progress", "hit", "shot", "damaged", "devlog", "pong", "nade", "boom", "nadeBonus", "faaah"]) room.onMessage(k, () => {});
  await new Promise((r) => room.onStateChange.once(r));
  await sleep(300);
  return { room, log, me: () => room.state.players.get(room.sessionId), id: room.sessionId };
}

const dummyId = (c: C) => { let id = ""; c.room.state.players.forEach((p: any, k: string) => { if (p.dummy) id = k; }); return id; };

function shootAt(c: C, targetId: string) {
  const me = c.me(), t = c.room.state.players.get(targetId);
  if (!me?.alive || !t?.alive) return;
  const o = [me.x, me.y + EYE, me.z];
  c.room.send("shoot", { life: me.life, level: me.level, o, d: [[t.x - o[0], t.y + HEAD - o[1], t.z - o[2]]], t: Date.now() });
}

const near = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.05;
/** The player stands on one of the spawn points of map `id`. */
const onSpawnOf = (p: any, id: string) => getMap(id).spawns.some((s) => near(s, p));
const summaryOf = async (c: C) => ((await (await fetch(`${http}/api/rooms`)).json()) as any[]).find((r) => r.roomId === c.room.roomId)?.summary as string | undefined;

// ---------------------------------------------------------------- 1. random map: one draw per match
{
  console.log("\n# Carte aléatoire : relances");
  const c = await join({ map: "random", ladder: "only", onlyWeapon: "sniper", killTarget: 10, respawnSec: 0 });
  const st = c.room.state;
  check(JSON.parse(st.settings).map === "random", "setting kept by the server", st.settings);
  check(MAP_IDS.includes(st.mapId), "a real map is in play", st.mapId);
  check(onSpawnOf(c.me(), st.mapId), "first spawn on that map");
  let sum = await summaryOf(c);
  check(!!sum?.startsWith(`Carte aléatoire (${getMap(st.mapId).name})`), "room list: Carte aléatoire + map name", sum);

  c.room.send("dev", { action: "addDummy" });
  await sleep(300);
  const seen = new Map<string, number>();
  let same = 0, badSpawn = 0, badDummy = 0, corrected = 0, seqOk = true;
  for (let i = 0; i < 12; i++) {
    const before = st.mapId, seq = st.mapSeq;
    c.room.send("dev", { action: "restart" });
    await sleep(250);
    if (st.mapId === before) same++;
    if (st.mapSeq !== (seq + 1) % 256) seqOk = false;
    seen.set(st.mapId, (seen.get(st.mapId) ?? 0) + 1);
    if (!onSpawnOf(c.me(), st.mapId)) badSpawn++;
    const d = st.players.get(dummyId(c));
    if (!getMap(st.mapId).closeSpawns.some((s) => near(s, d))) badDummy++;
    // a small step on the new map is accepted (the server checks it against the new boxes)
    const me = c.me(), n = c.log.correct.length;
    c.room.send("input", { life: me.life, x: me.x, y: me.y, z: me.z, yaw: me.yaw, pitch: 0, moving: false });
    await sleep(120);
    if (c.log.correct.length !== n) corrected++;
  }
  check(same === 0, "12 restarts: never the same map twice in a row", [...seen].map(([k, v]) => `${k}×${v}`).join(" "));
  check(seen.size === MAP_IDS.length, "every map came up");
  check(seqOk, "mapSeq counts the changes", String(st.mapSeq));
  check(badSpawn === 0, "player spawns on the new map each time", `${badSpawn} bad`);
  check(badDummy === 0, "dummy moved to a close spawn of the new map", `${badDummy} bad`);
  check(corrected === 0, "no position correction after a map change", `${corrected}`);
  sum = await summaryOf(c);
  check(!!sum?.startsWith(`Carte aléatoire (${getMap(st.mapId).name})`), "room list follows the map in play", sum);

  // late joiner
  const b = await join(undefined, "Bob", c.room.roomId);
  check(b.room.state.mapId === st.mapId && b.room.state.mapSeq === st.mapSeq, "late joiner gets the map in play", b.room.state.mapId);
  check(onSpawnOf(b.me(), st.mapId), "late joiner spawns on it");
  await b.room.leave();

  // a real match end: the map stays during the end screen, changes with the automatic restart
  console.log("  playing a match to the end (10 kills)…");
  c.room.send("dev", { action: "infiniteAmmo", value: true });
  c.room.send("dev", { action: "fastRespawn", value: true });
  const t0 = Date.now();
  while (Date.now() - t0 < 60000 && st.phase === "playing") {
    c.room.send("dev", { action: "bringAll" });
    await sleep(350);
    shootAt(c, dummyId(c));
    await sleep(900);
  }
  const played = st.mapId;
  check(st.phase === "ended" && c.log.win.length === 1, "match ended", `phase=${st.phase} kills=${c.me().kills}`);
  const next = st.nextMapId;
  check(MAP_IDS.includes(next) && next !== played, "end screen: the next map is named at once", next);
  await sleep(5000);
  check(st.phase === "ended" && st.mapId === played && st.nextMapId === next, "end screen: still the map just played (podium)", st.mapId);
  // a client that joins during the end screen sees both
  const late = await join(undefined, "Zoé", c.room.roomId);
  check(late.room.state.phase === "ended" && late.room.state.mapId === played && late.room.state.nextMapId === next, "joined during the end screen: map played and next map", `${late.room.state.mapId} / ${late.room.state.nextMapId}`);
  await sleep(6000);
  check(st.phase === "playing" && st.mapId === next && st.nextMapId === "", "automatic restart: the map announced", `${played} -> ${st.mapId}`);
  check(late.room.state.mapId === next && onSpawnOf(late.me(), next), "the client that joined during the end screen spawns on it");
  await late.room.leave();
  check(onSpawnOf(c.me(), st.mapId) && c.me().alive, "spawned on the new map");
  await c.room.leave();
}

// ---------------------------------------------------------------- 2. fixed map, then changed in F2
{
  console.log("\n# Carte fixe, puis changée dans F2");
  const c = await join({ map: "docks" });
  const st = c.room.state;
  check(st.mapId === "docks" && st.mapSeq === 0, "fixed map in play", st.mapId);
  check(st.nextMapId === "", "fixed map: no next map", st.nextMapId);
  for (let i = 0; i < 3; i++) { c.room.send("dev", { action: "restart" }); await sleep(200); }
  check(st.mapId === "docks" && st.mapSeq === 0, "restarts keep it");
  check((await summaryOf(c))?.startsWith("Quai 9") === true, "room list names it", await summaryOf(c));

  c.room.send("dev", { action: "settings", value: { map: "desert" } });
  await sleep(300);
  check(st.mapId === "desert" && st.mapSeq === 1 && JSON.parse(st.settings).map === "desert", "F2: map changed", `${st.mapId} seq=${st.mapSeq}`);
  check(onSpawnOf(c.me(), "desert"), "player moved to the new map");

  c.room.send("dev", { action: "settings", value: { map: "random" } });
  await sleep(300);
  check(JSON.parse(st.settings).map === "random" && st.mapId !== "desert", "F2: random draws another map at once", st.mapId);
  check(onSpawnOf(c.me(), st.mapId), "player on the drawn map");

  c.room.send("dev", { action: "settings", value: { map: "nope" } });
  await sleep(300);
  check(JSON.parse(st.settings).map === "arena" && st.mapId === "arena", "unknown map id: default map");
  await c.room.leave();
}

console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
