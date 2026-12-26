import { computeCompletionTracker } from "../gameplay/mallMinigames";
import type {
  DynamicMallEvent,
  FloorId,
  ArmorSetId,
  CompanionAnaSaveState,
  ConsumableItemId,
  GMCheatsState,
  GMFunToysState,
  InputState,
  ZoneClearStatus,
  PlayerProgress,
  RaidQuest,
  WeaponDef,
  ZoneId,
} from "../types";
import type { ZombieEntity } from "../entities/zombieSystem";
import { BRAND_FREE_CONTROLS } from "../input/controllerInput";
import { ATRIUM_RADIUS, MALL_SHOPS, STAIR_RAMPS, WINGS } from "../world/CircularMallWorld";
import { WORKBENCH_POSITIONS } from "../world/Wave5WorldExpansion";
import { ARMOR_SETS, CONSUMABLE_ITEMS, ForbiddenGearManager } from "../gameplay/forbiddenGearSystem";

export type UIMode = "start" | "playing" | "pause" | "map" | "raids" | "gm" | "workbench" | "defeated";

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
  onBuyOrEquipArmor: (id: ArmorSetId) => void;
  onBuyConsumable: (id: ConsumableItemId) => void;
  onUseConsumable: (id: ConsumableItemId) => void;
  onGMFunToyAction: (action: string) => void;
  onRespawnShelter: () => void;
  onToggleCompanionAna: () => void;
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

// Wave 23 (Livia): Brand-Free 2-Column Controller Legend for Pause Menu (915x412 100-150% safe, 0 Touch, 0 Vibration)
export const PAUSE_CONTROL_LEGEND = [
  { key: "A / B", action: "Springen / Ausweichen" },
  { key: "X / Y", action: "Leicht / Schwer (Halten)" },
  { key: "LB / RB", action: "Waffenrad / Nächste Waffe" },
  { key: "LT / RT", action: "Zielen / Schnellwurf" },
  { key: "LB + RB", action: "Adrenalin / 360° Finisher" },
  { key: "✚ ↑", action: "Heilen (Thermos)" },
  { key: "✚ ↓", action: "Kamera-Perspektive" },
  { key: "✚ ← / →", action: "Schnellslot wechseln" },
  { key: "L3 / R3", action: "Sprint / Ziel-Lock-On" },
  { key: "Start / View", action: "Pause / 3-Ebenen-Karte" },
] as const;

export class MallUI {
  private readonly root: HTMLElement;
  private readonly cb: MallUICallbacks;

  public mode: UIMode = "start";
  public uiScale: 100 | 125 | 150 = 100;
  // STRICT GM-LOCK: sandro_walder is authorized owner profile; any other playerId (e.g. guest_player) is strictly locked out
  public playerId = "sandro_walder";
  private gmReturnMode: "start" | "playing" | "pause" = "playing";
  private aimReticleEl!: HTMLElement;
  private lockMarkerEl!: HTMLElement;
  private lockLabelEl!: HTMLElement;
  private aimReticleVisible = false;
  public mapFloor: FloorId = "EG";
  public lightingLabel = "Midnight Horror";

  private menuIndex = 0;
  private gmTeleportIndex = 0;
  public pauseTab: "main" | "armor" | "items" | "tracker" = "main";
  public gmTab: "cheats" | "spawns" | "teleport" = "cheats";
  public snowplowTurboLabel = "AUS";
  private sceneBannerTimer = 0;
  private sceneBannerEl!: HTMLDivElement;
  private sceneBannerTitle!: HTMLDivElement;
  private sceneBannerSub!: HTMLDivElement;
  private hudRaidBox!: HTMLDivElement;
  private raidPulseTimer = 0;
  private hudArmorBadge!: HTMLSpanElement;
  private hudQuickslotText!: HTMLSpanElement;
  private prevArmorStr = "";
  private prevQuickslotStr = "";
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
  private hudEcgLine!: SVGPolylineElement;
  private hudEcgBpm!: HTMLSpanElement;
  private prevEcgState = "";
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
  private unifiedBarEl!: HTMLDivElement;
  private paTickerText = "";
  private toastColor = "#fff5d6";
  private toastBorder = "#ffd27d";
  private toastBg = "rgba(12, 16, 28, 0.88)";
  private prevUnifiedKey = "";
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
        padding: max(8px, env(safe-area-inset-top)) 10px max(8px, env(safe-area-inset-bottom)) 10px;
        font-size: 12px;
      }
      .wm-tl { transform-origin: top left; transform: scale(var(--wm-hud-eff-scale, var(--wm-hud-scale, 1))); }
      .wm-tc { transform-origin: top center; transform: scale(var(--wm-hud-eff-scale, var(--wm-hud-scale, 1))); }
      .wm-tr { transform-origin: top right; transform: scale(var(--wm-hud-eff-scale, var(--wm-hud-scale, 1))); }
      .wm-bl { transform-origin: bottom left; transform: scale(var(--wm-hud-eff-scale, var(--wm-hud-scale, 1))); width: auto; min-width: 228px; max-width: 286px; }
      .wm-bc { transform-origin: bottom center; transform: scale(var(--wm-hud-eff-scale, var(--wm-hud-scale, 1))); }
      .wm-br { transform-origin: bottom right; transform: scale(var(--wm-hud-eff-scale, var(--wm-hud-scale, 1))); }
      .wm-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; width: 100%; }
      .wm-row-bot { display: flex; justify-content: space-between; align-items: flex-end; gap: 8px; width: 100%; }
      .wm-card {
        background: rgba(10, 14, 22, 0.66);
        border: 1px solid rgba(255, 210, 125, 0.28);
        border-radius: 8px; padding: 5px 8px;
        box-shadow: 0 4px 14px rgba(0,0,0,0.40);
        backdrop-filter: blur(5px);
        box-sizing: border-box;
      }
      #wm-hp-card { width: 204px; max-width: 215px; }
      #wm-weapon-card { width: 204px; max-width: 215px; }
      #wm-top-center-slot {
        flex: 0 1 auto; display: flex; flex-direction: column; align-items: center;
        max-width: min(300px, 44vw); min-width: 0; pointer-events: none;
      }
      #wm-unified-bar {
        position: absolute; bottom: 8px; left: 50%;
        transform-origin: bottom center;
        transform: translateX(-50%) scale(var(--wm-hud-eff-scale, var(--wm-hud-scale, 1)));
        display: none; align-items: center; justify-content: center;
        max-width: min(380px, 44vw); padding: 4px 12px; border-radius: 8px;
        background: rgba(12, 16, 28, 0.86); border: 1px solid rgba(255, 210, 125, 0.55);
        color: #fff5d6; font-size: 11px; font-weight: 800; letter-spacing: 0.02em;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        box-shadow: 0 4px 16px rgba(0,0,0,0.52); text-align: center;
      }
      #wm-combo-wrap { max-width: 146px; min-width: 110px; text-align: right; border-color: #ffd27d; padding: 4px 8px; }
      .wm-tr {
        background: transparent !important; border: none !important;
        box-shadow: none !important; backdrop-filter: none !important; padding: 0 !important;
        position: relative;
      }
      .wm-tr canvas {
        display: block; width: 102px; height: 102px; border-radius: 50%;
        border: 1.5px solid rgba(255, 210, 125, 0.42);
        box-shadow: 0 4px 14px rgba(0,0,0,0.48);
      }
      @keyframes wmEcgSweep {
        0% { stroke-dashoffset: 180; }
        100% { stroke-dashoffset: 0; }
      }
      .wm-ecg-wrap {
        display: flex; align-items: center; gap: 5px; margin-top: 2px;
        background: rgba(4, 8, 12, 0.72); border: 1px solid rgba(255,255,255,0.08);
        border-radius: 5px; padding: 1px 4px;
      }
      #wm-ecg-svg { width: 78px; height: 14px; display: block; overflow: visible; flex: 1; }
      #wm-ecg-line {
        fill: none; stroke: #22c55e; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round;
        stroke-dasharray: 180; animation: wmEcgSweep var(--ecg-dur, 1.45s) linear infinite;
        filter: drop-shadow(0 0 2px currentColor);
      }
      .wm-bar {
        height: 4px; border-radius: 4px; background: rgba(255,255,255,0.14);
        overflow: hidden; margin-top: 3px;
      }
      .wm-bar-fill {
        height: 100%; width: 100%; transform-origin: left center; will-change: transform;
      }
      .wm-badge {
        display: inline-block; padding: 1px 5px; border-radius: 5px;
        font-size: 10px; font-weight: 800; letter-spacing: 0.04em;
        background: rgba(255, 210, 125, 0.16); color: #ffd27d;
        border: 1px solid rgba(255, 210, 125, 0.38);
      }
      .wm-scene-banner {
        display: none; align-items: center; justify-content: flex-start; gap: 5px;
        background: rgba(12, 16, 26, 0.82); border-left: 3px solid #C9A66B;
        border-radius: 6px; padding: 3px 10px; pointer-events: none;
        max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        box-shadow: 0 4px 14px rgba(0,0,0,0.45);
        transition: opacity 0.35s ease;
      }
      @media (max-width: 1024px), (max-height: 540px) {
        #wm-sb-sub { display: none; }
      }
      #wm-boss-wrap {
        display: none; width: min(250px, 40vw); padding: 4px 9px;
        background: rgba(14, 18, 28, 0.84); border-color: rgba(255, 138, 118, 0.56);
      }
      #wm-evt-wrap {
        display: none; max-width: 100%; padding: 3px 10px; text-align: center;
        border-color: #ffd27d; background: rgba(168, 28, 36, 0.82);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      #wm-raid-box {
        display: none; max-width: 100%; padding: 3px 9px; text-align: center;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      /* Phone Landscape & Compact Viewports (S23 Ultra 915x412, 844x390, <=1024px or <=540px height) */
      @media (max-width: 1024px), (max-height: 540px) {
        .wm-hud {
          padding: 6px 8px;
          font-size: 10.5px;
          --wm-hud-eff-scale: min(var(--wm-hud-scale, 1), 1.12);
        }
        .wm-card { padding: 3px 6px; border-radius: 7px; }
        #wm-hp-card { width: 162px; max-width: 168px; }
        #wm-weapon-card { width: 168px; max-width: 178px; }
        #wm-ecg-svg { width: 62px; height: 12px; }
        #wm-top-center-slot { max-width: min(245px, 42vw); }
        #wm-boss-wrap { width: min(225px, 40vw); padding: 3px 7px; }
        #wm-unified-bar { max-width: min(310px, 42vw); padding: 3px 9px; font-size: 10px; }
        #wm-combo-wrap { max-width: 118px; min-width: 96px; padding: 3px 6px; }
        .wm-tr canvas { width: 78px !important; height: 78px !important; }
      }
      .wm-tabs { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
      .wm-tab {
        padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 800;
        background: rgba(255,255,255,0.06); color: #b7c2d6; border: 1px solid rgba(255,255,255,0.12);
      }
      .wm-tab.active {
        background: rgba(168, 28, 36, 0.65); color: #ffd27d; border-color: #ffd27d;
      }
      .wm-overlay {
        position: absolute; inset: 0; display: none;
        align-items: center; justify-content: center;
        background: radial-gradient(circle at center, rgba(16, 18, 28, 0.72), rgba(7, 9, 14, 0.92));
        backdrop-filter: blur(7px); padding: 10px; box-sizing: border-box;
      }
      .wm-overlay.wm-start-live {
        background: linear-gradient(180deg, rgba(8, 12, 20, 0.14) 0%, rgba(8, 12, 20, 0.56) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        align-items: center;
        padding: 8px 12px;
      }
      .wm-overlay.wm-start-live .wm-panel {
        background: rgba(10, 14, 24, 0.84);
        width: min(860px, 96vw);
        max-height: 94dvh;
        overflow: hidden;
      }
      .wm-panel {
        width: min(700px, 94vw); max-height: 90dvh; overflow-y: auto;
        background: linear-gradient(160deg, rgba(20, 22, 34, 0.97), rgba(11, 13, 21, 0.97));
        border: 1.5px solid rgba(255, 210, 125, 0.42);
        border-radius: 14px; padding: 14px 18px;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.72);
        box-sizing: border-box;
      }
      .wm-start-grid {
        display: grid; grid-template-columns: 1.02fr 1.15fr; gap: 14px; align-items: center;
      }
      .wm-pad-box {
        background: rgba(8, 11, 18, 0.78);
        border: 1px solid rgba(255, 210, 125, 0.30);
        border-radius: 10px; padding: 8px 10px;
        display: flex; flex-direction: column; align-items: center; gap: 4px;
      }
      .wm-pad-title {
        font-size: 10px; font-weight: 900; letter-spacing: 0.08em;
        text-transform: uppercase; color: #ffd27d; width: 100%;
        display: flex; justify-content: space-between; align-items: center;
        border-bottom: 1px solid rgba(255,255,255,0.10); padding-bottom: 3px;
      }
      .wm-pad-svg { width: 100%; max-width: 390px; height: auto; display: block; }
      @media (max-height: 460px), (max-width: 960px) {
        .wm-overlay.wm-start-live .wm-panel { padding: 9px 12px; border-radius: 11px; }
        .wm-start-grid { gap: 10px; grid-template-columns: 0.95fr 1.18fr; }
        .wm-title { font-size: 16px !important; }
        .wm-subtitle { font-size: 10px !important; margin-top: 2px !important; }
        .wm-menu-list { gap: 4px !important; margin-top: 7px !important; }
        .wm-item { padding: 5px 9px !important; font-size: 11px !important; }
        .wm-pad-box { padding: 5px 7px; }
        .wm-pad-svg { max-width: 345px; max-height: 215px; }
      }
      .wm-title {
        font-size: 21px; font-weight: 900; letter-spacing: 0.04em;
        color: #ffd27d; text-transform: uppercase;
      }
      .wm-subtitle { color: #c7d0e0; font-size: 11.5px; margin-top: 3px; }
      .wm-menu-list { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
      .wm-item {
        display: flex; justify-content: space-between; align-items: center;
        padding: 7px 11px; border-radius: 8px;
        background: rgba(255,255,255,0.045); border: 1px solid rgba(255,255,255,0.08);
        color: #e8eef9; font-weight: 600; font-size: 12.5px;
      }
      .wm-item { cursor: pointer; pointer-events: auto; width: 100%; text-align: left; font-family: inherit; transition: border-color 0.1s ease, background 0.1s ease, box-shadow 0.1s ease; }
      .wm-item.active {
        background: linear-gradient(90deg, rgba(196, 36, 46, 0.78), rgba(255, 210, 125, 0.34));
        border-color: #ffd27d; color: #fffdf5;
        box-shadow: 0 0 0 2px rgba(255, 210, 125, 0.85), 0 0 14px rgba(255, 210, 125, 0.42);
      }
      .wm-item-grid2 {
        display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-top: 7px;
      }
      .wm-item-grid2 .wm-item { padding: 5px 8px; font-size: 11px; }
      .wm-pill {
        display: inline-flex; align-items: center; justify-content: center;
        min-width: 17px; height: 17px; padding: 0 4px; border-radius: 999px;
        font-size: 10px; font-weight: 900; line-height: 1; margin-right: 4px;
        vertical-align: middle;
      }
      .wm-pill-a { background: #2ecc71; color: #07190e; }
      .wm-pill-b { background: #e74c3c; color: #ffffff; }
      .wm-pill-x { background: #3498db; color: #ffffff; }
      .wm-pill-y { background: #f1c40f; color: #141925; }
      .wm-pill-g { background: rgba(255,210,125,0.22); border: 1px solid #ffd27d; color: #ffd27d; }
      .wm-pill-s { background: rgba(154,212,255,0.18); border: 1px solid rgba(154,212,255,0.75); color: #cde9ff; font-size: 9px; padding: 0 5px; }
      .wm-pill-d { background: rgba(180,196,220,0.16); border: 1px solid rgba(210,224,244,0.62); color: #eef4ff; font-size: 9px; padding: 0 5px; }
      .wm-ctrl-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 7px; margin-top: 4px; }
      .wm-ctrl-row { display: flex; align-items: center; gap: 5px; padding: 2.5px 5px; border-radius: 6px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07); font-size: 9.5px; color: #e8eef9; white-space: nowrap; overflow: hidden; }
      .wm-ctrl-row span:last-child { overflow: hidden; text-overflow: ellipsis; }
      .wm-hud-actions { display: flex; align-items: center; justify-content: space-between; gap: 5px; margin-top: 3px; font-size: 9px; font-weight: 700; }
      .wm-hud-chip { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; color: #e8eef9; }
      .wm-hud-chip .wm-pill { min-width: 15px; height: 15px; font-size: 8.5px; padding: 0 4px; margin-right: 0; }
      .wm-aim-reticle {
        position: fixed; left: 50%; top: 50%; width: 34px; height: 34px;
        transform: translate(-50%, -50%); pointer-events: none; z-index: 28; display: none;
      }
      .wm-aim-reticle::before, .wm-aim-reticle::after {
        content: ""; position: absolute; background: rgba(255, 232, 160, 0.92);
        box-shadow: 0 0 6px rgba(0, 0, 0, 0.85);
      }
      .wm-aim-reticle::before { left: 50%; top: 2px; width: 2px; height: 30px; transform: translateX(-50%); }
      .wm-aim-reticle::after { top: 50%; left: 2px; height: 2px; width: 30px; transform: translateY(-50%); }
      .wm-aim-reticle .wm-aim-ring {
        position: absolute; inset: 5px; border-radius: 50%;
        border: 2px solid #ffd27d; box-shadow: 0 0 10px rgba(255, 210, 125, 0.7);
      }
      .wm-aim-reticle.locked .wm-aim-ring {
        border-color: #ff4d4d; box-shadow: 0 0 14px rgba(255, 77, 77, 0.95);
      }
      .wm-lock-marker {
        position: fixed; left: 0; top: 0; width: 34px; height: 34px;
        transform: translate(-50%, -50%); pointer-events: none; z-index: 29; display: none;
      }
      .wm-lock-diamond {
        width: 24px; height: 24px; margin: 5px auto 0;
        border: 2.5px solid #ff4d4d; transform: rotate(45deg);
        box-shadow: 0 0 12px rgba(255, 77, 77, 0.95), inset 0 0 8px rgba(255, 210, 125, 0.55);
      }
      .wm-lock-label {
        position: absolute; left: 50%; top: -16px; transform: translateX(-50%);
        white-space: nowrap; font-size: 9.5px; font-weight: 900; color: #fff2cc;
        background: rgba(140, 16, 24, 0.88); border: 1px solid #ffd27d;
        border-radius: 4px; padding: 1px 5px; letter-spacing: 0.04em;
      }
      .wm-pause-split {
        display: grid; grid-template-columns: 1.08fr 1fr; gap: 0.65em; align-items: start;
      }
      .wm-pause-split .wm-menu-list { max-height: 54dvh; overflow-y: auto; gap: 0.24em; }
      .wm-pause-split .wm-item { padding: 0.32em 0.58em; font-size: 0.84em; }
      .wm-legend-grid {
        display: grid; grid-template-columns: 1fr; gap: 0.20em;
        padding: 0.42em 0.56em; border-radius: 0.48em;
        background: rgba(10, 14, 22, 0.78);
        border: 1px solid rgba(245, 197, 66, 0.26); pointer-events: none;
      }
      .wm-legend-hdr {
        font-size: 0.74em; font-weight: 800; letter-spacing: 0.06em;
        text-transform: uppercase; color: #f5c542; margin-bottom: 0.16em;
        border-bottom: 1px solid rgba(255, 255, 255, 0.10); padding-bottom: 0.16em;
      }
      .wm-legend-row {
        display: flex; align-items: center; justify-content: space-between;
        gap: 0.45em; font-size: 0.80em; line-height: 1.22; min-width: 0;
      }
      .wm-legend-key {
        flex: 0 0 auto; padding: 0.10em 0.38em; border-radius: 0.28em;
        background: rgba(245, 197, 66, 0.16); border: 1px solid rgba(245, 197, 66, 0.45);
        color: #f5c542; font-weight: 700; white-space: nowrap;
      }
      .wm-legend-act {
        color: #e6edf5; text-align: right; overflow: hidden;
        text-overflow: ellipsis; white-space: nowrap;
      }
      @media (max-width: 640px) { .wm-pause-split { grid-template-columns: 1fr; } }
      .wm-hint {
        margin-top: 8px; font-size: 11px; color: #b7c2d6;
        display: flex; flex-wrap: wrap; gap: 6px 12px;
      }
      .wm-medal, .wm-gp-badge, .wm-wb-prompt, .wm-pa-ticker { display: none !important; }
      .wm-toast {
        position: fixed; top: 10px; left: 50%; transform: translateX(-50%);
        z-index: 75; display: none; pointer-events: none;
        padding: 6px 14px; border-radius: 999px;
        background: rgba(12, 16, 28, 0.94); border: 1.5px solid #ffd27d;
        color: #fff8e8; font-size: 12px; font-weight: 800; letter-spacing: 0.02em;
        box-shadow: 0 8px 26px rgba(0, 0, 0, 0.72); white-space: nowrap;
      }
      .wm-wheel {
        position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
        width: 260px; height: 260px; border-radius: 50%;
        background: radial-gradient(circle, rgba(16, 18, 28, 0.92) 32%, rgba(16, 18, 28, 0.72) 100%);
        border: 2px solid rgba(255, 210, 125, 0.62);
        display: none; z-index: 42;
      }
      .wm-wheel-slot {
        position: absolute; width: 102px; padding: 4px 6px; border-radius: 8px;
        background: rgba(14, 16, 26, 0.9); border: 1px solid rgba(255,255,255,0.16);
        text-align: center; font-size: 10.5px; font-weight: 700; color: #dce3f0;
        transform: translate(-50%, -50%);
      }
      .wm-wheel-slot.sel {
        background: rgba(168, 28, 36, 0.85); border-color: #ffd27d; color: #fff8e8;
        box-shadow: 0 0 14px rgba(255, 210, 125, 0.55);
      }
      .wm-pop-layer { position: absolute; inset: 0; pointer-events: none; z-index: 36; overflow: hidden; }
      .wm-pop {
        position: absolute; left: 50%; top: 38%; font-weight: 900; font-size: 14px;
        text-shadow: 0 2px 8px rgba(0,0,0,0.9); opacity: 0; will-change: transform, opacity;
        transition: transform 0.9s ease-out, opacity 0.9s ease-out;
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

    this.aimReticleEl = document.createElement("div");
    this.aimReticleEl.id = "wm-aim-reticle";
    this.aimReticleEl.className = "wm-aim-reticle";
    this.aimReticleEl.innerHTML = '<div class="wm-aim-ring"></div>';

    this.lockMarkerEl = document.createElement("div");
    this.lockMarkerEl.id = "wm-lock-marker";
    this.lockMarkerEl.className = "wm-lock-marker";
    this.lockMarkerEl.innerHTML = '<div class="wm-lock-label">LOCK</div><div class="wm-lock-diamond"></div>';
    this.lockLabelEl = this.lockMarkerEl.querySelector(".wm-lock-label") as HTMLElement;

    this.root.appendChild(this.hudEl);
    this.root.appendChild(this.aimReticleEl);
    this.root.appendChild(this.lockMarkerEl);
    this.root.appendChild(this.popupLayer);
    this.root.appendChild(this.gamepadBadgeEl);
    this.root.appendChild(this.wheelEl);
    this.root.appendChild(this.overlayEl);
    this.root.appendChild(this.medalEl);
    this.root.appendChild(this.toastEl);
  }

  private mountHudOnce(): void {
    // Minimal, calm, non-intrusive 3-corner HUD (Selina Polish: >= 82% free 3D view, 0 controls wall!)
    this.hudEl.innerHTML = `
      <div class="wm-row">
        <div id="wm-hp-card" class="wm-card wm-tl">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
            <span id="wm-lvl" class="wm-badge">LVL 1</span>
            <span id="wm-armor-badge" style="color:#8ac4f2;font-weight:700;font-size:9.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Ohne Set</span>
            <span id="wm-pp" style="color:#ffe29a;font-weight:800;font-size:10px;white-space:nowrap;">0 PP</span>
          </div>
          <div class="wm-ecg-wrap">
            <svg id="wm-ecg-svg" viewBox="0 0 110 20" preserveAspectRatio="none">
              <polyline id="wm-ecg-line" points="0,11 18,11 23,8 28,11 35,11 39,14 44,2 49,18 54,11 63,11 68,7 74,11 92,11 96,13 100,4 104,16 110,11" />
            </svg>
            <span id="wm-ecg-bpm" style="font-family:monospace;font-size:9.5px;font-weight:800;color:#4ade80;white-space:nowrap;">68 BPM</span>
          </div>
          <div class="wm-bar"><div id="wm-hp-fill" class="wm-bar-fill" style="background:linear-gradient(90deg,#15803d,#4ade80);"></div></div>
          <div style="display:flex;justify-content:space-between;font-size:10px;color:#cfd6e4;margin-top:2px;gap:4px;">
            <span id="wm-hp-txt" style="white-space:nowrap;">HP 100/100</span>
            <span id="wm-zone" style="color:#ffd27d;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Atrium</span>
          </div>
        </div>

        <div id="wm-top-center-slot" class="wm-tc">
          <div id="wm-boss-wrap" class="wm-card">
            <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:800;color:#ffd0c2;letter-spacing:0.03em;gap:6px;">
              <span id="wm-boss-name" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">MANIAC</span>
              <span id="wm-boss-hp" style="white-space:nowrap;">100%</span>
            </div>
            <div class="wm-bar"><div id="wm-boss-fill" class="wm-bar-fill" style="background:linear-gradient(90deg,#b91c1c,#f59e0b);"></div></div>
          </div>

          <div id="wm-scene-banner" class="wm-scene-banner">
            <span id="wm-sb-title" style="font-size:11px;font-weight:900;letter-spacing:0.06em;color:#ffd27d;"></span>
            <span id="wm-sb-sub" style="font-size:10px;color:#cbd5e1;"></span>
          </div>

          <div id="wm-evt-wrap" class="wm-card">
            <span id="wm-evt-txt" style="color:#fff4d4;font-weight:800;font-size:10px;"></span>
          </div>

          <div id="wm-raid-box" class="wm-card">
            <span id="wm-q-title" style="color:#ffd27d;font-weight:800;font-size:10px;"></span>
            <span id="wm-q-prog" style="color:#dbe3f2;font-size:10px;margin-left:5px;"></span>
          </div>
          <div id="wm-pa-ticker" class="wm-pa-ticker"></div>
        </div>

        <div class="wm-card wm-tr">
          <canvas id="wm-minimap" width="102" height="102"></canvas>
          <span id="wm-floor-pill" class="wm-badge" style="position:absolute;bottom:-4px;left:50%;transform:translateX(-50%);padding:1px 5px;font-size:9.5px;background:rgba(10,14,22,0.92);">EG</span>
        </div>
      </div>

      <div class="wm-row-bot">
        <div id="wm-weapon-card" class="wm-card wm-bl">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
            <div id="wm-wpn-name" style="font-weight:800;color:#ffd27d;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Flammenschwert</div>
            <span id="wm-wpn-elem" class="wm-badge" style="font-size:9px;">FIRE</span>
          </div>
          <div class="wm-bar"><div id="wm-dur-fill" class="wm-bar-fill" style="background:linear-gradient(90deg,#1d5e3a,#ffd27d);"></div></div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;font-size:9px;color:#cfd6e4;margin-top:2px;">
            <span id="wm-dur-txt" style="white-space:nowrap;">100%</span>
            <span id="wm-qs-pill" class="wm-hud-actions" style="margin-top:0;">
              <span class="wm-hud-chip"><span class="wm-pill wm-pill-g">LB+RB</span><span style="color:#ffd27d;">Adrenalin ×2</span></span>
              <span class="wm-hud-chip"><span class="wm-pill wm-pill-a">✚↑</span><span style="color:#6ef0a4;">Heilen ×3</span></span>
            </span>
          </div>
          <div id="wm-charge-wrap" class="wm-bar" style="display:none;">
            <div id="wm-charge-fill" class="wm-bar-fill" style="background:#ff7b29;"></div>
          </div>
        </div>

        <div id="wm-unified-bar"></div>

        <div id="wm-combo-wrap" class="wm-card wm-br" style="display:none;">
          <div style="font-weight:900;font-size:15px;color:#ffd27d;line-height:1.05;"><span id="wm-combo-cnt">0</span>× KOMBO</div>
          <div id="wm-combo-tier" style="font-size:9.5px;font-weight:800;color:#f5d07a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">STILLE NACHT</div>
          <div class="wm-bar"><div id="wm-combo-fill" class="wm-bar-fill" style="background:#ffd27d;"></div></div>
        </div>

        <div id="wm-wb-prompt" class="wm-wb-prompt"></div>
      </div>
    `;

    this.hudRaidBox = this.hudEl.querySelector("#wm-raid-box")!;
    this.hudArmorBadge = this.hudEl.querySelector("#wm-armor-badge")!;
    this.hudQuickslotText = this.hudEl.querySelector("#wm-qs-pill")!;
    this.sceneBannerEl = this.hudEl.querySelector("#wm-scene-banner")!;
    this.sceneBannerTitle = this.hudEl.querySelector("#wm-sb-title")!;
    this.sceneBannerSub = this.hudEl.querySelector("#wm-sb-sub")!;
    this.hudHpFill = this.hudEl.querySelector("#wm-hp-fill")!;
    this.hudHpText = this.hudEl.querySelector("#wm-hp-txt")!;
    this.hudEcgLine = this.hudEl.querySelector("#wm-ecg-line")!;
    this.hudEcgBpm = this.hudEl.querySelector("#wm-ecg-bpm")!;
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
    this.unifiedBarEl = this.hudEl.querySelector("#wm-unified-bar")!;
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
    // Wave 16 (Nora Veto #3): True exact 1.00 / 1.25 / 1.50 HUD scaling on all viewports including S23 Ultra 915x412!
    const hudFactor = scale / 100;
    this.root.style.setProperty("--wm-hud-scale", hudFactor.toFixed(3));
    this.lastOverlaySignature = "";
  }

  public openPauseTab(tab: "main" | "armor" | "items" | "tracker"): void {
    this.pauseTab = tab;
    this.menuIndex = 0;
    this.setMode("pause");
  }

  public clearToast(): void {
    this.toastTimer = 0;
    this.toastText = "";
    this.toastEl.style.display = "none";
  }

  public showPaTicker(text: string, duration = 4.5): void {
    this.paTickerText = text;
    this.paTickerTimer = Math.min(duration, 4.8);
  }

  public showToast(text: string, duration = 2.4): void {
    this.toastText = text;
    this.toastTimer = duration;
    const isSaveOk = /gespeichert/i.test(text);
    this.toastBorder = isSaveOk ? "#2ecc71" : "#ffd27d";
    this.toastColor = isSaveOk ? "#eafff2" : "#fff5d6";
    this.toastBg = isSaveOk ? "rgba(12, 42, 24, 0.95)" : "rgba(12, 16, 28, 0.94)";
    this.toastEl.textContent = text;
    this.toastEl.style.borderColor = this.toastBorder;
    this.toastEl.style.color = this.toastColor;
    this.toastEl.style.background = this.toastBg;
    this.toastEl.style.display = "block";
  }

  public getMenuIndex(): number {
    return this.menuIndex;
  }

  public getToastText(): string {
    return this.toastTimer > 0 ? this.toastText : "";
  }

  public isAimReticleVisible(): boolean {
    return this.aimReticleVisible;
  }

  public updateAimOverlay(
    aiming: boolean,
    lockedTarget: { name?: string; archetype?: string; hp: number; maxHp: number } | null,
    screenX: number,
    screenY: number,
    inFront: boolean
  ): void {
    const show = aiming && this.mode === "playing";
    this.aimReticleVisible = show;
    this.aimReticleEl.style.display = show ? "block" : "none";
    this.aimReticleEl.classList.toggle("locked", Boolean(show && lockedTarget && inFront));
    if (show && lockedTarget && inFront) {
      this.lockMarkerEl.style.display = "block";
      this.lockMarkerEl.style.left = Math.round(screenX) + "px";
      this.lockMarkerEl.style.top = Math.round(screenY) + "px";
      const pct = Math.max(0, Math.min(100, Math.round((lockedTarget.hp / Math.max(1, lockedTarget.maxHp)) * 100)));
      this.lockLabelEl.textContent = "LOCK · " + pct + "% HP";
    } else {
      this.lockMarkerEl.style.display = "none";
    }
  }

  public showSceneBanner(title: string, subtitle: string, accent: string): void {
    this.sceneBannerTitle.textContent = title;
    this.sceneBannerSub.textContent = subtitle ? "· " + subtitle : "";
    this.sceneBannerEl.style.borderLeftColor = accent;
    this.sceneBannerEl.style.opacity = "1";
    this.sceneBannerTimer = 2.6;
  }

  public showVioletWhisper(text: string, duration = 3.8): void {
    this.toastText = text;
    this.toastTimer = duration;
    this.toastBorder = "#a78bfa";
    this.toastColor = "#ede9fe";
    this.toastBg = "rgba(24, 14, 42, 0.90)";
  }

  public tryOpenGM(): boolean {
    if (!this.isGMAuthorized()) {
      this.showToast("GM-Menü gesperrt (nur sandro_walder)", 2.2);
      return false;
    }
    if (this.mode === "start" || this.mode === "pause" || this.mode === "playing") {
      this.gmReturnMode = this.mode;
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

  private executeStartAction(idx: number, hasSave: boolean): void {
    const hasGm = this.isGMAuthorized();
    if (idx === 0) this.cb.onStartNew();
    else if (idx === 1) {
      if (hasSave) this.cb.onContinue();
      else this.showToast("Noch kein Spielstand vorhanden", 2.0);
    } else if (hasGm && idx === 2) {
      this.tryOpenGM();
    } else if ((hasGm && idx === 3) || (!hasGm && idx === 2)) {
      const next = this.uiScale === 100 ? 125 : this.uiScale === 125 ? 150 : 100;
      this.cb.onScaleChange(next);
    } else {
      this.cb.onToggleAudio();
    }
  }

  private getMenuLength(): number {
    if (this.mode === "start") return this.isGMAuthorized() ? 5 : 4;
    if (this.mode === "pause") {
      if (this.pauseTab === "armor") return ARMOR_SETS.length;
      if (this.pauseTab === "items") return CONSUMABLE_ITEMS.length;
      if (this.pauseTab === "tracker") return 6;
      return this.isGMAuthorized() ? 11 : 10;
    }
    if (this.mode === "gm") {
      if (this.gmTab === "cheats") return 20;
      if (this.gmTab === "spawns") return 8;
      return WINGS.length + 1;
    }
    if (this.mode === "workbench") return 2 + HERO_WORKBENCH_IDS.length;
    return 1;
  }

  public handleInput(input: InputState, hasSave: boolean, _weaponsCount: number): boolean {
    if (this.mode === "playing") {
      if (input.pauseTogglePressed) { this.setMode("pause"); return true; }
      if (input.mapTogglePressed) { this.setMode("map"); return true; }
      if (input.raidTogglePressed) { this.setMode("raids"); return true; }
      if (input.gmTogglePressed) { this.tryOpenGM(); return true; }
      return false;
    }
    if (this.mode === "map") {
      if (input.mapTogglePressed || input.menuBackPressed || input.pauseTogglePressed) { this.setMode("playing"); return true; }
      const floorOrder: FloorId[] = ["UG", "EG", "OG1"];
      if (input.menuLeftPressed || input.prevWeaponPressed) {
        this.mapFloor = floorOrder[(floorOrder.indexOf(this.mapFloor) + 2) % 3];
        this.lastOverlaySignature = "";
        return true;
      }
      if (input.floorTogglePressed || input.menuRightPressed || input.nextWeaponPressed) {
        this.mapFloor = floorOrder[(floorOrder.indexOf(this.mapFloor) + 1) % 3];
        this.lastOverlaySignature = "";
        return true;
      }
      return true;
    }
    if (this.mode === "raids") {
      if (input.raidTogglePressed || input.menuBackPressed || input.pauseTogglePressed) { this.setMode("playing"); return true; }
      return true;
    }
    if (this.mode === "defeated") {
      if (input.menuConfirmPressed) {
        this.cb.onRespawnShelter();
      }
      return true;
    }

    const len = this.getMenuLength();
    const isTwoCol = (this.mode === "pause" && this.pauseTab === "main") || this.mode === "gm";
    if (isTwoCol) {
      if (input.menuLeftPressed) { this.menuIndex = (this.menuIndex - 1 + len) % len; this.lastOverlaySignature = ""; }
      if (input.menuRightPressed) { this.menuIndex = (this.menuIndex + 1) % len; this.lastOverlaySignature = ""; }
      if (input.menuUpPressed) {
        this.menuIndex = this.menuIndex - 2 >= 0 ? this.menuIndex - 2 : len - 1;
        this.lastOverlaySignature = "";
      }
      if (input.menuDownPressed) {
        this.menuIndex = this.menuIndex + 2 < len ? this.menuIndex + 2 : 0;
        this.lastOverlaySignature = "";
      }
    } else {
      if (input.menuUpPressed || input.menuLeftPressed) { this.menuIndex = (this.menuIndex - 1 + len) % len; this.lastOverlaySignature = ""; }
      if (input.menuDownPressed || input.menuRightPressed) { this.menuIndex = (this.menuIndex + 1) % len; this.lastOverlaySignature = ""; }
    }

    if (this.mode === "start") {
      if (input.pauseTogglePressed) {
        this.cb.onStartNew();
        return true;
      }
      if (input.gmTogglePressed) {
        this.tryOpenGM();
        return true;
      }
      if (input.menuConfirmPressed) {
        this.executeStartAction(this.menuIndex, hasSave);
      }
      return true;
    }

    if (this.mode === "workbench") {
      if (input.menuBackPressed || input.pauseTogglePressed) { this.setMode("playing"); return true; }
      if (input.menuConfirmPressed) {
        if (this.menuIndex === 0) this.cb.onWorkbenchRepairActive();
        else if (this.menuIndex === 1) this.cb.onWorkbenchRepairAll();
        else {
          const heroIdx = this.menuIndex - 2;
          if (heroIdx >= 0 && heroIdx < HERO_WORKBENCH_IDS.length) this.cb.onWorkbenchEquipHero(heroIdx);
        }
        this.lastOverlaySignature = "";
      }
      return true;
    }

    if (this.mode === "pause") {
      if (input.menuBackPressed || input.pauseTogglePressed) {
        if (this.pauseTab !== "main" && input.menuBackPressed) {
          this.pauseTab = "main";
          this.menuIndex = 0;
          this.lastOverlaySignature = "";
          return true;
        }
        this.pauseTab = "main";
        this.setMode("playing");
        return true;
      }
      if (input.prevWeaponPressed) {
        const order: ("main" | "armor" | "items" | "tracker")[] = ["main", "armor", "items", "tracker"];
        this.pauseTab = order[(order.indexOf(this.pauseTab) + 3) % 4];
        this.menuIndex = 0;
        this.lastOverlaySignature = "";
        return true;
      }
      if (input.nextWeaponPressed) {
        const order: ("main" | "armor" | "items" | "tracker")[] = ["main", "armor", "items", "tracker"];
        this.pauseTab = order[(order.indexOf(this.pauseTab) + 1) % 4];
        this.menuIndex = 0;
        this.lastOverlaySignature = "";
        return true;
      }
      if (input.menuConfirmPressed) {
        if (this.pauseTab === "armor") {
          const setDef = ARMOR_SETS[this.menuIndex];
          if (setDef) this.cb.onBuyOrEquipArmor(setDef.id);
          this.lastOverlaySignature = "";
          return true;
        }
        if (this.pauseTab === "items") {
          const itemDef = CONSUMABLE_ITEMS[this.menuIndex];
          if (itemDef) this.cb.onBuyConsumable(itemDef.id);
          this.lastOverlaySignature = "";
          return true;
        }
        if (this.pauseTab === "tracker") return true;
        if (this.menuIndex === 0) this.setMode("playing");
        else if (this.menuIndex === 1) { this.cb.onToggleCompanionAna(); this.lastOverlaySignature = ""; }
        else if (this.menuIndex === 2) this.cb.onSaveManual();
        else if (this.menuIndex === 3) this.cb.onLoadManual();
        else if (this.menuIndex === 4) this.cb.onExportSlot("autosave");
        else if (this.menuIndex === 5) this.cb.onExportSlot("manual");
        else if (this.menuIndex === 6) this.cb.onImportSlot("manual");
        else if (this.menuIndex === 7) {
          const next = this.uiScale === 100 ? 125 : this.uiScale === 125 ? 150 : 100;
          this.cb.onScaleChange(next);
        } else if (this.menuIndex === 8) this.cb.onToggleAudio();
        else if (this.menuIndex === 9) this.setMode("start");
        else if (this.menuIndex === 10 && this.isGMAuthorized()) this.cb.onOpenGM();
      }
      return true;
    }

    if (this.mode === "gm") {
      if (input.menuBackPressed) {
        if (this.gmTab !== "cheats") {
          this.gmTab = "cheats";
          this.menuIndex = 0;
          this.lastOverlaySignature = "";
          return true;
        }
        this.setMode(this.gmReturnMode);
        return true;
      }
      if (input.pauseTogglePressed || input.gmTogglePressed) {
        this.gmTab = "cheats";
        this.setMode(this.gmReturnMode);
        return true;
      }
      if (input.prevWeaponPressed) {
        this.gmTab = this.gmTab === "cheats" ? "teleport" : this.gmTab === "teleport" ? "spawns" : "cheats";
        this.menuIndex = 0;
        this.lastOverlaySignature = "";
        return true;
      }
      if (input.nextWeaponPressed) {
        this.gmTab = this.gmTab === "cheats" ? "spawns" : this.gmTab === "spawns" ? "teleport" : "cheats";
        this.menuIndex = 0;
        this.lastOverlaySignature = "";
        return true;
      }
      if (input.menuConfirmPressed) {
        if (this.gmTab === "cheats") {
          const actions = [
            "godMode", "oneHitKill", "infiniteDurability", "speedBoost", "maxGore",
            "bigHeadMode", "cycleScale", "danceWave", "moonGravity", "hordeMagnet",
            "freezeZombies", "heal", "unlockAllGear", "unlockAna", "spawnSnowplow", "spawnLawnmower", "cycleLighting",
            "gm_xmas_choir", "gm_snowplow_turbo", "gm_confetti_blood_rain",
          ];
          const act = actions[this.menuIndex];
          if (act === "godMode" || act === "oneHitKill" || act === "infiniteDurability" || act === "speedBoost" || act === "maxGore") {
            this.cb.onGMToggleCheat(act);
          } else if (act === "heal") {
            this.cb.onGMHeal();
          } else if (act === "cycleLighting") {
            this.cb.onGMCycleLighting();
          } else if (act) {
            this.cb.onGMFunToyAction(act);
          }
        } else if (this.gmTab === "spawns") {
          const spawnActions = [
            "cycleDensity", "cycleRespawn", "clearZone", "spawnHazmat5",
            "spawnSantas5", "spawnEvo5", "spawnBossParty", "spawnWave6",
          ];
          const act = spawnActions[this.menuIndex];
          if (act === "spawnWave6") this.cb.onGMSpawnWave();
          else if (act) this.cb.onGMFunToyAction(act);
        } else {
          if (this.menuIndex === 0) {
            this.cb.onGMTeleport("atrium", "OG1");
          } else {
            const w = WINGS[this.menuIndex - 1];
            if (w) this.cb.onGMTeleport(w.id, w.id.startsWith("ug_") ? "UG" : "EG");
          }
        }
        this.lastOverlaySignature = "";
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
    activeShop?: { id: string; title: string; floor: string } | null;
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
    gear: ForbiddenGearManager;
    gmFunToys: GMFunToysState;
    zoneStatuses: Record<ZoneId, ZoneClearStatus>;
    companionAna: CompanionAnaSaveState;
  }): void {
    if (this.sceneBannerTimer > 0) {
      this.sceneBannerTimer -= params.dt;
      if (this.sceneBannerTimer <= 0 || this.mode !== "playing") {
        this.sceneBannerEl.style.display = "none";
      }
    }
    if (this.raidPulseTimer > 0) {
      this.raidPulseTimer -= params.dt;
      if (this.raidPulseTimer <= 0) this.hudRaidBox.classList.remove("wm-pulse");
    }
    if (this.paTickerTimer > 0) {
      this.paTickerTimer -= params.dt;
      if (this.mode !== "playing" || this.paTickerTimer <= 0) {
        this.paTickerEl.style.opacity = "0";
        this.paTickerEl.style.display = "none";
      } else if (this.paTickerTimer <= 0.65) {
        this.paTickerEl.style.opacity = "0";
      } else {
        this.paTickerEl.style.opacity = "1";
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

      // Wave 35 Horror-Director: Live ECG heartbeat pulse line & BPM synced to HP%
      const ecgBand = hpRatio > 0.62 ? "fine" : hpRatio > 0.30 ? "caution" : "danger";
      const bpm = Math.round(68 + (1 - hpRatio) * 86);
      const ecgKey = `${ecgBand}_${bpm}`;
      if (ecgKey !== this.prevEcgState) {
        this.prevEcgState = ecgKey;
        const ecgColor = ecgBand === "fine" ? "#4ade80" : ecgBand === "caution" ? "#fbbf24" : "#f87171";
        const barGrad = ecgBand === "fine"
          ? "linear-gradient(90deg,#15803d,#4ade80)"
          : ecgBand === "caution"
            ? "linear-gradient(90deg,#b45309,#fbbf24)"
            : "linear-gradient(90deg,#991b1b,#f87171)";
        const durSec = ecgBand === "fine" ? "1.45s" : ecgBand === "caution" ? "0.95s" : "0.58s";
        this.hudEcgLine.style.stroke = ecgColor;
        this.hudEcgLine.style.setProperty("--ecg-dur", durSec);
        this.hudEcgBpm.style.color = ecgColor;
        this.hudEcgBpm.textContent = `${bpm} BPM`;
        this.hudHpFill.style.background = barGrad;
      }

      const hpStr = `HP ${Math.round(params.hp)}/${params.maxHp}`;
      if (hpStr !== this.prevHpStr) { this.hudHpText.textContent = hpStr; this.prevHpStr = hpStr; }

      const lvlStr = `LVL ${params.progress.level}`;
      if (lvlStr !== this.prevLvlStr) { this.hudLvlText.textContent = lvlStr; this.prevLvlStr = lvlStr; }

      const ppStr = `${params.progress.ppScore.toLocaleString("de-CH")} PP`;
      if (ppStr !== this.prevPpStr) { this.hudPpText.textContent = ppStr; this.prevPpStr = ppStr; }

      const wing = WINGS.find(w => w.id === params.zone);
      const zName = params.activeShop
        ? params.activeShop.title.replace(/\b\w+/g, (w) => w.length <= 2 ? w : w[0] + w.slice(1).toLowerCase())
        : (wing ? wing.shortName : "Atrium");
      if (zName !== this.prevZoneStr) { this.hudZoneText.textContent = zName; this.prevZoneStr = zName; }

      if (params.floor !== this.prevFloorStr) { this.hudFloorPill.textContent = params.floor; this.prevFloorStr = params.floor; }

      const activeQ = params.quests.find(q => !q.completed);
      const qTitle = activeQ ? `RAID: ${activeQ.title}` : "ALLE RAIDS ABGESCHLOSSEN";
      const qProg = activeQ ? `${activeQ.progress} / ${activeQ.targetCount} · +${activeQ.rewardPP} PP` : "100 % Mall gesichert";
      if (qTitle !== this.prevQuestTitle) { this.hudQuestTitle.textContent = qTitle; this.prevQuestTitle = qTitle; }
      if (qProg !== this.prevQuestProg) {
        this.hudQuestProg.textContent = qProg;
        this.prevQuestProg = qProg;
        this.hudRaidBox.classList.add("wm-pulse");
        this.raidPulseTimer = 2.2;
      }
      const eqArmor = params.gear.getEquippedArmor();
      const armorStr = eqArmor ? `${eqArmor.shortName} (${eqArmor.damageReductionPct}% DR)` : "Ohne Set";
      if (armorStr !== this.prevArmorStr) { this.hudArmorBadge.textContent = armorStr; this.prevArmorStr = armorStr; }
      const adrCnt = params.gear.consumableCounts.item_adrenalin ?? 0;
      const healCnt = params.gear.consumableCounts.item_gluehwein_thermos ?? 0;
      const qsKey = `${adrCnt}|${healCnt}`;
      if (qsKey !== this.prevQuickslotStr) {
        this.hudQuickslotText.innerHTML =
          '<span class="wm-hud-chip"><span class="wm-pill wm-pill-g">LB+RB</span><span style="color:#ffd27d;">Adrenalin ×' + adrCnt + '</span></span>' +
          '<span class="wm-hud-chip"><span class="wm-pill wm-pill-a">✚↑</span><span style="color:#6ef0a4;">Heilen ×' + healCnt + '</span></span>';
        this.prevQuickslotStr = qsKey;
      }

      // Weapon & Charge bar
      if (params.weapon.name !== this.prevWeaponName) { this.hudWeaponName.textContent = params.weapon.name; this.prevWeaponName = params.weapon.name; }
      const elemStr = params.weapon.element.toUpperCase();
      if (elemStr !== this.prevWeaponElem) { this.hudWeaponElem.textContent = elemStr; this.prevWeaponElem = elemStr; }
      const durRatio = Math.max(0, Math.min(1, params.weaponDurability / Math.max(1, params.weapon.maxDurability)));
      this.hudDurFill.style.transform = `scaleX(${durRatio.toFixed(3)})`;
      const durStr = `${Math.round(durRatio * 100)}%`;
      if (durStr !== this.prevDurStr) { this.hudDurText.textContent = durStr; this.prevDurStr = durStr; }

      const wbText = params.nearWorkbench ?? "";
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

      // Wave 36: STRICT single-slot Top-Center priority (Boss > 2.6s auto-fading Zone Banner > Event > Raid Pulse) -> ZERO stacking!
      const bossVisible = Boolean(params.activeBoss && params.activeBoss.alive);
      const bannerVisible = !bossVisible && this.sceneBannerTimer > 0;
      const eventVisible = !bossVisible && !bannerVisible && Boolean(params.activeEvent && params.activeEvent.active);
      const raidVisible = !bossVisible && !bannerVisible && !eventVisible && this.raidPulseTimer > 0;

      if (bossVisible && params.activeBoss) {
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

      if (bannerVisible) {
        this.sceneBannerEl.style.display = "inline-flex";
        this.sceneBannerEl.style.opacity = this.sceneBannerTimer < 0.45 ? String(Math.max(0, this.sceneBannerTimer / 0.45)) : "1";
      } else {
        this.sceneBannerEl.style.display = "none";
      }

      if (eventVisible && params.activeEvent) {
        this.hudEventWrap.style.display = "block";
        const evStr = `EVENT [${params.activeEvent.floor}]: ${params.activeEvent.title}`;
        if (evStr !== this.prevEventStr) { this.hudEventText.textContent = evStr; this.prevEventStr = evStr; }
      } else {
        this.hudEventWrap.style.display = "none";
      }

      this.hudRaidBox.style.display = raidVisible ? "block" : "none";

      // Wave 36: STRICT single-slot Bottom-Center unified notification/interact bar (Toast > Interact > PA Ticker -> ZERO overlap!)
      let uText = "";
      let uBorder = "#ffd27d";
      let uColor = "#fff5d6";
      let uBg = "rgba(12, 16, 28, 0.88)";
      if (this.toastTimer > 0 && this.toastText) {
        uText = this.toastText;
        uBorder = this.toastBorder;
        uColor = this.toastColor;
        uBg = this.toastBg;
      } else if (wbText) {
        uText = wbText;
        uBorder = "#ffd27d";
        uColor = "#ffd27d";
        uBg = "rgba(16, 20, 32, 0.90)";
      } else if (this.paTickerTimer > 0 && this.paTickerText) {
        uText = this.paTickerText;
        uBorder = "rgba(255, 210, 125, 0.48)";
        uColor = "#f6eed8";
        uBg = "rgba(14, 18, 30, 0.84)";
      }
      const uKey = `${uText}|${uBorder}`;
      if (uKey !== this.prevUnifiedKey) {
        this.prevUnifiedKey = uKey;
        if (uText) {
          this.unifiedBarEl.textContent = uText;
          this.unifiedBarEl.style.borderColor = uBorder;
          this.unifiedBarEl.style.color = uColor;
          this.unifiedBarEl.style.background = uBg;
          this.unifiedBarEl.style.display = "inline-flex";
        } else {
          this.unifiedBarEl.style.display = "none";
        }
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

      // Zero intrusive red controller ribbon during active gameplay!
      if (params.gamepadConnected) this.hasUserInput = true;
      this.gamepadBadgeEl.style.display = "none";

      // 12 Hz HiDPI Minimap update
      const nowMs = performance.now();
      if (nowMs - this.lastMinimapMs >= 83) {
        this.lastMinimapMs = nowMs;
        this.drawCircularMap(this.minimapCanvas, params.playerPos, params.playerYaw, params.zombies, params.floor, params.activeEvent, false, params.zoneStatuses);
      }
      return;
    }

    this.hudEl.style.display = "none";
    this.gamepadBadgeEl.style.display = "none";
    this.overlayEl.style.display = "flex";
    this.overlayEl.classList.toggle("wm-start-live", this.mode === "start");

    const sig = `${this.mode}|${params.companionAna.unlocked ? 1 : 0}${params.companionAna.active ? 1 : 0}|${this.pauseTab}|${this.gmTab}|${this.menuIndex}|${this.uiScale}|${this.mapFloor}|${params.muted}|${params.hasSave}|${this.playerId}|${JSON.stringify(params.cheats)}|${JSON.stringify(params.gmFunToys)}|${params.gear.equippedArmorSet}|${params.progress.ppScore}|${this.lightingLabel}`;
    if (sig === this.lastOverlaySignature && this.mode !== "map") return;
    this.lastOverlaySignature = sig;

    if (this.mode === "start") {
      void BRAND_FREE_CONTROLS;
      const items = [
        "Neues Spiel starten (Wintermall)",
        params.hasSave ? "Spielstand fortsetzen (Signiert)" : "Fortsetzen (kein Spielstand)",
      ];
      if (this.isGMAuthorized()) {
        items.push("GM-Menü öffnen (sandro_walder)");
      }
      items.push(
        "UI-Skalierung: " + this.uiScale + "%",
        "Audio: " + (params.muted ? "Stumm" : "Aktiv (Mall-PA & Foley)")
      );
      const _legacyControllerSchemaSvg = [
        '<svg id="wm-controller-schema" class="wm-pad-svg" viewBox="-72 0 564 236" role="img" aria-label="Controller-Schema">',
        '  <defs><linearGradient id="wmPadBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2a3245"/><stop offset="100%" stop-color="#141925"/></linearGradient></defs>',
        '  <rect x="114" y="36" width="46" height="13" rx="5" fill="#1e2636" stroke="#ffd27d" stroke-width="1.3"/>',
        '  <text x="137" y="45.5" text-anchor="middle" fill="#ffd27d" font-size="8.5" font-weight="900">LB / LT</text>',
        '  <rect x="260" y="36" width="46" height="13" rx="5" fill="#1e2636" stroke="#ffd27d" stroke-width="1.3"/>',
        '  <text x="283" y="45.5" text-anchor="middle" fill="#ffd27d" font-size="8.5" font-weight="900">RB / RT</text>',
        '  <path d="M118 54 C142 48, 278 48, 302 54 C328 60, 344 88, 348 126 C351 156, 338 180, 318 180 C302 180, 290 158, 274 148 L146 148 C130 158, 118 180, 102 180 C82 180, 69 156, 72 126 C76 88, 92 60, 118 54 Z" fill="url(#wmPadBody)" stroke="#ffd27d" stroke-opacity="0.68" stroke-width="1.6"/>',
        '  <circle cx="136" cy="96" r="15" fill="#0d111a" stroke="#ffd27d" stroke-width="1.5"/>',
        '  <circle cx="136" cy="96" r="8" fill="#232c40"/>',
        '  <text x="136" y="99" text-anchor="middle" fill="#ffe29a" font-size="7.5" font-weight="900">L</text>',
        '  <path d="M161 118 h10 v10 h10 v10 h-10 v10 h-10 v-10 h-10 v-10 h10 z" fill="#101522" stroke="#8ac4f2" stroke-width="1.2"/>',
        '  <rect x="199" y="86" width="22" height="11" rx="4" fill="#101522" stroke="#ffd27d" stroke-width="1.2"/>',
        '  <line x1="205" y1="89.5" x2="215" y2="89.5" stroke="#ffd27d" stroke-width="1.2"/>',
        '  <line x1="205" y1="93.5" x2="215" y2="93.5" stroke="#ffd27d" stroke-width="1.2"/>',
        '  <circle cx="250" cy="128" r="14" fill="#0d111a" stroke="#ffd27d" stroke-width="1.5"/>',
        '  <circle cx="250" cy="128" r="7.5" fill="#232c40"/>',
        '  <text x="250" y="131" text-anchor="middle" fill="#ffe29a" font-size="7.5" font-weight="900">R</text>',
        '  <circle cx="288" cy="78" r="9.5" fill="#f1c40f" stroke="#fff7cc" stroke-width="1.4"/><text x="288" y="81.5" text-anchor="middle" fill="#141925" font-size="9.5" font-weight="900">Y</text>',
        '  <circle cx="270" cy="95" r="9.5" fill="#3498db" stroke="#d6eeff" stroke-width="1.4"/><text x="270" y="98.5" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="900">X</text>',
        '  <circle cx="306" cy="95" r="9.5" fill="#e74c3c" stroke="#ffd9d6" stroke-width="1.4"/><text x="306" y="98.5" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="900">B</text>',
        '  <circle cx="288" cy="112" r="9.5" fill="#2ecc71" stroke="#d5fae4" stroke-width="1.4"/><text x="288" y="115.5" text-anchor="middle" fill="#0d1a12" font-size="9.5" font-weight="900">A</text>',
        '  <line x1="114" y1="42" x2="72" y2="20" stroke="#ffd27d" stroke-opacity="0.8" stroke-width="1.1"/>',
        '  <text x="68" y="16" text-anchor="end" fill="#ffd27d" font-size="8.6" font-weight="900">LT Zielen / Anvisieren</text>',
        '  <text x="68" y="27" text-anchor="end" fill="#cfd6e4" font-size="8.2">LB Waffenrad / Tabs</text>',
        '  <line x1="121" y1="96" x2="54" y2="96" stroke="#ffd27d" stroke-opacity="0.8" stroke-width="1.1"/>',
        '  <text x="50" y="93" text-anchor="end" fill="#ffd27d" font-size="8.6" font-weight="900">L-Stick</text>',
        '  <text x="50" y="104" text-anchor="end" fill="#cfd6e4" font-size="8.2">Bewegen / L3 Sprint</text>',
        '  <line x1="156" y1="140" x2="88" y2="204" stroke="#8ac4f2" stroke-opacity="0.8" stroke-width="1.1"/>',
        '  <text x="84" y="203" text-anchor="end" fill="#8ac4f2" font-size="8.6" font-weight="900">Steuerkreuz</text>',
        '  <text x="84" y="214" text-anchor="end" fill="#cfd6e4" font-size="8.2">Menü / Karte / Slot</text>',
        '  <line x1="210" y1="86" x2="210" y2="22" stroke="#ffd27d" stroke-opacity="0.7" stroke-width="1.1"/>',
        '  <text x="210" y="16" text-anchor="middle" fill="#ffd27d" font-size="8.6" font-weight="900">Start: Pause &amp; Speichern</text>',
        '  <line x1="306" y1="42" x2="346" y2="20" stroke="#ffd27d" stroke-opacity="0.8" stroke-width="1.1"/>',
        '  <text x="350" y="16" text-anchor="start" fill="#ffd27d" font-size="8.6" font-weight="900">RT Angriff / Wurf</text>',
        '  <text x="350" y="27" text-anchor="start" fill="#cfd6e4" font-size="8.2">RB Nächste Waffe</text>',
        '  <line x1="297" y1="78" x2="352" y2="66" stroke="#f1c40f" stroke-opacity="0.9" stroke-width="1.2"/>',
        '  <circle cx="360" cy="65.5" r="5.5" fill="#f1c40f"/><text x="360" y="68.5" text-anchor="middle" fill="#141925" font-size="7" font-weight="900">Y</text>',
        '  <text x="369" y="68.5" text-anchor="start" fill="#f1c40f" font-size="8.4" font-weight="800">Schwer / Waffe</text>',
        '  <line x1="316" y1="95" x2="352" y2="95" stroke="#e74c3c" stroke-opacity="0.9" stroke-width="1.2"/>',
        '  <circle cx="360" cy="94.5" r="5.5" fill="#e74c3c"/><text x="360" y="97.5" text-anchor="middle" fill="#ffffff" font-size="7" font-weight="900">B</text>',
        '  <text x="369" y="97.5" text-anchor="start" fill="#ff8a80" font-size="8.4" font-weight="800">Ausweichen / Zurück</text>',
        '  <line x1="297" y1="112" x2="352" y2="124" stroke="#2ecc71" stroke-opacity="0.9" stroke-width="1.2"/>',
        '  <circle cx="360" cy="123.5" r="5.5" fill="#2ecc71"/><text x="360" y="126.5" text-anchor="middle" fill="#0d1a12" font-size="7" font-weight="900">A</text>',
        '  <text x="369" y="126.5" text-anchor="start" fill="#58f09c" font-size="8.4" font-weight="800">Bestätigen / Springen</text>',
        '  <line x1="270" y1="104" x2="340" y2="152" stroke="#3498db" stroke-opacity="0.9" stroke-width="1.2"/>',
        '  <circle cx="348" cy="152.5" r="5.5" fill="#3498db"/><text x="348" y="155.5" text-anchor="middle" fill="#ffffff" font-size="7" font-weight="900">X</text>',
        '  <text x="357" y="155.5" text-anchor="start" fill="#5dade2" font-size="8.4" font-weight="800">Kombo / Nachladen</text>',
        '  <line x1="250" y1="142" x2="250" y2="202" stroke="#ffd27d" stroke-opacity="0.8" stroke-width="1.1"/>',
        '  <text x="250" y="213" text-anchor="middle" fill="#ffd27d" font-size="8.6" font-weight="900">R-Stick: Kamera / R3: Lock-On</text>',
        '</svg>',
      ].join("\n");
      void _legacyControllerSchemaSvg;
      const startBtnsHtml = items.map((lbl, i) =>
        '<button type="button" class="wm-item ' + (i === this.menuIndex ? "active" : "") + '" data-menu-idx="' + i + '" data-menu-kind="start"><span>' + lbl + '</span><span>' + (i === this.menuIndex ? '<span class="wm-pill wm-pill-a">A</span>' : "") + '</span></button>'
      ).join("");
      this.overlayEl.innerHTML = [
        '<div class="wm-panel"><div class="wm-start-grid"><div>',
        '  <div class="wm-title">Wintermall: Blackest Friday</div>',
        '  <div class="wm-subtitle">3-Ebenen-Megaplex · UG + EG + OG1 · 100% Controller-Only</div>',
        '  <div class="wm-menu-list" id="wm-start-menu-list">' + startBtnsHtml + '</div>',
        '  <div class="wm-hint" style="margin-top:6px;">',
        '    <span><span class="wm-pill wm-pill-g">D-Pad/Stick</span> Wählen</span>',
        '    <span><span class="wm-pill wm-pill-a">A</span> Bestätigen</span>',
        '    <span><span class="wm-pill wm-pill-b">B</span> Zurück</span>',
        '    <span><span class="wm-pill wm-pill-g">Start</span> Los</span>',
        '  </div>',
        '</div><div class="wm-pad-box">',
        '  <div class="wm-pad-title"><span>Controller-Steuerung</span><span style="color:#9ad4ff;font-size:9px;">100% Gamepad</span></div>',
        '  <div class="wm-ctrl-grid" id="wm-start-ctrl-legend">',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-a">A</span><span>Springen / Bestätigen</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-b">B</span><span>Ausweichen / Zurück</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-x">X</span><span>Leicht / Kombo</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-y">Y</span><span>Schwer / Halten: Welle</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-s">LB</span><span>Waffenrad (Halten)</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-s">RB</span><span>Nächste Waffe</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-s">LT</span><span>Zielen (Fadenkreuz)</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-s">RT</span><span>Schnellwurf</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-g">LB+RB</span><span>Adrenalin / Finisher</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-a">✚ ↑</span><span>Heilen (Thermos)</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-d">✚ ↓</span><span>Kamera-Perspektive</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-d">✚ ←→</span><span>Schnellslot wechseln</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-d">L3 / R3</span><span>Sprint / Lock-On</span></div>',
        '    <div class="wm-ctrl-row"><span class="wm-pill wm-pill-g">Start</span><span>Pause &amp; 3D-Karte</span></div>',
        '  </div>',
        '</div></div></div>',
      ].join("");
      this.overlayEl.querySelectorAll<HTMLButtonElement>("button[data-menu-kind='start']").forEach((btnEl) => {
        btnEl.onclick = () => {
          const idx = Number(btnEl.dataset.menuIdx ?? 0);
          this.menuIndex = idx;
          this.executeStartAction(idx, params.hasSave);
        };
      });
    } else if (this.mode === "defeated") {
      this.overlayEl.innerHTML = `
        <div class="wm-panel" style="border-color:rgba(217,38,56,0.75);max-width:460px;">
          <div class="wm-title" style="color:#ff6b78;">AUSSER GEFECHT</div>
          <div class="wm-subtitle">Die Horde hat dich überrannt — dein Rüstungsset &amp; deine Vorräte warten im Sicherheits-Schutzraum.</div>
          <div class="wm-menu-list">
            <div class="wm-item active"><span>Neustart im Schutzraum (100% HP)</span><span>[Bestätigen]</span></div>
          </div>
        </div>
      `;
    } else if (this.mode === "pause") {
      const tabBar = `
        <div class="wm-tabs">
          <span class="wm-tab ${this.pauseTab === "main" ? "active" : ""}">Pause & Optionen</span>
          <span class="wm-tab ${this.pauseTab === "armor" ? "active" : ""}">Rüstungssets (5)</span>
          <span class="wm-tab ${this.pauseTab === "items" ? "active" : ""}">Verbrauchsitems (5)</span>
          <span class="wm-tab ${this.pauseTab === "tracker" ? "active" : ""}">100%-Fortschritt</span>
        </div>
      `;
      let listHtml = "";
      if (this.pauseTab === "main") {
        const anaLabel = params.companionAna.unlocked
          ? "Begleiter: Ana [" + (params.companionAna.active ? "EIN" : "AUS") + "]"
          : "Begleiter: ??? (Versteckt in der Mall)";
        const items = [
          "Weiterspielen",
          anaLabel,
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
        listHtml = items.map((lbl, i) => '<button type="button" class="wm-item ' + (i === this.menuIndex ? "active" : "") + '" data-menu-idx="' + i + '" data-pause-main="1"' + (i === 2 ? ' data-action="save-manual"' : "") + '><span>' + lbl + '</span><span>' + (i === this.menuIndex ? '<span class="wm-pill wm-pill-a">A</span>' : "") + '</span></button>').join("");
      } else if (this.pauseTab === "armor") {
        listHtml = ARMOR_SETS.map((a, i) => {
          const owned = params.gear.ownedArmorSets.has(a.id);
          const equipped = params.gear.equippedArmorSet === a.id;
          const badge = equipped ? "AKTIV" : owned ? "AUSRÜSTEN" : `${a.shopCost} PP`;
          return `<div class="wm-item ${i === this.menuIndex ? "active" : ""}">
            <div>
              <div style="font-weight:800;color:${a.accentHex};">${a.name} · ${a.damageReductionPct}% DR (${a.elementResistLabel})</div>
              <div style="font-size:11px;color:#cbd5e1;">${a.bonusDesc}</div>
            </div>
            <span class="wm-badge">${badge}</span>
          </div>`;
        }).join("");
      } else if (this.pauseTab === "tracker") {
        const tr = computeCompletionTracker(params.progress, params.gear.ownedArmorSets.size);
        const rows = [
          ["Sperrzonen-Shops besucht", `${tr.shopsVisited}/${tr.shopsTotal}`],
          ["Ruestungssets gesammelt", `${tr.armorOwned}/${tr.armorTotal}`],
          ["Dynamische Mall-Events", `${tr.eventsDone}/${tr.eventsTotal}`],
          ["Mall-Minispiele gemeistert", `${tr.minigamesDone}/${tr.minigamesTotal}`],
          ["Kombi-Waffen Arsenal", `${tr.weaponsTotal}/${tr.weaponsTotal}`],
          ["UG-Geheimversteck (B1)", tr.ugSecretFound ? "ENTDECKT" : "OFFEN"],
        ];
        listHtml = `<div class="wm-item active"><span><strong>Wintermall-Gesamtfortschritt</strong>${tr.mastered ? " ★ MEISTER" : ""}</span><span class="wm-badge">${tr.percent}%</span></div>` +
          rows.map(([k, v], i) => `<div class="wm-item ${i === this.menuIndex ? "active" : ""}"><span>${k}</span><span class="wm-badge">${v}</span></div>`).join("");
      } else {
        listHtml = CONSUMABLE_ITEMS.map((it, i) => {
          const cnt = params.gear.consumableCounts[it.id] ?? 0;
          return `<div class="wm-item ${i === this.menuIndex ? "active" : ""}">
            <div>
              <div style="font-weight:800;color:${it.accentHex};">${it.name} (${cnt}/${it.maxStack})</div>
              <div style="font-size:11px;color:#cbd5e1;">${it.desc}</div>
            </div>
            <span class="wm-badge">${it.shopCost} PP</span>
          </div>`;
        }).join("");
      }
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">Pause & Ausrüstung · ${params.progress.ppScore.toLocaleString("de-CH")} PP</div>
          <div class="wm-subtitle">Spieler-ID: ${this.playerId} · [Bumper L/R] Tabs wechseln · 0 Touch · 0 Vibration</div>
          ${tabBar}
          <div class="${this.pauseTab === "main" ? "wm-pause-split" : ""}">
            <div class="${this.pauseTab === "main" ? "wm-item-grid2" : "wm-menu-list"}">${listHtml}</div>
            ${this.pauseTab === "main" ? "<div class=\"wm-legend-grid\" aria-label=\"Steuerungslegende\"><div class=\"wm-legend-hdr\">Controller-Steuerung</div>" + PAUSE_CONTROL_LEGEND.map((item) => "<div class=\"wm-legend-row\"><span class=\"wm-legend-key\">" + item.key + "</span><span class=\"wm-legend-act\">" + item.action + "</span></div>").join("") + "</div>" : ""}
          </div>
          <div class="wm-hint"><span>[Steuerkreuz ↑/↓] Wählen</span><span>[Bumper L/R] Tab</span><span>[Bestätigen]</span><span>[Zurück]</span></div>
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
        <div class="wm-panel" style="text-align:center;padding:8px 14px;">
          <div class="wm-title" style="font-size:16px;margin-bottom:2px;">Mall-Übersichtskarte (${this.mapFloor})</div>
          <div class="wm-subtitle">[Bumper L/R] oder [Steuerkreuz ←/→] Etage wechseln (UG / EG / OG1) · [Zurück / Karte] Schliessen</div>
          <canvas id="wm-fullmap" width="440" height="440" style="width:min(420px,62dvh);height:min(420px,62dvh);margin:4px auto;display:block;border-radius:50%;border:2px solid rgba(255,210,125,0.55);box-shadow:0 0 28px rgba(0,0,0,0.65);"></canvas>
          <div class="wm-hint" style="justify-content:center;gap:12px;font-size:11px;">
            <span style="color:#4dff9e;font-weight:700;">● Grün: Hank</span>
            <span style="color:#38bdf8;font-weight:700;">⚒ Cyan: Werkbank</span>
            <span style="color:#f59e0b;font-weight:700;">◆ Amber: Event</span>
            <span style="color:#ff5c5c;font-weight:700;">☠ Rot: Boss</span>
            <span style="color:#ffd27d;font-weight:700;">▬ Gold: Rolltreppe</span>
          </div>
        </div>
      `;
      const fm = this.overlayEl.querySelector("#wm-fullmap") as HTMLCanvasElement | null;
      if (fm) this.drawCircularMap(fm, params.playerPos, params.playerYaw, params.zombies, this.mapFloor, params.activeEvent, true, params.zoneStatuses);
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
      const f = params.gmFunToys;
      const densityLabels: Record<string, string> = {
        peaceful: "Friedlich (0)", cleared: "Gecleart (1-2)", normal: "Normal", stampede: "Stampede", apocalypse: "Apokalypse",
      };
      const respawnLabels: Record<string, string> = {
        off: "Aus", slow: "Langsam", normal: "Standard", instant: "Sofort",
      };
      const tabBar = `
        <div class="wm-tabs">
          <span class="wm-tab ${this.gmTab === "cheats" ? "active" : ""}">Cheats & Fun-Toys</span>
          <span class="wm-tab ${this.gmTab === "spawns" ? "active" : ""}">Zombie-Spawns</span>
          <span class="wm-tab ${this.gmTab === "teleport" ? "active" : ""}">Sofort-Teleport</span>
        </div>
      `;
      let items: string[] = [];
      if (this.gmTab === "cheats") {
        items = [
          `God-Mode: ${params.cheats.godMode ? "AN" : "AUS"}`,
          `1-Hit-Mega-Knockback: ${params.cheats.oneHitKill ? "AN" : "AUS"}`,
          `Unendliche Haltbarkeit: ${params.cheats.infiniteDurability ? "AN" : "AUS"}`,
          `Turbo-Speed: ${params.cheats.speedBoost ? "AN" : "AUS"}`,
          `Extra-Gore-Modus: ${params.cheats.maxGore ? "AN" : "AUS"}`,
          `Riesenkoeffpe-Modus: ${f.bigHeadMode ? "AN" : "AUS"}`,
          `Zombie-Groesse: ${f.zombieScale.toFixed(1)}×`,
          `Weihnachts-Tanzwelle: ${f.danceWave ? "AN" : "AUS"}`,
          `Mond-Schwerkraft (Super-Launch): ${f.moonGravity ? "AN" : "AUS"}`,
          `Horden-Magnet: ${f.hordeMagnet ? "AN" : "AUS"}`,
          `Zombies einfrieren: ${f.freezeZombies ? "AN" : "AUS"}`,
          "Vollstaendige Heilung (100% HP)",
          "Alle Waffen & 5 Rüstungssets freischalten",
          "Begleiterin Ana freischalten & rufen",
          "Schneepflug vor dir spawnen",
          "Chaos-Rasenmaeher vor dir spawnen",
          `Beleuchtung: ${this.lightingLabel}`,
          "[Auslösen] Zombie-Weihnachtschor (8s)",
          `Schneepflug-Turbo-Rammbock: ${this.snowplowTurboLabel}`,
          "[Auslösen] Konfetti-Blut-Regen (10s)",
        ];
      } else if (this.gmTab === "spawns") {
        items = [
          `Zombie-Dichte: ${densityLabels[f.spawnDensity] ?? f.spawnDensity}`,
          `Respawn-Timer: ${respawnLabels[f.respawnMode] ?? f.respawnMode}`,
          "Aktuelle Zone sofort saeubern (SICHER)",
          "+5 Hazmat Bio-Zombies spawnen",
          "+5 Mall-Santas spawnen",
          "+5 Evo-Stalker spawnen",
          "BOSS-PARTY rufen (3 Bosse gleichzeitig!)",
          "Gemischte Zombie-Welle (+6) spawnen",
        ];
      } else {
        items = [
          "OG1 Galerie (2. Stock · 0, 5.5, -21)",
          ...WINGS.map(w => `${w.name} (${params.zoneStatuses[w.id] ?? "AKTIV"})`),
        ];
      }
      this.overlayEl.innerHTML = `
        <div class="wm-panel">
          <div class="wm-title">GM-Kontrollmenü & Fun-Toys</div>
          <div class="wm-subtitle"><span class="wm-badge" style="background:rgba(168,28,36,0.45);border-color:#ff6b6b;">GM AUTORISIERT · ${this.playerId}</span> · [Bumper L/R] Tabs · [Zurück] Zurück/Schliessen</div>
          ${tabBar}
          <div class="wm-item-grid2" id="wm-gm-menu-list">
            ${items.map((lbl, i) => '<button type="button" class="wm-item ' + (i === this.menuIndex ? "active" : "") + '" data-menu-idx="' + i + '" data-gm-item="1"><span>' + lbl + '</span><span>' + (i === this.menuIndex ? '<span class="wm-pill wm-pill-a">A</span>' : "") + '</span></button>').join("")}
          </div>
          <div class="wm-hint"><span>[Steuerkreuz ↑/↓] Wählen</span><span>[Bumper L/R] Tab</span><span>[Bestätigen]</span><span>[Zurück]</span></div>
        </div>
      `;
    }

    if (this.mode === "pause" && this.pauseTab === "main") {
      this.overlayEl.querySelectorAll<HTMLButtonElement>("button[data-pause-main='1']").forEach((btnEl) => {
        btnEl.onclick = () => {
          const idx = Number(btnEl.dataset.menuIdx ?? 0);
          this.menuIndex = idx;
          if (idx === 0) this.setMode("playing");
          else if (idx === 1) { this.cb.onToggleCompanionAna(); this.lastOverlaySignature = ""; }
          else if (idx === 2) this.cb.onSaveManual();
          else if (idx === 3) this.cb.onLoadManual();
          else if (idx === 4) this.cb.onExportSlot("autosave");
          else if (idx === 5) this.cb.onExportSlot("manual");
          else if (idx === 6) this.cb.onImportSlot("manual");
          else if (idx === 7) {
            const next = this.uiScale === 100 ? 125 : this.uiScale === 125 ? 150 : 100;
            this.cb.onScaleChange(next);
          } else if (idx === 8) this.cb.onToggleAudio();
          else if (idx === 9) this.setMode("start");
          else if (idx === 10 && this.isGMAuthorized()) this.cb.onOpenGM();
        };
      });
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
    isFullMap: boolean,
    zoneStatuses?: Record<ZoneId, ZoneClearStatus>
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssSize = isFullMap ? 440 : 96;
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
    const scale = (w * 0.45) / (isFullMap ? 132 : 66);

    ctx.fillStyle = "#0b0f1a";
    ctx.fillRect(0, 0, w, w);
    if (!isFullMap) {
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.47, 0, Math.PI * 2);
      ctx.clip();
    }

    const deferredLabels: { text: string; lx: number; ly: number; fg: string; ax?: number; ay?: number }[] = [];
    const drawMapLabel = (text: string, lx: number, ly: number, fg: string, ax?: number, ay?: number) => {
      ctx.font = isFullMap ? "bold 9.5px sans-serif" : "bold 8px sans-serif";
      const tw = ctx.measureText(text).width + 8;
      const th = isFullMap ? 13.5 : 11;
      const clx = Math.max(tw * 0.5 + 4, Math.min(w - tw * 0.5 - 4, lx));
      const cly = Math.max(th * 0.5 + 4, Math.min(w - th * 0.5 - 4, ly));
      if (ax !== undefined && ay !== undefined) {
        ctx.strokeStyle = "rgba(255, 210, 125, 0.48)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(clx, cly);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(9, 13, 24, 0.92)";
      ctx.strokeStyle = "rgba(255, 210, 125, 0.28)";
      ctx.lineWidth = 0.8;
      ctx.fillRect(clx - tw * 0.5, cly - th * 0.5, tw, th);
      ctx.strokeRect(clx - tw * 0.5, cly - th * 0.5, tw, th);
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, clx, cly + 0.5);
    };

    // Exterior Themed Districts (well-spaced outer ring, labels deferred to top layer!)
    const extDistricts: { x: number; z: number; rw: number; rh: number; col: string; lbl: string; lx: number; lz: number }[] = [
      { x: -16, z: 74, rw: 66, rh: 38, col: "rgba(107,182,232,0.22)", lbl: "PARKPLATZ", lx: -16, lz: 72 },
      { x: 76, z: 0, rw: 38, rh: 46, col: "rgba(255,159,67,0.22)", lbl: "BACKLOT", lx: 92, lz: 0 },
      { x: 0, z: -75, rw: 46, rh: 34, col: "rgba(231,76,60,0.22)", lbl: "WINTERMARKT", lx: 0, lz: -92 },
      { x: -16, z: 98, rw: 24, rh: 16, col: "rgba(95,168,138,0.28)", lbl: "CHECKPOINT", lx: -24, lz: 108 },
      { x: -56, z: 84, rw: 24, rh: 18, col: "rgba(255,122,26,0.26)", lbl: "BUNKER", lx: -78, lz: 84 },
      { x: 28, z: 84, rw: 26, rh: 18, col: "rgba(110,174,217,0.26)", lbl: "RADAR", lx: 56, lz: 86 },
      { x: 10, z: 124, rw: 26, rh: 18, col: "rgba(138,196,242,0.26)", lbl: "RIESENRAD", lx: 22, lz: 124 },
    ];
    for (const d of extDistricts) {
      const dx = cx + (d.x - d.rw * 0.5) * scale;
      const dy = cy + (d.z - d.rh * 0.5) * scale;
      ctx.fillStyle = d.col;
      ctx.strokeStyle = "rgba(255,210,125,0.45)";
      ctx.lineWidth = isFullMap ? 1.2 : 0.7;
      ctx.fillRect(dx, dy, d.rw * scale, d.rh * scale);
      ctx.strokeRect(dx, dy, d.rw * scale, d.rh * scale);
      if (isFullMap && floor !== "UG") {
        deferredLabels.push({ text: d.lbl, lx: cx + d.lx * scale, ly: cy + d.lz * scale, fg: "#cfe5ff" });
      }
    }

    if (floor === "UG") {
      const drawUgBox = (x1: number, z1: number, x2: number, z2: number, fill: string, stroke: string, lbl: string) => {
        const bx = cx + x1 * scale;
        const by = cy + z1 * scale;
        const bw = (x2 - x1) * scale;
        const bh = (z2 - z1) * scale;
        ctx.fillStyle = fill;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = isFullMap ? 2 : 1.2;
        ctx.strokeRect(bx, by, bw, bh);
        if (isFullMap) {
          deferredLabels.push({ text: lbl, lx: bx + bw * 0.5, ly: by + bh * 0.5, fg: "#f8fafc" });
        }
      };
      drawUgBox(-24, -16, 32, 32, "rgba(200,38,48,0.22)", "#c82630", "TIEFGARAGE B1");
      drawUgBox(-54, 8, -24, 44, "rgba(212,160,36,0.20)", "#d4a024", "TECHNIK-KELLER");
      drawUgBox(-54, -48, -14, -16, "rgba(184,90,36,0.22)", "#b85a24", "HOCHREGAL-LAGER");
      drawUgBox(-54, -48, -48, -42, "rgba(201,166,107,0.45)", "#ffd27d", "STASH");
      drawUgBox(4, 24, 12, 58, "rgba(212,160,36,0.32)", "#ffd27d", "RAMPE");
      const px = cx + playerPos.x * scale;
      const py = cy + playerPos.z * scale;
      ctx.fillStyle = "#4dff9e";
      ctx.beginPath();
      ctx.arc(px, py, isFullMap ? 5.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      for (const dl of deferredLabels) drawMapLabel(dl.text, dl.lx, dl.ly, dl.fg);
      ctx.restore();
      return;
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

    // Radial wings (interior only) — spread labels cleanly outside the crowded inner ring with leader lines!
    const wingLabelOffsets: Record<string, [number, number]> = {
      santa_plaza: [0, -58],
      food_court: [-72, -10],
      medieval_wing: [62, -48],
      security_shelter: [-66, 46],
      shopping_gallery: [72, 28],
    };
    for (const wing of WINGS) {
      if (wing.id === "atrium" || wing.id === "parking_lot" || wing.id === "film_backlot" || wing.id === "holiday_market" || wing.id === "biohazard_checkpoint" || wing.id === "doomsday_bunker" || wing.id === "radar_armored_convoy" || wing.id === "ferris_wheel_ruin" || wing.id === "backhouse_corridor" || wing.id === "loading_dock" || wing.id.startsWith("ug_")) continue;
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
        const ax = cx + Math.cos(wing.angleRad) * 38 * scale;
        const ay = cy + Math.sin(wing.angleRad) * 38 * scale;
        const off = wingLabelOffsets[wing.id];
        const lx = off ? cx + off[0] * scale : cx + Math.cos(wing.angleRad) * 62 * scale;
        const ly = off ? cy + off[1] * scale : cy + Math.sin(wing.angleRad) * 62 * scale;
        deferredLabels.push({ text: wing.shortName.toUpperCase(), lx, ly, fg: "#ffd27d", ax, ay });
      }
    }
    if (isFullMap) {
      deferredLabels.push({ text: "ATRIUM", lx: cx, ly: cy - 11, fg: "#fff5d6" });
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
        ctx.arc(zx, zy, isFullMap ? 5.5 : 3.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "rgba(235, 95, 95, 0.72)";
        ctx.fillRect(zx - 1.2, zy - 1.2, 2.4, 2.4);
      }
    }

    // Pulsing Combo-Weapon Workbench anvil/wrench icons (Cyan)
    for (const wb of WORKBENCH_POSITIONS) {
      const wx = cx + wb.pos[0] * scale;
      const wy = cy + wb.pos[2] * scale;
      const r = isFullMap ? 6.5 : 4.2;
      ctx.save();
      ctx.fillStyle = `rgba(56, 189, 248, ${(0.65 + 0.35 * pulse).toFixed(2)})`;
      ctx.strokeStyle = "#0b0f1a";
      ctx.lineWidth = isFullMap ? 1.5 : 1.0;
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#0b0f1a";
      ctx.font = `bold ${isFullMap ? 9 : 7}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚒", wx, wy + 0.5);
      ctx.restore();
    }

    // Pulsing Dynamic Event diamond ping (Amber)
    if (activeEvent && activeEvent.active) {
      const ex = cx + activeEvent.pos[0] * scale;
      const ey = cy + activeEvent.pos[2] * scale;
      ctx.fillStyle = `rgba(245, 158, 11, ${pulse.toFixed(2)})`;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(Math.PI / 4);
      const sz = isFullMap ? 5.5 : 3.5;
      ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
      ctx.restore();
      if (activeEvent.floor !== floor) {
        ctx.fillStyle = "#f59e0b";
        ctx.font = "bold 9px sans-serif";
        ctx.fillText(activeEvent.floor === "OG1" ? "▲" : "▼", ex + 4, ey - 3);
      }
    }

    // Player arrow (Green — 100% distinct from gold escalators!)
    const px = cx + playerPos.x * scale;
    const py = cy + playerPos.z * scale;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw + Math.PI);
    ctx.fillStyle = "#4dff9e";
    ctx.strokeStyle = "#0b0f1a";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, isFullMap ? -7.5 : -4.5);
    ctx.lineTo(isFullMap ? 5.5 : 3, isFullMap ? 5.5 : 3.5);
    ctx.lineTo(isFullMap ? -5.5 : -3, isFullMap ? 5.5 : 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Wave 16 (Nora Veto #4): Render ALL map labels LAST so markers NEVER sit on top of text!
    for (const dl of deferredLabels) {
      drawMapLabel(dl.text, dl.lx, dl.ly, dl.fg, dl.ax, dl.ay);
    }

    // Wave 20: Crisp N compass & floor badge inside circular HUD minimap (100% legible at 84x84!)
    if (!isFullMap) {
      ctx.font = "bold 9px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // North badge
      ctx.fillStyle = "rgba(9, 13, 24, 0.88)";
      ctx.fillRect(cx - 7, 3, 14, 11);
      ctx.fillStyle = "#ff6b6b";
      ctx.fillText("N", cx, 9);
      // Floor badge (EG / OG1 / UG)
      const flText = floor;
      const fw = ctx.measureText(flText).width + 8;
      ctx.fillStyle = "rgba(9, 13, 24, 0.90)";
      ctx.strokeStyle = "rgba(255, 210, 125, 0.45)";
      ctx.lineWidth = 0.8;
      ctx.fillRect(cx - fw * 0.5, w - 15, fw, 12);
      ctx.strokeRect(cx - fw * 0.5, w - 15, fw, 12);
      ctx.fillStyle = "#ffd27d";
      ctx.fillText(flText, cx, w - 8.5);
    }

    ctx.restore();
  }
}
