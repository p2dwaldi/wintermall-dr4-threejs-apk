export type ZoneId =
  | "atrium"
  | "santa_plaza"
  | "food_court"
  | "medieval_wing"
  | "security_shelter"
  | "shopping_gallery"
  | "parking_lot"
  | "film_backlot"
  | "holiday_market";

export type FloorId = "EG" | "OG1";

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
  | "boss_santa"
  | "boss_black_knight";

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

export interface SaveSlotData {
  version: number;
  playerId: string;
  slotType: "autosave" | "manual";
  slotIndex: number;
  savedAt: string;
  zone: ZoneId;
  floor: FloorId;
  playerPos: [number, number, number];
  hp: number;
  maxHp: number;
  weaponIndex: number;
  durabilities: Record<string, number>;
  progress: PlayerProgress;
  raidProgress: Record<string, { progress: number; completed: boolean }>;
  uiScale: 100 | 125 | 150;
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
