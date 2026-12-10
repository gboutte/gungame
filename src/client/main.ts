import { Client, type Room } from "@colyseus/sdk";
import { ROOM_NAME } from "../shared/constants";
import type { JoinOptions } from "../shared/protocol";
import { Game, type Settings } from "./game";
import { Sfx } from "./audio";
import { renderSettingsForm, readSettingsForm, setFeatures } from "./settingsForm";
import { NO_FEATURES, type Features } from "../shared/features";
import { sanitizeSettings } from "../shared/settings";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const endpoint = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:2567` : location.origin;
const client = new Client(endpoint);
const sfx = new Sfx();

const canvas = $<HTMLCanvasElement>("game");
const lobby = $("lobby");
const pause = $("pause");
const connecting = $("connecting");
const nameInput = $<HTMLInputElement>("nameInput");
const roomNameInput = $<HTMLInputElement>("roomNameInput");
const publicToggle = $<HTMLInputElement>("publicToggle");
const roomList = $("roomList");
const lobbyError = $("lobbyError");
const inviteBox = $("inviteBox");

// ------------------------------------------------------------------ settings

const SETTINGS_KEY = "gungame.settings";
const settings: Settings = { sens: 1, volume: 0.6, fov: 95, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
sfx.volume = settings.volume;

function bindSlider(id: string, valId: string, key: keyof Settings, fmt: (v: number) => string) {
  const s = $<HTMLInputElement>(id);
  const v = $(valId);
  s.value = String(settings[key]);
  v.textContent = fmt(settings[key]);
  s.addEventListener("input", () => {
    settings[key] = Number(s.value);
    v.textContent = fmt(settings[key]);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    game?.applySettings(settings);
  });
}
bindSlider("sensSlider", "sensVal", "sens", (v) => v.toFixed(2));
bindSlider("volSlider", "volVal", "volume", (v) => `${Math.round(v * 100)}%`);
bindSlider("fovSlider", "fovVal", "fov", (v) => `${v}°`);

// --------------------------------------------------------------------- lobby

const createSettings = $("createSettings");
const MATCH_KEY = "gungame.match";
const renderCreateSettings = () =>
  createSettings.innerHTML = renderSettingsForm(sanitizeSettings(JSON.parse(localStorage.getItem(MATCH_KEY) || "{}")));
renderCreateSettings();
// Feature flags: re-render once known, to show the options they unlock.
fetch("/api/features")
  .then((r) => r.json())
  .then((f: Partial<Features>) => {
    const next = { ...NO_FEATURES, ...f };
    setFeatures(next);
    if (Object.values(next).some(Boolean)) renderCreateSettings();
  })
  .catch(() => { /* no flags */ });
createSettings.addEventListener("change", () => localStorage.setItem(MATCH_KEY, JSON.stringify(readSettingsForm(createSettings))));

nameInput.value = localStorage.getItem("gungame.name") || "";
nameInput.addEventListener("input", () => localStorage.setItem("gungame.name", nameInput.value.trim()));

const inviteId = new URLSearchParams(location.search).get("r");
if (inviteId) inviteBox.classList.remove("hidden");

function playerName(): string | null {
  const n = nameInput.value.trim();
  if (!n) {
    lobbyError.textContent = "Choisis un pseudo d'abord.";
    nameInput.focus();
    return null;
  }
  return n;
}

let roomsTimer = 0;
async function refreshRooms() {
  try {
    const res = await fetch("/api/rooms");
    const rooms: { roomId: string; clients: number; maxClients: number; name: string; summary?: string }[] = await res.json();
    if (!rooms.length) {
      roomList.innerHTML = `<li class="empty">Aucune partie publique. Crée la tienne !</li>`;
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
      count.textContent = `${r.clients}/${r.maxClients}`;
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.textContent = "Rejoindre";
      btn.disabled = r.clients >= r.maxClients;
      btn.onclick = () => join(() => client.joinById(r.roomId, { name: playerName()! } satisfies JoinOptions));
      li.append(info, count, btn);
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
  refreshRooms();
  clearInterval(roomsTimer);
  roomsTimer = window.setInterval(refreshRooms, 3000);
}

$("createBtn").addEventListener("click", () => {
  const name = playerName();
  if (!name) return;
  join(() => client.create(ROOM_NAME, {
    name,
    roomName: roomNameInput.value.trim() || `La partie de ${name}`,
    isPublic: publicToggle.checked,
    settings: readSettingsForm(createSettings),
  } satisfies JoinOptions));
});

$("joinInviteBtn").addEventListener("click", () => {
  const name = playerName();
  if (!name || !inviteId) return;
  join(() => client.joinById(inviteId, { name } satisfies JoinOptions));
});

nameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") (inviteId ? $("joinInviteBtn") : $("createBtn")).click();
});

// ---------------------------------------------------------------------- game

let game: Game | null = null;
let room: Room | null = null;

async function join(fn: () => Promise<Room>) {
  if (!playerName()) return;
  sfx.unlock();
  lobbyError.textContent = "";
  connecting.classList.remove("hidden");
  try {
    room = await fn();
  } catch (e) {
    connecting.classList.add("hidden");
    const msg = e instanceof Error ? e.message : String(e);
    lobbyError.textContent = /not found|introuvable|locked|full/i.test(msg)
      ? "Cette partie n'existe plus ou est pleine."
      : `Impossible de rejoindre : ${msg}`;
    return;
  }
  clearInterval(roomsTimer);
  connecting.classList.add("hidden");
  lobby.classList.add("hidden");
  history.replaceState(null, "", `/?r=${room.roomId}${location.search.includes("debug") ? "&debug" : ""}`);
  $<HTMLInputElement>("inviteLink").value = `${location.origin}/?r=${room.roomId}`;

  game = new Game(canvas, room, settings, sfx, (paused) => {
    pause.classList.toggle("hidden", !paused);
  });
  if (new URLSearchParams(location.search).has("debug") || import.meta.env.DEV) (window as any).__game = game;
  pause.classList.remove("hidden");
  $("pauseTitle").textContent = "Prêt ?";

  room.onLeave((code) => {
    if (!room) return;
    room = null;
    game?.dispose();
    game = null;
    history.replaceState(null, "", "/");
    showLobby(code === 1000 || code === 4000 ? "" : "Connexion au serveur perdue.");
  });
}

$("resumeBtn").addEventListener("click", () => {
  $("pauseTitle").textContent = "En pause";
  game?.lock();
});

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
  const r = room;
  room = null;
  game?.dispose();
  game = null;
  history.replaceState(null, "", "/");
  showLobby();
  await r?.leave(true);
});

showLobby();
