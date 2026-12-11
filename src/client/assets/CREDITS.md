# Asset credits

- `weapons.json`: "Ultimate Gun Pack" by Quaternius, CC0 1.0 (public domain).
  https://opengameart.org/content/low-poly-guns-pack — converted with `scripts/obj2weapons.mjs`.
- `characters/*.glb`: characters from "Toon Shooter Game Kit" by Quaternius, CC0 1.0 (public domain).
  https://quaternius.com/packs/toonshootergamekit.html — guns removed and animations trimmed with
  `scripts/prep-characters.mjs`. Only `soldier.glb` is used for now (tinted with the player colour).
- `grenade.json`: frag grenade from "Toon Shooter Game Kit" by Quaternius, CC0 1.0 (public domain).
  https://quaternius.com/packs/toonshootergamekit.html — converted with `scripts/obj2weapons.mjs` (second argument).
- `props.json`: environment props (barrels, sandbags, pallets, cartons, tyres, cones, broken car,
  pipes, dumpster, tanks, road barrier…) from the same "Toon Shooter Game Kit" by Quaternius, CC0 1.0.
  Converted to compact vertex-coloured data with `scripts/convert-props.py` (textures dropped).
- `music/space-city.ogg`: background music, "Space City" by MintoDog, CC0 1.0 (public domain,
  https://creativecommons.org/publicdomain/zero/1.0/). https://opengameart.org/content/space-city
  Transcoded to Ogg/Opus 56 kbps with ffmpeg, level set to -20 LUFS, nothing else changed.
