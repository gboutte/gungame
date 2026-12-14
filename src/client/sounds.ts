// Dev-only listening page for the weapon sounds (not built for production): http://localhost:5173/sounds.html
// One row per weapon: old synthesised shot, the files the game plays (assets/sounds/weapons/), the dry
// "style CS" set (weapons-cs/), second recordings for some weapons (weapons-b/) and the built-in fallback. Single shot, one second at the real fire rate, and far versions.
// window.__sounds exposes play() and measure() for headless checks.
import { WEAPONS, type WeaponDef } from "../shared/weapons";
import { Sfx } from "./audio";
import { loadFolder, loadBuiltIn, type GunBank } from "./gunsounds";

const CS_FILES = import.meta.glob("./assets/sounds/weapons-cs/*.ogg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const B_FILES = import.meta.glob("./assets/sounds/weapons-b/*.ogg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

type Style = "synth" | "A" | "C" | "B" | "D";
const STYLES: [Style, string][] = [
  ["synth", "Ancien (synthé)"], ["A", "Jeu : fichiers de weapons/"], ["C", "Style CS : weapons-cs/"],
  ["B", "Candidat B : weapons-b/"], ["D", "Secours intégré (guns.ogg)"],
];

const sfx = new Sfx();
let loaded = false;
const banks: Partial<Record<Style, GunBank>> = {};

async function ready(): Promise<void> {
  sfx.unlock();
  if (loaded) return;
  for (let i = 0; i < 400 && !sfx.bank; i++) await new Promise((r) => setTimeout(r, 25));
  if (!sfx.bank) throw new Error("gun samples did not load");
  const ctx = sfx.context!;
  const main = sfx.bank;
  banks.A = main;
  // the other sets only hold shots: pump, bolt, knife and reload come from the game's files
  const rest: GunBank = {};
  for (const [k, c] of Object.entries(main)) if (!WEAPONS.some((w) => !w.melee && (k === w.id || k.startsWith(w.id + "-")))) rest[k] = c;
  banks.C = { ...rest, ...await loadFolder(ctx, CS_FILES) };
  banks.B = { ...rest, ...await loadFolder(ctx, B_FILES) };
  banks.D = await loadBuiltIn(ctx);
  loaded = true;
  startMeter();
}

function has(style: Style, w: WeaponDef): boolean {
  return style === "synth" || !!banks[style]?.[w.id];
}

function use(style: Style) {
  sfx.useSamples = style !== "synth";
  if (style !== "synth") sfx.bank = banks[style]!;
}

/** dist 0 = own shot; otherwise heard from `dist` metres, to the right, with the game's formula. */
function fire(style: Style, w: WeaponDef, dist = 0) {
  use(style);
  if (dist) sfx.shot(w, 1 / (1 + dist * 0.06), 0.5, dist, "far");
  else sfx.shot(w);
}

/** `seconds` of fire at the weapon's real rate (bursts included). */
function spray(style: Style, w: WeaponDef, seconds = 1, dist = 0) {
  const t0 = performance.now();
  const times: number[] = [];
  for (let t = 0; t < seconds * 1000; t += w.fireIntervalMs) {
    for (let b = 0; b < (w.burst ?? 1); b++) times.push(t + b * (w.burstIntervalMs ?? 0));
  }
  let i = 0;
  const tick = () => {
    const now = performance.now() - t0;
    while (i < times.length && times[i] <= now) { fire(style, w, dist); i++; }
    if (i < times.length) requestAnimationFrame(tick);
  };
  tick();
}

// ---------------------------------------------------------------- meter (after the effects compressor)
let analyser: AnalyserNode | null = null;
let peak = 0, sumSq = 0, count = 0, clipped = 0;
function startMeter() {
  const ctx = sfx.context!;
  analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  sfx.output!.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const el = document.getElementById("meter")!;
  let shown = 0, held = 0, heldAt = 0;
  setInterval(() => {
    analyser!.getFloatTimeDomainData(buf);
    let p = 0;
    for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > p) p = a; sumSq += buf[i] * buf[i]; }
    count += buf.length;
    if (p > peak) peak = p;
    if (p >= 0.999) clipped++;
    const now = performance.now();
    if (p > held || now - heldAt > 1500) { held = p; heldAt = now; }
    if (now - shown > 150) {
      shown = now;
      el.textContent = `crête ${held > 0 ? (20 * Math.log10(held)).toFixed(1) : "-∞"} dBFS` + (clipped ? `  ·  ÉCRÊTAGE ×${clipped}` : "  ·  pas d'écrêtage");
    }
  }, 20);
}

/** Plays `fn`, then reports the peak and RMS seen at the output over `ms` (headless checks). */
async function measure(fn: () => void, ms = 1500) {
  await ready();
  peak = 0; sumSq = 0; count = 0;
  const c0 = clipped;
  fn();
  await new Promise((r) => setTimeout(r, ms));
  return {
    peakDb: +(20 * Math.log10(peak || 1e-9)).toFixed(1),
    rmsDb: +(10 * Math.log10(sumSq / Math.max(1, count) || 1e-12)).toFixed(1),
    clipped: clipped - c0,
  };
}

// ---------------------------------------------------------------- page
const table = document.getElementById("t") as HTMLTableElement;
const head = table.insertRow();
head.innerHTML = "<th>Arme</th>" + STYLES.map(([, label]) => `<th>${label}</th>`).join("");
const RECO: Record<string, Style> = {}; // filled below: what the report recommends
for (const w of WEAPONS) RECO[w.id] = "A";

function button(label: string, fn: () => void, reco = false) {
  const b = document.createElement("button");
  b.textContent = label;
  if (reco) b.className = "reco";
  b.addEventListener("click", () => { void ready().then(fn); });
  return b;
}

for (const w of WEAPONS) {
  const row = table.insertRow();
  const name = row.insertCell();
  name.className = "name";
  const rate = w.burst ? `rafale de ${w.burst}, ${w.fireIntervalMs} ms` : `${w.fireIntervalMs} ms${w.auto ? ", auto" : ""}`;
  name.innerHTML = `${w.name}<small>${w.id} · ${rate}</small>`;
  for (const [style] of STYLES) {
    const cell = row.insertCell();
    const files = style === "C" ? CS_FILES : style === "B" ? B_FILES : null;
    const known = !files || Object.keys(files).some((f) => f.endsWith(`/${w.id}.ogg`));
    if (!known) { cell.innerHTML = '<span class="none">–</span>'; continue; }
    const reco = RECO[w.id] === style;
    cell.append(
      button("Tir", () => has(style, w) && fire(style, w), reco),
      button("1 s", () => has(style, w) && spray(style, w)),
      button("loin 30 m", () => has(style, w) && fire(style, w, 30)),
      button("loin 80 m", () => has(style, w) && fire(style, w, 80)),
      button("1 s loin", () => has(style, w) && spray(style, w, 1, 30)),
    );
  }
}

const byId = (id: string) => WEAPONS.find((w) => w.id === id)!;
const on = (id: string, fn: () => void) => document.getElementById(id)!.addEventListener("click", () => { void ready().then(fn); });
on("melee", () => { for (const id of ["ar", "lmg", "smg", "shotgun"]) spray("A", byId(id), 2); });
on("mech", () => { use("A"); sfx.playClip("pump", 0.38); });
on("bolt", () => { use("A"); sfx.playClip("bolt", 0.36); });
on("reload", () => { use("A"); sfx.reload(1700); });
on("swing", () => { use("A"); sfx.shot(byId("knife")); });
on("stab", () => { use("A"); sfx.knifeHit(); });
const vol = document.getElementById("vol") as HTMLInputElement;
vol.addEventListener("input", () => { sfx.volume = Number(vol.value); });

(window as any).__sounds = { sfx, ready, fire, spray, measure, byId, use, banks };
