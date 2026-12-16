// Weather and time of day of a match: ids, French names and the draws. Both are match settings
// (`GameSettings.weather` / `.time`); the server draws the actual ones and puts them in the state
// (`weather`, `amb`), the client only shows them (client/weather.ts, client/ambiance.ts).

/** Ids are stored in saved settings: never rename one. */
export const WEATHER_IDS = ["clear", "rain", "fog", "snow", "sand"] as const;
export type WeatherId = (typeof WEATHER_IDS)[number];
/** Value of `GameSettings.weather` that draws one weather for each match. */
export const WEATHER_RANDOM = "random";

export const WEATHER_NAMES: Record<WeatherId, string> = {
  clear: "Temps clair", rain: "Pluie", fog: "Brouillard", snow: "Neige", sand: "Vent de sable",
};

/** What each map gets when the weather is drawn: about one match in two is clear. No snow in the desert, sand wind only there. */
export const MAP_WEATHERS: Record<string, readonly WeatherId[]> = {
  arena: ["clear", "clear", "clear", "rain", "fog", "snow"],
  docks: ["clear", "clear", "clear", "rain", "fog", "snow"],
  desert: ["clear", "clear", "sand", "fog"],
  nantes: ["clear", "clear", "clear", "rain", "rain", "fog"],
  "nantes-visit": ["clear"],
};

export function drawWeather(mapId: string, rand: () => number = Math.random): WeatherId {
  const list = MAP_WEATHERS[mapId] ?? MAP_WEATHERS.arena;
  return list[Math.floor(rand() * list.length)] ?? "clear";
}

export const TIME_IDS = ["day", "dusk", "night"] as const;
export type TimeId = (typeof TIME_IDS)[number];
/** Value of `GameSettings.time` that leaves the time of day to the draw. */
export const TIME_RANDOM = "random";

export const TIME_NAMES: Record<TimeId, string> = { day: "Jour", dusk: "Crépuscule", night: "Nuit" };

/** Same seed → same time of day (the room id, then the room id and the count of map changes). */
export function drawTime(seed: string): TimeId {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  return TIME_IDS[(h >>> 0) % TIME_IDS.length];
}
