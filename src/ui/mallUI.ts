import type {
  FloorId,
  GMCheatsState,
  InputState,
  PlayerProgress,
  RaidQuest,
  WeaponDef,
  ZoneId,
} from "../types";
import { WINGS } from "../world/CircularMallWorld";
import { BRAND_FREE_CONTROLS } from "../input/controllerInput";
import type { ZombieEntity } from "../entities/zombieSystem";

export type UIMode = "start" | "playing" | "pause" | "map" | "raids" | "gm";

export interface MallUICallbacks {
  onStartNewGame: () => void;
  onLoadSlot: (slot: "autosave" | "manual") => void;
  onSaveManual: () => void;
  onToggleMute: () => boolean;
  onUIScaleChange: (scale: 100 | 125 | 150) => void;
  onGMCheatToggle: (key: keyof GMCheatsState) => void;
  onGMSpawnWeapon: () => void;
  onGMTeleport: (zone: ZoneId, floor: FloorId) => void;
  onGMSpawnWave: () => void;
  onGMSpawnBoss: () => void;
  onGMCycleLighting: () => string;
}

const GM_AUTHORIZED_PLAYER = "sandro_walder";
const SCALES: (100 | 125 | 150)[] = [100, 125, 150];

/**
 * 100% Zero-Touch, Brand-Free Controller-Navigable Christmas Mall UI.
 * GM Cheats submenu is strictly locked to playerId === "sandro_walder".
 */
export class MallUI {
  private readonly root: HTMLElement;
  private readonly cb: MallUICallbacks;

  public mode: UIMode = "start";
  public uiScale: 100 | 125 | 150 = 100;
  public playerId = GM_AUTHORIZED_PLAYER;
  public mapFloor: FloorId = "EG";
  public lightingLabel = "Warm Festive";

  private menuIndex = 0;
  private gmTeleportIndex = 0;
  private toastText = "";
  private toastTimer = 0;

  private readonly hudEl: HTMLDivElement;
  private readonly overlayEl: HTMLDivElement;
  private readonly wheelEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly styleEl: HTMLStyleElement;

  private lastOverlaySignature = "";
  private minimapCanvas: HTMLCanvasElement | null = null;

  constructor(root: HTMLElement, callbacks: MallUICallbacks) {
    this.root = root;
    this.cb = callbacks;

    this.styleEl = document.createElement("style");
    this.styleEl.textContent = `
      #ui-root { --ui-scale: 1; font-size: calc(14px * var(--ui-scale)); }
      .wm-hud { position: absolute; inset: 0; pointer-events: none; padding: 18px 22px; display: flex; flex-direction: column; justify-content: space-between; }
      .wm-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
      .wm-row-bottom { align-items: flex-end; }
      .wm-card {
        background: linear-gradient(145deg, rgba(16, 12, 18, 0.84), rgba(28, 18, 22, 0.78));
        border: 1px solid rgba(245, 197, 66, 0.38);
        border-radius: 10px;
        padding: 10px 14px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(6px);
      }
      .wm-bar-track { width: 100%; height: 10px; background: rgba(255,255,255,0.12); border-radius: 6px; overflow: hidden; margin-top: 4px; }
      .wm-bar-fill { height: 100%; transition: width 80ms linear; }
      .wm-badge {
        display: inline-block; padding: 2px 7px; border-radius: 5px;
        font-size: 0.78em; font-weight: 700; letter-spacing: 0.04em;
        background: rgba(245, 197, 66, 0.2); border: 1px solid rgba(245, 197, 66, 0.55); color: #ffe39b;
      }
      .wm-key {
        display: inline-block; padding: 1px 6px; border-radius: 4px;
        font-size: 0.76em; font-weight: 700; background: rgba(255,255,255,0.14);
        border: 1px solid rgba(255,255,255,0.3); color: #fff; margin-right: 4px;
      }
      .wm-overlay {
        position: absolute; inset: 0; pointer-events: none;
        display: flex; align-items: center; justify-content: center;
        background: radial-gradient(circle at 50% 35%, rgba(28, 14, 18, 0.58), rgba(8, 7, 12, 0.86));
      }
      .wm-panel {
        width: min(680px, 88vw); max-height: 86vh; overflow: hidden;
        background: linear-gradient(160deg, rgba(20, 14, 18, 0.94), rgba(14, 12, 20, 0.95));
        border: 1.5px solid rgba(245, 197, 66, 0.55);
        border-radius: 14px; padding: 22px 26px;
        box-shadow: 0 22px 60px rgba(0, 0, 0, 0.7);
      }
      .wm-title {
        font-size: 1.85em; font-weight: 900; letter-spacing: 0.04em;
        background: linear-gradient(90deg, #ffe8a3, #f5c542, #ff6b6b);
        -webkit-background-clip: text; -webkit-text-fill-color: transparent;
      }
      .wm-subtitle { font-size: 0.88em; color: #d8cfc4; margin-top: 3px; margin-bottom: 14px; }
      .wm-menu-list { display: flex; flex-direction: column; gap: 7px; margin: 12px 0; }
      .wm-menu-item {
        display: flex; justify-content: space-between; align-items: center;
        padding: 9px 14px; border-radius: 8px;
        background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.1);
        color: #efe7dc; font-weight: 600;
      }
      .wm-menu-item.active {
        background: linear-gradient(90deg, rgba(196, 30, 58, 0.45), rgba(245, 197, 66, 0.25));
        border-color: #f5c542; color: #ffffff; transform: translateX(4px);
      }
      .wm-controls-grid {
        display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 14px;
        margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.12);
        font-size: 0.82em; color: #d6cdc2;
      }
      .wm-toast {
        position: absolute; top: 76px; left: 50%; transform: translateX(-50%);
        background: rgba(18, 14, 20, 0.92); border: 1px solid #f5c542;
        color: #ffe8a3; padding: 8px 18px; border-radius: 999px;
        font-weight: 700; letter-spacing: 0.03em; display: none;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
      }
      .wm-wheel {
        position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
        background: rgba(14, 12, 18, 0.9); border: 1.5px solid #f5c542;
        border-radius: 14px; padding: 14px 18px; min-width: 340px; display: none;
      }
    `;
    document.head.appendChild(this.styleEl);

    this.hudEl = document.createElement("div");
    this.hudEl.className = "wm-hud";
    this.overlayEl = document.createElement("div");
    this.overlayEl.className = "wm-overlay";
    this.wheelEl = document.createElement("div");
    this.wheelEl.className = "wm-wheel";
    this.toastEl = document.createElement("div");
    this.toastEl.className = "wm-toast";

    this.root.appendChild(this.hudEl);
    this.root.appendChild(this.overlayEl);
    this.root.appendChild(this.wheelEl);
    this.root.appendChild(this.toastEl);
    this.applyScale(100);
  }

  public isGMAuthorized(): boolean {
    return this.playerId === GM_AUTHORIZED_PLAYER;
  }

  public setPlayerId(id: string): void {
    this.playerId = id;
    if (!this.isGMAuthorized() && this.mode === "gm") {
      this.mode = "playing";
    }
    this.lastOverlaySignature = "";
  }

  public applyScale(scale: 100 | 125 | 150): void {
    this.uiScale = scale;
    this.root.style.setProperty("--ui-scale", String(scale / 100));
  }

  public clearToast(): void {
    this.toastTimer = 0;
    this.toastEl.style.display = "none";
  }

  public showToast(text: string, duration = 2.6): void {
    this.toastText = text;
    this.toastTimer = duration;
    this.toastEl.textContent = text;
    this.toastEl.style.display = "block";
  }

  public tryOpenGM(): boolean {
    if (!this.isGMAuthorized()) {
      this.showToast("GM-Menü gesperrt (nur sandro_walder)");
      return false;
    }
    this.mode = this.mode === "gm" ? "playing" : "gm";
    this.menuIndex = 0;
    this.lastOverlaySignature = "";
    return this.mode === "gm";
  }

  public setMode(m: UIMode): boolean {
    if (m === "gm" && !this.isGMAuthorized()) {
      return false;
    }
    this.mode = m;
    this.menuIndex = 0;
    this.lastOverlaySignature = "";
    return true;
  }

  private getMenuLength(hasAutosave: boolean, hasManual: boolean): number {
    if (this.mode === "start") return 4;
    if (this.mode === "pause") return this.isGMAuthorized() ? 7 : 6;
    if (this.mode === "gm") return 10;
    return 0;
  }

  public handleInput(
    input: InputState,
    hasAutosave: boolean,
    hasManual: boolean,
    cheats: GMCheatsState,
    onMenuSound: (confirm: boolean) => void
  ): void {
    if (input.gmTogglePressed && this.mode !== "start") {
      if (this.tryOpenGM()) onMenuSound(true);
      return;
    }

    if (this.mode === "playing") {
      if (input.pauseTogglePressed) {
        this.setMode("pause");
        onMenuSound(false);
      } else if (input.mapTogglePressed) {
        this.setMode("map");
        onMenuSound(false);
      } else if (input.raidTogglePressed) {
        this.setMode("raids");
        onMenuSound(false);
      }
      return;
    }

    if (this.mode === "map") {
      if (input.floorTogglePressed || input.menuLeftPressed || input.menuRightPressed) {
        this.mapFloor = this.mapFloor === "EG" ? "OG1" : "EG";
        this.lastOverlaySignature = "";
        onMenuSound(false);
      }
      if (input.mapTogglePressed || input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        onMenuSound(false);
      }
      return;
    }

    if (this.mode === "raids") {
      if (input.raidTogglePressed || input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        onMenuSound(false);
      }
      return;
    }

    const len = this.getMenuLength(hasAutosave, hasManual);
    if (len > 0) {
      if (input.menuUpPressed) {
        this.menuIndex = (this.menuIndex - 1 + len) % len;
        this.lastOverlaySignature = "";
        onMenuSound(false);
      } else if (input.menuDownPressed) {
        this.menuIndex = (this.menuIndex + 1) % len;
        this.lastOverlaySignature = "";
        onMenuSound(false);
      }
    }

    if (this.mode === "start") {
      if (this.menuIndex === 3 && (input.menuLeftPressed || input.menuRightPressed)) {
        const idx = SCALES.indexOf(this.uiScale);
        const next = SCALES[(idx + (input.menuRightPressed ? 1 : -1) + SCALES.length) % SCALES.length];
        this.applyScale(next);
        this.cb.onUIScaleChange(next);
        this.lastOverlaySignature = "";
        onMenuSound(false);
      }
      if (input.menuConfirmPressed) {
        onMenuSound(true);
        if (this.menuIndex === 0) this.cb.onStartNewGame();
        else if (this.menuIndex === 1 && hasAutosave) this.cb.onLoadSlot("autosave");
        else if (this.menuIndex === 2 && hasManual) this.cb.onLoadSlot("manual");
        else if (this.menuIndex === 3) {
          const next = SCALES[(SCALES.indexOf(this.uiScale) + 1) % SCALES.length];
          this.applyScale(next);
          this.cb.onUIScaleChange(next);
          this.lastOverlaySignature = "";
        }
      }
      return;
    }

    if (this.mode === "pause") {
      if (input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        onMenuSound(false);
        return;
      }
      if (this.menuIndex === 4 && (input.menuLeftPressed || input.menuRightPressed)) {
        const idx = SCALES.indexOf(this.uiScale);
        const next = SCALES[(idx + (input.menuRightPressed ? 1 : -1) + SCALES.length) % SCALES.length];
        this.applyScale(next);
        this.cb.onUIScaleChange(next);
        this.lastOverlaySignature = "";
        onMenuSound(false);
      }
      if (input.menuConfirmPressed) {
        onMenuSound(true);
        if (this.menuIndex === 0) this.setMode("playing");
        else if (this.menuIndex === 1) this.cb.onSaveManual();
        else if (this.menuIndex === 2) this.cb.onLoadSlot("autosave");
        else if (this.menuIndex === 3) this.cb.onLoadSlot("manual");
        else if (this.menuIndex === 4) {
          const next = SCALES[(SCALES.indexOf(this.uiScale) + 1) % SCALES.length];
          this.applyScale(next);
          this.cb.onUIScaleChange(next);
          this.lastOverlaySignature = "";
        } else if (this.menuIndex === 5) {
          const muted = this.cb.onToggleMute();
          this.showToast(muted ? "Audio stummgeschaltet" : "Audio aktiviert");
          this.lastOverlaySignature = "";
        } else if (this.menuIndex === 6 && this.isGMAuthorized()) {
          this.setMode("gm");
        }
      }
      return;
    }

    if (this.mode === "gm") {
      if (!this.isGMAuthorized()) {
        this.setMode("playing");
        return;
      }
      if (input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        onMenuSound(false);
        return;
      }
      if (this.menuIndex === 6 && (input.menuLeftPressed || input.menuRightPressed)) {
        this.gmTeleportIndex = (this.gmTeleportIndex + (input.menuRightPressed ? 1 : -1) + WINGS.length) % WINGS.length;
        this.lastOverlaySignature = "";
        onMenuSound(false);
      }
      if (input.menuConfirmPressed) {
        onMenuSound(true);
        if (this.menuIndex === 0) this.cb.onGMCheatToggle("godMode");
        else if (this.menuIndex === 1) this.cb.onGMCheatToggle("oneHitKill");
        else if (this.menuIndex === 2) this.cb.onGMCheatToggle("infiniteDurability");
        else if (this.menuIndex === 3) this.cb.onGMCheatToggle("maxGore");
        else if (this.menuIndex === 4) this.cb.onGMCheatToggle("speedBoost");
        else if (this.menuIndex === 5) this.cb.onGMSpawnWeapon();
        else if (this.menuIndex === 6) {
          const wing = WINGS[this.gmTeleportIndex];
          this.cb.onGMTeleport(wing.id, wing.id === "atrium" ? "OG1" : "EG");
          this.showToast(`Teleportiert: ${wing.shortName}`);
        } else if (this.menuIndex === 7) this.cb.onGMSpawnWave();
        else if (this.menuIndex === 8) this.cb.onGMSpawnBoss();
        else if (this.menuIndex === 9) {
          this.lightingLabel = this.cb.onGMCycleLighting();
          this.showToast(`Licht-Preset: ${this.lightingLabel}`);
        }
        this.lastOverlaySignature = "";
      }
    }
  }

  public render(params: {
    dt: number;
    hp: number;
    maxHp: number;
    dodgeCooldown: number;
    zone: ZoneId;
    floor: FloorId;
    playerPos: [number, number, number];
    playerYaw: number;
    weapon: WeaponDef;
    weaponIndex: number;
    weaponCount: number;
    durability: number;
    progress: PlayerProgress;
    activeQuest: RaidQuest | null;
    allQuests: RaidQuest[];
    activeBoss: ZombieEntity | null;
    zombies: ZombieEntity[];
    cheats: GMCheatsState;
    weaponWheelOpen: boolean;
    allWeapons: WeaponDef[];
    hasAutosave: boolean;
    hasManual: boolean;
    muted: boolean;
  }): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= params.dt;
      if (this.toastTimer <= 0) {
        this.toastEl.style.display = "none";
      }
    }

    // HUD visible during playing
    if (this.mode === "playing") {
      this.hudEl.style.display = "flex";
      const wing = WINGS.find(w => w.id === params.zone) ?? WINGS[0];
      const hpPct = Math.max(0, Math.min(100, (params.hp / params.maxHp) * 100));
      const stamPct = Math.max(0, Math.min(100, (1 - Math.min(1, params.dodgeCooldown / 0.72)) * 100));
      const durPct = Math.max(0, Math.min(100, (params.durability / params.weapon.maxDurability) * 100));
      const elemLabel = params.weapon.element === "none" ? "PHYSISCH" : params.weapon.element.toUpperCase();

      const bossHtml = params.activeBoss
        ? `<div class="wm-card" style="min-width:290px;text-align:center;border-color:#ff4d5a;">
            <div style="font-weight:800;color:#ff8a93;font-size:0.9em;">MANIAC BOSS · ${params.activeBoss.displayName}</div>
            <div class="wm-bar-track"><div class="wm-bar-fill" style="width:${Math.max(0, (params.activeBoss.hp / params.activeBoss.maxHp) * 100).toFixed(1)}%;background:linear-gradient(90deg,#c41e3a,#ff6b6b);"></div></div>
          </div>`
        : "";

      const questHtml = params.activeQuest
        ? `<div style="font-size:0.78em;color:#f5c542;font-weight:700;">AKTIVER RAID</div>
           <div style="font-weight:700;margin-top:2px;">${params.activeQuest.title}</div>
           <div style="font-size:0.8em;color:#d6cdc2;margin-top:2px;">${params.activeQuest.progress} / ${params.activeQuest.targetCount} · +${params.activeQuest.rewardPP} PP</div>`
        : `<div style="font-size:0.82em;color:#7bed9f;font-weight:700;">ALLE 9 MALL-RAIDS ABGESCHLOSSEN!</div>`;

      const gmBadge = params.cheats.godMode || params.cheats.oneHitKill || params.cheats.infiniteDurability
        ? ` <span class="wm-badge" style="background:rgba(196,30,58,0.35);border-color:#ff6b6b;">GM AKTIV</span>`
        : "";

      this.hudEl.innerHTML = `
        <div class="wm-row">
          <div class="wm-card" style="min-width:235px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="font-weight:800;">HANK · LV ${params.progress.level}</span>
              <span class="wm-badge">${params.floor} · ${wing.shortName}</span>
            </div>
            <div style="font-size:0.78em;color:#d6cdc2;margin-top:5px;">HP ${Math.round(params.hp)}/${params.maxHp}${gmBadge}</div>
            <div class="wm-bar-track"><div class="wm-bar-fill" style="width:${hpPct.toFixed(1)}%;background:linear-gradient(90deg,#c41e3a,#ff5252);"></div></div>
            <div style="font-size:0.74em;color:#b8c7d9;margin-top:5px;">AUSDAUER · PP ${params.progress.ppScore} · KILLS ${params.progress.totalKills}</div>
            <div class="wm-bar-track" style="height:6px;"><div class="wm-bar-fill" style="width:${stamPct.toFixed(1)}%;background:linear-gradient(90deg,#2ecc71,#7bed9f);"></div></div>
          </div>

          ${bossHtml}

          <div style="display:flex;gap:10px;align-items:flex-start;">
            <div class="wm-card" style="max-width:240px;">${questHtml}</div>
            <div class="wm-card" style="padding:6px;">
              <canvas id="wm-minimap" width="112" height="112" style="display:block;border-radius:50%;"></canvas>
            </div>
          </div>
        </div>

        <div class="wm-row wm-row-bottom">
          <div class="wm-card" style="min-width:250px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <span style="font-weight:800;color:#ffe8a3;">${params.weapon.name}</span>
              <span class="wm-badge">${elemLabel}</span>
            </div>
            <div style="font-size:0.76em;color:#d6cdc2;margin-top:3px;">Waffe ${params.weaponIndex + 1}/${params.weaponCount} · Haltbarkeit ${Math.round(params.durability)}/${params.weapon.maxDurability}</div>
            <div class="wm-bar-track"><div class="wm-bar-fill" style="width:${durPct.toFixed(1)}%;background:linear-gradient(90deg,#f39c12,#ffe066);"></div></div>
          </div>

          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">
            ${params.progress.comboCount > 1 ? `<div class="wm-card" style="border-color:#ff6b6b;padding:6px 14px;"><span style="font-size:1.35em;font-weight:900;color:#ffe066;">${params.progress.comboCount}x</span> <span style="font-size:0.8em;color:#ff9aa2;">COMBO</span></div>` : ""}
            <div class="wm-card" style="font-size:0.78em;color:#e5ddd2;padding:7px 12px;">
              <span class="wm-key">X</span>Schlag
              <span class="wm-key">Y</span>Schwer
              <span class="wm-key">B</span>Rolle
              <span class="wm-key">LB</span>Rad
              <span class="wm-key">RB</span>Waffe
              <span class="wm-key">D-Pad ↑</span>Karte
              <span class="wm-key">Start</span>Menü
            </div>
          </div>
        </div>
      `;

      this.minimapCanvas = this.hudEl.querySelector("#wm-minimap");
      if (this.minimapCanvas) {
        this.drawCircularMap(this.minimapCanvas, params.playerPos, params.playerYaw, params.zombies, params.floor);
      }

      // Weapon wheel
      if (params.weaponWheelOpen) {
        this.wheelEl.style.display = "block";
        const startIdx = Math.max(0, params.weaponIndex - 3);
        const slice = params.allWeapons.slice(startIdx, startIdx + 7);
        this.wheelEl.innerHTML = `
          <div style="font-weight:800;color:#f5c542;margin-bottom:8px;">KOMBI-WAFFENRAD (${params.weaponIndex + 1}/${params.weaponCount})</div>
          ${slice.map((w, i) => {
            const realIdx = startIdx + i;
            const active = realIdx === params.weaponIndex;
            return `<div class="wm-menu-item ${active ? "active" : ""}" style="padding:5px 10px;margin-bottom:4px;font-size:0.86em;">
              <span>${realIdx + 1}. ${w.name}</span>
              <span class="wm-badge">${w.element === "none" ? w.category : w.element}</span>
            </div>`;
          }).join("")}
        `;
      } else {
        this.wheelEl.style.display = "none";
      }
    } else {
      this.hudEl.style.display = "none";
      this.wheelEl.style.display = "none";
    }

    // Overlays
    if (this.mode === "playing") {
      this.overlayEl.style.display = "none";
      return;
    }

    this.overlayEl.style.display = "flex";
    const sig = `${this.mode}|${this.menuIndex}|${this.uiScale}|${this.mapFloor}|${this.gmTeleportIndex}|${params.muted}|${JSON.stringify(params.cheats)}|${this.playerId}|${params.hasAutosave}|${params.hasManual}`;
    if (sig === this.lastOverlaySignature && this.mode !== "map") return;
    this.lastOverlaySignature = sig;

    if (this.mode === "start") {
      const items = [
        { label: "Neues Spiel starten — Rotunda Atrium", right: "A / Enter" },
        { label: "Autosave laden (SHA-256)", right: params.hasAutosave ? "Bereit" : "Leer" },
        { label: "Manuellen Spielstand laden (SHA-256)", right: params.hasManual ? "Bereit" : "Leer" },
        { label: "UI-Skalierung (Live)", right: `◀ ${this.uiScale}% ▶` },
      ];
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-badge" style="margin-bottom:6px;">WINTERMALL v2.0 · CIRCULAR MEGAPLEX · 60 FPS</div>
          <div class="wm-title">WINTERMALL: BLACKEST FRIDAY</div>
          <div class="wm-subtitle">2-stöckige kreisförmige Weihnachts-Mall · 20 Kombi-Waffen · 9 Raids · 2 Maniac-Bosse</div>
          <div class="wm-menu-list">
            ${items.map((it, idx) => `<div class="wm-menu-item ${idx === this.menuIndex ? "active" : ""}"><span>${it.label}</span><span class="wm-badge">${it.right}</span></div>`).join("")}
          </div>
          <div class="wm-controls-grid">
            ${BRAND_FREE_CONTROLS.map(c => `<div><span class="wm-key">${c.key}</span>${c.action}</div>`).join("")}
          </div>
        </div>
      `;
    } else if (this.mode === "pause") {
      const items = [
        { label: "Weiterspielen", right: "A" },
        { label: "Manuell speichern (Keyed-SHA-256)", right: "Slot 2" },
        { label: "Autosave laden", right: params.hasAutosave ? "Signiert" : "Leer" },
        { label: "Manuellen Spielstand laden", right: params.hasManual ? "Signiert" : "Leer" },
        { label: "UI-Skalierung", right: `◀ ${this.uiScale}% ▶` },
        { label: "Audio", right: params.muted ? "STUMM" : "AKTIV" },
      ];
      if (this.isGMAuthorized()) {
        items.push({ label: "GM Cheats (ON/OFF) — sandro_walder", right: "LB+RB+LT+RT" });
      }
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">PAUSE · WINTERMALL</div>
          <div class="wm-subtitle">Spieler-ID: ${this.playerId} · 100% Controller-Only · Zero-Touch</div>
          <div class="wm-menu-list">
            ${items.map((it, idx) => `<div class="wm-menu-item ${idx === this.menuIndex ? "active" : ""}"><span>${it.label}</span><span class="wm-badge">${it.right}</span></div>`).join("")}
          </div>
        </div>
      `;
    } else if (this.mode === "gm") {
      const wing = WINGS[this.gmTeleportIndex];
      const items = [
        { label: "God Mode", right: params.cheats.godMode ? "ON" : "OFF" },
        { label: "One-Hit Kill", right: params.cheats.oneHitKill ? "ON" : "OFF" },
        { label: "Unendliche Waffen-Haltbarkeit", right: params.cheats.infiniteDurability ? "ON" : "OFF" },
        { label: "Max Gore & VFX", right: params.cheats.maxGore ? "ON" : "OFF" },
        { label: "Speed Boost (1.5x)", right: params.cheats.speedBoost ? "ON" : "OFF" },
        { label: "Nächste Kombi-Waffe spawnen & reparieren", right: "Aktion" },
        { label: `Teleport: ${wing.shortName} (${wing.id === "atrium" ? "OG1 Balkon" : "EG"})`, right: "◀ A ▶" },
        { label: "Zombie-Welle spawnen (+6)", right: "Aktion" },
        { label: "Maniac-Boss in Zone spawnen", right: "Aktion" },
        { label: "Mall-Beleuchtung wechseln", right: this.lightingLabel },
      ];
      this.overlayEl.innerHTML = `
        <div class="wm-panel" style="border-color:#ff6b6b;">
          <div class="wm-badge" style="background:rgba(196,30,58,0.35);border-color:#ff6b6b;">GM AUTORISIERT · ${this.playerId}</div>
          <div class="wm-title" style="margin-top:4px;">GM CHEATS (ON/OFF)</div>
          <div class="wm-subtitle">Strikt gesperrt auf sandro_walder · <span class="wm-key">B</span> Schliessen</div>
          <div class="wm-menu-list">
            ${items.map((it, idx) => `<div class="wm-menu-item ${idx === this.menuIndex ? "active" : ""}"><span>${it.label}</span><span class="wm-badge">${it.right}</span></div>`).join("")}
          </div>
        </div>
      `;
    } else if (this.mode === "raids") {
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">MALL-RAIDS (9 QUESTS + 2 BOSSE)</div>
          <div class="wm-subtitle"><span class="wm-key">B</span> / <span class="wm-key">D-Pad ↓</span> Schliessen</div>
          <div class="wm-menu-list">
            ${params.allQuests.map(q => `
              <div class="wm-menu-item ${q.completed ? "active" : ""}" style="padding:7px 12px;font-size:0.86em;">
                <div>
                  <div>${q.completed ? "✓ " : ""}${q.title}</div>
                  <div style="font-size:0.8em;color:#cfc6ba;font-weight:400;">${q.description}</div>
                </div>
                <span class="wm-badge">${q.progress}/${q.targetCount} · ${q.rewardPP} PP</span>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    } else if (this.mode === "map") {
      this.overlayEl.innerHTML = `
        <div class="wm-panel" style="text-align:center;">
          <div class="wm-title">2-ETAGEN MALL-KARTE (${this.mapFloor})</div>
          <div class="wm-subtitle"><span class="wm-key">Y</span> Etage wechseln (EG / OG1) · <span class="wm-key">B</span> Schliessen</div>
          <canvas id="wm-fullmap" width="360" height="360" style="margin:8px auto;display:block;border-radius:12px;border:1px solid rgba(245,197,66,0.45);"></canvas>
          <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:8px;font-size:0.78em;">
            ${WINGS.map(w => `<span class="wm-badge" style="border-color:${w.colorHex};">${w.shortName}</span>`).join("")}
          </div>
        </div>
      `;
      const fullCanvas = this.overlayEl.querySelector("#wm-fullmap") as HTMLCanvasElement | null;
      if (fullCanvas) {
        this.drawCircularMap(fullCanvas, params.playerPos, params.playerYaw, params.zombies, this.mapFloor);
      }
    }
  }

  private drawCircularMap(
    canvas: HTMLCanvasElement,
    playerPos: [number, number, number],
    playerYaw: number,
    zombies: ZombieEntity[],
    floor: FloorId
  ): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = (w * 0.44) / 56;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#120f17";
    ctx.fillRect(0, 0, w, h);

    // 5 radial wings (EG)
    if (floor === "EG") {
      for (const wing of WINGS) {
        if (wing.id === "atrium") continue;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(wing.angleRad);
        ctx.fillStyle = wing.colorHex + "44";
        ctx.strokeStyle = wing.colorHex;
        ctx.lineWidth = 1.5;
        ctx.fillRect(24 * scale, -8 * scale, 30 * scale, 16 * scale);
        ctx.strokeRect(24 * scale, -8 * scale, 30 * scale, 16 * scale);
        ctx.restore();
      }
    }

    // Atrium circle
    ctx.beginPath();
    ctx.arc(cx, cy, 26 * scale, 0, Math.PI * 2);
    ctx.fillStyle = floor === "OG1" ? "rgba(245, 197, 66, 0.24)" : "rgba(245, 197, 66, 0.14)";
    ctx.fill();
    ctx.strokeStyle = "#f5c542";
    ctx.lineWidth = 2;
    ctx.stroke();

    // OG1 balcony inner ring cutout
    if (floor === "OG1") {
      ctx.beginPath();
      ctx.arc(cx, cy, 16.5 * scale, 0, Math.PI * 2);
      ctx.fillStyle = "#120f17";
      ctx.fill();
      ctx.strokeStyle = "#ffe8a3";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Christmas tree marker
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = "#2ecc71";
    ctx.fill();

    // Zombies
    for (const z of zombies) {
      if (!z.alive) continue;
      const zFloor: FloorId = z.position.y >= 3.0 ? "OG1" : "EG";
      if (zFloor !== floor) continue;
      const zx = cx + z.position.x * scale;
      const zy = cy + z.position.z * scale;
      ctx.beginPath();
      ctx.arc(zx, zy, z.isBoss ? 4.5 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = z.isBoss ? "#ff2e43" : "#ff8a5b";
      ctx.fill();
    }

    // Player arrow
    const px = cx + playerPos[0] * scale;
    const py = cy + playerPos[2] * scale;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(playerYaw);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
