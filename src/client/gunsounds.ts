// Recorded weapon sounds. A separate chunk, fetched after the first user gesture like the music.
//
// The game plays the files found in assets/sounds/weapons/ (fixed names, see the README.md there): anyone
// can replace a file without touching the code, Vite lists the folder at build time. When a sound has no
// file, or its file cannot be decoded, the built-in set takes over (guns.ogg: every default clip in one
// CC0 file, made by scripts/build-gun-sounds.py), and without it Sfx keeps its synthesised sounds.
import { WEAPONS } from "../shared/weapons";
import spriteUrl from "./assets/sounds/guns.ogg";
import spriteTable from "./assets/sounds/guns.json?raw";

const FILES = import.meta.glob("./assets/sounds/weapons/*.{ogg,opus,mp3,m4a,wav}", { eager: true, query: "?url&no-inline", import: "default" }) as Record<string, string>;

/** A file longer than this is ignored: a weapon sound is short, and it is all decoded in memory. */
const MAX_SECONDS = 6;
/** When two files have the same name, the first extension of this list wins. */
const EXT_ORDER = ["ogg", "opus", "mp3", "m4a", "wav"];

export interface Clip { buffer: AudioBuffer; start: number; dur: number }
/** Clip name = file name without extension ("ar", "ar-2", "ar-far", "pump"…). */
export type GunBank = Record<string, Clip>;

export interface GunSpec {
  /** Level of an own shot, for a file that peaks at -1 dBFS: this sets the balance between weapons. */
  gain: number;
  /** How much a new shot turns down the tail of the previous one (0 = cut it, 1 = leave it). */
  tail: number;
  /** Mechanical clip played after the shot: [clip, delay in s, gain]. */
  after?: [string, number, number];
}

/** Keyed by WeaponDef.id. */
export const GUN_SPECS: Record<string, GunSpec> = {
  pistol: { gain: 0.42, tail: 0.6 },
  revolver: { gain: 0.6, tail: 0.7 },
  smg: { gain: 0.36, tail: 0.3 },
  shotgun: { gain: 0.75, tail: 0.7, after: ["pump", 0.3, 0.38] },
  ar: { gain: 0.42, tail: 0.35 },
  burst: { gain: 0.42, tail: 0.35 },
  lmg: { gain: 0.42, tail: 0.35 },
  sniper: { gain: 0.8, tail: 0.7, after: ["bolt", 0.55, 0.36] },
  deagle: { gain: 0.66, tail: 0.7 },
  knife: { gain: 0.4, tail: 1 },
};

/** Decodes every file of a folder listing (path → URL). A file that fails is left out. */
export async function loadFolder(ctx: BaseAudioContext, files: Record<string, string>): Promise<GunBank> {
  const byName = new Map<string, string>();
  const rank = (path: string) => EXT_ORDER.indexOf(path.slice(path.lastIndexOf(".") + 1).toLowerCase());
  for (const path of Object.keys(files).sort((a, b) => rank(a) - rank(b))) {
    const name = path.slice(path.lastIndexOf("/") + 1, path.lastIndexOf(".")).toLowerCase();
    if (!byName.has(name)) byName.set(name, files[path]);
  }
  const bank: GunBank = {};
  await Promise.all([...byName].map(async ([name, url]) => {
    try {
      const buffer = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
      if (buffer.duration > MAX_SECONDS) throw new Error(`longer than ${MAX_SECONDS} s`);
      bank[name] = { buffer, start: 0, dur: buffer.duration };
    } catch (e) {
      console.warn(`[sounds] weapons/${name}: ignored (${e instanceof Error ? e.message : e})`);
    }
  }));
  return bank;
}

/** The built-in set, from its single file. */
export async function loadBuiltIn(ctx: BaseAudioContext): Promise<GunBank> {
  const buffer = await ctx.decodeAudioData(await (await fetch(spriteUrl)).arrayBuffer());
  const bank: GunBank = {};
  for (const [name, [start, dur]] of Object.entries(JSON.parse(spriteTable) as Record<string, [number, number]>)) {
    bank[name] = { buffer, start, dur };
  }
  return bank;
}

/** "ar-2" → "ar": the sound a variant belongs to. */
const family = (name: string) => name.replace(/-\d+$/, "");

/** Folder files first; the built-in set fills in the sounds that have no usable file. */
export async function loadGunBank(ctx: BaseAudioContext): Promise<GunBank> {
  const bank = await loadFolder(ctx, FILES);
  // variants without their first file ("ar-2" but no usable "ar") are dropped: the whole sound falls back
  for (const name of Object.keys(bank)) if (!bank[family(name)]) delete bank[name];
  const wanted = [...WEAPONS.map((w) => w.id), ...Object.keys(JSON.parse(spriteTable)).map(family)];
  if (wanted.every((n) => bank[n])) return bank; // the usual case: the built-in file is not even fetched
  try {
    const builtIn = await loadBuiltIn(ctx);
    for (const name of Object.keys(builtIn).filter((n) => !bank[family(n)])) bank[name] = builtIn[name];
  } catch { /* neither: the sounds without a file are synthesised */ }
  return bank;
}
