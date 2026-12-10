import { Client, type Room } from "@colyseus/sdk";
import { ROOM_NAME, PLAYER_COLORS } from "../shared/constants";
import { weaponAssetsReady } from "./models";
import type { JoinOptions } from "../shared/protocol";
import { Game, type Settings } from "./game";
import { ACTIONS, DEFAULT_BINDS, sanitizeBinds, keyLabel, type Action } from "./binds";
import { Sfx } from "./audio";
import { renderSettingsForm, readSettingsForm, setFeatures } from "./settingsForm";
import { NO_FEATURES, type Features } from "../shared/features";
import { sanitizeSettings, type GameSettings } from "../shared/settings";
import { PRESETS, mountPresetPicker } from "./presets";
import { loadHistory, clearHistory } from "./history";
import { settingsSummary } from "../shared/settings";
import { WEAPONS } from "../shared/weapons";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const devPort = import.meta.env.VITE_SERVER_PORT ?? "2567";
const endpoint = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:${devPort}` : location.origin;
const client = new Client(endpoint);
const sfx = new Sfx();

const canvas = $<HTMLCanvasElement>("game");
const lobby = $("lobby");
const pause = $("pause");
const connecting = $("connecting");
const nameInput = $<HTMLInputElement>("nameInput");
const roomNameInput = $<HTMLInputElement>("roomNameInput");
const roomList = $("roomList");
const lobbyError = $("lobbyError");
const inviteBox = $("inviteBox");

// ------------------------------------------------------------------ settings

const SETTINGS_KEY = "gungame.settings";
const DEFAULT_PREFS: Settings = {
  sens: 1, volume: 0.6, fov: 95, aimSens: 1,
  crosshair: "auto", crosshairColor: "#ffffff", crosshairSize: 1, killcam: true, postfx: true, binds: { ...DEFAULT_BINDS },
};
const settings: Settings = (() => {
  let raw: Record<string, unknown> = {};
  try { raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"); } catch { /* reset */ }
  const s = { ...DEFAULT_PREFS, ...raw } as Settings;
  s.binds = sanitizeBinds(raw.binds);
  if (!["auto", "cross", "crossdot", "dot", "circle"].includes(s.crosshair)) s.crosshair = "auto";
  if (!/^#[0-9a-f]{6}$/i.test(s.crosshairColor)) s.crosshairColor = "#ffffff";
  return s;
})();
sfx.volume = settings.volume;

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  game?.applySettings(settings);
}

type NumKey = "sens" | "volume" | "fov" | "aimSens" | "crosshairSize";
function bindSlider(id: string, valId: string, key: NumKey, fmt: (v: number) => string) {
  const s = $<HTMLInputElement>(id);
  const v = $(valId);
  s.value = String(settings[key]);
  v.textContent = fmt(settings[key]);
  s.addEventListener("input", () => {
    settings[key] = Number(s.value);
    v.textContent = fmt(settings[key]);
    saveSettings();
    if (key === "crosshairSize") drawCrossPreview();
  });
}
bindSlider("sensSlider", "sensVal", "sens", (v) => v.toFixed(2));
bindSlider("aimSensSlider", "aimSensVal", "aimSens", (v) => `x${v.toFixed(2)}`);
bindSlider("volSlider", "volVal", "volume", (v) => `${Math.round(v * 100)}%`);
bindSlider("fovSlider", "fovVal", "fov", (v) => `${v}°`);
bindSlider("chSizeSlider", "chSizeVal", "crosshairSize", (v) => `x${v.toFixed(1)}`);

// crosshair style & colour
const CH_COLORS = ["#ffffff", "#52ff7a", "#ffe14d", "#ff4fd8", "#4fe3ff", "#ff5a5f"];
const PREVIEW_STYLE: Record<string, string> = { auto: "rifle", cross: "rifle", crossdot: "pistol", dot: "dot", circle: "shotgun" };
function drawCrossPreview() {
  document.querySelectorAll<HTMLButtonElement>("[data-ch]").forEach((b) => b.classList.toggle("on", b.dataset.ch === settings.crosshair));
  document.querySelectorAll<HTMLButtonElement>("[data-chc]").forEach((b) => b.classList.toggle("on", b.dataset.chc === settings.crosshairColor));
  const p = $("chPreview");
  p.dataset.style = PREVIEW_STYLE[settings.crosshair] ?? "rifle";
  p.style.setProperty("--c", settings.crosshairColor);
  p.style.scale = String(1.6 * settings.crosshairSize);
}
$("chColors").innerHTML = CH_COLORS.map((c) => `<button type="button" data-chc="${c}" style="--c:${c}" aria-label="Couleur ${c}"></button>`).join("");
document.querySelectorAll<HTMLButtonElement>("[data-ch]").forEach((b) => b.addEventListener("click", () => {
  settings.crosshair = b.dataset.ch as Settings["crosshair"];
  saveSettings(); drawCrossPreview();
}));
$("chColors").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-chc]");
  if (!b) return;
  settings.crosshairColor = b.dataset.chc!;
  saveSettings(); drawCrossPreview();
});
drawCrossPreview();

const killcamToggle = $<HTMLInputElement>("killcamToggle");
killcamToggle.checked = settings.killcam;
killcamToggle.addEventListener("change", () => { settings.killcam = killcamToggle.checked; saveSettings(); });

// key bindings
let rebinding: Action | null = null;
function renderBinds() {
  $("bindList").innerHTML = ACTIONS.map((a) => {
    const dup = ACTIONS.some((o) => o.id !== a.id && o.id !== "spectate" && a.id !== "spectate" && settings.binds[o.id] === settings.binds[a.id]);
    return `<div class="bind-row"><span>${a.label}</span><button type="button" class="btn key${rebinding === a.id ? " wait" : ""}${dup ? " dup" : ""}" data-bind="${a.id}">${rebinding === a.id ? "Appuie sur une touche…" : `<kbd>${keyLabel(settings.binds[a.id])}</kbd>`}</button></div>`;
  }).join("");
}
$("bindList").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-bind]");
  if (!b) return;
  rebinding = b.dataset.bind as Action;
  renderBinds();
});
document.addEventListener("keydown", (e) => {
  if (!rebinding) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.code !== "Escape" && !/^F\d+$/.test(e.code) && e.code !== "Tab") settings.binds[rebinding] = e.code;
  rebinding = null;
  saveSettings();
  renderBinds();
}, true);
$("resetBinds").addEventListener("click", () => { settings.binds = { ...DEFAULT_BINDS }; rebinding = null; saveSettings(); renderBinds(); });
renderBinds();
setTimeout(renderBinds, 500); // the keyboard layout map arrives asynchronously

const postfxToggle = $<HTMLInputElement>("postfxToggle");
postfxToggle.checked = settings.postfx;
postfxToggle.addEventListener("change", () => { settings.postfx = postfxToggle.checked; saveSettings(); });

// --------------------------------------------------------------------- lobby

const createSettings = $("createSettings");
const MATCH_KEY = "gungame.match";

function setMatchSettings(v: GameSettings) {
  createSettings.innerHTML = renderSettingsForm(v);
  localStorage.setItem(MATCH_KEY, JSON.stringify(v));
}
setMatchSettings(sanitizeSettings(JSON.parse(localStorage.getItem(MATCH_KEY) || "{}")));
const picker = mountPresetPicker($("presets"), {
  get: () => readSettingsForm(createSettings),
  set: setMatchSettings,
  onCustom: () => { ($("settingsDetails") as HTMLDetailsElement).open = true; },
});
createSettings.addEventListener("change", () => {
  localStorage.setItem(MATCH_KEY, JSON.stringify(readSettingsForm(createSettings)));
  picker.refresh();
});

// ------------------------------------------------------------ match history

function renderHistory() {
  const list = loadHistory();
  $("historyCard").classList.toggle("hidden", !list.length);
  const fmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  $("historyList").replaceChildren(...list.map((h, i) => {
    const li = document.createElement("li");
    const res = document.createElement("span");
    res.className = "hres" + (h.won ? " won" : "");
    res.textContent = h.won ? "🏆" : `${h.rank}e`;
    res.title = h.won ? "Victoire" : `${h.rank}e sur ${h.players}`;
    const info = document.createElement("span");
    info.className = "rinfo";
    const t = document.createElement("span");
    t.className = "rname";
    t.textContent = h.room;
    const sub = document.createElement("span");
    sub.className = "rsum";
    sub.textContent = `${fmt.format(h.at)} · ${h.kills} kills / ${h.deaths} morts · ${h.won ? "victoire" : "gagnant : " + h.winner} · ${settingsSummary(h.settings)}`;
    sub.title = sub.textContent;
    info.append(t, sub);
    const btn = document.createElement("button");
    btn.className = "btn";
    btn.textContent = "Reprendre ces règles";
    btn.dataset.h = String(i);
    li.append(res, info, btn);
    return li;
  }));
}
$("historyList").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-h]");
  if (!b) return;
  const h = loadHistory()[Number(b.dataset.h)];
  if (!h) return;
  setMatchSettings(h.settings);
  picker.refresh();
  $("createCard").scrollIntoView({ behavior: "smooth", block: "center" });
  $("createCard").classList.remove("pulse");
  void $("createCard").offsetWidth;
  $("createCard").classList.add("pulse");
});
$("clearHistory").addEventListener("click", () => { clearHistory(); renderHistory(); });
// Feature flags: re-render once known, to show the options they unlock.
fetch("/api/features")
  .then((r) => r.json())
  .then((f: Partial<Features>) => {
    const next = { ...NO_FEATURES, ...f };
    setFeatures(next);
    if (Object.values(next).some(Boolean)) {
      setMatchSettings(sanitizeSettings(JSON.parse(localStorage.getItem(MATCH_KEY) || "{}")));
      picker.refresh();
    }
  })
  .catch(() => { /* no flags */ });

let isPublic = localStorage.getItem("gungame.public") !== "0";
const visButtons = document.querySelectorAll<HTMLButtonElement>("[data-vis]");
function syncVis() {
  visButtons.forEach((b) => {
    const on = (b.dataset.vis === "public") === isPublic;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  });
}
visButtons.forEach((b) => b.addEventListener("click", () => {
  isPublic = b.dataset.vis === "public";
  localStorage.setItem("gungame.public", isPublic ? "1" : "0");
  syncVis();
}));
syncVis();

nameInput.value = localStorage.getItem("gungame.name") || "";
nameInput.addEventListener("input", () => localStorage.setItem("gungame.name", nameInput.value.trim()));

let inviteId = new URLSearchParams(location.search).get("r");

async function showInvite() {
  if (!inviteId) { inviteBox.classList.add("hidden"); return; }
  inviteBox.classList.remove("hidden");
  $("inviteName").textContent = "Partie privée";
  $("inviteMeta").textContent = "Chargement…";
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(inviteId)}`);
    if (!res.ok) throw new Error();
    const r: { name: string; clients: number; maxClients: number; summary: string } = await res.json();
    $("inviteName").textContent = r.name;
    $("inviteMeta").textContent = `${r.clients}/${r.maxClients} joueur${r.clients > 1 ? "s" : ""}${r.summary ? " · " + r.summary : ""}`;
    $<HTMLButtonElement>("joinInviteBtn").disabled = r.clients >= r.maxClients;
  } catch {
    $("inviteMeta").textContent = "Cette partie n'existe plus.";
    $<HTMLButtonElement>("joinInviteBtn").disabled = true;
  }
}

function playerName(): string | null {
  const n = nameInput.value.trim();
  if (!n) {
    lobbyError.textContent = "Choisis un pseudo d'abord.";
    nameInput.focus();
    return null;
  }
  return n;
}

type RoomInfo = { roomId: string; clients: number; maxClients: number; name: string; summary?: string };
let roomsTimer = 0;
let publicRooms: RoomInfo[] = [];

function syncQuick() {
  const open = publicRooms.filter((r) => r.clients < r.maxClients);
  const best = open.sort((a, b) => b.clients - a.clients)[0];
  $("quickHint").textContent = best ? `Rejoint « ${best.name} » (${best.clients}/${best.maxClients})` : "Crée une partie publique";
}

async function refreshRooms() {
  try {
    const res = await fetch("/api/rooms");
    const rooms: RoomInfo[] = await res.json();
    publicRooms = rooms;
    syncQuick();
    $("roomsCount").textContent = rooms.length ? (() => { const n = rooms.reduce((a, r) => a + r.clients, 0); return `${n} joueur${n > 1 ? "s" : ""} en ligne`; })() : "";
    if (!rooms.length) {
      roomList.innerHTML = `<li class="empty">Aucune partie publique pour l'instant.<br>Crée la tienne ou clique sur « Jouer maintenant ».</li>`;
      return;
    }
    roomList.replaceChildren(...rooms.map((r) => {
      const li = document.createElement("li");
      const info = document.createElement("span");
      info.className = "rinfo";
      const name = document.createElement("span");
      name.className = "rname";
      name.textContent = r.name;
      const sum = document.createElement("span");
      sum.className = "rsum";
      sum.textContent = r.summary ?? "";
      info.append(name, sum);
      const count = document.createElement("span");
      count.className = "rcount";
      count.innerHTML = `${r.clients}/${r.maxClients}<span class="bar"><i style="width:${(r.clients / r.maxClients) * 100}%"></i></span>`;
      li.classList.toggle("full", r.clients >= r.maxClients);
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.textContent = r.clients >= r.maxClients ? "Pleine" : "Rejoindre";
      btn.disabled = r.clients >= r.maxClients;
      btn.onclick = () => join(() => client.joinById(r.roomId, { name: playerName()! } satisfies JoinOptions), btn);
      const watch = document.createElement("button");
      watch.className = "btn ghost";
      watch.textContent = "Regarder";
      watch.title = "Rejoindre en spectateur (caméra libre)";
      watch.onclick = () => join(() => client.joinById(r.roomId, { name: playerName()!, spectator: true } satisfies JoinOptions), watch);
      li.append(info, count, watch, btn);
      return li;
    }));
  } catch {
    roomList.innerHTML = `<li class="empty">Serveur injoignable…</li>`;
  }
}

function showLobby(error = "") {
  lobby.classList.remove("hidden");
  pause.classList.add("hidden");
  connecting.classList.add("hidden");
  lobbyError.textContent = error;
  renderHistory();
  picker.refresh();
  showInvite();
  refreshRooms();
  clearInterval(roomsTimer);
  roomsTimer = window.setInterval(refreshRooms, 3000);
}

function createRoom(btn: HTMLElement, opts: { isPublic: boolean; settings: GameSettings; roomName?: string }) {
  const name = playerName();
  if (!name) return;
  join(() => client.create(ROOM_NAME, {
    name,
    roomName: opts.roomName || `La partie de ${name}`,
    isPublic: opts.isPublic,
    settings: opts.settings,
  } satisfies JoinOptions), btn);
}

$("createBtn").addEventListener("click", (e) => createRoom(e.currentTarget as HTMLElement, {
  isPublic, settings: readSettingsForm(createSettings), roomName: roomNameInput.value.trim(),
}));

// Quick play: the fullest public room with a free slot, otherwise a new public room with the default rules.
$("quickBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget as HTMLElement;
  if (!playerName()) return;
  await refreshRooms();
  const best = publicRooms.filter((r) => r.clients < r.maxClients).sort((a, b) => b.clients - a.clients)[0];
  if (best) join(() => client.joinById(best.roomId, { name: playerName()! } satisfies JoinOptions), btn);
  else createRoom(btn, { isPublic: true, settings: PRESETS[0].settings });
});

$("watchInviteBtn").addEventListener("click", (e) => {
  const name = playerName();
  if (!name || !inviteId) return;
  const id = inviteId;
  join(() => client.joinById(id, { name, spectator: true } satisfies JoinOptions), e.currentTarget as HTMLElement);
});

$("joinInviteBtn").addEventListener("click", (e) => {
  const name = playerName();
  if (!name || !inviteId) return;
  const id = inviteId;
  join(() => client.joinById(id, { name } satisfies JoinOptions), e.currentTarget as HTMLElement);
});

// Paste a link (…/?r=ID) or a bare room id.
$("codeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const raw = $<HTMLInputElement>("codeInput").value.trim();
  if (!raw) return;
  let id = raw;
  try { id = new URL(raw).searchParams.get("r") ?? raw; } catch { /* not a URL */ }
  id = id.replace(/[^A-Za-z0-9_-]/g, "");
  if (!id || !playerName()) return;
  join(() => client.joinById(id, { name: playerName()! } satisfies JoinOptions), (e.target as HTMLFormElement).querySelector("button")!);
});

nameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") (inviteId ? $("joinInviteBtn") : $("quickBtn")).click();
});

// ---------------------------------------------------------------------- game

let game: Game | null = null;
let room: Room | null = null;

let joining = false;
async function join(fn: () => Promise<Room>, btn?: HTMLElement) {
  if (!playerName() || joining) return;
  joining = true;
  sfx.unlock();
  lobbyError.textContent = "";
  btn?.classList.add("loading");
  connecting.classList.remove("hidden");
  try {
    [room] = await Promise.all([fn(), weaponAssetsReady]); // weapon models: separate chunk, fetched at startup
  } catch (e) {
    joining = false;
    btn?.classList.remove("loading");
    connecting.classList.add("hidden");
    const msg = e instanceof Error ? e.message : String(e);
    lobbyError.textContent = /not found|introuvable|locked|full/i.test(msg)
      ? "Cette partie n'existe plus ou est pleine."
      : `Impossible de rejoindre : ${msg}`;
    return;
  }
  joining = false;
  btn?.classList.remove("loading");
  clearInterval(roomsTimer);
  connecting.classList.add("hidden");
  lobby.classList.add("hidden");
  const keep = new URLSearchParams(location.search);
  const amb = keep.get("amb"); // testing: force the ambiance (see ambiance.ts)
  history.replaceState(null, "", `/?r=${room.roomId}${keep.has("debug") ? "&debug" : ""}${amb ? `&amb=${encodeURIComponent(amb)}` : ""}`);
  $<HTMLInputElement>("inviteLink").value = `${location.origin}/?r=${room.roomId}`;

  $("pauseRoom").textContent = "";
  game = new Game(canvas, room, settings, sfx, (paused) => setPaused(paused));
  if (new URLSearchParams(location.search).has("debug") || import.meta.env.DEV) (window as any).__game = game;
  setPaused(true, "Prêt ?");

  room.onLeave((code) => {
    if (!room) return;
    room = null;
    game?.dispose();
    game = null;
    history.replaceState(null, "", "/");
    inviteId = null;
    showLobby(code === 1000 || code === 4000 ? "" : "Connexion au serveur perdue.");
  });
}

// ---------------------------------------------------------------------- pause

let pauseTimer = 0;
let quitArmed = 0;

function setPaused(paused: boolean, title = "En pause") {
  pause.classList.toggle("hidden", !paused);
  clearInterval(pauseTimer);
  disarmQuit();
  if (!paused) return;
  $("pauseTitle").textContent = title;
  $("pauseHint").classList.remove("flash");
  $("pauseHint").innerHTML = "Clique n'importe où ou appuie sur <kbd>Entrée</kbd> pour reprendre";
  renderPause();
  pauseTimer = window.setInterval(renderPause, 1000);
}

function renderPause() {
  if (!game || !room) return;
  const players = game.pausePlayers();
  const killTarget = game.killTarget; // "Une seule arme" mode: no ladder position to show
  const st = room.state as { name?: string };
  $("pauseRoom").textContent = `${st.name || "Partie"} · ${players.filter((p) => !p.dummy).length} joueur${players.filter((p) => !p.dummy).length > 1 ? "s" : ""}`;
  $("ownerBtn").classList.toggle("hidden", !game.isOwner);
  $("specBtn").textContent = game.isSpectator ? "Revenir en jeu" : "Passer spectateur";
  const list = $("pausePlayers");
  list.replaceChildren(...players.map((p) => {
    const li = document.createElement("li");
    li.classList.toggle("me", p.me);
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = PLAYER_COLORS[p.color % PLAYER_COLORS.length];
    const n = document.createElement("span");
    n.className = "pn";
    n.textContent = p.name + (p.me ? " (toi)" : "");
    const w = document.createElement("span");
    w.className = "pw";
    w.textContent = killTarget ? `${Math.min(p.kills, killTarget)}/${killTarget} kills` : `${p.level + 1}. ${WEAPONS[p.weapon]?.name ?? "?"} · ${p.kills} kills`;
    li.append(dot, n);
    if (p.owner) { const c = document.createElement("span"); c.className = "crown"; c.title = "Créateur"; c.textContent = "👑"; li.append(c); }
    li.append(w);
    return li;
  }));
}

async function resume() {
  if (!game) return;
  const ok = await game.lock();
  if (!ok) flashHint("Le navigateur bloque la souris une seconde après Échap : reclique dans un instant.");
}

function flashHint(html: string) {
  const h = $("pauseHint");
  h.innerHTML = html;
  h.classList.remove("flash");
  void h.offsetWidth;
  h.classList.add("flash");
}

$("resumeBtn").addEventListener("click", resume);
// click on the dimmed backdrop (outside the card) resumes too
pause.addEventListener("click", (e) => { if (e.target === pause) resume(); });

document.addEventListener("keydown", (e) => {
  if (pause.classList.contains("hidden") || !game) return;
  const t = e.target as HTMLElement;
  const typing = t instanceof HTMLInputElement && t.type !== "range";
  if ((e.key === "Enter" || (e.code === "Space" && !typing)) && !(t instanceof HTMLButtonElement)) {
    e.preventDefault();
    resume();
  } else if (e.key === "Escape") {
    // Browsers don't let Échap re-capture the mouse (it is reserved to *release* it).
    flashHint("Échap ne peut pas reprendre la souris : clique ou appuie sur <kbd>Entrée</kbd>");
  }
});

document.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll<HTMLElement>(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.dataset.panel !== b.dataset.tab));
}));

$("ownerBtn").addEventListener("click", () => game?.openOwnerMenu());
$("specBtn").addEventListener("click", async () => {
  if (!game) return;
  if (game.isSpectator) game.leaveSpectator();
  else game.enterSpectator();
  await resume();
});

function disarmQuit() {
  clearTimeout(quitArmed);
  quitArmed = 0;
  $("quitBtn").classList.remove("confirm");
  $("quitBtn").textContent = "Quitter la partie";
}

$("copyBtn").addEventListener("click", async () => {
  const input = $<HTMLInputElement>("inviteLink");
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand("copy");
  }
  $("copyBtn").textContent = "Copié ✓";
  setTimeout(() => ($("copyBtn").textContent = "Copier le lien"), 1500);
});

$("quitBtn").addEventListener("click", async () => {
  if (!quitArmed) {
    $("quitBtn").classList.add("confirm");
    $("quitBtn").textContent = "Confirmer : quitter ?";
    quitArmed = window.setTimeout(disarmQuit, 3000);
    return;
  }
  disarmQuit();
  const r = room;
  room = null;
  game?.dispose();
  game = null;
  history.replaceState(null, "", "/");
  inviteId = null;
  showLobby();
  await r?.leave(true);
});

showLobby();
