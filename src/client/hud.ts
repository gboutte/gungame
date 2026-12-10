// DOM HUD. Writes only when values change, to keep layout work out of the frame loop.
import { WEAPONS, LAST_LEVEL } from "../shared/weapons";
import { PLAYER_COLORS } from "../shared/constants";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface ScoreRow { id: string; name: string; color: number; level: number; kills: number; deaths: number; alive: boolean }

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export class Hud {
  private el = {
    hud: $("hud"), crosshair: $("crosshair"), hitmarker: $("hitmarker"), scope: $("scope"),
    vignette: $("vignette"), dmgDir: $("dmgDir"), killfeed: $("killfeed"), toast: $("toast"),
    ladder: $("ladder"), hpFill: $("hpFill"), hpText: $("hpText"), weaponName: $("weaponName"),
    ammoText: $("ammoText"), protected: $("protected"), deathScreen: $("deathScreen"),
    deathBy: $("deathBy"), respawnIn: $("respawnIn"), scoreboard: $("scoreboard"), sbBody: $("sbBody"),
    endScreen: $("endScreen"), winnerName: $("winnerName"), podium: $("podium"), restartIn: $("restartIn"),
  };
  private last: Record<string, unknown> = {};
  private hitTimer = 0;
  private toastTimer = 0;
  private vignette = 0;

  constructor() {
    this.el.ladder.innerHTML = WEAPONS.map((w, i) =>
      `<div class="step${i === LAST_LEVEL ? " last" : ""}" data-i="${i}">${i === LAST_LEVEL ? "🔪" : i + 1}</div>`,
    ).join("");
  }

  private changed(key: string, v: unknown): boolean {
    if (this.last[key] === v) return false;
    this.last[key] = v;
    return true;
  }

  show(v: boolean) { this.el.hud.classList.toggle("hidden", !v); }

  setHp(hp: number) {
    if (!this.changed("hp", hp)) return;
    this.el.hpText.textContent = String(hp);
    this.el.hpFill.style.width = hp + "%";
    this.el.hpFill.style.background = hp > 60 ? "var(--ok)" : hp > 30 ? "var(--accent)" : "var(--accent2)";
  }

  setWeapon(level: number) {
    if (!this.changed("lvl", level)) return;
    const w = WEAPONS[level];
    this.el.weaponName.textContent = `${w.name} · ${level + 1}/${WEAPONS.length}`;
    this.el.crosshair.classList.toggle("knife", !!w.melee);
    this.el.ladder.querySelectorAll<HTMLElement>(".step").forEach((s, i) => {
      s.classList.toggle("done", i < level);
      s.classList.toggle("cur", i === level);
      if (i === level) s.textContent = i === LAST_LEVEL ? "🔪 Couteau" : `${i + 1}. ${w.name}`;
      else s.textContent = i === LAST_LEVEL ? "🔪" : String(i + 1);
    });
  }

  setAmmo(ammo: number, mag: number, reloading: boolean) {
    const key = `${ammo}/${mag}/${reloading}`;
    if (!this.changed("ammo", key)) return;
    this.el.ammoText.textContent = mag === 0 ? "∞" : reloading ? "Rechargement…" : `${ammo} / ${mag}`;
    this.el.ammoText.classList.toggle("low", mag > 0 && !reloading && ammo <= Math.ceil(mag * 0.25));
  }

  setSpread(px: number) {
    const v = Math.round(px);
    if (!this.changed("spread", v)) return;
    this.el.crosshair.style.setProperty("--gap", `${v}px`);
  }

  setScope(on: boolean) {
    if (!this.changed("scope", on)) return;
    this.el.scope.classList.toggle("hidden", !on);
    this.el.crosshair.style.visibility = on ? "hidden" : "";
  }

  setProtected(on: boolean) {
    if (this.changed("prot", on)) this.el.protected.classList.toggle("hidden", !on);
  }

  hitmarker(kill: boolean) {
    const h = this.el.hitmarker;
    h.classList.toggle("kill", kill);
    h.classList.add("show");
    clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => h.classList.remove("show"), kill ? 260 : 110);
  }

  damage(angle: number) {
    this.vignette = 1;
    const arc = document.createElement("div");
    arc.className = "arc";
    arc.style.transform = `rotate(${angle}rad)`;
    this.el.dmgDir.appendChild(arc);
    setTimeout(() => arc.remove(), 1000);
  }

  tick(dt: number, hp: number) {
    this.vignette = Math.max(hp < 35 ? 0.35 : 0, this.vignette - dt * 2);
    const v = Math.round(this.vignette * 100) / 100;
    if (this.changed("vig", v)) this.el.vignette.style.opacity = String(v);
  }

  killfeed(killer: string, victim: string, weapon: number, head: boolean, involvesMe: boolean) {
    const row = document.createElement("div");
    row.className = "kf" + (involvesMe ? " me" : "");
    row.innerHTML = `<span>${esc(killer)}</span><span class="w">[${esc(WEAPONS[weapon]?.name ?? "?")}]</span>${head ? '<span class="hs">TÊTE</span>' : ""}<span>${esc(victim)}</span>`;
    this.el.killfeed.prepend(row);
    while (this.el.killfeed.children.length > 5) this.el.killfeed.lastChild?.remove();
    setTimeout(() => row.remove(), 6000);
  }

  setDevBadge(text: string) {
    if (!this.changed("dev", text)) return;
    let el = document.getElementById("devBadge");
    if (!el) {
      el = document.createElement("div");
      el.id = "devBadge";
      this.el.hud.appendChild(el);
    }
    el.textContent = text ? `DEV · ${text}` : "";
    el.classList.toggle("hidden", !text);
  }

  devlog(by: string, text: string) {
    const row = document.createElement("div");
    row.className = "kf dev";
    row.innerHTML = `<span class="w">[dev]</span><span>${esc(by)}</span><span class="w">${esc(text)}</span>`;
    this.el.killfeed.prepend(row);
    while (this.el.killfeed.children.length > 5) this.el.killfeed.lastChild?.remove();
    setTimeout(() => row.remove(), 5000);
  }

  toast(title: string, sub = "") {
    this.el.toast.innerHTML = esc(title) + (sub ? `<small>${esc(sub)}</small>` : "");
    this.el.toast.classList.add("show");
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.el.toast.classList.remove("show"), 2000);
  }

  death(show: boolean, by = "", respawnSec = 0) {
    this.el.deathScreen.classList.toggle("hidden", !show);
    if (!show) return;
    if (this.changed("deathBy", by)) this.el.deathBy.textContent = by ? `par ${by}` : "";
    const txt = respawnSec > 0 ? `Réapparition dans ${respawnSec}…` : "Réapparition…";
    if (this.changed("respawn", txt)) this.el.respawnIn.textContent = txt;
  }

  scoreboard(show: boolean, rows: ScoreRow[], meId: string) {
    this.el.scoreboard.classList.toggle("hidden", !show);
    if (!show) return;
    const html = rows.map((r) =>
      `<tr class="${r.id === meId ? "me" : ""}${r.alive ? "" : " dead"}"><td><span class="dot" style="background:${PLAYER_COLORS[r.color % PLAYER_COLORS.length]}"></span></td><td>${esc(r.name)}</td><td>${r.level + 1}. ${esc(WEAPONS[r.level].name)}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`,
    ).join("");
    if (this.changed("sb", html)) this.el.sbBody.innerHTML = html;
  }

  end(show: boolean, winner = "", rows: ScoreRow[] = [], restartSec = 0) {
    this.el.endScreen.classList.toggle("hidden", !show);
    if (!show) { this.last.endKey = undefined; return; }
    const key = winner + rows.map((r) => r.id).join();
    if (this.changed("endKey", key)) {
      this.el.winnerName.textContent = winner;
      const top = rows.slice(0, 3);
      const order = [top[1], top[0], top[2]];
      const cls = ["p2", "p1", "p3"];
      const num = ["2", "1", "3"];
      this.el.podium.innerHTML = order.map((r, i) => r ? `<div class="pod ${cls[i]}"><div class="pname">${esc(r.name)}</div><div class="pstats">${r.kills} kills · ${r.deaths} morts</div><div class="bar">${num[i]}</div></div>` : "").join("");
    }
    const txt = `Nouvelle partie dans ${restartSec}…`;
    if (this.changed("restart", txt)) this.el.restartIn.textContent = txt;
  }
}
