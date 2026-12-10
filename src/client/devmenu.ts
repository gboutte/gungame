// F2 dev menu: testing options, only usable by the room owner (the server checks it too).
import type { Room } from "@colyseus/sdk";
import { WEAPONS } from "../shared/weapons";
import type { DevAction } from "../shared/protocol";
import { DEFAULT_MOVE, MOVE_KEYS, MOVE_LIMITS, type MoveParams } from "../shared/movement";

export interface DevView {
  closeSpawn: boolean; infiniteAmmo: boolean; fastRespawn: boolean;
  god: boolean; level: number; dummies: number; alive: boolean;
  move: MoveParams;
}

const fmt = (v: number) => String(+v.toFixed(2)).replace(".", ",");

type Toggle = "closeSpawn" | "infiniteAmmo" | "fastRespawn" | "god";

const TOGGLES: { key: Toggle; label: string; hint: string }[] = [
  { key: "closeSpawn", label: "Spawn proche", hint: "Tout le monde réapparaît autour du centre" },
  { key: "infiniteAmmo", label: "Munitions infinies", hint: "Pour tout le monde" },
  { key: "fastRespawn", label: "Réapparition rapide", hint: "0,8 s au lieu de 3 s" },
  { key: "god", label: "Invincible (moi)", hint: "Tu ne prends plus de dégâts" },
];

export class DevMenu {
  open = false;
  private el: HTMLDivElement;
  private last = "";

  constructor(private room: Room, private onClose: () => void) {
    this.el = document.createElement("div");
    this.el.id = "devmenu";
    this.el.className = "hidden";
    document.body.appendChild(this.el);
    this.el.addEventListener("click", (e) => this.onClick(e));
    // sliders: live label while dragging, sent on release
    this.el.addEventListener("input", (e) => {
      const i = e.target as HTMLInputElement;
      if (i.dataset.move) i.closest(".slider")!.querySelector("output")!.textContent = fmt(Number(i.value));
    });
    this.el.addEventListener("change", (e) => {
      const i = e.target as HTMLInputElement;
      if (i.dataset.move) this.send({ action: "move", key: i.dataset.move, value: Number(i.value) });
    });
  }

  setOpen(open: boolean) {
    this.open = open;
    this.el.classList.toggle("hidden", !open);
    this.last = "";
  }

  private send(m: DevAction) {
    this.room.send("dev", m);
  }

  private onClick(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-a]");
    if (!b) return;
    const a = b.dataset.a!;
    if (a === "close") { this.onClose(); return; }
    if (a === "toggle") this.send({ action: b.dataset.k as Toggle, value: b.dataset.on !== "1" });
    else if (a === "level") this.send({ action: "setLevel", value: Number(b.dataset.v) });
    else if (a === "moveReset") this.send({ action: "moveReset" });
    else this.send({ action: a as "addDummy" | "removeDummies" | "bringAll" | "respawnMe" | "restart" });
  }

  update(v: DevView) {
    if (!this.open) return;
    const key = JSON.stringify(v);
    if (key === this.last) return;
    this.last = key;
    this.el.innerHTML = `
      <header><h3>Menu dev</h3><button class="btn" data-a="close">Fermer (F2)</button></header>
      <p class="sub">Réservé au créateur de la partie. Tout le monde est prévenu des changements.</p>
      <h4>Options</h4>
      <div class="toggles">${TOGGLES.map((t) => `
        <button class="tog${v[t.key] ? " on" : ""}" data-a="toggle" data-k="${t.key}" data-on="${v[t.key] ? 1 : 0}">
          <i></i><span><b>${t.label}</b><small>${t.hint}</small></span>
        </button>`).join("")}
      </div>
      <h4>Mon arme</h4>
      <div class="levels">${WEAPONS.map((w, i) => `
        <button class="btn${i === v.level ? " primary" : ""}" data-a="level" data-v="${i}">${i + 1}. ${w.name}</button>`).join("")}
      </div>
      <h4>Déplacements <small>(appliqués à tous, en direct)</small></h4>
      <div class="sliders">${MOVE_KEYS.map((k) => {
        const l = MOVE_LIMITS[k];
        const changed = Math.abs(v.move[k] - DEFAULT_MOVE[k]) > 1e-4;
        return `<label class="slider${changed ? " changed" : ""}" title="Défaut : ${fmt(DEFAULT_MOVE[k])}">
          <span>${l.label}</span>
          <input type="range" data-move="${k}" min="${l.min}" max="${l.max}" step="${l.step}" value="${v.move[k]}">
          <output>${fmt(v.move[k])}</output>
        </label>`;
      }).join("")}
      </div>
      <button class="btn" data-a="moveReset">Remettre les déplacements par défaut</button>
      <h4>Actions</h4>
      <div class="actions">
        <button class="btn" data-a="addDummy" ${v.dummies >= 6 ? "disabled" : ""}>Ajouter un mannequin <small>(devant moi, ${v.dummies}/6)</small></button>
        <button class="btn" data-a="removeDummies" ${v.dummies ? "" : "disabled"}>Retirer les mannequins</button>
        <button class="btn" data-a="bringAll" ${v.alive ? "" : "disabled"}>Téléporter tout le monde vers moi</button>
        <button class="btn" data-a="respawnMe">Réapparaître</button>
        <button class="btn danger" data-a="restart">Relancer la partie</button>
      </div>`;
  }

  dispose() {
    this.el.remove();
  }
}
