export type ZoneId =
  | "atrium"
  | "santa_plaza"
  | "food_court"
  | "medieval_wing"
  | "security_shelter"
  | "shopping_gallery"
  | "parking_lot"
  | "film_backlot"
  | "holiday_market"
  | "biohazard_checkpoint"
  | "doomsday_bunker"
  | "radar_armored_convoy"
  | "ferris_wheel_ruin"
  | "backhouse_corridor"
  | "loading_dock"
  | "ug_garage"
  | "ug_utility"
  | "ug_warehouse"
  | "ug_secret_stash";

export type FloorId = "UG" | "EG" | "OG1";

export type ZoneClearStatus = "SICHER" | "AKTIV" | "GEFAHR" | "BOSS";

export interface WingInfo {
  id: ZoneId;
  name: string;
  shortName: string;
  angleRad: number;
  centerX: number;
  centerZ: number;
  colorHex: string;
}

export type ElementType = "none" | "fire" | "ice" | "electric" | "explosive";

export interface WeaponDef {
  id: string;
  name: string;
  category: "bladed" | "heavy" | "elemental" | "explosive" | "improvised";
  damage: number;
  heavyDamage: number;
  range: number;
  arcDeg: number;
  cooldown: number;
  maxDurability: number;
  element: ElementType;
  color: number;
  accentColor: number;
  length: number;
  description: string;
}

export type ZombieArchetype =
  | "normal"
  | "fresh"
  | "evo"
  | "brute"
  | "food_chef"
  | "food_barista"
  | "security_guard"
  | "santa_elf"
  | "holiday_shopper"
  | "medieval_reenactor"
  | "retail_clerk"
  | "techzone_clerk"
  | "pharmacy_clerk"
  | "hardware_clerk"
  | "sector51_tech"
  | "crystal_jeweler"
  | "zombie_santa_mall"
  | "zombie_hazmat_bio"
  | "zombie_warehouse_boss"
  | "zombie_vault_guard"
  | "zombie_butcher"
  | "zombie_winter_coat"
  | "boss_santa"
  | "boss_black_knight"
  | "boss_bio_bauer"
  | "boss_goldzahn_grigor";

export type ArmorSetId =
  | "set_area51"
  | "set_crystal_cave"
  | "set_bank_vault"
  | "set_terrakotta"
  | "set_doomsday_hazmat";

export type ConsumableItemId =
  | "item_adrenalin"
  | "item_cryo_spray"
  | "item_volt_cell"
  | "item_gluehwein_thermos"
  | "item_repair_kit";

export type ForbiddenShopId =
  | "fs_area51"
  | "fs_crystal_cave"
  | "fs_bank_vault"
  | "fs_terracotta"
  | "fs_prepper";

export type GMSpawnDensity = "peaceful" | "cleared" | "normal" | "stampede" | "apocalypse";
export type GMRespawnMode = "off" | "slow" | "normal" | "instant";

export interface GMFunToysState {
  spawnDensity: GMSpawnDensity;
  respawnMode: GMRespawnMode;
  bigHeadMode: boolean;
  zombieScale: number; // 0.5, 1.0, 1.6, 2.2
  danceWave: boolean;
  moonGravity: boolean;
  hordeMagnet: boolean;
  freezeZombies: boolean;
  extraGore: boolean;
}

export interface RaidQuest {
  id: string;
  title: string;
  zone: ZoneId;
  description: string;
  targetCount: number;
  progress: number;
  completed: boolean;
  rewardPP: number;
  kind: "kills" | "boss" | "elemental" | "combo" | "visit";
}

export interface GMCheatsState {
  godMode: boolean;
  oneHitKill: boolean;
  infiniteDurability: boolean;
  maxGore: boolean;
  speedBoost: boolean;
}

export interface PlayerProgress {
  level: number;
  xp: number;
  xpToNext: number;
  ppScore: number;
  totalKills: number;
  comboCount: number;
  bestCombo: number;
  medals: string[];
}

export interface CompanionAnaSaveState {
  unlocked: boolean;
  active: boolean;
  questStage: 0 | 1 | 2 | 3;
}

export interface SaveSlotData {
  version: number;
  playerId: string;
  slotType: "autosave" | "manual";
  slotIndex: number;
  savedAt: string;
  zone: ZoneId;
  floor: FloorId;
  playerPos: [number, number, number];
  aiming?: boolean;
  lockedTargetId?: string | null;
  aimReticleVisible?: boolean;
  uiMode?: string;
  menuIndex?: number;
  toastText?: string;
  hp: number;
  maxHp: number;
  weaponIndex: number;
  durabilities: Record<string, number>;
  progress: PlayerProgress;
  raidProgress: Record<string, { progress: number; completed: boolean }>;
  uiScale: 100 | 125 | 150;
  equippedArmorSet?: ArmorSetId | null;
  ownedArmorSets?: ArmorSetId[];
  consumableCounts?: Record<string, number>;
  companionAna?: CompanionAnaSaveState;
  finjaTruthSeeker?: boolean;
  weatherPreset?: "winternacht" | "schneesturm" | "morgengrauen";
  brokenCrateIds?: number[];
  cratePpDropsUsed?: number;
}

export interface SignedSaveEnvelope {
  data: SaveSlotData;
  signature: string;
}

export interface InputState {
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  sprint: boolean;
  aim: boolean;
  lockOnTogglePressed: boolean;
  lightAttackPressed: boolean;
  heavyAttackPressed: boolean;
  chargedHeavyReleased: boolean;
  heavyHoldRatio: number;
  dodgePressed: boolean;
  jumpPressed: boolean;
  weaponWheelHeld: boolean;
  quickThrowPressed: boolean;
  specialPressed: boolean;
  mapTogglePressed: boolean;
  raidTogglePressed: boolean;
  pauseTogglePressed: boolean;
  gmTogglePressed: boolean;
  menuUpPressed: boolean;
  menuDownPressed: boolean;
  menuLeftPressed: boolean;
  menuRightPressed: boolean;
  menuConfirmPressed: boolean;
  menuBackPressed: boolean;
  floorTogglePressed: boolean;
  nextWeaponPressed: boolean;
  prevWeaponPressed: boolean;
  dpadLeftPressed: boolean;
  dpadRightPressed: boolean;
  useQuickItemPressed: boolean;
  healPressed: boolean;
  cameraModePressed: boolean;
  gamepadConnected: boolean;
  shoulderCount: number;
}

export interface DynamicMallEvent {
  id: string;
  title: string;
  zone: ZoneId;
  floor: FloorId;
  bossName: string;
  bossArchetype: ZombieArchetype;
  iceWeakness?: boolean;
  paAnnouncement: string;
  radioCallout: string;
  pos: [number, number, number];
  rewardPP: number;
  active: boolean;
  completed: boolean;
  triggeredAt: number;
}

export interface TelemetrySnapshot {
  zone: ZoneId;
  floor: FloorId;
  drawCalls: number;
  triangles: number;
  textures: number;
  geometries: number;
  dpr: number;
  width: number;
  height: number;
  fpsEstimate: number;
  msaaSamples: number;
  bloomEnabled: boolean;
  motionBlurMag: number;
  activeZombies: number;
  activeBosses: number;
  playerPos: [number, number, number];
}

export type MinigameId = "roulette" | "pinball" | "minigolf" | "mower_challenge";

export type VehicleKind = "snowplow" | "lawnmower" | "security_cart";

export interface CompletionTrackerSummary {
  shopsVisited: number;
  shopsTotal: number;
  armorOwned: number;
  armorTotal: number;
  eventsDone: number;
  eventsTotal: number;
  minigamesDone: number;
  minigamesTotal: number;
  weaponsTotal: number;
  ugSecretFound: boolean;
  percent: number;
  mastered: boolean;
}

export interface GMChaosToysState {
  xmasChoirTimer: number;
  snowplowTurboActive: boolean;
  confettiBloodRainTimer: number;
}
