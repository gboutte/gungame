// Trampolines of "Marché Commun" against a running server: the client simulation must never be corrected.
//   PORT=2572 npm run dev:server
//   npx tsx scripts/test-trampolines.ts [ws://localhost:2572]
import { Client } from "@colyseus/sdk";
import { getMap } from "../src/shared/map";
import { DEFAULT_MOVE, applyModifiers, newMoveState, resetMoveState, stepMove } from "../src/shared/movement";

const url = process.argv[2] ?? "ws://localhost:2572";
const map = getMap("nantes");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok: boolean, label: string) => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); };

for (const lowGravity of [false, true]) {
  const room = await new Client(url).create("arena", { name: "Testeur", isPublic: false, settings: { map: "nantes", lowGravity }, roomName: "trampolines" });
  let corrections = 0;
  for (const k of ["kill", "levelup", "progress", "win", "hit", "spawn", "shot", "damaged", "devlog", "restart", "pong", "nade", "boom", "nadeBonus", "faaah"]) room.onMessage(k, () => {});
  room.onMessage("correct", () => corrections++);
  await new Promise<void>((r) => room.onStateChange.once(() => r()));
  await sleep(300);
  const me = () => (room.state as any).players.get(room.sessionId);
  check((room.state as any).players.size === 1, `room open, low gravity ${lowGravity}`);
  const p = applyModifiers(DEFAULT_MOVE, { lowGravity, fast: false });
  const send = (x: number, y: number, z: number) => room.send("input", { life: me().life, x, y, z, yaw: 0, pitch: 0, moving: true });
  const s = newMoveState();
  /** Brings the player to a point without being refused: up, across above the roof line of sight, down, in small steps. */
  const travel = async (x: number, z: number) => {
    for (let i = 0; i < 600; i++) {
      const dx = x - me().x, dz = z - me().z, d = Math.hypot(dx, dz);
      const y = d > 0.3 ? 11.5 : 0.02, dy = Math.max(-5, Math.min(0.5, y - me().y));
      const k = me().y > 11 && d > 0.3 ? Math.min(1, 1 / d) : 0;
      if (d <= 0.3 && me().y < 0.1) return;
      send(me().x + dx * k, me().y + dy, me().z + dz * k);
      await sleep(40);
    }
  };
  for (const [i, pad] of map.pads!.entries()) {
    if (i === 4) continue; // under a roof: not reachable by `travel`; same code as the others
    await travel(pad.x + 2.2, pad.z);
    resetMoveState(s, me().x, me().y, me().z);
    corrections = 0;
    let top = 0, launches = 0, last = Date.now();
    for (let f = 0; f < 150; f++) {
      await sleep(16);
      const now = Date.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
      const to = Math.atan2(pad.x - s.x, pad.z - s.z), far = Math.hypot(pad.x - s.x, pad.z - s.z) > 0.3;
      if (stepMove(s, { fx: 0, fz: far ? 1 : 0, yaw: to, sprint: false, crouch: false, crouchPressed: false, jumpPressed: false, aiming: false }, p, dt, map.boxes, map.pads).launched) launches++;
      if (f % 2) send(s.x, s.y, s.z);
      top = Math.max(top, me().y);
    }
    check(corrections === 0 && launches > 0 && top > pad.apex - 0.4, `trampoline ${i + 1}: ${launches} launches, server saw ${top.toFixed(2)} m of ${pad.apex}, ${corrections} corrections`);
  }
  // away from any trampoline a rise as fast as 1.4 m per message is refused
  await travel(0, -12);
  resetMoveState(s, me().x, me().y, me().z);
  await sleep(1500);
  corrections = 0;
  let y = me().y;
  for (let f = 0; f < 10; f++) { send(me().x, (y += 1.4), me().z); await sleep(33); }
  check(corrections > 0, `fast rise away from a trampoline: refused (${corrections} corrections)`);
  await room.leave();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
