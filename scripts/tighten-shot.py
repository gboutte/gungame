#!/usr/bin/env python3
# Shortens the body of a recorded shot so that single shots stay distinct at the weapon's fire rate:
# the file is untouched for HOLD seconds, then gets an extra exponential decay of RATE dB/s.
# Needs ffmpeg. Output: mono 48 kHz Ogg/Opus, trailing silence removed.
#
#   scripts/tighten-shot.py in.ogg out.ogg 0.03 130     (values used for weapons/pistol*.ogg)
import sys, subprocess, struct, math
src, dst, hold, rate = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
raw = subprocess.run(["ffmpeg","-v","error","-i",src,"-ac","1","-ar","48000","-f","s16le","-"],capture_output=True,check=True).stdout
s = struct.unpack("<%dh"%(len(raw)//2), raw)
out = []
for i,x in enumerate(s):
    t = i/48000
    g = 1 if t < hold else 10 ** (-(t-hold)*rate/20)
    out.append(int(x*g))
while len(out) > 4800 and max(abs(v) for v in out[-480:]) < 20: del out[-480:]
subprocess.run(["ffmpeg","-v","error","-y","-f","s16le","-ar","48000","-ac","1","-i","-","-c:a","libopus","-b:a","64k",dst],input=struct.pack("<%dh"%len(out),*out),check=True)
