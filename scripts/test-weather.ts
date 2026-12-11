// End-to-end check of the weather and time-of-day settings against a running server.
//   PORT=2580 npm run dev:server
//   npx tsx scripts/test-weather.ts [ws://localhost:2580]
// Uses the Colyseus client (two of them in one room) and prints PASS/FAIL lines.
import { Client, type Room } from "@colyseus/sdk";
import { sanitizeSettings, settingsSummary, DEFAULT_SETTINGS } from "../src/shared/settings";
import { MAP_WEATHERS, TIME_IDS, WEATHER_IDS, drawTime } from "../src/shared/weather";

const url = process.argv[2] ?? "ws://localhost:2580";
const http = url.replace(/^ws/, "http");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok: boolean, label: string, extra = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  (" + extra + ")" : ""}`);
};
/* eslint-disable @typescript-eslint/no-explicit-any */
async function join(settings: unknown, roomId?: string): Promise<Room<any>> {
  const client = new Client(url);
  const room: Room<any> = roomId ? await client.joinById(roomId, { name: "Invité" }) : await client.create("arena", { name: "Testeur", isPublic: true, settings, roomName: "test météo" });
  for (const k of ["win", "spawn", "correct", "restart", "kill", "levelup", "progress", "hit", "shot", "damaged", "devlog", "pong", "nade", "boom", "nadeBonus", "faaah"]) room.onMessage(k, () => {});
  await new Promise((r) => room.onStateChange.once(r));
  await sleep(300);
  return room;
}
const summaryOf = async (r: Room<any>) => ((await (await fetch(`${http}/api/rooms`)).json()) as any[]).find((x) => x.roomId === r.roomId)?.summary as string | undefined;
const dev = async (r: Room<any>, value: unknown) => { r.send("dev", { action: "settings", value }); await sleep(250); };

// ---------------------------------------------------------------- 0. shared helpers
{
  console.log("\n# Réglages");
  const old = sanitizeSettings({ map: "docks", ladder: "short" }); // saved before these settings existed
  check(old.weather === "random" && old.time === "random", "old saved settings get random weather and time");
  check(sanitizeSettings({ weather: "hail", time: "noon" }).weather === "random", "unknown values fall back to random");
  check(settingsSummary({ ...DEFAULT_SETTINGS, map: "docks" }, undefined, true, "docks", { weather: "rain", amb: "night" }).startsWith("Quai 9 · Pluie · Nuit"), "summary names map, weather and time",
    settingsSummary({ ...DEFAULT_SETTINGS, map: "docks" }, undefined, true, "docks", { weather: "rain", amb: "night" }));
  check(!settingsSummary(DEFAULT_SETTINGS, undefined, true, "arena", { weather: "clear", amb: "day" }).includes("clair"), "clear weather is not named");
  check(!MAP_WEATHERS.desert.includes("snow") && !MAP_WEATHERS.arena.includes("sand"), "no snow in the desert, sand only there");
}

// ---------------------------------------------------------------- 1. defaults: both drawn by the server
{
  console.log("\n# Aléatoire (défaut)");
  const a = await join({ map: "arena" });
  const st = a.state;
  check(JSON.parse(st.settings).weather === "random" && JSON.parse(st.settings).time === "random", "defaults are random");
  check(MAP_WEATHERS.arena.includes(st.weather), "a weather of the map is in play", st.weather);
  check(st.amb === drawTime(a.roomId), "time of day drawn from the room id, as before", st.amb);
  const b = await join(null, a.roomId);
  check(b.state.weather === st.weather && b.state.amb === st.amb, "a second client reads the same weather and time", `${b.state.weather} ${b.state.amb}`);

  const seen = new Map<string, number>();
  let times = new Set<string>(), agree = true, N = 60;
  for (let i = 0; i < N; i++) {
    a.send("dev", { action: "restart" });
    await sleep(120);
    seen.set(st.weather, (seen.get(st.weather) ?? 0) + 1);
    times.add(st.amb);
    if (b.state.weather !== st.weather) agree = false;
  }
  const clear = seen.get("clear") ?? 0;
  check([...seen.keys()].every((w) => MAP_WEATHERS.arena.includes(w as any)), "random draws stay in the map's list", JSON.stringify([...seen]));
  check(seen.size >= 3, "several weathers over 60 matches");
  check(clear > N * 0.3 && clear < N * 0.7, "about one match in two is clear", `${clear}/${N}`);
  check(times.size === 1, "fixed map: the time of day stays over the matches", [...times].join());
  check(agree, "both clients agree after every restart");

  // ------------------------------------------------------------ 2. F2: live change, no restart
  console.log("\n# F2 : météo et heure sans relancer");
  a.send("dev", { action: "addDummy" });
  await sleep(200);
  const pos = () => { const p = st.players.get(a.sessionId); return `${p.x.toFixed(2)},${p.z.toFixed(2)},${p.life}`; };
  const before = pos(), ladder = [...st.ladder].join();
  for (const w of WEATHER_IDS) {
    await dev(a, { weather: w });
    if (st.weather !== w || b.state.weather !== w) check(false, `weather ${w} applied to both clients`, `${st.weather} ${b.state.weather}`);
  }
  check(st.weather === "sand", "every forced weather reaches both clients");
  for (const t of TIME_IDS) {
    await dev(a, { time: t });
    if (st.amb !== t || b.state.amb !== t) check(false, `time ${t} applied to both clients`, `${st.amb} ${b.state.amb}`);
  }
  check(st.amb === "night", "every forced time reaches both clients");
  check(pos() === before && [...st.ladder].join() === ladder, "the match was not restarted (same life, same place)", `${before} → ${pos()}`);
  await dev(a, { weather: "rain", time: "dusk" });
  const sum = await summaryOf(a);
  check(!!sum?.startsWith("Arène · Pluie · Crépuscule"), "room list names them", sum);
  for (let i = 0; i < 5; i++) { a.send("dev", { action: "restart" }); await sleep(120); }
  check(st.weather === "rain" && st.amb === "dusk", "forced weather and time stay over the matches");
  b.send("dev", { action: "settings", value: { weather: "snow" } });
  await sleep(250);
  check(st.weather === "rain", "a player who is not the owner cannot change them");

  // ------------------------------------------------------------ 3. map change + weather together
  console.log("\n# Carte + météo ensemble");
  const life = st.players.get(a.sessionId).life;
  await dev(a, { map: "desert", weather: "sand", time: "day" });
  check(st.mapId === "desert" && st.weather === "sand" && st.amb === "day", "map, weather and time in one patch", `${st.mapId} ${st.weather} ${st.amb}`);
  check(st.players.get(a.sessionId).life !== life, "a map change still restarts the match");
  await dev(a, { weather: "random" });
  let ok = true;
  for (let i = 0; i < 30; i++) { a.send("dev", { action: "restart" }); await sleep(100); if (!MAP_WEATHERS.desert.includes(st.weather)) ok = false; }
  check(ok, "random weather on the desert: never snow nor rain");

  await dev(a, { map: "random", time: "random", weather: "random" });
  times = new Set<string>(); ok = true;
  for (let i = 0; i < 20; i++) {
    a.send("dev", { action: "restart" });
    await sleep(120);
    times.add(st.amb);
    if (st.amb !== drawTime(`${a.roomId}:${st.mapSeq}`) || !MAP_WEATHERS[st.mapId].includes(st.weather) || b.state.amb !== st.amb) ok = false;
  }
  check(ok, "random map: time drawn per map change, weather of the map drawn, clients agree");
  check(times.size > 1, "random map: the time of day changes over the matches", [...times].join());
  await a.leave(); await b.leave();
}

console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
