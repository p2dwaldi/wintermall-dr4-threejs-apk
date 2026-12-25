import type {
  DynamicMallEvent,
  FloorId,
  GMCheatsState,
  InputState,
  PlayerProgress,
  RaidQuest,
  WeaponDef,
  ZoneId,
} from "../types";
import type { ZombieEntity } from "../entities/zombieSystem";
import { BRAND_FREE_CONTROLS } from "../input/controllerInput";
import { ATRIUM_RADIUS, MALL_SHOPS, STAIR_RAMPS, WINGS } from "../world/CircularMallWorld";
import { WORKBENCH_POSITIONS } from "../world/Wave5WorldExpansion";

export type UIMode = "start" | "playing" | "pause" | "map" | "raids" | "gm" | "workbench";

export interface MallUICallbacks {
  onStartNew: () => void;
  onContinue: () => void;
  onSaveManual: () => void;
  onLoadManual: () => void;
  onExportSlot: (slot: "autosave" | "manual") => void;
  onImportSlot: (slot: "autosave" | "manual") => void;
  onScaleChange: (scale: 100 | 125 | 150) => void;
  onToggleAudio: () => void;
  onOpenGM: () => void;
  onGMTeleport: (zone: ZoneId, floor: FloorId) => void;
  onGMSpawnWave: () => void;
  onGMSpawnBoss: () => void;
  onGMGiveWeapon: (index: number) => void;
  onGMHeal: () => void;
  onGMToggleCheat: (key: keyof GMCheatsState) => void;
  onGMCycleLighting: () => void;
  onSelectWeapon: (index: number) => void;
  onWorkbenchRepairActive: () => void;
  onWorkbenchRepairAll: () => void;
  onWorkbenchEquipHero: (weaponIndex: number) => void;
}

const GM_AUTHORIZED_PLAYER = "sandro_walder";
const HERO_WORKBENCH_IDS = [
  "flammenschwert",
  "candy_chainsaw",
  "tesla_axe",
  "frost_halberd",
  "plasma_katana",
  "sledge_grenade",
  "volt_spear",
] as const;

/**
 * 100% Zero-Touch, Zero-Vibration, Brand-Free, Zero-GC Controller UI for S23 Ultra (915x412) & Desktop.
 */
export class MallUI {
  private readonly root: HTMLElement;
  private readonly cb: MallUICallbacks;

  public mode: UIMode = "start";
  public uiScale: 100 | 125 | 150 = 100;
  // STRICT GM-LOCK: default player is NOT sandro_walder (must be explicitly authenticated/selected)
  public playerId = "guest_player";
  public mapFloor: FloorId = "EG";
  public lightingLabel = "Midnight Horror";

  private menuIndex = 0;
  private gmTeleportIndex = 0;
  private toastText = "";
  private toastTimer = 0;
  private paTickerTimer = 0;
  private paTickerEl!: HTMLDivElement;
  private lastOverlaySignature = "";

  // Zero-GC HUD DOM references (mounted ONCE in constructor!)
  private readonly hudEl: HTMLDivElement;
  private readonly overlayEl: HTMLDivElement;
  private readonly wheelEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly popupLayer: HTMLDivElement;
  private readonly medalEl: HTMLDivElement;
  private readonly gamepadBadgeEl: HTMLDivElement;

  // Cached HUD sub-nodes
  private hudHpFill!: HTMLDivElement;
  private hudHpText!: HTMLSpanElement;
  private hudLvlText!: HTMLSpanElement;
  private hudPpText!: HTMLSpanElement;
  private hudZoneText!: HTMLSpanElement;
  private hudFloorPill!: HTMLSpanElement;
  private hudQuestTitle!: HTMLDivElement;
  private hudQuestProg!: HTMLDivElement;
  private hudBossWrap!: HTMLDivElement;
  private hudBossName!: HTMLSpanElement;
  private hudBossHpText!: HTMLSpanElement;
  private hudBossFill!: HTMLDivElement;
  private hudEventWrap!: HTMLDivElement;
  private hudEventText!: HTMLSpanElement;
  private hudWeaponName!: HTMLDivElement;
  private hudWeaponElem!: HTMLSpanElement;
  private hudDurFill!: HTMLDivElement;
  private hudDurText!: HTMLSpanElement;
  private hudChargeWrap!: HTMLDivElement;
  private hudChargeFill!: HTMLDivElement;
  private hudComboWrap!: HTMLDivElement;
  private hudComboCount!: HTMLSpanElement;
  private hudComboTier!: HTMLSpanElement;
  private hudComboTimerFill!: HTMLDivElement;
  private minimapCanvas!: HTMLCanvasElement;
  private hudWorkbenchPrompt!: HTMLDivElement;
  private prevWbPrompt = "";

  // Dirty-check cache so textContent is NEVER touched unless value changed
  private prevHpStr = "";
  private prevLvlStr = "";
  private prevPpStr = "";
  private prevZoneStr = "";
  private prevFloorStr = "";
  private prevQuestTitle = "";
  private prevQuestProg = "";
  private prevWeaponName = "";
  private prevWeaponElem = "";
  private prevDurStr = "";
  private prevBossName = "";
  private prevBossHp = "";
  private prevEventStr = "";
  private prevComboCount = -1;
  private prevComboTier = "";
  private prevGamepadState = true;
  private hasUserInput = false;
  private lastMinimapMs = 0;

  // 12-node preallocated DOM popup pool (Zero-GC!)
  private readonly popupPool: HTMLDivElement[] = [];
  private popupCursor = 0;
  private medalTimer = 0;

  // Radial Slow-Mo Weapon Wheel state
  private wheelOpen = false;
  private wheelSelectedIdx = 0;
  private wheelSlots: HTMLDivElement[] = [];
  private wheelCenterLabel!: HTMLDivElement;
  private wheelBuiltForCount = 0;

  constructor(root: HTMLElement, cb: MallUICallbacks) {
    this.root = root;
    this.cb = cb;

    const style = document.createElement("style");
    style.textContent = `
      .wm-hud {
        position: absolute; inset: 0; pointer-events: none; box-sizing: border-box;
        display: flex; flex-direction: column; justify-content: space-between;
        padding: max(10px, env(safe-area-inset-top)) 14px max(10px, env(safe-area-inset-bottom)) 14px;
        font-size: 13px;
      }
      .wm-tl { transform-origin: top left; transform: scale(var(--wm-hud-scale, 1)); }
      .wm-tc { transform-origin: top center; transform: scale(var(--wm-hud-scale, 1)); }
      .wm-tr { transform-origin: top right; transform: scale(var(--wm-hud-scale, 1)); }
      .wm-bl { transform-origin: bottom left; transform: scale(var(--wm-hud-scale, 1)); }
      .wm-bc { transform-origin: bottom center; transform: scale(var(--wm-hud-scale, 1)); }
      .wm-br { transform-origin: bottom right; transform: scale(var(--wm-hud-scale, 1)); }
      .wm-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
      .wm-card {
        background: rgba(12, 14, 22, 0.80);
        border: 1px solid rgba(255, 210, 125, 0.32);
        border-radius: 10px; padding: 7px 11px;
        box-shadow: 0 6px 20px rgba(0,0,0,0.45);
        backdrop-filter: blur(5px);
      }
      .wm-bar {
        height: 8px; border-radius: 5px; background: rgba(255,255,255,0.14);
        overflow: hidden; margin-top: 4px;
      }
      .wm-bar-fill {
        height: 100%; width: 100%; transform-origin: left center;
        will-change: transform;
      }
      .wm-badge {
        display: inline-block; padding: 2px 7px; border-radius: 6px;
        font-size: 12px; font-weight: 700; letter-spacing: 0.04em;
        background: rgba(255, 210, 125, 0.16); color: #ffd27d;
        border: 1px solid rgba(255, 210, 125, 0.38);
      }
      .wm-wb-prompt {
        position: absolute; bottom: 58px; left: 50%; transform: translateX(-50%);
        background: rgba(18, 22, 32, 0.94); border: 2px solid #ffd27d; border-radius: 10px;
        padding: 7px 14px; font-size: 13px; font-weight: 800; color: #ffd27d;
        letter-spacing: 0.03em; box-shadow: 0 6px 22px rgba(0,0,0,0.6);
        white-space: nowrap; display: none;
      }
      @media (max-height: 460px) {
        .wm-wb-prompt { bottom: 44px; padding: 4px 10px; font-size: 11px; }
      }
      .wm-overlay {
        position: absolute; inset: 0; display: none;
        align-items: center; justify-content: center;
        background: radial-gradient(circle at center, rgba(16, 18, 28, 0.72), rgba(7, 9, 14, 0.92));
        backdrop-filter: blur(7px); padding: 12px;
      }
      .wm-overlay.wm-start-live {
        background: linear-gradient(180deg, rgba(8, 12, 20, 0.08) 0%, rgba(8, 12, 20, 0.42) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        align-items: flex-end;
        padding-bottom: 22px;
      }
      .wm-overlay.wm-start-live .wm-panel {
        background: rgba(12, 16, 26, 0.78);
      }
      .wm-panel {
        width: min(700px, 94vw); max-height: 90dvh; overflow-y: auto;
        background: linear-gradient(160deg, rgba(20, 22, 34, 0.97), rgba(11, 13, 21, 0.97));
        border: 1.5px solid rgba(255, 210, 125, 0.42);
        border-radius: 14px; padding: 16px 20px;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.72);
      }
      .wm-title {
        font-size: 22px; font-weight: 900; letter-spacing: 0.04em;
        color: #ffd27d; text-transform: uppercase;
      }
      .wm-subtitle { color: #c7d0e0; font-size: 12px; margin-top: 3px; }
      .wm-menu-list { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; }
      .wm-item {
        display: flex; justify-content: space-between; align-items: center;
        padding: 8px 12px; border-radius: 8px;
        background: rgba(255,255,255,0.045); border: 1px solid rgba(255,255,255,0.08);
        color: #e8eef9; font-weight: 600; font-size: 13px;
      }
      .wm-item.active {
        background: linear-gradient(90deg, rgba(168, 28, 36, 0.60), rgba(255, 210, 125, 0.24));
        border-color: #ffd27d; color: #fff8e8;
      }
      .wm-hint {
        margin-top: 10px; font-size: 12px; color: #b7c2d6;
        display: flex; flex-wrap: wrap; gap: 8px 14px;
      }
      .wm-toast {
        position: absolute; bottom: 92px; left: 50%; transform: translateX(-50%);
        background: rgba(16, 18, 28, 0.94); color: #ffd27d;
        border: 1.5px solid #ffd27d; border-radius: 10px;
        padding: 7px 16px; font-weight: 800; font-size: 13px; line-height: 1.3;
        display: none; z-index: 45; max-width: min(620px, 84vw); text-align: center;
        white-space: normal; overflow-wrap: break-word;
        box-shadow: 0 10px 28px rgba(0,0,0,0.65);
      }
      @media (max-height: 460px) {
        .wm-toast { bottom: 68px; padding: 5px 12px; font-size: 11px; max-width: 78vw; }
      }
      .wm-wheel {
        position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
        width: 280px; height: 280px; border-radius: 50%;
        background: radial-gradient(circle, rgba(16, 18, 28, 0.92) 32%, rgba(16, 18, 28, 0.72) 100%);
        border: 2px solid rgba(255, 210, 125, 0.62);
        display: none; z-index: 42;
      }
      .wm-wheel-slot {
        position: absolute; width: 108px; padding: 4px 6px; border-radius: 8px;
        background: rgba(14, 16, 26, 0.9); border: 1px solid rgba(255,255,255,0.16);
        text-align: center; font-size: 11px; font-weight: 700; color: #dce3f0;
        transform: translate(-50%, -50%);
      }
      .wm-wheel-slot.sel {
        background: rgba(168, 28, 36, 0.85); border-color: #ffd27d; color: #fff8e8;
        box-shadow: 0 0 14px rgba(255, 210, 125, 0.55);
      }
      .wm-pop-layer {
        position: absolute; inset: 0; pointer-events: none; z-index: 36; overflow: hidden;
      }
      .wm-pop {
        position: absolute; left: 50%; top: 38%; font-weight: 900; font-size: 15px;
        text-shadow: 0 2px 8px rgba(0,0,0,0.9); opacity: 0; will-change: transform, opacity;
        transition: transform 0.9s ease-out, opacity 0.9s ease-out;
      }
      .wm-pa-ticker {
        align-self: center; display: none; align-items: center; justify-content: center; gap: 8px;
        background: linear-gradient(90deg, rgba(168, 28, 36, 0.88), rgba(18, 22, 34, 0.92), rgba(168, 28, 36, 0.88));
        border: 1px solid rgba(255, 210, 125, 0.65); border-radius: 14px;
        padding: 6px 14px; font-size: 12px; font-weight: 800; color: #fff6dc;
        letter-spacing: 0.03em; max-width: min(640px, 76vw);
        white-space: normal; line-height: 1.3; text-align: center;
        overflow-wrap: break-word;
        box-shadow: 0 4px 16px rgba(0,0,0,0.55);
      }
      @media (max-height: 460px) {
        .wm-pa-ticker { padding: 4px 10px; font-size: 10px; max-width: min(560px, 74vw); }
      }
      .wm-medal {
        position: absolute; top: 66px; left: 50%; transform: translateX(-50%);
        background: linear-gradient(90deg, rgba(29, 94, 58, 0.94), rgba(168, 28, 36, 0.94));
        border: 2px solid #ffd27d; border-radius: 10px; padding: 7px 18px;
        color: #fff6dc; font-weight: 900; font-size: 13px; display: none; z-index: 46;
        box-shadow: 0 10px 26px rgba(0,0,0,0.65);
      }
      .wm-gp-badge {
        position: absolute; top: 56px; left: 12px;
        background: rgba(168, 28, 36, 0.82); border: 1px solid #ffd27d;
        border-radius: 8px; padding: 4px 10px; font-size: 12px; font-weight: 700;
        color: #fff4da; display: none; z-index: 35;
      }
      @media (max-height: 460px) {
        .wm-hud { padding: 6px 10px; font-size: 12px; }
        .wm-card { padding: 5px 8px; }
        .wm-panel { padding: 11px 14px; }
        .wm-title { font-size: 18px; }
      }
    `;
    document.head.appendChild(style);

    this.hudEl = document.createElement("div");
    this.hudEl.className = "wm-hud";
    this.overlayEl = document.createElement("div");
    this.overlayEl.className = "wm-overlay";
    this.wheelEl = document.createElement("div");
    this.wheelEl.className = "wm-wheel";
    this.toastEl = document.createElement("div");
    this.toastEl.className = "wm-toast";
    this.popupLayer = document.createElement("div");
    this.popupLayer.className = "wm-pop-layer";
    this.medalEl = document.createElement("div");
    this.medalEl.className = "wm-medal";
    this.gamepadBadgeEl = document.createElement("div");
    this.gamepadBadgeEl.className = "wm-gp-badge";
    this.gamepadBadgeEl.textContent = "Kein Controller verbunden — Tastatur/Controller bereit";
    const markInput = () => {
      if (!this.hasUserInput) {
        this.hasUserInput = true;
        this.gamepadBadgeEl.style.display = "none";
      }
    };
    window.addEventListener("keydown", markInput, { passive: true });
    window.addEventListener("gamepadconnected", markInput, { passive: true });

    for (let i = 0; i < 12; i++) {
      const p = document.createElement("div");
      p.className = "wm-pop";
      this.popupLayer.appendChild(p);
      this.popupPool.push(p);
    }

    this.mountHudOnce();

    this.root.appendChild(this.hudEl);
    this.root.appendChild(this.popupLayer);
    this.root.appendChild(this.gamepadBadgeEl);
    this.root.appendChild(this.wheelEl);
    this.root.appendChild(this.overlayEl);
    this.root.appendChild(this.medalEl);
    this.root.appendChild(this.toastEl);
  }

  private mountHudOnce(): void {
    // Mounted ONCE — ZERO innerHTML assignments during gameplay!
    this.hudEl.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:6px;">
        <div class="wm-row">
          <div class="wm-card wm-tl" style="min-width:196px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <strong style="color:#ffd27d;font-size:13px;">HANK</strong>
              <span id="wm-lvl" class="wm-badge">LVL 1</span>
              <span id="wm-pp" style="color:#ffe29a;font-weight:800;font-size:12px;">0 PP</span>
            </div>
            <div class="wm-bar"><div id="wm-hp-fill" class="wm-bar-fill" style="background:linear-gradient(90deg,#a81c24,#ef4444);"></div></div>
            <div style="display:flex;justify-content:space-between;font-size:12px;color:#cfd6e4;margin-top:2px;">
              <span id="wm-hp-txt">HP 100/100</span>
              <span id="wm-zone">Atrium</span>
            </div>
          </div>

          <div class="wm-card wm-tc" style="max-width:260px;">
            <div id="wm-q-title" style="color:#ffd27d;font-weight:800;font-size:12px;">AKTIVER RAID</div>
            <div id="wm-q-prog" style="color:#dbe3f2;font-size:12px;margin-top:2px;">0 / 6</div>
          </div>

          <div class="wm-card wm-tr" style="padding:5px;position:relative;">
            <canvas id="wm-minimap" width="104" height="104" style="display:block;width:96px;height:96px;border-radius:50%;"></canvas>
            <span id="wm-floor-pill" class="wm-badge" style="position:absolute;bottom:4px;left:50%;transform:translateX(-50%);padding:1px 6px;font-size:11px;">EG</span>
          </div>
        </div>

        <div id="wm-pa-ticker" class="wm-pa-ticker"></div>
        <div id="wm-boss-wrap" class="wm-card" style="display:none;align-self:center;min-width:min(360px,78vw);border-color:#ff5b5b;">
          <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:900;color:#ff9494;">
            <span id="wm-boss-name">MANIAC</span>
            <span id="wm-boss-hp">100%</span>
          </div>
          <div class="wm-bar"><div id="wm-boss-fill" class="wm-bar-fill" style="background:linear-gradient(90deg,#991b1b,#f97316);"></div></div>
        </div>

        <div id="wm-evt-wrap" class="wm-card" style="display:none;align-self:center;border-color:#ffd27d;background:rgba(168,28,36,0.82);padding:4px 12px;">
          <span id="wm-evt-txt" style="color:#fff4d4;font-weight:800;font-size:12px;"></span>
        </div>
      </div>

      <div class="wm-row" style="align-items:flex-end;">
        <div class="wm-card wm-bl" style="min-width:210px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div id="wm-wpn-name" style="font-weight:800;color:#ffd27d;font-size:13px;">Flammenschwert</div>
            <span id="wm-wpn-elem" class="wm-badge">FIRE</span>
          </div>
          <div class="wm-bar"><div id="wm-dur-fill" class="wm-bar-fill" style="background:linear-gradient(90deg,#1d5e3a,#ffd27d);"></div></div>
          <div style="display:flex;justify-content:space-between;font-size:12px;color:#cfd6e4;margin-top:2px;">
            <span id="wm-dur-txt">Haltbarkeit 100%</span>
            <span>[Bumper L] Rad · [Bumper R] Nächste</span>
          </div>
          <div id="wm-charge-wrap" class="wm-bar" style="display:none;height:5px;margin-top:3px;">
            <div id="wm-charge-fill" class="wm-bar-fill" style="background:#ff7b29;"></div>
          </div>
        </div>

        <div id="wm-combo-wrap" class="wm-card wm-bc" style="display:none;min-width:170px;text-align:right;border-color:#ffd27d;">
          <div style="font-weight:900;font-size:20px;color:#ffd27d;line-height:1.05;"><span id="wm-combo-cnt">0</span>× KOMBO</div>
          <div id="wm-combo-tier" style="font-size:12px;font-weight:800;color:#f5d07a;">STILLE NACHT</div>
          <div class="wm-bar" style="height:5px;"><div id="wm-combo-fill" class="wm-bar-fill" style="background:#ffd27d;"></div></div>
        </div>

        <div id="wm-wb-prompt" class="wm-wb-prompt" style="display:none;">[Bestätigen] Kombi-Werkbank: Waffe reparieren &amp; schmieden</div>

        <div class="wm-card wm-br" style="font-size:12px;color:#d6deee;">
          [Leicht]/[Schwer] Angriff · [Rolle] Ausweichen · [Bumper L/R] Rad/Waffe · [Trigger R] Wurf · [Menü] Pause
        </div>
      </div>
    `;

    this.hudHpFill = this.hudEl.querySelector("#wm-hp-fill")!;
    this.hudHpText = this.hudEl.querySelector("#wm-hp-txt")!;
    this.hudLvlText = this.hudEl.querySelector("#wm-lvl")!;
    this.hudPpText = this.hudEl.querySelector("#wm-pp")!;
    this.hudZoneText = this.hudEl.querySelector("#wm-zone")!;
    this.hudFloorPill = this.hudEl.querySelector("#wm-floor-pill")!;
    this.hudQuestTitle = this.hudEl.querySelector("#wm-q-title")!;
    this.hudQuestProg = this.hudEl.querySelector("#wm-q-prog")!;
    this.paTickerEl = this.hudEl.querySelector("#wm-pa-ticker")!;
    this.hudBossWrap = this.hudEl.querySelector("#wm-boss-wrap")!;
    this.hudBossName = this.hudEl.querySelector("#wm-boss-name")!;
    this.hudBossHpText = this.hudEl.querySelector("#wm-boss-hp")!;
    this.hudBossFill = this.hudEl.querySelector("#wm-boss-fill")!;
    this.hudEventWrap = this.hudEl.querySelector("#wm-evt-wrap")!;
    this.hudEventText = this.hudEl.querySelector("#wm-evt-txt")!;
    this.hudWeaponName = this.hudEl.querySelector("#wm-wpn-name")!;
    this.hudWeaponElem = this.hudEl.querySelector("#wm-wpn-elem")!;
    this.hudDurFill = this.hudEl.querySelector("#wm-dur-fill")!;
    this.hudDurText = this.hudEl.querySelector("#wm-dur-txt")!;
    this.hudChargeWrap = this.hudEl.querySelector("#wm-charge-wrap")!;
    this.hudChargeFill = this.hudEl.querySelector("#wm-charge-fill")!;
    this.hudComboWrap = this.hudEl.querySelector("#wm-combo-wrap")!;
    this.hudComboCount = this.hudEl.querySelector("#wm-combo-cnt")!;
    this.hudComboTier = this.hudEl.querySelector("#wm-combo-tier")!;
    this.hudComboTimerFill = this.hudEl.querySelector("#wm-combo-fill")!;
    this.minimapCanvas = this.hudEl.querySelector("#wm-minimap")!;
    this.hudWorkbenchPrompt = this.hudEl.querySelector("#wm-wb-prompt")!;
  }

  public spawnPopup(text: string, color: string): void {
    const node = this.popupPool[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popupPool.length;
    const jitterX = (this.popupCursor % 5 - 2) * 28;
    node.style.transition = "none";
    node.style.color = color;
    node.textContent = text;
    node.style.opacity = "1";
    node.style.transform = `translate(calc(-50% + ${jitterX}px), 0px) scale(1.06)`;
    void node.offsetWidth;
    node.style.transition = "transform 0.9s ease-out, opacity 0.9s ease-out";
    node.style.opacity = "0";
    node.style.transform = `translate(calc(-50% + ${jitterX}px), -48px) scale(0.95)`;
  }

  public showMedalBanner(title: string, rewardPP: number): void {
    this.medalEl.textContent = `MEDAILLE FREIGESCHALTET: ${title} (+${rewardPP} PP)`;
    this.medalEl.style.display = "block";
    this.medalTimer = 3.2;
  }

  public isGMAuthorized(): boolean {
    return this.playerId === GM_AUTHORIZED_PLAYER;
  }

  public setPlayerId(id: string): void {
    this.playerId = id;
    if (!this.isGMAuthorized() && this.mode === "gm") {
      this.setMode("playing");
    }
    this.lastOverlaySignature = "";
  }

  public applyScale(scale: 100 | 125 | 150): void {
    this.uiScale = scale;
    this.root.style.zoom = "";
    // On compact landscape phones (e.g. S23 Ultra 915x412), cap visual HUD card scale so 150% never clips or overlaps!
    const compact = window.innerHeight <= 460 || window.innerWidth <= 960;
    const rawFactor = scale / 100;
    const hudFactor = compact ? 1.0 : rawFactor;
    this.root.style.setProperty("--wm-hud-scale", hudFactor.toFixed(3));
    this.lastOverlaySignature = "";
  }

  public clearToast(): void {
    this.toastTimer = 0;
    this.toastText = "";
    this.toastEl.style.display = "none";
  }

  public showPaTicker(text: string, duration = 8.5): void {
    this.paTickerEl.textContent = "📢 " + text;
    this.paTickerEl.style.display = "inline-flex";
    this.paTickerTimer = duration;
  }

  public showToast(text: string, duration = 2.0): void {
    this.toastText = text;
    this.toastTimer = duration;
    this.toastEl.textContent = text;
    this.toastEl.style.display = "block";
  }

  public tryOpenGM(): boolean {
    if (!this.isGMAuthorized()) {
      this.showToast("GM-Menü gesperrt (nur sandro_walder)", 2.2);
      return false;
    }
    this.setMode("gm");
    return true;
  }

  public setMode(m: UIMode): boolean {
    if (m === "gm" && !this.isGMAuthorized()) return false;
    this.mode = m;
    this.menuIndex = 0;
    this.lastOverlaySignature = "";
    return true;
  }

  public isWheelOpen(): boolean {
    return this.wheelOpen;
  }

  public updateRadialWheel(
    held: boolean,
    lookX: number,
    lookY: number,
    weapons: WeaponDef[],
    currentWeaponIdx: number
  ): number | null {
    const slotCount = Math.min(8, weapons.length);
    if (this.wheelBuiltForCount !== slotCount) {
      this.wheelEl.innerHTML = "";
      this.wheelSlots = [];
      for (let i = 0; i < slotCount; i++) {
        const a = (i / slotCount) * Math.PI * 2 - Math.PI / 2;
        const x = 140 + Math.cos(a) * 102;
        const y = 140 + Math.sin(a) * 102;
        const slot = document.createElement("div");
        slot.className = "wm-wheel-slot";
        slot.style.left = `${x}px`;
        slot.style.top = `${y}px`;
        slot.textContent = weapons[i].name;
        this.wheelEl.appendChild(slot);
        this.wheelSlots.push(slot);
      }
      this.wheelCenterLabel = document.createElement("div");
      this.wheelCenterLabel.style.cssText =
        "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);text-align:center;color:#ffd27d;font-weight:900;font-size:12px;width:96px;";
      this.wheelEl.appendChild(this.wheelCenterLabel);
      this.wheelBuiltForCount = slotCount;
    }

    if (held && this.mode === "playing") {
      if (!this.wheelOpen) {
        this.wheelOpen = true;
        this.wheelSelectedIdx = currentWeaponIdx % slotCount;
        this.wheelEl.style.display = "block";
      }
      if (Math.hypot(lookX, lookY) >= 0.35) {
        let ang = Math.atan2(lookY, lookX) + Math.PI / 2;
        if (ang < 0) ang += Math.PI * 2;
        this.wheelSelectedIdx = Math.round((ang / (Math.PI * 2)) * slotCount) % slotCount;
      }
      for (let i = 0; i < this.wheelSlots.length; i++) {
        this.wheelSlots[i].classList.toggle("sel", i === this.wheelSelectedIdx);
      }
      this.wheelCenterLabel.textContent = `ZEITLUPE\n${weapons[this.wheelSelectedIdx]?.name ?? ""}`;
      return null;
    }

    if (this.wheelOpen) {
      this.wheelOpen = false;
      this.wheelEl.style.display = "none";
      return this.wheelSelectedIdx;
    }
    return null;
  }

  private getMenuLength(): number {
    if (this.mode === "start") return 4;
    if (this.mode === "pause") return this.isGMAuthorized() ? 10 : 9;
    if (this.mode === "gm") return 11;
    if (this.mode === "workbench") return 2 + HERO_WORKBENCH_IDS.length;
    return 1;
  }

  public handleInput(input: InputState, hasSave: boolean, weaponsCount: number): boolean {
    if (this.mode === "playing") {
      if (input.pauseTogglePressed) {
        this.setMode("pause");
        return true;
      }
      if (input.mapTogglePressed) {
        this.setMode("map");
        return true;
      }
      if (input.raidTogglePressed) {
        this.setMode("raids");
        return true;
      }
      if (input.gmTogglePressed) {
        this.tryOpenGM();
        return true;
      }
      return false;
    }

    if (this.mode === "map") {
      if (input.mapTogglePressed || input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        return true;
      }
      if (input.floorTogglePressed || input.menuLeftPressed || input.menuRightPressed) {
        this.mapFloor = this.mapFloor === "EG" ? "OG1" : "EG";
        this.lastOverlaySignature = "";
        return true;
      }
      return true;
    }

    if (this.mode === "raids") {
      if (input.raidTogglePressed || input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        return true;
      }
      return true;
    }

    const len = this.getMenuLength();
    if (input.menuUpPressed) {
      this.menuIndex = (this.menuIndex - 1 + len) % len;
      this.lastOverlaySignature = "";
    }
    if (input.menuDownPressed) {
      this.menuIndex = (this.menuIndex + 1) % len;
      this.lastOverlaySignature = "";
    }

    if (this.mode === "start") {
      if (input.menuConfirmPressed) {
        if (this.menuIndex === 0) this.cb.onStartNew();
        else if (this.menuIndex === 1) {
          if (hasSave) this.cb.onContinue();
          else this.showToast("Noch kein Spielstand vorhanden", 2.0);
        } else if (this.menuIndex === 2) {
          const next = this.uiScale === 100 ? 125 : this.uiScale === 125 ? 150 : 100;
          this.cb.onScaleChange(next);
        } else if (this.menuIndex === 3) {
          this.cb.onToggleAudio();
        }
      }
      return true;
    }

    if (this.mode === "workbench") {
      if (input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        return true;
      }
      if (input.menuConfirmPressed) {
        if (this.menuIndex === 0) this.cb.onWorkbenchRepairActive();
        else if (this.menuIndex === 1) this.cb.onWorkbenchRepairAll();
        else {
          const heroIdx = this.menuIndex - 2;
          if (heroIdx >= 0 && heroIdx < HERO_WORKBENCH_IDS.length) {
            this.cb.onWorkbenchEquipHero(heroIdx);
          }
        }
        this.lastOverlaySignature = "";
      }
      return true;
    }

    if (this.mode === "pause") {
      if (input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        return true;
      }
      if (input.menuConfirmPressed) {
        if (this.menuIndex === 0) this.setMode("playing");
        else if (this.menuIndex === 1) this.cb.onSaveManual();
        else if (this.menuIndex === 2) this.cb.onLoadManual();
        else if (this.menuIndex === 3) this.cb.onExportSlot("autosave");
        else if (this.menuIndex === 4) this.cb.onExportSlot("manual");
        else if (this.menuIndex === 5) this.cb.onImportSlot("manual");
        else if (this.menuIndex === 6) {
          const next = this.uiScale === 100 ? 125 : this.uiScale === 125 ? 150 : 100;
          this.cb.onScaleChange(next);
        } else if (this.menuIndex === 7) this.cb.onToggleAudio();
        else if (this.menuIndex === 8) this.setMode("start");
        else if (this.menuIndex === 9 && this.isGMAuthorized()) this.cb.onOpenGM();
      }
      return true;
    }

    if (this.mode === "gm") {
      if (input.menuBackPressed || input.pauseTogglePressed) {
        this.setMode("playing");
        return true;
      }
      if (this.menuIndex === 0 && (input.menuLeftPressed || input.menuRightPressed)) {
        const delta = input.menuRightPressed ? 1 : -1;
        this.gmTeleportIndex = (this.gmTeleportIndex + delta + WINGS.length) % WINGS.length;
        this.lastOverlaySignature = "";
      }
      if (input.menuConfirmPressed) {
        if (this.menuIndex === 0) {
          const target = WINGS[this.gmTeleportIndex];
          this.cb.onGMTeleport(target.id, this.mapFloor);
        } else if (this.menuIndex === 1) this.cb.onGMTeleport("atrium", "OG1");
        else if (this.menuIndex === 2) this.cb.onGMSpawnWave();
        else if (this.menuIndex === 3) this.cb.onGMSpawnBoss();
        else if (this.menuIndex === 4) this.cb.onGMGiveWeapon(Math.floor(Math.random() * weaponsCount));
        else if (this.menuIndex === 5) this.cb.onGMHeal();
        else if (this.menuIndex === 6) this.cb.onGMToggleCheat("godMode");
        else if (this.menuIndex === 7) this.cb.onGMToggleCheat("oneHitKill");
        else if (this.menuIndex === 8) this.cb.onGMToggleCheat("infiniteDurability");
        else if (this.menuIndex === 9) this.cb.onGMToggleCheat("maxGore");
        else if (this.menuIndex === 10) this.cb.onGMCycleLighting();
      }
      return true;
    }

    return true;
  }

  public render(params: {
    dt: number;
    hp: number;
    maxHp: number;
    zone: ZoneId;
    floor: FloorId;
    playerPos: { x: number; y: number; z: number };
    playerYaw: number;
    weapon: WeaponDef;
    weaponDurability: number;
    weapons: WeaponDef[];
    weaponIndex: number;
    progress: PlayerProgress;
    comboStreak: number;
    comboTierLabel: string;
    comboTierColor: string;
    comboTimerRatio: number;
    heavyHoldRatio: number;
    quests: RaidQuest[];
    activeEvent: DynamicMallEvent | null;
    zombies: ZombieEntity[];
    activeBoss: ZombieEntity | null;
    cheats: GMCheatsState;
    hasSave: boolean;
    muted: boolean;
    gamepadConnected: boolean;
    nearWorkbench: string | null;
    durabilities: Record<string, number>;
  }): void {
    if (this.paTickerTimer > 0) {
      this.paTickerTimer -= params.dt;
      if (this.paTickerTimer <= 0 || this.mode !== "playing") {
        this.paTickerEl.style.display = "none";
      }
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= params.dt;
      if (this.toastTimer <= 0) this.toastEl.style.display = "none";
    }
    if (this.medalTimer > 0) {
      this.medalTimer -= params.dt;
      if (this.medalTimer <= 0) this.medalEl.style.display = "none";
    }

    if (this.mode === "playing") {
      this.hudEl.style.display = "flex";
      this.overlayEl.style.display = "none";

      // Dirty-checked Zero-GC HUD updates (ZERO innerHTML calls!)
      const hpRatio = Math.max(0, Math.min(1, params.hp / Math.max(1, params.maxHp)));
      this.hudHpFill.style.transform = `scaleX(${hpRatio.toFixed(3)})`;

      const hpStr = `HP ${Math.round(params.hp)}/${params.maxHp}`;
      if (hpStr !== this.prevHpStr) { this.hudHpText.textContent = hpStr; this.prevHpStr = hpStr; }

      const lvlStr = `LVL ${params.progress.level}`;
      if (lvlStr !== this.prevLvlStr) { this.hudLvlText.textContent = lvlStr; this.prevLvlStr = lvlStr; }

      const ppStr = `${params.progress.ppScore.toLocaleString("de-CH")} PP`;
      if (ppStr !== this.prevPpStr) { this.hudPpText.textContent = ppStr; this.prevPpStr = ppStr; }

      const wing = WINGS.find(w => w.id === params.zone);
      const zName = wing ? wing.shortName : "Atrium";
      if (zName !== this.prevZoneStr) { this.hudZoneText.textContent = zName; this.prevZoneStr = zName; }

      if (params.floor !== this.prevFloorStr) { this.hudFloorPill.textContent = params.floor; this.prevFloorStr = params.floor; }

      const activeQ = params.quests.find(q => !q.completed);
      const qTitle = activeQ ? `RAID: ${activeQ.title}` : "ALLE RAIDS ABGESCHLOSSEN";
      const qProg = activeQ ? `${activeQ.progress} / ${activeQ.targetCount} · +${activeQ.rewardPP} PP` : "100 % Mall gesichert";
      if (qTitle !== this.prevQuestTitle) { this.hudQuestTitle.textContent = qTitle; this.prevQuestTitle = qTitle; }
      if (qProg !== this.prevQuestProg) { this.hudQuestProg.textContent = qProg; this.prevQuestProg = qProg; }

      // Weapon & Charge bar
      if (params.weapon.name !== this.prevWeaponName) { this.hudWeaponName.textContent = params.weapon.name; this.prevWeaponName = params.weapon.name; }
      const elemStr = params.weapon.element.toUpperCase();
      if (elemStr !== this.prevWeaponElem) { this.hudWeaponElem.textContent = elemStr; this.prevWeaponElem = elemStr; }
      const durRatio = Math.max(0, Math.min(1, params.weaponDurability / Math.max(1, params.weapon.maxDurability)));
      this.hudDurFill.style.transform = `scaleX(${durRatio.toFixed(3)})`;
      const durStr = `Haltbarkeit ${Math.round(durRatio * 100)}%`;
      if (durStr !== this.prevDurStr) { this.hudDurText.textContent = durStr; this.prevDurStr = durStr; }

      const wbText = params.nearWorkbench ? `[Bestätigen] ${params.nearWorkbench}: Waffe reparieren & schmieden` : "";
      if (wbText !== this.prevWbPrompt) {
        this.prevWbPrompt = wbText;
        if (wbText) {
          this.hudWorkbenchPrompt.textContent = wbText;
          this.hudWorkbenchPrompt.style.display = "block";
        } else {
          this.hudWorkbenchPrompt.style.display = "none";
        }
      }

      if (params.heavyHoldRatio > 0.05) {
        this.hudChargeWrap.style.display = "block";
        this.hudChargeFill.style.transform = `scaleX(${params.heavyHoldRatio.toFixed(3)})`;
      } else {
        this.hudChargeWrap.style.display = "none";
      }

      // Boss Bar (centered cleanly below top HUD row)
      if (params.activeBoss && params.activeBoss.alive) {
        this.hudBossWrap.style.display = "block";
        const bPct = Math.max(0, Math.min(1, params.activeBoss.hp / Math.max(1, params.activeBoss.maxHp)));
        this.hudBossFill.style.transform = `scaleX(${bPct.toFixed(3)})`;
        if (params.activeBoss.displayName !== this.prevBossName) {
          this.hudBossName.textContent = params.activeBoss.displayName;
          this.prevBossName = params.activeBoss.displayName;
        }
        const bhp = `${Math.round(bPct * 100)}%`;
        if (bhp !== this.prevBossHp) { this.hudBossHpText.textContent = bhp; this.prevBossHp = bhp; }
      } else {
        this.hudBossWrap.style.display = "none";
      }

      // Active Dynamic Mall Event banner
      if (params.activeEvent && params.activeEvent.active) {
        this.hudEventWrap.style.display = "block";
        const evStr = `EVENT [${params.activeEvent.floor}]: ${params.activeEvent.title}`;
        if (evStr !== this.prevEventStr) { this.hudEventText.textContent = evStr; this.prevEventStr = evStr; }
      } else {
        this.hudEventWrap.style.display = "none";
      }

      // Combo-Streak Tier & Timer bar
      if (params.comboStreak > 0) {
        this.hudComboWrap.style.display = "block";
        if (params.comboStreak !== this.prevComboCount) {
          this.hudComboCount.textContent = String(params.comboStreak);
          this.prevComboCount = params.comboStreak;
        }
        const tLbl = params.comboTierLabel || "SERIE AKTIV";
        if (tLbl !== this.prevComboTier) {
          this.hudComboTier.textContent = tLbl;
          this.hudComboTier.style.color = params.comboTierColor;
          this.prevComboTier = tLbl;
        }
        this.hudComboTimerFill.style.transform = `scaleX(${params.comboTimerRatio.toFixed(3)})`;
      } else {
        this.hudComboWrap.style.display = "none";
      }

      // Subtle gamepad disconnect badge (auto-hides once any keyboard or gamepad input is active)
      if (params.gamepadConnected) this.hasUserInput = true;
      if (params.gamepadConnected !== this.prevGamepadState || this.hasUserInput) {
        this.prevGamepadState = params.gamepadConnected;
        this.gamepadBadgeEl.style.display = (params.gamepadConnected || this.hasUserInput) ? "none" : "block";
      }

      // 12 Hz HiDPI Minimap update
      const nowMs = performance.now();
      if (nowMs - this.lastMinimapMs >= 83) {
        this.lastMinimapMs = nowMs;
        this.drawCircularMap(this.minimapCanvas, params.playerPos, params.playerYaw, params.zombies, params.floor, params.activeEvent, false);
      }
      return;
    }

    this.hudEl.style.display = "none";
    this.gamepadBadgeEl.style.display = "none";
    this.overlayEl.style.display = "flex";
    this.overlayEl.classList.toggle("wm-start-live", this.mode === "start");

    const sig = `${this.mode}|${this.menuIndex}|${this.uiScale}|${this.mapFloor}|${this.gmTeleportIndex}|${params.muted}|${params.hasSave}|${this.playerId}|${JSON.stringify(params.cheats)}|${this.lightingLabel}`;
    if (sig === this.lastOverlaySignature && this.mode !== "map") return;
    this.lastOverlaySignature = sig;

    if (this.mode === "start") {
      const items = [
        "Neues Spiel starten (Wintermall)",
        params.hasSave ? "Spielstand fortsetzen (Signiert)" : "Fortsetzen (kein Spielstand)",
        `UI-Skalierung: ${this.uiScale}%`,
        `Audio: ${params.muted ? "Stumm" : "Aktiv (Mall-PA & Foley)"}`,
      ];
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">Wintermall: Blackest Friday</div>
          <div class="wm-subtitle">Kreisrundes Megaplex · EG + OG1 · 20 Kombiwaffen · 100% Controller-Only · Zero-Touch</div>
          <div class="wm-menu-list">
            ${items.map((lbl, i) => `<div class="wm-item ${i === this.menuIndex ? "active" : ""}"><span>${lbl}</span><span>${i === this.menuIndex ? "[Bestätigen]" : ""}</span></div>`).join("")}
          </div>
          <div class="wm-hint">
            ${BRAND_FREE_CONTROLS.map(c => `<span><strong style="color:#ffd27d">${c.key}</strong> ${c.action}</span>`).join("")}
          </div>
        </div>
      `;
    } else if (this.mode === "pause") {
      const items = [
        "Weiterspielen",
        "Manuell speichern (HMAC-SHA-256)",
        "Manuellen Spielstand laden",
        "Autosave als JSON exportieren",
        "Manuellen Spielstand als JSON exportieren",
        "Spielstand-Datei importieren (JSON)",
        `UI-Skalierung: ${this.uiScale}%`,
        `Audio: ${params.muted ? "Stumm" : "Aktiv"}`,
        "Zurück zum Startmenü",
      ];
      if (this.isGMAuthorized()) items.push("GM-Menü öffnen (Autorisiert)");
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">Pause & Optionen</div>
          <div class="wm-subtitle">Spieler-ID: ${this.playerId} · 2-Datei-HMAC-SHA-256-Save · Zero-Touch</div>
          <div class="wm-menu-list">
            ${items.map((lbl, i) => `<div class="wm-item ${i === this.menuIndex ? "active" : ""}"><span>${lbl}</span><span>${i === this.menuIndex ? "▶" : ""}</span></div>`).join("")}
          </div>
          <div class="wm-hint"><span>[Steuerkreuz ↑/↓] Wählen</span><span>[Bestätigen]</span><span>[Zurück / Menü]</span></div>
        </div>
      `;
    } else if (this.mode === "workbench") {
      const actDurPct = Math.round((params.weaponDurability / Math.max(1, params.weapon.maxDurability)) * 100);
      const heroEntries = HERO_WORKBENCH_IDS.map((id) => {
        const w = params.weapons.find((x) => x.id === id) ?? params.weapons[0];
        const d = params.durabilities[w.id] ?? w.maxDurability;
        const pct = Math.round((d / Math.max(1, w.maxDurability)) * 100);
        const dps = Math.round(w.damage / Math.max(0.15, w.cooldown));
        const equipped = w.id === params.weapon.id;
        return { w, pct, dps, equipped };
      });
      const rows = [
        {
          left: `Aktive Waffe reparieren (${params.weapon.name} · ${actDurPct}% → 100%)`,
          right: `150 PP`,
        },
        {
          left: `Alle 20 Kombi-Waffen vollständig reparieren`,
          right: `400 PP`,
        },
        ...heroEntries.map((h) => ({
          left: `${h.equipped ? "★ " : ""}${h.w.name} <span class="wm-badge">${h.w.element.toUpperCase()}</span>`,
          right: `${h.dps} DPS · ${h.pct}% Haltbarkeit`,
        })),
      ];
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">DR4 Kombi-Werkbank</div>
          <div class="wm-subtitle">PP-Guthaben: <strong style="color:#ffd27d">${params.progress.ppScore.toLocaleString("de-CH")} PP</strong> · Aktiv: ${params.weapon.name} (${actDurPct}%) · 100% Controller</div>
          <div class="wm-menu-list">
            ${rows.map((r, i) => `<div class="wm-item ${i === this.menuIndex ? "active" : ""}"><span>${r.left}</span><span style="font-size:12px;color:#ffd27d;">${r.right}${i === this.menuIndex ? " ▶" : ""}</span></div>`).join("")}
          </div>
          <div class="wm-hint"><span>[Steuerkreuz ↑/↓] Wählen</span><span>[Bestätigen] Schmieden / Reparieren</span><span>[Zurück] Schliessen</span></div>
        </div>
      `;
    } else if (this.mode === "map") {
      this.overlayEl.innerHTML = `
        <div class="wm-panel" style="text-align:center;">
          <div class="wm-title">Mall-Übersichtskarte (${this.mapFloor})</div>
          <div class="wm-subtitle">[Steuerkreuz ←/→] Etage wechseln (EG / OG1) · [Zurück / Karte] Schliessen</div>
          <canvas id="wm-fullmap" width="360" height="360" style="width:min(360px,52dvh);height:min(360px,52dvh);margin:10px auto;display:block;border-radius:50%;border:2px solid rgba(255,210,125,0.5);"></canvas>
          <div class="wm-hint" style="justify-content:center;">
            <span>● Gold: Hank</span><span>⚒ Cyan: Werkbank</span><span>◆ Gelb: Event</span><span>☠ Rot: Boss</span><span>▬ Gold: Rolltreppe</span>
          </div>
        </div>
      `;
      const fm = this.overlayEl.querySelector("#wm-fullmap") as HTMLCanvasElement | null;
      if (fm) this.drawCircularMap(fm, params.playerPos, params.playerYaw, params.zombies, this.mapFloor, params.activeEvent, true);
    } else if (this.mode === "raids") {
      const done = params.quests.filter(q => q.completed).length;
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">Mall-Raids & Medaillen (${done}/${params.quests.length})</div>
          <div class="wm-subtitle">Medaillen freigeschaltet: ${params.progress.medals.length} / 8 · [Zurück / Steuerkreuz ↓] Schliessen</div>
          <div class="wm-menu-list">
            ${params.quests.map(q => `
              <div class="wm-item ${q.completed ? "" : "active"}">
                <div>
                  <div style="font-weight:800;color:${q.completed ? "#86efac" : "#ffd27d"};">${q.completed ? "✓ " : ""}${q.title}</div>
                  <div style="font-size:12px;color:#cbd5e1;">${q.description}</div>
                </div>
                <span class="wm-badge">${q.progress}/${q.targetCount}</span>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    } else if (this.mode === "gm") {
      const targetWing = WINGS[this.gmTeleportIndex];
      const items = [
        `Teleport Flügel (←/→): ${targetWing.name}`,
        "Teleport 2F Galerie (OG1)",
        "Zombie-Welle (+6) spawnen",
        "Maniac-Boss in Zone spawnen",
        "Zufällige Kombiwaffe ausrüsten",
        "Vollständige Heilung (100% HP)",
        `God-Mode: ${params.cheats.godMode ? "AN" : "AUS"}`,
        `One-Hit-Kill: ${params.cheats.oneHitKill ? "AN" : "AUS"}`,
        `Unendliche Haltbarkeit: ${params.cheats.infiniteDurability ? "AN" : "AUS"}`,
        `Max-Gore: ${params.cheats.maxGore ? "AN" : "AUS"}`,
        `Beleuchtung: ${this.lightingLabel}`,
      ];
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">GM-Kontrollmenü</div>
          <div class="wm-subtitle"><span class="wm-badge" style="background:rgba(168,28,36,0.45);border-color:#ff6b6b;">GM AUTORISIERT · ${this.playerId}</span> · Alle 4 Schultertasten (0.6s)</div>
          <div class="wm-menu-list">
            ${items.map((lbl, i) => `<div class="wm-item ${i === this.menuIndex ? "active" : ""}"><span>${lbl}</span><span>${i === this.menuIndex ? "▶" : ""}</span></div>`).join("")}
          </div>
          <div class="wm-hint"><span>[Steuerkreuz ↑/↓] Wählen</span><span>[Bestätigen] Auslösen</span><span>[Zurück] Schliessen</span></div>
        </div>
      `;
    }

    const activeEl = this.overlayEl.querySelector(".wm-item.active") as HTMLElement | null;
    if (activeEl) activeEl.scrollIntoView({ block: "nearest" });
  }

  private drawCircularMap(
    canvas: HTMLCanvasElement,
    playerPos: { x: number; y: number; z: number },
    playerYaw: number,
    zombies: ZombieEntity[],
    floor: FloorId,
    activeEvent: DynamicMallEvent | null,
    isFullMap: boolean
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssSize = isFullMap ? 360 : 96;
    const targetPx = Math.round(cssSize * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    const w = cssSize;
    const cx = w * 0.5;
    const cy = w * 0.5;
    const scale = (w * 0.46) / (isFullMap ? 98 : 66);

    ctx.fillStyle = "#0b0f1a";
    ctx.fillRect(0, 0, w, w);

    // Exterior Themed Districts (Parking Lot, Film Backlot, Holiday Market)
    const extDistricts: { x: number; z: number; rw: number; rh: number; col: string; lbl: string }[] = [
      { x: -16, z: 74, rw: 66, rh: 38, col: "rgba(107,182,232,0.22)", lbl: "PARKPLATZ" },
      { x: 76, z: 0, rw: 38, rh: 46, col: "rgba(255,159,67,0.22)", lbl: "FILM-BACKLOT" },
      { x: 0, z: -75, rw: 46, rh: 34, col: "rgba(231,76,60,0.22)", lbl: "WINTERMARKT" },
    ];
    for (const d of extDistricts) {
      const dx = cx + (d.x - d.rw * 0.5) * scale;
      const dy = cy + (d.z - d.rh * 0.5) * scale;
      ctx.fillStyle = d.col;
      ctx.strokeStyle = "rgba(255,210,125,0.45)";
      ctx.lineWidth = isFullMap ? 1.2 : 0.7;
      ctx.fillRect(dx, dy, d.rw * scale, d.rh * scale);
      ctx.strokeRect(dx, dy, d.rw * scale, d.rh * scale);
      if (isFullMap) {
        ctx.fillStyle = "#cfe5ff";
        ctx.font = "bold 9px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(d.lbl, cx + d.x * scale, cy + d.z * scale + 3);
      }
    }

    // Outer Mall Promenade Ring (R = 48)
    ctx.strokeStyle = "rgba(201,166,107,0.34)";
    ctx.lineWidth = isFullMap ? 9 : 3.2;
    ctx.beginPath();
    ctx.arc(cx, cy, 48 * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Atrium ring
    ctx.strokeStyle = "rgba(255,210,125,0.52)";
    ctx.lineWidth = isFullMap ? 2 : 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, ATRIUM_RADIUS * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Radial wings (interior only)
    for (const wing of WINGS) {
      if (wing.id === "atrium" || wing.id === "parking_lot" || wing.id === "film_backlot" || wing.id === "holiday_market") continue;
      const x1 = cx + Math.cos(wing.angleRad) * 24 * scale;
      const y1 = cy + Math.sin(wing.angleRad) * 24 * scale;
      const x2 = cx + Math.cos(wing.angleRad) * 52 * scale;
      const y2 = cy + Math.sin(wing.angleRad) * 52 * scale;
      ctx.strokeStyle = "rgba(180,200,235,0.32)";
      ctx.lineWidth = isFullMap ? 10 : 3.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (isFullMap) {
        ctx.fillStyle = "#ffd27d";
        ctx.font = "bold 9px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(wing.shortName, x2, y2);
      }
    }

    // Exported STAIR_RAMPS (glowing gold escalator arcs)
    ctx.strokeStyle = "#ffd27d";
    ctx.lineWidth = isFullMap ? 4 : 2;
    for (const r of STAIR_RAMPS) {
      const midR = ((r.rMin + r.rMax) * 0.5) * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, midR, r.angle - r.arcHalf, r.angle + r.arcHalf);
      ctx.stroke();
    }

    // Exported MALL_SHOPS dots around OG1 ring
    if (isFullMap) {
      ctx.fillStyle = "rgba(255,210,125,0.65)";
      for (const sh of MALL_SHOPS) {
        const sx = cx + Math.cos(sh.angle) * (ATRIUM_RADIUS - 1) * scale;
        const sy = cy + Math.sin(sh.angle) * (ATRIUM_RADIUS - 1) * scale;
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      }
    }

    const pulse = 0.65 + 0.35 * Math.sin(performance.now() * 0.008);

    // Zombies & pulsing Boss skull pings
    for (let i = 0; i < zombies.length; i++) {
      const z = zombies[i];
      if (!z.alive) continue;
      const zx = cx + z.position.x * scale;
      const zy = cy + z.position.z * scale;
      if (z.isBoss) {
        ctx.fillStyle = `rgba(255, 72, 72, ${pulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(zx, zy, isFullMap ? 6 : 3.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "rgba(235, 95, 95, 0.72)";
        ctx.fillRect(zx - 1.2, zy - 1.2, 2.4, 2.4);
      }
    }

    // Pulsing Combo-Weapon Workbench anvil/wrench icons
    for (const wb of WORKBENCH_POSITIONS) {
      const wx = cx + wb.pos[0] * scale;
      const wy = cy + wb.pos[2] * scale;
      const r = isFullMap ? 7.5 : 4.2;
      ctx.save();
      ctx.fillStyle = `rgba(96, 210, 255, ${(0.55 + 0.45 * pulse).toFixed(2)})`;
      ctx.strokeStyle = "#ffd27d";
      ctx.lineWidth = isFullMap ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#0b0f1a";
      ctx.font = `bold ${isFullMap ? 10 : 7}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚒", wx, wy + 0.5);
      ctx.restore();
    }

    // Pulsing Dynamic Event diamond ping + edge arrow if other floor
    if (activeEvent && activeEvent.active) {
      const ex = cx + activeEvent.pos[0] * scale;
      const ey = cy + activeEvent.pos[2] * scale;
      ctx.fillStyle = `rgba(255, 210, 125, ${pulse.toFixed(2)})`;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(Math.PI / 4);
      const sz = isFullMap ? 6 : 3.5;
      ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
      ctx.restore();
      if (activeEvent.floor !== floor) {
        ctx.fillStyle = "#ffd27d";
        ctx.font = "bold 9px sans-serif";
        ctx.fillText(activeEvent.floor === "OG1" ? "▲" : "▼", ex + 4, ey - 3);
      }
    }

    // Player arrow
    const px = cx + playerPos.x * scale;
    const py = cy + playerPos.z * scale;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw + Math.PI);
    ctx.fillStyle = "#ffd27d";
    ctx.beginPath();
    ctx.moveTo(0, isFullMap ? -7 : -4.5);
    ctx.lineTo(isFullMap ? 5 : 3, isFullMap ? 5 : 3.5);
    ctx.lineTo(isFullMap ? -5 : -3, isFullMap ? 5 : 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }
}
