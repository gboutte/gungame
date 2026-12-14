#!/usr/bin/env python3
"""Builds the default weapon sounds from CC0 recordings, in src/client/assets/sounds/:
  weapons/      one file per sound, loaded by the game (anyone can replace a file, see its README.md)
  guns.ogg/json the same clips in one file: built-in fallback
  weapons-cs/   the dry "CS-like" variant and weapons-b/ second recordings, for the listening page only

Sources (see src/client/assets/CREDITS.md), not kept in the repository:
  FFSL  = "Prepared SFX Library" folder of The Free Firearm Sound Library (CC0)
  MISC  = folder holding the small OpenGameArt CC0 packs: gunreload1.wav, shotguncock_0.wav,
          x_shotgunsounds/ShotgunSounds/Rack.mp3, x_swishes/swishes/*.wav, "x_melee%20sounds/melee sounds/*.wav"
Usage: python3 scripts/build-gun-sounds.py <FFSL> <MISC> [work dir]      (needs ffmpeg, numpy, scipy)

Each shot = close mic (crack) + mid-distance mic (air) of the same gun, a synthesised sub thump, soft
saturation, a short synthetic room tail, EQ, then peak-normalised to -1 dBFS. Relative levels between
weapons are set in src/client/gunsounds.ts, not here.
"""
import json, os, subprocess, sys
import numpy as np
from scipy import signal

SR = 48000
GAP = 0.06  # silence between clips in the sprite: Opus frames must not bleed into the next clip
FFSL, MISC = sys.argv[1], sys.argv[2]
WORK = sys.argv[3] if len(sys.argv) > 3 else "/tmp/gun-sounds-build"
OUT = os.path.join(os.path.dirname(__file__), "..", "src", "client", "assets", "sounds")
os.makedirs(WORK, exist_ok=True)
rng = np.random.default_rng(7)


def load(path, pitch=1.0):
    af = [] if pitch == 1.0 else ["-af", f"asetrate={int(round(src_rate(path) * pitch))}"]
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, *af, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def src_rate(path):
    return int(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate", "-of", "csv=p=0", path],
                              capture_output=True, text=True, check=True).stdout.split()[0])


def shots(path, pitch=1.0, length=2.0, gap=0.5):
    """Single shots of a take, each starting 2 ms before its onset, peak = 1."""
    x = load(path, pitch)
    env = np.abs(x)
    idx = np.where(env > env.max() * 10 ** (-14 / 20))[0]
    out, last = [], -1e9
    for i in idx:
        if i - last > gap * SR:
            # walk back to where the transient really starts (-40 dB)
            j = i
            while j > i - int(0.004 * SR) and abs(x[j]) > env.max() * 0.01: j -= 1
            s = x[max(0, j - int(0.002 * SR)): j + int(length * SR)].copy()
            out.append(s / np.abs(s).max())
        last = i
    return out


def bq(x, kind, f, q=0.707, gain=0.0):
    """RBJ biquad: peak / lowshelf / highshelf."""
    a = 10 ** (gain / 40); w = 2 * np.pi * f / SR; al = np.sin(w) / (2 * q); c = np.cos(w)
    if kind == "peak":
        b = [1 + al * a, -2 * c, 1 - al * a]; d = [1 + al / a, -2 * c, 1 - al / a]
    elif kind == "lowshelf":
        s = 2 * np.sqrt(a) * al
        b = [a * ((a + 1) - (a - 1) * c + s), 2 * a * ((a - 1) - (a + 1) * c), a * ((a + 1) - (a - 1) * c - s)]
        d = [(a + 1) + (a - 1) * c + s, -2 * ((a - 1) + (a + 1) * c), (a + 1) + (a - 1) * c - s]
    else:
        s = 2 * np.sqrt(a) * al
        b = [a * ((a + 1) + (a - 1) * c + s), -2 * a * ((a - 1) + (a + 1) * c), a * ((a + 1) + (a - 1) * c - s)]
        d = [(a + 1) - (a - 1) * c + s, 2 * ((a - 1) - (a + 1) * c), (a + 1) - (a - 1) * c - s]
    return signal.lfilter(np.array(b) / d[0], np.array(d) / d[0], x)


def butter(x, kind, f, order=2):
    return signal.sosfilt(signal.butter(order, f, kind, fs=SR, output="sos"), x)


def room_ir(rt):
    """Synthetic small-yard impulse response: three early slaps, then a band-limited decaying noise."""
    n = int((rt * 1.3 + 0.1) * SR)
    t = np.arange(n) / SR
    ir = butter(butter(rng.standard_normal(n), "low", 3800), "high", 220) * np.exp(-6.91 * t / rt)
    ir = np.concatenate([np.zeros(int(0.014 * SR)), ir])
    for d, g in ((0.023, 0.9), (0.041, 0.6), (0.067, 0.4)):
        ir[int(d * SR)] += g * 6
    return ir / np.sqrt((ir ** 2).sum())


def pad(x, n):
    return x[:n] if len(x) >= n else np.concatenate([x, np.zeros(n - len(x))])


def fade_out(x, dur):
    n = min(len(x), int(dur * SR))
    x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def gunshot(near, mid, c):
    n = int(c["len"] * SR)
    x = pad(near, n) + c.get("mid", 0.5) * pad(mid, n)
    x = butter(x, "high", 70)
    x = bq(x, "peak", c["body"][0], 0.9, c["body"][1])          # chest
    x = bq(x, "peak", 3200, 1.2, c.get("bite", 3))               # crack
    x = bq(x, "highshelf", 9000, 0.7, c.get("air", -3))          # tame the fizz
    t = np.arange(n) / SR
    f0, f1, td, lvl = c["thump"]
    ph = 2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t / (td * 0.35))) / SR
    th = np.sin(ph) * np.exp(-t / (td / 3)) * np.minimum(1, t / 0.002)
    x = x / np.abs(x).max() + 0.5 * lvl * th
    x /= np.abs(x).max()
    d = c.get("drive", 2.0)
    x = 0.6 * np.tanh(d * x) / np.tanh(d) + 0.4 * x              # density without losing the transient
    rt, tl = c["tail"]
    wet = signal.fftconvolve(butter(x, "low", 5000), room_ir(rt))[:n]
    x = x + tl * wet
    x = fade_out(x, c["len"] * 0.45)
    return x / np.abs(x).max() * 0.89


def metal_ir(freqs, decay):
    """A few inharmonic decaying partials: the small metallic ring of a receiver."""
    t = np.arange(int(decay * 5 * SR)) / SR
    ir = sum(np.sin(2 * np.pi * f * t + i) * np.exp(-t / (decay * (1 - 0.12 * i))) / (1 + 0.5 * i) for i, f in enumerate(freqs))
    return ir / np.sqrt((ir ** 2).sum())


def gunshot_dry(near, action, c):
    """Second style, 'dry': close mic only, hard snap, short body, small metallic ring, the action heard
    right after the shot, no room. Band-limited and clipped harder, like old sampled game guns."""
    n = int(c["len"] * SR)
    x = butter(pad(near, n), "high", 90)
    x = bq(x, "peak", c["body"][0], 1.0, c["body"][1])
    x = bq(x, "peak", 2800, 0.9, c.get("bite", 6))
    t = np.arange(n) / SR
    f0, f1, td, lvl = c["thump"]
    ph = 2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t / (td * 0.35))) / SR
    x = x / np.abs(x).max() + 0.55 * lvl * np.sin(ph) * np.exp(-t / (td / 3)) * np.minimum(1, t / 0.002)
    x /= np.abs(x).max()
    x = np.tanh(c.get("drive", 4.0) * x)                          # the crunch
    ring = signal.fftconvolve(butter(x, "high", 900), metal_ir(c["ring"], c.get("ringT", 0.045)))[:n]
    x = x + c.get("ringL", 0.5) * ring / np.abs(ring).max()
    if action is not None and c.get("mech", 0) > 0:               # bolt carrier / slide coming back
        d = int(c.get("mechAt", 0.03) * SR)
        a = action[: max(0, n - d)]
        x[d: d + len(a)] += c["mech"] * a
    x *= np.exp(-np.maximum(0, t - c["hold"]) / (1.6 * c["rel"]))        # short body
    x = butter(x, "low", 9500, 4)
    x = fade_out(x, 0.04)
    return x / np.abs(x).max() * 0.8  # clipped and bright: leaves room for the Opus overshoot


def lufs(x):
    """Integrated loudness of a clip padded to 3 s (ffmpeg loudnorm), the figure quoted in the README."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
                        "-af", "apad=whole_dur=3,loudnorm=print_format=json", "-f", "null", "-"],
                       input=x.astype(np.float32).tobytes(), capture_output=True).stderr.decode()
    return float(json.loads(r[r.rindex("{"):])["input_i"])


def level_variants(clips, keys):
    """Same loudness for every variant of a sound: the louder ones come down to the quietest."""
    l = {k: lufs(clips[k]) for k in keys}
    for k in keys: clips[k] = clips[k] * 10 ** ((min(l.values()) - l[k]) / 20)


def simple(x, start, end, hp=120, fade=0.03):
    s = butter(x[int(start * SR): int(end * SR)].copy(), "high", hp)
    k = int(0.002 * SR); s[:k] *= np.linspace(0, 1, k)
    s = fade_out(s, fade)
    return s / np.abs(s).max() * 0.7  # -3 dBFS: these bright clips overshoot once Opus-coded


F = lambda *p: os.path.join(FFSL, *p)
M = lambda *p: os.path.join(MISC, *p)

# name: near take, mid take, pitch, variants, then the recipe
GUNS = {
    "pistol":   dict(src=("Walther PPQ/X_39P.wav", "Walther PPQ/X_31P.wav"), pitch=1.0, n=3, len=0.45, body=(220, 4), thump=(130, 60, 0.07, 0.5), tail=(0.35, 0.5), drive=2.0),
    "revolver": dict(src=("Smith & Wesson 642/V_27P.wav", "Smith & Wesson 642/V_22P.wav"), pitch=0.92, n=2, len=0.8, body=(180, 5), thump=(100, 45, 0.11, 0.8), tail=(0.6, 0.7), drive=2.5),
    "smg":      dict(src=("Carl Gustav M45/G_31P.wav", "Carl Gustav M45/G_20P.wav"), pitch=1.04, n=3, len=0.28, body=(260, 4), thump=(150, 70, 0.05, 0.4), tail=(0.22, 0.35), drive=2.0, air=-4),
    "shotgun":  dict(src=("Nova/O_21P.wav", "Nova/O_17P.wav"), pitch=0.95, n=2, len=1.0, body=(140, 4), thump=(90, 38, 0.16, 1.0), tail=(0.8, 0.8), drive=3.0),
    "ar":       dict(src=("AR-15/D_32P.wav", "AR-15/D_24P.wav"), pitch=1.0, n=3, len=0.4, body=(200, 3), thump=(120, 55, 0.07, 0.55), tail=(0.4, 0.45), drive=2.2),
    "burst":    dict(src=("SKS/U_14P.wav", "SKS/U_19P.wav"), pitch=1.04, n=3, len=0.36, body=(230, 4), thump=(135, 60, 0.06, 0.5), tail=(0.35, 0.4), drive=2.0),
    "lmg":      dict(src=("AK-47/C_28P.wav", "AK-47/C_31P.wav"), pitch=0.9, n=3, len=0.42, body=(170, 5), thump=(100, 48, 0.09, 0.75), tail=(0.45, 0.5), drive=2.6),
    "sniper":   dict(src=("Mosin Nagant/M_21P.wav", "Mosin Nagant/M_26P.wav"), pitch=0.93, n=2, len=1.5, body=(130, 4), thump=(80, 32, 0.22, 1.0), tail=(1.3, 1.0), drive=3.0, mid=0.7),
    "deagle":   dict(src=("1911/A_42P.wav", "1911/A_34P.wav"), pitch=0.86, n=2, len=0.85, body=(160, 6), thump=(95, 40, 0.13, 0.9), tail=(0.7, 0.75), drive=3.0),
}
# second candidates, only for the listening page (sounds.html)
ALT = {
    "shotgun":  dict(src=("Model 12/K_22P.wav", "Model 12/K_17P.wav"), pitch=0.97, n=2, len=1.0, body=(140, 4), thump=(90, 38, 0.16, 1.0), tail=(0.8, 0.8), drive=3.0),
    "sniper":   dict(src=("Tikka/W_29P.wav", "Tikka/W_24P.wav"), pitch=1.0, n=2, len=1.5, body=(130, 2), thump=(80, 32, 0.22, 0.6), tail=(1.3, 1.0), drive=3.0, mid=0.7, bite=5),
    "deagle":   dict(src=("Marlin 336/I_22P.wav", "Marlin 336/I_17P.wav"), pitch=1.0, n=2, len=0.85, body=(160, 3), thump=(95, 40, 0.13, 0.7), tail=(0.7, 0.75), drive=3.0),
    "revolver": dict(src=("Model 1894/L_23P.wav", "Model 1894/L_17P.wav"), pitch=1.0, n=2, len=0.8, body=(180, 5), thump=(100, 45, 0.11, 0.8), tail=(0.6, 0.7), drive=2.5),
    "smg":      dict(src=("PPSh/P_30P.wav", "PPSh/P_16P.wav"), pitch=1.0, n=3, len=0.28, body=(260, 4), thump=(150, 70, 0.05, 0.4), tail=(0.22, 0.35), drive=2.0, air=-4),
}


# 'dry' style recipes (same recordings unless src is given)
DRY = {
    "pistol":   dict(len=0.30, body=(320, 4), thump=(170, 80, 0.035, 0.30), ring=(2100, 3350, 5200), mech=0.30, hold=0.035, rel=0.060, drive=4),
    "revolver": dict(len=0.42, body=(240, 5), thump=(140, 60, 0.050, 0.50), ring=(1500, 2450, 3900), ringT=0.07, mech=0.0, hold=0.050, rel=0.085, drive=5),
    "smg":      dict(len=0.22, body=(380, 4), thump=(190, 90, 0.030, 0.25), ring=(2600, 4100, 6100), mech=0.28, mechAt=0.022, hold=0.028, rel=0.045, drive=4),
    "shotgun":  dict(len=0.55, body=(200, 5), thump=(120, 50, 0.070, 0.70), ring=(900, 1450, 2300), ringT=0.08, mech=0.0, hold=0.070, rel=0.110, drive=6),
    "ar":       dict(len=0.30, body=(300, 4), thump=(160, 70, 0.040, 0.35), ring=(1900, 3100, 4700), mech=0.30, hold=0.035, rel=0.060, drive=5),
    "burst":    dict(len=0.28, body=(340, 4), thump=(170, 75, 0.035, 0.30), ring=(2300, 3600, 5600), mech=0.28, hold=0.032, rel=0.055, drive=4.5),
    "lmg":      dict(len=0.32, body=(250, 5), thump=(140, 60, 0.050, 0.50), ring=(1500, 2500, 4000), mech=0.34, mechAt=0.035, hold=0.040, rel=0.065, drive=5.5),
    "sniper":   dict(len=0.75, body=(180, 5), thump=(110, 40, 0.090, 0.80), ring=(800, 1300, 2150), ringT=0.11, mech=0.0, hold=0.090, rel=0.160, drive=6),
    "deagle":   dict(len=0.45, body=(220, 6), thump=(130, 50, 0.060, 0.65), ring=(1250, 2050, 3300), ringT=0.07, mech=0.26, mechAt=0.05, hold=0.055, rel=0.090, drive=6),
}


def build_dry():
    rack = load(M("gunreload1.wav"))
    action = butter(rack[int(1.30 * SR): int(1.42 * SR)].copy(), "high", 900)
    action = fade_out(action, 0.05) / np.abs(action).max()
    clips = {}
    for name, c in DRY.items():
        g = GUNS[name]
        near = shots(F(g["src"][0]), g["pitch"])
        for v in range(g["n"]):
            clips[f"{name}C{v + 1}"] = gunshot_dry(near[v % len(near)] if v < len(near) else near[0][::1] * 1.0, action, {**c, "mechAt": c.get("mechAt", 0.03) + 0.004 * v})
        level_variants(clips, [f"{name}C{v + 1}" for v in range(g["n"])])
    return clips


def build_guns(table):
    clips = {}
    for name, c in table.items():
        near, mid = shots(F(c["src"][0]), c["pitch"]), shots(F(c["src"][1]), c["pitch"])
        for v in range(c["n"]):
            # with fewer recorded shots than variants, the extra one pairs the takes differently
            a, b = near[v % len(near)], mid[(v + v // len(near)) % len(mid)]
            clips[f"{name}{v + 1}"] = gunshot(a, b, c)
        level_variants(clips, [f"{name}{v + 1}" for v in range(c["n"])])
    return clips


def build_mech():
    clips = {}
    reload = load(M("gunreload1.wav"))
    clips["reload"] = simple(reload, 0.04, 0.50)
    clips["reload-end"] = simple(reload, 0.62, 1.578, fade=0.08)
    clips["pump"] = simple(load(M("shotguncock_0.wav")), 0.0, 0.47, fade=0.08)
    clips["bolt"] = simple(load(M("x_shotgunsounds", "ShotgunSounds", "Rack.mp3"), 1.22), 0.50, 0.95, fade=0.08)
    for i, n in enumerate((7, 9)):
        clips["knife" if i == 0 else f"knife-{i + 1}"] = simple(load(M("x_swishes", "swishes", f"swish-{n}.wav")), 0.0, 0.2, hp=200)
    level_variants(clips, ["knife", "knife-2"])
    clips["knife-hit"] = simple(load(M("x_melee%20sounds", "melee sounds", "melee sound.wav")), 0.02, 0.5, hp=80, fade=0.15)
    return clips


def opus(x, path, kbps=64):
    raw = path_raw = os.path.join(WORK, os.path.basename(path) + ".f32")
    x.astype(np.float32).tofile(raw)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", path_raw,
                    "-c:a", "libopus", "-b:a", f"{kbps}k", "-vbr", "on", "-application", "audio", "-frame_duration", "10",
                    "-map_metadata", "-1", path], check=True)
    return os.path.getsize(path)


def write_files(clips, folder):
    """One file per clip, named as the game expects them (see assets/sounds/weapons/README.md)."""
    d = os.path.join(OUT, folder)
    os.makedirs(d, exist_ok=True)
    for f in os.listdir(d):
        if f.endswith(".ogg"): os.remove(os.path.join(d, f))
    total = sum(opus(x, os.path.join(d, f"{k}.ogg")) for k, x in clips.items())
    print(f"{folder}/: {len(clips)} files, {total} bytes")


def write_sprite(clips, name):
    """Every clip in one file: the built-in fallback when a file of weapons/ is missing or unreadable."""
    pos, parts, table = 0.0, [], {}
    for k, x in clips.items():
        table[k] = [round(pos, 4), round(len(x) / SR, 4)]
        parts += [x, np.zeros(int(GAP * SR))]
        pos += len(x) / SR + GAP
    size = opus(np.concatenate(parts), os.path.join(OUT, f"{name}.ogg"))
    with open(os.path.join(OUT, f"{name}.json"), "w") as f:
        json.dump(table, f, separators=(",", ":"))
    print(f"{name}.ogg: {size} bytes, {pos:.1f} s, {len(table)} clips")


def named(clips):
    """pistol1 → pistol, pistol2 → pistol-2."""
    return {(k[:-1] if k[-1] == "1" else f"{k[:-1]}-{k[-1]}"): x for k, x in clips.items()}


main = {**named(build_guns(GUNS)), **build_mech()}
write_files(main, "weapons")
write_sprite(main, "guns")
write_files(named({k.replace("C", ""): x for k, x in build_dry().items()}), "weapons-cs")
write_files(named(build_guns(ALT)), "weapons-b")
