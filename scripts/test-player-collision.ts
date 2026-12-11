// Deterministic checks of the collision between players (shared/playerCollision.ts).
//   npx tsx scripts/test-player-collision.ts [-v]
// Part 1: the rule itself, one body against fixed obstacles.
// Part 2: two simulated clients and a server with latency and jitter, running the real shared code
//         (prediction, position estimate of the other player, server check).
import { DEFAULT_MOVE, newMoveState, stepMove, type MoveInput, type MoveParams, type MoveState } from "../src/shared/movement";
import {
  collidePlayers, leadPosition, movesIntoPlayer, Trail, LEAD_BASE_MS, SERVER_GHOST_MS, SERVER_STILL_MS,
  type PosSample, type Solid,
} from "../src/shared/playerCollision";
import { maxHorizSpeed } from "../src/shared/movement";
import { PLAYER_HEIGHT, CROUCH_DROP, PLAYER_RADIUS, INTERP_DELAY_MS } from "../src/shared/constants";
import type { MapBox } from "../src/shared/map";

const verbose = process.argv.includes("-v");
const FLOOR: MapBox[] = [{ min: [-100, -1, -100], max: [100, 0, 100], color: "" }];
const P: MoveParams = { ...DEFAULT_MOVE };
if (process.env.K) P.pcStiff = +process.env.K; // try other tunings: K=20 LEAD=0.5 npx tsx scripts/test-player-collision.ts
if (process.env.LEAD) P.pcLead = +process.env.LEAD;
const R = P.pcRadius * 2;
const DT = 1 / 60;

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
}
const f = (n: number) => n.toFixed(3);
const idle: MoveInput = { fx: 0, fz: 0, yaw: 0, sprint: false, crouch: false, crouchPressed: false, jumpPressed: false, aiming: false };
const inp = (o: Partial<MoveInput>): MoveInput => ({ ...idle, ...o });
function body(x: number, z: number, y = 0): MoveState {
  const s = newMoveState();
  s.x = x; s.y = y; s.z = z; s.onGround = y === 0;
  return s;
}
function step(s: MoveState, i: MoveInput, others: Solid[], boxes = FLOOR, p = P, dt = DT) {
  const px = s.x, pz = s.z;
  stepMove(s, i, p, dt, boxes);
  return collidePlayers(s, px, pz, others, others.length, p, dt, boxes);
}
const solid = (x: number, z: number, y = 0, h = PLAYER_HEIGHT): Solid => ({ x, y, z, h, vx: 0, vz: 0 });
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

// ---------------------------------------------------------------- part 1
console.log("Rule, one body against fixed players");
{
  // yaw 0 = +z. Walk straight into a player.
  const s = body(0, 0), o = [solid(0, 5)];
  let min = 1e9;
  for (let i = 0; i < 180; i++) { step(s, inp({ fz: 1 }), o); min = Math.min(min, dist(s, o[0])); }
  check("walking into a player stops at contact, never inside", min >= R - 1e-6 && dist(s, o[0]) < R + 0.02, `min ${f(min)}, end ${f(dist(s, o[0]))}, contact ${f(R)}`);
  check("...and the speed drops to zero", Math.hypot(s.vx, s.vz) < 0.2, `speed ${f(Math.hypot(s.vx, s.vz))}`);
  for (let i = 0; i < 30; i++) step(s, inp({ fz: -1 }), o);
  check("walking away is not held back", s.z < 5 - R - 2.5, `z ${f(s.z)}`);
}
{
  const s = body(0, 0), o = [solid(0, 5)];
  let min = 1e9;
  for (let i = 0; i < 120; i++) { step(s, inp({ fz: 1, sprint: true }), o, FLOOR, P, i % 7 === 3 ? 0.05 : DT); min = Math.min(min, dist(s, o[0])); }
  check("sprinting into a player with frame hitches (50 ms) never enters", min >= R - 1e-6, `min ${f(min)}`);
}
{
  // at an angle: slides around and goes on
  const s = body(0.3, 0), o = [solid(0, 5)];
  let min = 1e9, t = -1;
  for (let i = 0; i < 240; i++) { step(s, inp({ fz: 1 }), o); min = Math.min(min, dist(s, o[0])); if (t < 0 && s.z > 7) t = i * DT; }
  check("walking into a player off-center slides around them", t > 0 && t < 1.6 && min >= R - 1e-6, `past them after ${f(t)} s (free: 1.0 s), min ${f(min)}`);
}
{
  // dead center: no way around, but no jitter either
  const s = body(0, 0), o = [solid(0, 5)];
  for (let i = 0; i < 120; i++) step(s, inp({ fz: 1 }), o);
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < 120; i++) { step(s, inp({ fz: 1 }), o); lo = Math.min(lo, s.z); hi = Math.max(hi, s.z); }
  check("pushing against a player is steady (no jitter)", hi - lo < 0.002 && Math.abs(s.x) < 1e-6, `z moves ${f(hi - lo)} m`);
}
{
  // slide: head-on stops it, glancing keeps it
  const run = (off: number) => {
    const s = body(off, 0), o = [solid(0, 9)];
    let min = 1e9, slid = false, endedAt = -1;
    for (let i = 0; i < 150; i++) {
      const crouch = i >= 40;
      step(s, inp({ fz: 1, sprint: true, crouch, crouchPressed: i === 40 }), o);
      if (s.slideT > 0) slid = true; else if (slid && endedAt < 0) endedAt = i;
      min = Math.min(min, dist(s, o[0]));
    }
    return { s, min, slid, endedAt };
  };
  const a = run(0.05);
  check("a slide into a player ends at contact", a.slid && a.min >= R - 1e-6 && a.endedAt > 0 && a.endedAt < 75, `min ${f(a.min)}, slide over after ${f((a.endedAt - 40) * DT)} s (free: 0.7 s)`);
  const b = run(0.62);
  check("a glancing slide is deflected and goes past", b.slid && b.min >= R - 1e-6 && b.s.z > 10, `min ${f(b.min)}, end z ${f(b.s.z)}`);
}
{
  // landing on a head: slides off, ends on the ground next to them
  const s = body(0.04, 5.03, 3), o = [solid(0, 5)];
  let t = -1;
  for (let i = 0; i < 120; i++) { step(s, idle, o); if (t < 0 && s.onGround) t = i * DT; }
  check("landing on a head slides off to the ground", s.y === 0 && dist(s, o[0]) >= R - 0.03, `on the ground after ${f(t)} s, at ${f(dist(s, o[0]))} m`);
  const c = body(0, 5, 3);
  for (let i = 0; i < 120; i++) step(c, idle, o);
  check("...even exactly on top", c.y === 0 && dist(c, o[0]) >= R - 0.03, `at ${f(dist(c, o[0]))} m`);
}
{
  // no jumping over a player from the ground
  const s = body(0, 0), o = [solid(0, 6)];
  let min = 1e9;
  for (let i = 0; i < 150; i++) { step(s, inp({ fz: 1, sprint: true, jumpPressed: Math.abs(s.z - 4.3) < 0.09 && s.onGround }), o); min = Math.min(min, dist(s, o[0])); }
  check("a sprint jump does not go over a standing player", s.z < 6 && min >= R - 1e-6, `end z ${f(s.z)}`);
}
{
  // same spot (respawn on somebody): separates smoothly, and only as far as needed
  const s = body(0.1, 5), o = [solid(0, 5)];
  let maxStep = 0, t = -1;
  for (let i = 0; i < 90; i++) { const x = s.x; step(s, idle, o); maxStep = Math.max(maxStep, Math.abs(s.x - x) / DT); if (t < 0 && dist(s, o[0]) > R - 0.05) t = i * DT; }
  check("an overlap resolves smoothly", t > 0 && t < 0.9 && maxStep < 12 && dist(s, o[0]) <= R + 1e-6, `out in ${f(t)} s, top speed ${f(maxStep)} m/s`);
}
{
  // squeezed against a wall by an overlap: the wall wins, nothing explodes
  const wall: MapBox[] = [...FLOOR, { min: [-5, 0, 5.6], max: [5, 4, 6], color: "" }];
  const s = body(0, 5.6 - PLAYER_RADIUS - 0.001), o = [solid(0, 4.9)];
  let ok = true;
  for (let i = 0; i < 120; i++) { step(s, idle, o, wall); if (!(s.z <= 5.6 - PLAYER_RADIUS + 1e-3) || !Number.isFinite(s.x)) ok = false; }
  for (let i = 0; i < 60; i++) step(s, inp({ fx: 1 }), o, wall);
  check("pushed against a wall: stays out of the wall and can still walk out sideways", ok && Math.abs(s.x) > 2, `x ${f(s.x)}`);
}
{
  // between two players and a wall: still not stuck
  const wall: MapBox[] = [...FLOOR, { min: [-5, 0, 5.5], max: [5, 4, 6], color: "" }];
  const s = body(0, 5), o = [solid(-0.75, 5), solid(0.75, 5)];
  for (let i = 0; i < 90; i++) step(s, inp({ fz: -1 }), o, wall);
  check("boxed in by two players and a wall: the open side is free", s.z < 0, `z ${f(s.z)}`);
}
{
  // cost: 12 others, no allocation
  const s = body(0, 0), o: Solid[] = [];
  for (let i = 0; i < 12; i++) o.push(solid(Math.cos(i) * 3, Math.sin(i) * 3));
  const t0 = performance.now();
  const N = 200000;
  for (let i = 0; i < N; i++) collidePlayers(s, s.x, s.z, o, o.length, P, DT, FLOOR);
  const us = (performance.now() - t0) / N * 1000;
  check("cost with 12 other players", us < 5, `${us.toFixed(2)} µs per frame`);
}

// ---------------------------------------------------------------- part 2
type Script = (tMs: number, s: MoveState) => Partial<MoveInput>;
interface Net { up: number; down: number; jitter: number }
interface Remote { x: number; y: number; z: number; moving: boolean; crouch: boolean }

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

class Client {
  s: MoveState;
  samples: PosSample[] = [];
  remote: Remote | null = null;
  lastSend = -1e9; lastKey = ""; lastKeyAt = 0;
  corrections = 0;
  maxPushed = 0; // highest speed at which the collision moved us (m/s)
  private obs: Solid[] = [solid(0, 0)];
  private prevCrouch = false;
  trail = new Trail();
  constructor(x: number, z: number, public yaw: number, public script: Script, public net: Net) { this.s = body(x, z); }

  frame(t: number, p: MoveParams, send: (m: Remote) => void) {
    const o = this.script(t, this.s);
    const i = inp({ yaw: this.yaw, ...o });
    i.crouchPressed = !!i.crouch && !this.prevCrouch;
    this.prevCrouch = !!i.crouch;
    const px = this.s.x, pz = this.s.z;
    this.trail.push(t, px, pz);
    stepMove(this.s, i, p, DT, FLOOR);
    if (p.pcOn >= 0.5 && this.remote) {
      const rtt = this.net.up + this.net.down + this.net.jitter; // as a ping would measure it
      const ok = leadPosition(this.samples, t, INTERP_DELAY_MS, p.pcLead * (rtt + LEAD_BASE_MS), this.remote.moving, maxHorizSpeed(p) * 1.2,
        this.s.x, this.s.z, this.trail, 1, p.pcRadius * 2, this.obs[0]);
      this.obs[0].h = this.remote.crouch ? PLAYER_HEIGHT - CROUCH_DROP : PLAYER_HEIGHT;
      if (ok) {
        const bx = this.s.x, bz = this.s.z;
        collidePlayers(this.s, px, pz, this.obs, 1, p, DT, FLOOR);
        this.maxPushed = Math.max(this.maxPushed, Math.hypot(this.s.x - bx, this.s.z - bz) / DT);
      }
    }
    if (t - this.lastSend >= 1000 / 30) {
      this.lastSend = t;
      const m: Remote = { x: +this.s.x.toFixed(3), y: +this.s.y.toFixed(3), z: +this.s.z.toFixed(3), moving: Math.hypot(this.s.vx, this.s.vz) > 1, crouch: this.s.crouching };
      const key = `${m.x},${m.y},${m.z},${m.moving},${m.crouch}`;
      if (key !== this.lastKey || t - this.lastKeyAt > 500) { this.lastKey = key; this.lastKeyAt = t; send(m); }
    }
  }
  onPatch(t: number, r: Remote) { // same de-duplication as client/game.ts
    this.remote = r;
    const prev = this.samples[this.samples.length - 1];
    if (prev && prev.x === r.x && prev.y === r.y && prev.z === r.z && t - prev.t < 200) return;
    this.samples.push({ t, x: r.x, y: r.y, z: r.z });
    if (this.samples.length > 30) this.samples.splice(0, this.samples.length - 30);
  }
}

interface Result {
  minDist: number; endDist: number; swapped: boolean; wobble: [number, number]; moved: [number, number];
  refused: number; pushed: [number, number]; a: MoveState; b: MoveState; trace: string[];
}

/** Two clients on the x axis (A looks +x, B looks -x), a server relaying positions at 30 Hz. */
function simulate(opts: {
  a: { x: number; z?: number; script: Script }; b: { x: number; z?: number; script: Script };
  net: Net; netB?: Net; seconds: number; p?: MoveParams; seed?: number; settleMs?: number;
}): Result {
  const p = opts.p ?? P;
  const rand = rng(opts.seed ?? 1);
  const A = new Client(opts.a.x, opts.a.z ?? 0, Math.PI / 2, opts.a.script, opts.net);
  const B = new Client(opts.b.x, opts.b.z ?? 0, -Math.PI / 2, opts.b.script, opts.netB ?? opts.net);
  const cl = [A, B];
  const srv = cl.map((c) => ({ x: c.s.x, y: c.s.y, z: c.s.z, moving: false, crouch: false, movedAt: -1e9, ghostUntil: SERVER_GHOST_MS }));
  type Ev = { at: number; run: () => void };
  const q: Ev[] = [];
  const lastArr = [0, 0, 0, 0]; // per link: arrivals stay ordered (TCP)
  const post = (link: number, t: number, lat: number, jit: number, run: () => void) => {
    const at = Math.max(lastArr[link], t + lat + rand() * jit);
    lastArr[link] = at;
    q.push({ at, run });
  };
  let refused = 0, minDist = 1e9;
  const sign0 = Math.sign(B.s.x - A.s.x);
  let swapped = false;
  const lo = [1e9, 1e9], hi = [-1e9, -1e9];
  const start = [A.s.x, B.s.x];
  const trace: string[] = [];
  const settle = opts.seconds * 1000 - (opts.settleMs ?? 1000);
  let nextPatch = 0;
  const steps = Math.round(opts.seconds * 60);
  let clock = 0; // deliveries read the time of the frame they arrive in
  for (let fr = 0; fr < steps; fr++) {
    const t = clock = fr * 1000 / 60;
    // deliveries
    for (let i = 0; i < q.length;) { if (q[i].at <= t) { const e = q[i]; q.splice(i, 1); e.run(); } else i++; }
    // server patch
    if (t >= nextPatch) {
      nextPatch += 1000 / 30;
      for (let i = 0; i < 2; i++) {
        const o = srv[1 - i];
        const snap: Remote = { x: Math.fround(o.x), y: Math.fround(o.y), z: Math.fround(o.z), moving: o.moving, crouch: o.crouch };
        post(2 + i, t, cl[i].net.down, cl[i].net.jitter, () => cl[i].onPatch(clock, snap));
      }
    }
    for (let i = 0; i < 2; i++) {
      cl[i].frame(t, p, (m) => post(i, t, cl[i].net.up, cl[i].net.jitter, () => {
        // server: handleInput
        const me = srv[i], ot = srv[1 - i];
        const now = clock;
        const h = m.crouch ? PLAYER_HEIGHT - CROUCH_DROP : PLAYER_HEIGHT;
        const tgt: Solid = { x: ot.x, y: ot.y, z: ot.z, h: ot.crouch ? PLAYER_HEIGHT - CROUCH_DROP : PLAYER_HEIGHT, vx: 0, vz: 0 };
        me.moving = m.moving; me.crouch = m.crouch;
        if (p.pcOn >= 0.5 && now >= me.ghostUntil && now >= ot.ghostUntil && now - ot.movedAt >= SERVER_STILL_MS &&
            movesIntoPlayer(me.x, me.y, me.z, m.x, m.y, m.z, h, tgt, p.pcRadius)) {
          refused++;
          const c = { x: me.x, y: me.y, z: me.z };
          post(2 + i, now, cl[i].net.down, cl[i].net.jitter, () => { const s = cl[i].s; s.x = c.x; s.y = c.y; s.z = c.z; s.vx = s.vy = s.vz = 0; cl[i].trail.clear(); cl[i].corrections++; });
          return;
        }
        if (Math.hypot(m.x - me.x, m.z - me.z) > 0.02) me.movedAt = now;
        me.x = m.x; me.y = m.y; me.z = m.z;
      }));
    }
    const d = dist(A.s, B.s);
    const vertical = A.s.y < B.s.y + (B.s.h ?? PLAYER_HEIGHT) && B.s.y < A.s.y + (A.s.h ?? PLAYER_HEIGHT);
    if (vertical) minDist = Math.min(minDist, d);
    if (Math.sign(B.s.x - A.s.x) === -sign0 && Math.abs(B.s.x - A.s.x) > 0.3 && Math.abs(A.s.z - B.s.z) < R) swapped = true;
    if (t >= settle) for (let i = 0; i < 2; i++) { lo[i] = Math.min(lo[i], cl[i].s.x); hi[i] = Math.max(hi[i], cl[i].s.x); }
    if (verbose && fr % 3 === 0) trace.push(`${t.toFixed(0).padStart(5)} A ${f(A.s.x)} B ${f(B.s.x)} d ${f(d)}`);
  }
  return {
    minDist, endDist: dist(A.s, B.s), swapped, wobble: [hi[0] - lo[0], hi[1] - lo[1]],
    moved: [Math.abs(A.s.x - start[0]), Math.abs(B.s.x - start[1])], refused,
    pushed: [A.maxPushed, B.maxPushed], a: A.s, b: B.s, trace,
  };
}

const still: Script = () => ({});
const fwd: Script = () => ({ fz: 1 });
const sprint: Script = () => ({ fz: 1, sprint: true });
const slideAt = (ms: number): Script => (t) => ({ fz: 1, sprint: true, crouch: t >= ms });
const NETS: [string, Net][] = [
  ["LAN (2 ms)", { up: 1, down: 1, jitter: 1 }],
  ["ping 40 ms", { up: 20, down: 20, jitter: 8 }],
  ["ping 80 ms", { up: 40, down: 40, jitter: 15 }],
  ["ping 150 ms", { up: 75, down: 75, jitter: 25 }],
];

console.log("\nTwo clients and a server, with latency");
let worstRefused = 0;
for (const [name, net] of NETS) {
  console.log(` ${name}`);
  let r = simulate({ a: { x: -6, script: fwd }, b: { x: 0, script: still }, net, seconds: 3 });
  worstRefused += r.refused;
  check("walk into a player who stands still: blocked, they are not moved", r.minDist >= R - 0.005 && r.moved[1] < 1e-6 && r.endDist < R + 0.03 && r.wobble[0] < 0.005,
    `min ${f(r.minDist)}, end ${f(r.endDist)}, B moved ${f(r.moved[1])}, wobble ${f(r.wobble[0])}`);

  for (const [what, sa, sb, x0] of [["walk", fwd, fwd, 6], ["sprint", sprint, sprint, 8], ["slide", slideAt(550), slideAt(550), 9]] as [string, Script, Script, number][]) {
    let worstMin = 1e9, worstWob = 0, swaps = 0, worstEnd = 0, worstPush = 0;
    for (let seed = 1; seed <= 12; seed++) {
      // the start offset changes where in the send / patch cycle the contact happens
      r = simulate({ a: { x: -x0 - seed * 0.07, script: sa }, b: { x: x0, script: sb }, net, seconds: 3.5, seed });
      worstMin = Math.min(worstMin, r.minDist); worstWob = Math.max(worstWob, r.wobble[0], r.wobble[1]);
      worstEnd = Math.max(worstEnd, Math.abs(r.endDist - R)); worstPush = Math.max(worstPush, r.pushed[0], r.pushed[1]);
      if (r.swapped) swaps++;
      worstRefused += r.refused;
    }
    check(`head-on ${what}, both keep pushing: no pass-through, settles without bouncing`,
      swaps === 0 && worstMin > R * 0.5 && worstWob < 0.03 && worstEnd < 0.05,
      `deepest ${f(worstMin)} m (contact ${f(R)}), wobble after 2.5 s ${f(worstWob)} m, end gap error ${f(worstEnd)}`);
  }

  r = simulate({ a: { x: -6, script: sprint }, b: { x: -3, script: (t) => (t < 900 ? { fz: -1 } : {}) }, net, seconds: 3 });
  worstRefused += r.refused;
  check("chasing a player who stops dead: ends in contact, not through", !r.swapped && r.minDist > R * 0.5 && Math.abs(r.endDist - R) < 0.05,
    `deepest ${f(r.minDist)}, end ${f(r.endDist)}, B pushed ${f(r.pushed[1] * DT)} m/frame max`);

  r = simulate({ a: { x: -0.05, script: still }, b: { x: 0.05, script: still }, net, seconds: 2 });
  check("two players in the same spot (respawn): separate without overshoot", r.endDist >= R - 0.03 && r.endDist < R + 0.25 && r.wobble[0] < 0.01,
    `end ${f(r.endDist)}`);

  // A sprints after B who walks away. A sees B's avatar where B was (interpolation + latency) ago and must
  // not run into it, so the real distance is the contact distance plus what B walked meanwhile.
  r = simulate({ a: { x: -5, script: sprint }, b: { x: 0, script: () => ({ fz: -1 }) }, net, seconds: 4 });
  worstRefused += r.refused;
  const seen = P.walkSpeed * (INTERP_DELAY_MS + net.up + net.down + net.jitter + 60) / 1000;
  check("catching up with a slower player: stays behind the avatar on screen, they are not pushed",
    r.minDist > R + seen - 0.6 && r.endDist < R + seen + 0.3 && r.pushed[1] < 0.5,
    `real distance ${f(r.endDist)} m (closest ${f(r.minDist)}), avatar seen about ${f(seen)} m behind, B pushed at ${f(r.pushed[1])} m/s max`);
}
check("the server never refused a move of an honest client", worstRefused === 0, `${worstRefused} refused`);

{
  // a client that ignores the rule is stopped by the server at a player who stands still
  let refusedMove = false;
  const t: Solid = solid(0, 0);
  for (let x = -2; x < 0; x += 0.2) if (movesIntoPlayer(x - 0.2, 0, 0, x, 0, 0, PLAYER_HEIGHT, t, P.pcRadius)) refusedMove = true;
  check("server check: walking through a still player is refused, backing out is accepted",
    refusedMove && !movesIntoPlayer(-0.1, 0, 0, -0.3, 0, 0, PLAYER_HEIGHT, t, P.pcRadius) && !movesIntoPlayer(0.1, 2.5, 0, 0.05, 1.6, 0, PLAYER_HEIGHT, t, P.pcRadius));
}

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
