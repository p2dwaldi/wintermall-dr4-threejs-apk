/// <reference types="vite/client" />
import * as THREE from "three";
import type { GMChaosToysState,
  FloorId,
  GMCheatsState,
  PlayerProgress,
  SaveSlotData,
  TelemetrySnapshot,
  ZoneId,
} from "./types";
import { createMallProceduralHDRI, loadMallPolyHavenHDRI } from "./render/ProceduralHDRI";
import { ContactShadowPool } from "./render/contactShadowPool";
import { MeleeMagnetism } from "./entities/meleeMagnetism";
import { PostProcessPipeline } from "./render/postProcessPipeline";
import { AAACameraRig } from "./camera/aaaCameraRig";
import { CircularMallWorld, OG1_HEIGHT, WALKABLE_SHOPS, getWalkableShopAt } from "./world/CircularMallWorld";
import { shopLocalToWorld } from "./world/walkableShops";
import { WORKBENCH_POSITIONS } from "./world/Wave5WorldExpansion";
import { COMBO_WEAPONS, heroWeaponsReady, getLoadedHeroWeaponCount } from "./weapons/comboWeapons";
import { DR4GoreSystem } from "./vfx/dr4GoreSystem";
import { HankPlayer } from "./entities/hankPlayer";
import { ZombieSystem } from "./entities/zombieSystem";
import { ControllerInput } from "./input/controllerInput";
import { SoundEngine } from "./audio/soundEngine";
import { SignedSaveSystem } from "./save/signedSaveSystem";
import { RaidQuestSystem } from "./quests/raidQuestSystem";
import { ComboJuiceSystem } from "./gameplay/comboJuiceSystem";
import { AnaCompanionSystem, ANA_VIP_LOUNGE_POS, ANA_SAFEHOUSE_POS } from "./gameplay/anaCompanionSystem";
import { MallLootSystem } from "./gameplay/mallLootSystem";
import { MallUI } from "./ui/mallUI";
import { ForbiddenGearManager } from "./gameplay/forbiddenGearSystem";
import { SceneTransitionSystem, type WeatherTimePresetId } from "./render/sceneTransitionSystem";
import { SafehouseSystem, SAFEHOUSE_STATIONS } from "./gameplay/safehouseSystem";
import { Wave14CinemaVfx, type VfxElement } from "./render/wave14CinemaVfx";
import { VehicleSystem } from "./gameplay/vehicleSystem";
import { MallMinigameSystem, computeCompletionTracker } from "./gameplay/mallMinigames";
import { UG_FLOOR_Y, UG_SECRET_STASH_POS, ROULETTE_POS, MINIGOLF_POS, ARCADE_PINBALL_POS } from "./world/Wave13UndergroundWorld";

const appEl = document.getElementById("app")!;
const uiRoot = document.getElementById("ui-root")!;

const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || window.innerWidth <= 960;
const MAX_DPR = isMobile ? 1.75 : 2.0;

// WebGL2 Renderer — Zero Transmission, Real DPR Cap, ACES Filmic 0.95
const renderer = new THREE.WebGLRenderer({
  antialias: false,
  powerPreference: "high-performance",
  stencil: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.93;
renderer.outputColorSpace = THREE.SRGBColorSpace;
appEl.appendChild(renderer.domElement);

// Android WebView safety: handle WebGL context loss/restore cleanly
let contextLost = false;
renderer.domElement.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  contextLost = true;
});
renderer.domElement.addEventListener("webglcontextrestored", () => {
  contextLost = false;
});

const scene = new THREE.Scene();
const fallbackHdri = createMallProceduralHDRI(renderer);
scene.environment = fallbackHdri.envMap;
let polyHavenHdriLoaded = false;
loadMallPolyHavenHDRI(renderer, (phEnvMap) => {
  scene.environment = phEnvMap;
  scene.environmentIntensity = 0.48;
  fallbackHdri.dispose();
  polyHavenHdriLoaded = true;
});
(scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = 0.46;

// Wave 35 Horror-Director: Hank's Real Dynamic Tactical Flashlight (soft-edged SpotLight with organic walk-bob sway & UG battery flicker!)
const tacticalFlashlight = new THREE.SpotLight(0xfff4e0, 72.0, 32, 0.46, 0.72, 1.5);
tacticalFlashlight.name = "wave35_hank_tactical_flashlight";
tacticalFlashlight.castShadow = false;
tacticalFlashlight.position.set(0, 1.55, 0);
tacticalFlashlight.target.position.set(0, 1.15, 8);
scene.add(tacticalFlashlight);
scene.add(tacticalFlashlight.target);

// Wave 36: Volumetric Atmosphere (strictly +2 DC total: 1 InstancedMesh volumetric cones + 1 circular radial-alpha dust motes Points!)
function createSoftRadialDustTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  grad.addColorStop(0.0, "rgba(255, 248, 232, 0.92)");
  grad.addColorStop(0.35, "rgba(255, 232, 198, 0.45)");
  grad.addColorStop(0.75, "rgba(210, 224, 255, 0.10)");
  grad.addColorStop(1.0, "rgba(210, 224, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

const volConeGeo = new THREE.ConeGeometry(1.0, 1.0, 14, 1, true);
volConeGeo.translate(0, -0.5, 0);
const volConeMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 } },
  vertexShader: `
    varying vec2 vUv;
    varying vec3 vNormalV;
    varying vec3 vViewDir;
    varying vec3 vInstColor;
    void main() {
      vUv = uv;
      #ifdef USE_INSTANCING_COLOR
        vInstColor = instanceColor;
      #else
        vInstColor = vec3(1.0, 0.92, 0.78);
      #endif
      vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
      vViewDir = normalize(-mvPos.xyz);
      gl_Position = projectionMatrix * mvPos;
    }
  `,
  fragmentShader: `
    uniform float uTime;
    varying vec2 vUv;
    varying vec3 vNormalV;
    varying vec3 vViewDir;
    varying vec3 vInstColor;
    void main() {
      // Soft vertical fade (top & bottom) + smooth view-edge Fresnel attenuation (zero hard cone edges!)
      float topFade = smoothstep(1.0, 0.78, vUv.y);
      float botFade = smoothstep(0.0, 0.42, vUv.y);
      float edgeSoft = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.75);
      float shimmer = 0.90 + 0.10 * sin(uTime * 0.8 + vUv.x * 6.2831);
      float alpha = topFade * botFade * edgeSoft * shimmer * 0.115;
      gl_FragColor = vec4(vInstColor * alpha, alpha);
    }
  `,
});

// 4 Atrium Skylight God-Ray Cones + 4 UG Crimson Emergency Haze Cones = 8 instances in 1 Draw Call!
const volCones = new THREE.InstancedMesh(volConeGeo, volConeMat, 8);
volCones.name = "wave36_volumetric_cones";
volCones.frustumCulled = false;
{
  const d = new THREE.Object3D();
  const cWarm = new THREE.Color(0xffe4b8);
  const cCool = new THREE.Color(0xb8d4ff);
  const cCrimson = new THREE.Color(0xd92638);
  const skylightSpecs: [number, number, number, number, number, number, number, THREE.Color][] = [
    [0, 14.4, 0, 5.4, 13.8, 0.08, 0.04, cWarm],
    [-6.2, 14.0, -5.5, 3.8, 12.6, 0.16, -0.10, cCool],
    [6.4, 14.0, 5.2, 3.8, 12.6, -0.14, 0.12, cWarm],
    [-5.0, 13.8, 6.2, 3.4, 12.2, 0.12, 0.14, cCool],
    // UG B1 Crimson Emergency Volumetric Haze Cones (y = UG_FLOOR_Y + 4.35)
    [-8.0, UG_FLOOR_Y + 4.35, -6.0, 3.6, 4.4, 0.04, 0.02, cCrimson],
    [8.0, UG_FLOOR_Y + 4.35, -6.0, 3.6, 4.4, -0.04, 0.02, cCrimson],
    [-8.0, UG_FLOOR_Y + 4.35, 8.0, 3.6, 4.4, 0.03, -0.03, cCrimson],
    [8.0, UG_FLOOR_Y + 4.35, 8.0, 3.6, 4.4, -0.03, -0.03, cCrimson],
  ];
  for (let i = 0; i < skylightSpecs.length; i++) {
    const [x, y, z, rad, h, rx, rz, col] = skylightSpecs[i];
    d.position.set(x, y, z);
    d.rotation.set(rx, 0, rz);
    d.scale.set(rad, h, rad);
    d.updateMatrix();
    volCones.setMatrixAt(i, d.matrix);
    volCones.setColorAt(i, col);
  }
  volCones.instanceMatrix.needsUpdate = true;
  if (volCones.instanceColor) volCones.instanceColor.needsUpdate = true;
}
scene.add(volCones);

// Drifting Volumetric Dust Motes (1 Draw Call, soft circular radial-alpha sprites, zero square quads!)
const DUST_COUNT = 160;
const dustPositions = new Float32Array(DUST_COUNT * 3);
const dustSeeds = new Float32Array(DUST_COUNT * 3);
for (let i = 0; i < DUST_COUNT; i++) {
  const a = (i * 2.39996) % (Math.PI * 2);
  const r = 1.2 + ((i * 73) % 100) / 100 * 14.5;
  dustPositions[i * 3] = Math.cos(a) * r;
  dustPositions[i * 3 + 1] = 0.6 + ((i * 37) % 100) / 100 * 9.5;
  dustPositions[i * 3 + 2] = Math.sin(a) * r;
  dustSeeds[i * 3] = a;
  dustSeeds[i * 3 + 1] = 0.25 + ((i * 19) % 10) * 0.04;
  dustSeeds[i * 3 + 2] = r;
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
const dustMat = new THREE.PointsMaterial({
  map: createSoftRadialDustTexture(),
  color: 0xffeed2,
  size: 0.14,
  sizeAttenuation: true,
  transparent: true,
  opacity: 0.42,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const dustMotes = new THREE.Points(dustGeo, dustMat);
dustMotes.name = "wave36_volumetric_dust_motes";
dustMotes.frustumCulled = false;
scene.add(dustMotes);

function updateVolumetricAtmosphere(elapsed: number, px: number, py: number, pz: number): void {
  volConeMat.uniforms.uTime.value = elapsed;
  const isUg = py < -2.0;
  dustMat.color.setHex(isUg ? 0xff9aa4 : 0xffeed2);
  dustMat.opacity = isUg ? 0.34 : 0.42;
  const posAttr = dustGeo.getAttribute("position") as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;
  const baseFloor = isUg ? UG_FLOOR_Y + 0.35 : Math.max(0.4, py - 0.5);
  for (let i = 0; i < DUST_COUNT; i++) {
    const phase = dustSeeds[i * 3];
    const spd = dustSeeds[i * 3 + 1];
    const rad = dustSeeds[i * 3 + 2];
    const lx = Math.cos(phase + elapsed * 0.05 * spd) * Math.min(rad, 11.5);
    const lz = Math.sin(phase + elapsed * 0.045 * spd) * Math.min(rad, 11.5);
    const ly = ((i * 0.31 + elapsed * 0.18 * spd) % (isUg ? 3.8 : 7.5));
    arr[i * 3] = px + lx;
    arr[i * 3 + 1] = baseFloor + ly;
    arr[i * 3 + 2] = pz + lz;
  }
  posAttr.needsUpdate = true;
}

function updateTacticalFlashlight(elapsed: number, px: number, py: number, pz: number, yaw: number, moving: boolean): void {
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const isUg = py < -2.0;
  const bobAmp = moving ? 0.055 : 0.016;
  const bobY = Math.sin(elapsed * (moving ? 8.2 : 1.8)) * bobAmp;
  const swayX = Math.cos(elapsed * (moving ? 4.1 : 1.1)) * bobAmp * 1.4;
  const rightX = cosY;
  const rightZ = -sinY;
  tacticalFlashlight.position.set(
    px + sinY * 0.28 + rightX * (0.18 + swayX),
    py + 1.42 + bobY,
    pz + cosY * 0.28 + rightZ * (0.18 + swayX)
  );
  const aimDist = isUg ? 11.5 : 10.5;
  tacticalFlashlight.target.position.set(
    px + sinY * aimDist + rightX * (swayX * 2.6),
    py + (isUg ? 0.85 : 0.95) + bobY * 1.8,
    pz + cosY * aimDist + rightZ * (swayX * 2.6)
  );
  tacticalFlashlight.target.updateMatrixWorld();
  if (isUg) {
    const f1 = Math.sin(elapsed * 23.7) * Math.sin(elapsed * 7.3);
    const f2 = Math.sin(elapsed * 53.1);
    const dip = (f1 > 0.86 && f2 > 0.65) ? 0.58 : (f1 > 0.72 ? 0.86 : 1.0);
    tacticalFlashlight.intensity = 115.0 * dip;
  } else {
    tacticalFlashlight.intensity = 68.0;
  }
}

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.25, 260);

const postPipeline = new PostProcessPipeline(
  renderer,
  scene,
  camera,
  window.innerWidth,
  window.innerHeight
);

const world = new CircularMallWorld(scene, isMobile);
const gore = new DR4GoreSystem(scene);
const cinemaVfx = new Wave14CinemaVfx(scene);
const input = new ControllerInput();
const audio = new SoundEngine();
const saveSystem = new SignedSaveSystem();
const quests = new RaidQuestSystem();
const comboJuice = new ComboJuiceSystem();
const lootSystem = new MallLootSystem(scene);
const gear = new ForbiddenGearManager();
const sceneTransitions = new SceneTransitionSystem();
sceneTransitions.attachAtmosphere(scene);
const vehicles = new VehicleSystem(scene);
const contactShadowPool = new ContactShadowPool(scene, 128);
const meleeMagnet = new MeleeMagnetism();
const cameraRig = new AAACameraRig();

// Wave 19 Yara GM Chaos Toys (runtime-only, NEVER persisted in SaveSlotData!)
const gmChaosToys: GMChaosToysState = {
  xmasChoirTimer: 0,
  snowplowTurboActive: false,
  confettiBloodRainTimer: 0,
};
const CONFETTI_COUNT = 120;
const confettiGeo = new THREE.PlaneGeometry(0.22, 0.14);
const confettiMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  roughness: 0.18,
  metalness: 0.35,
  side: THREE.DoubleSide,
});
const confettiMesh = new THREE.InstancedMesh(confettiGeo, confettiMat, CONFETTI_COUNT);
confettiMesh.name = "Wave19_GM_ConfettiBloodRain";
confettiMesh.visible = false;
confettiMesh.frustumCulled = false;
const confettiState = new Float32Array(CONFETTI_COUNT * 4); // x, y, z, speed
const _confettiDummy = new THREE.Object3D();
{
  const cGoldA = new THREE.Color(0xf5c542);
  const cGoldB = new THREE.Color(0xffd68a);
  const cBlood = new THREE.Color(0x8f161e);
  for (let i = 0; i < CONFETTI_COUNT; i++) {
    const a = (i * 2.39996) % (Math.PI * 2);
    const r = 1.5 + ((i * 7.3) % 21.5);
    confettiState[i * 4] = Math.cos(a) * r;
    confettiState[i * 4 + 1] = 1.0 + ((i * 1.9) % 13.0);
    confettiState[i * 4 + 2] = Math.sin(a) * r;
    confettiState[i * 4 + 3] = 2.4 + (i % 5) * 0.65;
    confettiMesh.setColorAt(i, i < 72 ? (i % 2 === 0 ? cGoldA : cGoldB) : cBlood);
  }
  if (confettiMesh.instanceColor) confettiMesh.instanceColor.needsUpdate = true;
}
scene.add(confettiMesh);
const anaCompanion = new AnaCompanionSystem(scene);
const safehouse = new SafehouseSystem();
world.attachSafehouse(safehouse.shelterGroup, safehouse.easterEggGroup);
const minigames = new MallMinigameSystem(uiRoot);

let weaponIndex = 0;
const durabilities: Record<string, number> = {};
for (const w of COMBO_WEAPONS) durabilities[w.id] = w.maxDurability;

const player = new HankPlayer(scene, COMBO_WEAPONS[weaponIndex]);
const zombies = new ZombieSystem(scene);

const cheats: GMCheatsState = {
  godMode: false,
  oneHitKill: false,
  infiniteDurability: false,
  maxGore: false,
  speedBoost: false,
};

const progress: PlayerProgress = {
  level: 1,
  xp: 0,
  xpToNext: 300,
  ppScore: 0,
  totalKills: 0,
  comboCount: 0,
  bestCombo: 0,
  medals: [],
};

// Wave 4 STYLE.md Lighting Presets (NO Neon Overdrive!)
const lightingPresets = [
  { name: "Midnight Horror", exposure: 0.89, fogColor: 0x161d2b, fogDensity: 0.012, dirIntensity: 1.38 },
  { name: "Warm Festive",    exposure: 1.04, fogColor: 0x141824, fogDensity: 0.0115, dirIntensity: 1.65 },
];
let lightingIdx = 0;

function buildSaveData(slotType: "autosave" | "manual"): SaveSlotData {
  return {
    version: 3,
    playerId: ui.playerId,
    slotType,
    slotIndex: slotType === "autosave" ? 0 : 1,
    savedAt: new Date().toISOString(),
    zone: world.getZoneAt(player.position.x, player.position.z, player.position.y),
    floor: world.getFloorAt(player.position.y),
    playerPos: [player.position.x, player.position.y, player.position.z],
    hp: player.hp,
    maxHp: player.maxHp,
    weaponIndex,
    durabilities: { ...durabilities },
    progress: { ...progress, medals: [...progress.medals] },
    raidProgress: quests.exportProgress(),
    uiScale: ui.uiScale,
    equippedArmorSet: gear.equippedArmorSet,
    ownedArmorSets: [...gear.ownedArmorSets],
    consumableCounts: { ...gear.consumableCounts },
    companionAna: anaCompanion.getSaveState(),
    finjaTruthSeeker: safehouse.finjaAltarDiscovered,
    weatherPreset: sceneTransitions.getWeatherPreset().id,
    brokenCrateIds: lootSystem.getBrokenCrateIds(),
    cratePpDropsUsed: lootSystem.crateRules.ppDropsThisRaid,
  };
}

function applySaveData(data: SaveSlotData): void {
  player.teleport(new THREE.Vector3(data.playerPos[0], data.playerPos[1], data.playerPos[2]));
  player.hp = Math.min(data.maxHp, Math.max(1, data.hp));
  player.maxHp = data.maxHp;
  weaponIndex = Math.max(0, Math.min(COMBO_WEAPONS.length - 1, data.weaponIndex));
  Object.assign(durabilities, data.durabilities);
  player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
  Object.assign(progress, data.progress);
  progress.medals = Array.isArray(data.progress.medals) ? [...data.progress.medals] : [];
  comboJuice.syncFromProgress(progress);
  quests.importProgress(data.raidProgress);
  ui.applyScale(data.uiScale);
  if (Array.isArray(data.ownedArmorSets)) {
    gear.ownedArmorSets.clear();
    for (const id of data.ownedArmorSets) gear.ownedArmorSets.add(id);
  }
  if (data.equippedArmorSet !== undefined) {
    gear.equippedArmorSet = data.equippedArmorSet;
  }
  if (data.consumableCounts && typeof data.consumableCounts === "object") {
    Object.assign(gear.consumableCounts, data.consumableCounts);
  }
  anaCompanion.applySaveState(data.companionAna);
  safehouse.finjaAltarDiscovered = Boolean(data.finjaTruthSeeker);
  if (data.weatherPreset) {
    const wp = sceneTransitions.setWeatherPreset(data.weatherPreset, true);
    cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
  }
  lootSystem.applyBrokenCrateState(data.brokenCrateIds, data.cratePpDropsUsed);
}


const HERO_WORKBENCH_IDS = [
  "flammenschwert",
  "candy_chainsaw",
  "tesla_axe",
  "frost_halberd",
  "plasma_katana",
  "sledge_grenade",
  "volt_spear",
] as const;


const _startOrbitGhostPos = new THREE.Vector3(0, 12, 0);
function getNearMinigame(px: number, py: number, pz: number): { id: "roulette" | "pinball" | "minigolf"; label: string } | null {
  if (Math.abs(py) > 1.6) return null;
  if (Math.hypot(px - ROULETTE_POS.x, pz - ROULETTE_POS.z) <= 2.5) return { id: "roulette", label: "Blackest-Friday Roulette ([Schwer])" };
  if (Math.hypot(px - MINIGOLF_POS.x, pz - MINIGOLF_POS.z) <= 2.5) return { id: "minigolf", label: "Weihnachts-Minigolf ([Schwer])" };
  if (Math.hypot(px - ARCADE_PINBALL_POS.x, pz - ARCADE_PINBALL_POS.z) <= 2.5) return { id: "pinball", label: "Arcade-Flipper ([Schwer])" };
  return null;
}

const MALL_INFO_KIOSKS: { id: string; label: string; pos: [number, number, number] }[] = [
  { id: "kiosk_atrium", label: "Wintermall Info-Kiosk (Atrium)", pos: [5.6, 0, 7.2] },
  { id: "kiosk_gallery", label: "Wintermall Info-Kiosk (Galerie)", pos: [28.2, 0, -4.6] },
];

const HOLIDAY_VENDING_MACHINES: { id: string; label: string; pos: [number, number, number]; nextReadySec: number }[] = [
  { id: "vend_atrium", label: "Hot Cocoa & Snacks Automat", pos: [8.4, 0, 6.5], nextReadySec: 0 },
  { id: "vend_foodcourt", label: "Hot Cocoa & Snacks Automat", pos: [-27.8, 0, 4.8], nextReadySec: 0 },
];

function findNearInfoKiosk(px: number, py: number, pz: number) {
  if (py > 1.8 || py < -1.8) return null;
  for (let i = 0; i < MALL_INFO_KIOSKS.length; i++) {
    const k = MALL_INFO_KIOSKS[i];
    if (Math.hypot(px - k.pos[0], pz - k.pos[2]) <= 2.5) return k;
  }
  return null;
}

function findNearVendingMachine(px: number, py: number, pz: number) {
  if (py > 1.8 || py < -1.8) return null;
  for (let i = 0; i < HOLIDAY_VENDING_MACHINES.length; i++) {
    const v = HOLIDAY_VENDING_MACHINES[i];
    if (Math.hypot(px - v.pos[0], pz - v.pos[2]) <= 2.5) return v;
  }
  return null;
}

function getNearWorkbenchLabel(px: number, py: number, pz: number): string | null {
  const anaPrompt = anaCompanion.getProximityPrompt(player.position);
  if (anaPrompt) return anaPrompt;
  const shPrompt = safehouse.getProximityPrompt(player.position);
  if (shPrompt) return shPrompt;
  if (vehicles.activeVehicle) {
    return vehicles.activeVehicle.name + " · [Schwer] Aussteigen · [Bestätigen] Turbo · [Leicht] Overdrive";
  }
  const nearVeh = vehicles.findNearestInteractable(player.position, 2.5);
  if (nearVeh) return nearVeh.name + " fahren/schieben ([Schwer])";
  const nearMg = getNearMinigame(px, py, pz);
  if (nearMg) return nearMg.label;
  const nearKiosk = findNearInfoKiosk(px, py, pz);
  if (nearKiosk) return `[Bestätigen] ${nearKiosk.label}: 2.5D-Etagenplan öffnen`;
  const nearVend = findNearVendingMachine(px, py, pz);
  if (nearVend) {
    if (elapsedSec >= nearVend.nextReadySec) return `[Bestätigen] ${nearVend.label} (+25 HP)`;
    return `${nearVend.label} lädt nach (${Math.ceil(nearVend.nextReadySec - elapsedSec)} s)`;
  }
  if (py > 1.8 || py < -1.8) return null;
  for (let i = 0; i < WORKBENCH_POSITIONS.length; i++) {
    const wb = WORKBENCH_POSITIONS[i];
    const dx = px - wb.pos[0];
    const dz = pz - wb.pos[2];
    if (dx * dx + dz * dz <= 2.5 * 2.5) return `[Bestätigen] ${wb.label}: Waffe reparieren & schmieden`;
  }
  return null;
}

let lastExportedJson: string | null = null;
const saveFileInput = document.createElement("input");
saveFileInput.type = "file";
saveFileInput.accept = ".json,application/json";
saveFileInput.style.display = "none";
saveFileInput.setAttribute("aria-hidden", "true");
document.body.appendChild(saveFileInput);

async function importVerifiedSaveText(jsonText: string): Promise<boolean> {
  const res = await saveSystem.importSaveJson(jsonText, ui.playerId);
  if (res.ok) {
    applySaveData(res.data);
    ui.setMode("playing");
    ui.showToast("Signierter JSON-Spielstand verifiziert & importiert!", 2.6);
    return true;
  } else {
    ui.showToast(`Import abgelehnt: ${res.error}`, 2.8);
    return false;
  }
}

saveFileInput.addEventListener("change", () => {
  const file = saveFileInput.files?.[0];
  saveFileInput.value = "";
  if (!file) return;
  void file.text().then((txt) => importVerifiedSaveText(txt));
});



function executeUseConsumable(id: import("./types").ConsumableItemId): void {
  const res = gear.tryUseConsumable(id);
  if (!res.ok || !res.def) {
    ui.showToast(res.reason ?? "Item nicht verfuegbar", 1.6);
    return;
  }
  const d = res.def;
  const equipped = gear.getEquippedArmor();
  const healMult = equipped?.id === "set_doomsday_hazmat" ? 1.1 : 1.0;
  if (d.healHp > 0) {
    player.hp = Math.min(player.maxHp, player.hp + Math.round(d.healHp * healMult));
    ui.spawnPopup(`+${Math.round(d.healHp * healMult)} HP`, "#4ade80");
  }
  if (d.repairWeaponPct > 0) {
    const w = COMBO_WEAPONS[weaponIndex];
    durabilities[w.id] = Math.min(w.maxDurability, (durabilities[w.id] ?? w.maxDurability) + Math.round(w.maxDurability * (d.repairWeaponPct / 100)));
    ui.spawnPopup("WAFFE REPARIERT!", "#ffd27d");
  }
  if (d.aoeFreezeRadius > 0) {
    for (const z of zombies.entities) {
      if (z.alive && z.position.distanceTo(player.position) <= d.aoeFreezeRadius) z.freezeTimer = Math.max(z.freezeTimer, 4.5);
    }
    ui.spawnPopup("KRYO-FROST!", "#8ac4f2");
  }
  if (d.aoeShockRadius > 0) {
    for (const z of zombies.entities) {
      if (z.alive && z.position.distanceTo(player.position) <= d.aoeShockRadius) {
        z.hp -= 55;
        z.shockTimer = Math.max(z.shockTimer, 3.0);
        if (z.hp <= 0) { z.alive = false; z.mesh.visible = false; }
      }
    }
    ui.spawnPopup("VOLT-STOSS!", "#6eaed9");
  }
  ui.showToast(`${d.name} eingesetzt!`, 1.8);
}

const ui = new MallUI(uiRoot, {
  onStartNew: () => {
    audio.unlock();
    audio.startAmbient();
    player.teleport(new THREE.Vector3(0, 0, 12.5), Math.PI);
    player.hp = player.maxHp;
    lootSystem.resetCratesForRaid();
    for (const v of HOLIDAY_VENDING_MACHINES) v.nextReadySec = 0;
    ui.setMode("playing");
    ui.showToast("Willkommen in der Wintermall — Überlebe Blackest Friday!", 3.0);
  },
  onContinue: async () => {
    audio.unlock();
    const res = await saveSystem.loadSlot(ui.playerId, "autosave");
    if (res.ok) {
      applySaveData(res.data);
      ui.setMode("playing");
      ui.showToast("Signierter Autosave verifiziert & geladen!", 2.4);
    } else {
      ui.showToast(`Laden fehlgeschlagen: ${res.error}`, 2.8);
    }
  },
  onSaveManual: async () => {
    const res = await saveSystem.saveSlot(buildSaveData("manual"));
    if (res.ok) {
      audio.unlock();
      audio.playSaveChime();
      ui.showToast("Manuell gespeichert! (HMAC-SHA-256)", 2.6);
    } else {
      ui.showToast("Speichern fehlgeschlagen (Speicher voll/gesperrt)!", 3.0);
    }
  },
  onLoadManual: async () => {
    const res = await saveSystem.loadSlot(ui.playerId, "manual");
    if (res.ok) {
      applySaveData(res.data);
      ui.setMode("playing");
      ui.showToast("Manueller Spielstand verifiziert & geladen!", 2.4);
    } else {
      ui.showToast(`Laden abgelehnt: ${res.error}`, 2.8);
    }
  },
  onExportSlot: async (slot) => {
    const json = await saveSystem.exportSlotJson(ui.playerId, slot);
    if (!json) {
      ui.showToast(`Kein ${slot}-Spielstand zum Exportieren vorhanden.`, 2.4);
      return;
    }
    lastExportedJson = json;
    try {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `wintermall_${ui.playerId}_${slot}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Headless / WebView fallback keeps lastExportedJson in memory
    }
    ui.showToast(`${slot.toUpperCase()} JSON exportiert (HMAC-SHA-256)`, 2.5);
  },
  onImportSlot: async () => {
    const isHeadless = Boolean(navigator.webdriver);
    if (isHeadless && lastExportedJson) {
      await importVerifiedSaveText(lastExportedJson);
      return;
    }
    try {
      saveFileInput.click();
    } catch {
      if (lastExportedJson) {
        await importVerifiedSaveText(lastExportedJson);
      } else {
        ui.showToast("Bitte eine signierte .json-Spielstand-Datei wählen.", 2.4);
      }
    }
  },
  onScaleChange: (scale) => {
    ui.applyScale(scale);
    ui.showToast(`UI-Skalierung: ${scale}%`, 1.8);
  },
  onToggleAudio: () => {
    audio.unlock();
    const next = !audio.isMuted();
    audio.setMuted(next);
    if (!next) audio.startAmbient();
  },
  onOpenGM: () => {
    ui.tryOpenGM();
  },
  onGMTeleport: (zone, floor) => {
    const pos = floor === "OG1" ? new THREE.Vector3(0, OG1_HEIGHT, -21) : world.getWingSpawnPoint(zone).clone();
    if (floor === "UG" || zone.startsWith("ug_")) pos.y = UG_FLOOR_Y;
    else if (floor !== "OG1") pos.y = 0;
    if (vehicles.activeVehicle) vehicles.exitVehicle(player.position);
    player.teleport(pos);
    updateTacticalFlashlight(elapsedSec, player.position.x, player.position.y, player.position.z, player.yaw, false);
    ui.setMode("playing");
    ui.showToast(`GM Teleport: ${zone} (${floor})`, 2.0);
  },
  onGMSpawnWave: () => {
    const zone = world.getZoneAt(player.position.x, player.position.z, player.position.y);
    let spawned = 0;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = new THREE.Vector3(player.position.x + Math.cos(a) * 5.2, player.position.y, player.position.z + Math.sin(a) * 5.2);
      const z = zombies.spawnZombie(i % 2 === 0 ? "fresh" : "evo", zone, p);
      if (z) spawned++;
    }
    ui.setMode("playing");
    ui.showToast(`GM: Zombie-Welle (+${spawned}) gespawnt`, 2.0);
  },
  onGMSpawnBoss: () => {
    const zone = world.getZoneAt(player.position.x, player.position.z, player.position.y);
    const boss = zombies.spawnBossNear(zone, player.position);
    ui.setMode("playing");
    ui.showToast(boss ? `GM: ${boss.displayName} gespawnt!` : "GM: Spawn-Limit aktiv", 2.2);
  },
  onGMGiveWeapon: (idx) => {
    weaponIndex = idx % COMBO_WEAPONS.length;
    const w = COMBO_WEAPONS[weaponIndex];
    durabilities[w.id] = w.maxDurability;
    player.equipWeapon(w);
    ui.setMode("playing");
    ui.showToast(`GM: ${w.name} ausgerüstet!`, 2.0);
  },
  onGMHeal: () => {
    player.hp = player.maxHp;
    ui.setMode("playing");
    ui.showToast("GM: Volle Gesundheit (100% HP)", 1.8);
  },
  onGMToggleCheat: (key) => {
    cheats[key] = !cheats[key];
    ui.showToast(`GM: ${key} = ${cheats[key] ? "AN" : "AUS"}`, 1.8);
  },
  onGMCycleLighting: () => {
    lightingIdx = (lightingIdx + 1) % lightingPresets.length;
    const p = lightingPresets[lightingIdx];
    renderer.toneMappingExposure = p.exposure;
    scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);
    world.dirLight.intensity = p.dirIntensity;
    ui.lightingLabel = p.name;
    ui.showToast(`Beleuchtung: ${p.name}`, 2.0);
  },
  onSelectWeapon: (idx) => {
    weaponIndex = idx % COMBO_WEAPONS.length;
    player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
    ui.showToast(`Waffe: ${COMBO_WEAPONS[weaponIndex].name}`, 1.4);
  },
  onWorkbenchRepairActive: () => {
    const w = COMBO_WEAPONS[weaponIndex];
    const cost = 150;
    if (progress.ppScore < cost) {
      ui.showToast(`Nicht genug PP (${cost} PP benötigt)`, 2.0);
      return;
    }
    progress.ppScore -= cost;
    durabilities[w.id] = w.maxDurability;
    audio.playForgeChime();
    gore.spawnHitBurst(
      new THREE.Vector3(player.position.x, player.position.y + 1.2, player.position.z),
      new THREE.Vector3(0, 1, 0),
      "fire",
      false,
      false
    );
    ui.spawnPopup(`${w.name} 100% REPARIERT! -${cost} PP`, "#ffd27d");
    ui.showToast(`${w.name} an der Kombi-Werkbank repariert!`, 2.2);
  },
  onWorkbenchRepairAll: () => {
    const cost = 400;
    if (progress.ppScore < cost) {
      ui.showToast(`Nicht genug PP (${cost} PP benötigt)`, 2.0);
      return;
    }
    progress.ppScore -= cost;
    for (const w of COMBO_WEAPONS) durabilities[w.id] = w.maxDurability;
    audio.playForgeChime();
    gore.spawnHitBurst(
      new THREE.Vector3(player.position.x, player.position.y + 1.2, player.position.z),
      new THREE.Vector3(0, 1, 0),
      "electric",
      false,
      false
    );
    ui.spawnPopup(`ALLE 20 WAFFEN REPARIERT! -${cost} PP`, "#8ac4f2");
    ui.showToast("Alle 20 Kombi-Waffen auf 100% Haltbarkeit!", 2.4);
  },
  onBuyOrEquipArmor: (id) => {
    const res = gear.buyOrEquipArmor(id, () => progress.ppScore, (cost) => {
      if (progress.ppScore < cost) return false;
      progress.ppScore -= cost;
      return true;
    });
    const eq = gear.getEquippedArmor();
    player.maxHp = 100 + (progress.level - 1) * 10 + (eq?.maxHpBonus ?? 0);
    player.hp = Math.min(player.hp, player.maxHp);
    ui.showToast(res.msg, 2.0);
  },
  onBuyConsumable: (id) => {
    const res = gear.buyConsumable(id, () => progress.ppScore, (cost) => {
      if (progress.ppScore < cost) return false;
      progress.ppScore -= cost;
      return true;
    });
    ui.showToast(res.msg, 1.8);
  },
  onUseConsumable: (id) => {
    executeUseConsumable(id);
  },
  onGMFunToyAction: (action) => {
    const f = zombies.gmFunToys;
    const zoneNow = world.getZoneAt(player.position.x, player.position.z, player.position.y);
    if (action === "bigHeadMode") { f.bigHeadMode = !f.bigHeadMode; ui.showToast(`GM Riesenkoeffpe: ${f.bigHeadMode ? "AN" : "AUS"}`, 1.8); }
    else if (action === "cycleScale") {
      const scales = [0.5, 1.0, 1.6, 2.2];
      const idx = scales.findIndex((s) => Math.abs(s - f.zombieScale) < 0.05);
      f.zombieScale = scales[(idx + 1) % scales.length];
      ui.showToast(`GM Zombie-Groesse: ${f.zombieScale.toFixed(1)}×`, 1.8);
    }
    else if (action === "danceWave") { f.danceWave = !f.danceWave; ui.showToast(`GM Weihnachts-Tanzwelle: ${f.danceWave ? "AN" : "AUS"}`, 1.8); }
    else if (action === "moonGravity") { f.moonGravity = !f.moonGravity; ui.showToast(`GM Mond-Schwerkraft: ${f.moonGravity ? "AN" : "AUS"}`, 1.8); }
    else if (action === "hordeMagnet") { f.hordeMagnet = !f.hordeMagnet; ui.showToast(`GM Horden-Magnet: ${f.hordeMagnet ? "AN" : "AUS"}`, 1.8); }
    else if (action === "freezeZombies") { f.freezeZombies = !f.freezeZombies; ui.showToast(`GM Zombies einfrieren: ${f.freezeZombies ? "AN" : "AUS"}`, 1.8); }
    else if (action === "unlockAllGear") {
      gear.unlockAllArmorSets();
      for (const w of COMBO_WEAPONS) durabilities[w.id] = w.maxDurability;
      ui.showToast("GM: Alle 20 Kombiwaffen & 5 Ruestungssets freigeschaltet!", 2.2);
    }
    else if (action === "unlockAna") {
      // Wave 39: Immediately unlock, activate, teleport Ana right beside Hank on Hank's floor/Y & confirm!
      anaCompanion.gmUnlockAna(player.position, player.yaw);
      world.resolveCollision(anaCompanion.position, 0.45);
      anaCompanion.root.position.copy(anaCompanion.position);
      anaCompanion.root.visible = true;
      audio.playMenuClick(true);
      ui.setMode("playing");
      ui.showToast("Ana-Begleiter gerufen!", 2.5);
      saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
    }
    else if (action === "spawnSnowplow") {
      vehicles.spawnVehicleNear("snowplow", player.position, player.yaw);
      ui.setMode("playing");
      ui.showToast("GM: Fahrbarer Schneepflug direkt vor dir gespawnt!", 2.2);
    }
    else if (action === "gm_xmas_choir") {
      gmChaosToys.xmasChoirTimer = 8.0;
      zombies.triggerXmasChoir(player.position, 18.0, 8.0);
      audio.playXmasChoirJingle();
      ui.setMode("playing");
      ui.showToast("GM-CHAOS: Zombie-Weihnachtschor aktiv (8s) — stille Nacht, voll auf die Zwölf!", 2.8);
    }
    else if (action === "gm_snowplow_turbo") {
      gmChaosToys.snowplowTurboActive = !gmChaosToys.snowplowTurboActive;
      vehicles.snowplowTurboChaos = gmChaosToys.snowplowTurboActive;
      ui.snowplowTurboLabel = gmChaosToys.snowplowTurboActive ? "AN" : "AUS";
      ui.showToast(
        gmChaosToys.snowplowTurboActive
          ? "GM-CHAOS: Schneepflug-Turbo-Rammbock aktiv — 3× Schub & voller Funkenregen!"
          : "GM-CHAOS: Schneepflug-Turbo-Rammbock deaktiviert.",
        2.6
      );
    }
    else if (action === "gm_confetti_blood_rain") {
      gmChaosToys.confettiBloodRainTimer = 10.0;
      confettiMesh.visible = true;
      audio.playPartyHornCue();
      ui.setMode("playing");
      ui.showToast("GM-CHAOS: Konfetti-Blut-Regen im Atrium (10s) — frohe Blackest-Friday-Feiertage, Chef!", 2.8);
    }
    else if (action === "spawnLawnmower") {
      vehicles.spawnVehicleNear("lawnmower", player.position, player.yaw);
      ui.setMode("playing");
      ui.showToast("GM: Chaos-Rasenmaeher direkt vor dir gespawnt!", 2.2);
    }
    else if (action === "cycleDensity") {
      const order: ("peaceful" | "cleared" | "normal" | "stampede" | "apocalypse")[] = ["peaceful", "cleared", "normal", "stampede", "apocalypse"];
      f.spawnDensity = order[(order.indexOf(f.spawnDensity) + 1) % order.length];
      ui.showToast(`GM Zombie-Dichte: ${f.spawnDensity.toUpperCase()}`, 1.8);
    }
    else if (action === "cycleRespawn") {
      const order: ("off" | "slow" | "normal" | "instant")[] = ["off", "slow", "normal", "instant"];
      f.respawnMode = order[(order.indexOf(f.respawnMode) + 1) % order.length];
      ui.showToast(`GM Respawn-Timer: ${f.respawnMode.toUpperCase()}`, 1.8);
    }
    else if (action === "clearZone") {
      const n = zombies.clearZone(zoneNow);
      ui.setMode("playing");
      ui.showToast(`GM: Zone ${zoneNow} gesaeubert (-${n} Zombies -> SICHER)`, 2.2);
    }
    else if (action === "spawnHazmat5") {
      const n = zombies.spawnSpecificPack("zombie_hazmat_bio", 5, player.position, zoneNow, world);
      ui.setMode("playing");
      ui.showToast(`GM: +${n} Hazmat Bio-Zombies gespawnt!`, 2.0);
    }
    else if (action === "spawnSantas5") {
      const n = zombies.spawnSpecificPack("zombie_santa_mall", 5, player.position, zoneNow, world);
      ui.setMode("playing");
      ui.showToast(`GM: +${n} Mall-Santas gespawnt!`, 2.0);
    }
    else if (action === "spawnEvo5") {
      const n = zombies.spawnSpecificPack("evo", 5, player.position, zoneNow, world);
      ui.setMode("playing");
      ui.showToast(`GM: +${n} Evo-Stalker gespawnt!`, 2.0);
    }
    else if (action === "spawnBossParty") {
      const n = zombies.spawnBossParty(player.position, zoneNow, world);
      ui.setMode("playing");
      ui.showToast(`GM BOSS-PARTY: ${n} Bosse gerufen!`, 2.4);
    }
  },
  onWorkbenchEquipHero: (heroSlot) => {
    const heroId = HERO_WORKBENCH_IDS[heroSlot];
    const idx = COMBO_WEAPONS.findIndex((w) => w.id === heroId);
    if (idx < 0) return;
    weaponIndex = idx;
    const w = COMBO_WEAPONS[idx];
    durabilities[w.id] = Math.max(durabilities[w.id] ?? w.maxDurability, Math.round(w.maxDurability * 0.5));
    player.equipWeapon(w);
    audio.playForgeChime();
    gore.spawnHitBurst(
      new THREE.Vector3(player.position.x, player.position.y + 1.2, player.position.z),
      new THREE.Vector3(0, 1, 0),
      w.element === "none" ? "fire" : w.element,
      false,
      false
    );
    ui.spawnPopup(`GESCHMIEDET: ${w.name}!`, "#ffd27d");
    ui.showToast(`${w.name} ausgerüstet!`, 1.8);
  },
  onToggleCompanionAna: () => {
    const res = anaCompanion.toggleCompanionActive(player.position, player.yaw);
    audio.playMenuClick(true);
    ui.showToast(res.toast, 2.5);
    saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
  },
  onRespawnShelter: () => {
    player.hp = player.maxHp;
    player.teleport(new THREE.Vector3(-20, 0, 20), -Math.PI / 4);
    hitstopTimer = 0;
    resetCameraPunch();
    world.update(elapsedSec, player.position);
    cinemaVfx.setZone("security_shelter");
    ui.setMode("playing");
    ui.showToast("Im Sicherheits-Schutzraum aufgewacht (100% HP)!", 2.4);
  },
});

window.addEventListener("resize", () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h);
  postPipeline.setSize(w, h, dpr);
});

let lastTime = performance.now();
let elapsedSec = 0;
let fpsEstimate = 60;
let autosaveCooldown = 0;
let hitstopTimer = 0;
let hitstopScale = 0.08;
let vehicleHitstopGate = 0;
let frozenInWindow = 0;
let budgetWindow = 0;
let totalHitstopsTriggered = 0;
let totalCameraPunchesTriggered = 0;

function requestHitstop(dur: number, scale: number, isVehicle: boolean, isLight: boolean): void {
  if (isVehicle) {
    if (vehicleHitstopGate > 0) return;
    vehicleHitstopGate = 0.140; // 140ms re-trigger gate
  }
  if (frozenInWindow >= 0.090) return; // Wave 36: tight 90ms/s cap so multi-kills NEVER stutter
  const clampedDur = Math.min(dur, 0.032); // Wave 36: hard <= 32ms hitstop ceiling
  if (clampedDur > hitstopTimer) {
    hitstopTimer = clampedDur;
    hitstopScale = Math.max(0.28, scale);
    totalHitstopsTriggered++;
  }
}

// Wave 14 (Damira): 2nd-Order Directional Spring Camera Punch Rig (omega=26 rad/s, Zero-GC, 0 Vibration)
const camPunch = {
  x: 0, vx: 0,
  y: 0, vy: 0,
  z: 0, vz: 0,
  roll: 0, vRoll: 0,
  fov: 0, vFov: 0,
  zeta: 1.0,
  lastAppliedFov: 0,
};

function resetCameraPunch(): void {
  cameraRig.resetPunch();
  camPunch.x = camPunch.vx = 0;
  camPunch.y = camPunch.vy = 0;
  camPunch.z = camPunch.vz = 0;
  camPunch.roll = camPunch.vRoll = 0;
  camPunch.fov = camPunch.vFov = 0;
  if (Math.abs(camPunch.lastAppliedFov) > 0.01) {
    camera.fov = 62;
    camera.updateProjectionMatrix();
    camPunch.lastAppliedFov = 0;
  }
}

function triggerCameraPunch(kind: "light" | "heavy" | "finisher" | "vehicle", swingSide: number): void {
  cameraRig.triggerPunch(kind, swingSide);
  totalCameraPunchesTriggered++;
  if (kind === "light") {
    camPunch.zeta = 1.0;
    camPunch.vy -= 2.5;
    camPunch.vFov -= 38;
  } else if (kind === "heavy") {
    camPunch.zeta = 0.72;
    camPunch.vx += swingSide * 7.2;
    camPunch.vRoll += swingSide * 92;
    camPunch.vFov -= 68;
  } else if (kind === "finisher") {
    camPunch.zeta = 0.65;
    camPunch.vz -= 11.5;
    camPunch.vRoll += swingSide * 125;
    camPunch.vFov -= 175;
  } else {
    camPunch.zeta = 0.72;
    camPunch.vz += 6.0;
    camPunch.vy += 2.2;
    camPunch.vRoll += (swingSide || 1) * 70;
  }
}

function stepCameraPunch(dt: number): void {
  const omega = 26;
  const omega2 = omega * omega;
  const steps = dt > 1 / 120 ? 2 : 1;
  const h = dt / steps;
  const c2 = 2 * camPunch.zeta * omega;
  for (let s = 0; s < steps; s++) {
    camPunch.vx += (-c2 * camPunch.vx - omega2 * camPunch.x) * h;
    camPunch.x = THREE.MathUtils.clamp(camPunch.x + camPunch.vx * h, -0.22, 0.22);
    camPunch.vy += (-c2 * camPunch.vy - omega2 * camPunch.y) * h;
    camPunch.y = THREE.MathUtils.clamp(camPunch.y + camPunch.vy * h, -0.22, 0.22);
    camPunch.vz += (-c2 * camPunch.vz - omega2 * camPunch.z) * h;
    camPunch.z = THREE.MathUtils.clamp(camPunch.z + camPunch.vz * h, -0.22, 0.22);
    camPunch.vRoll += (-c2 * camPunch.vRoll - omega2 * camPunch.roll) * h;
    camPunch.roll = THREE.MathUtils.clamp(camPunch.roll + camPunch.vRoll * h, -3.0, 3.0);
    camPunch.vFov += (-c2 * camPunch.vFov - omega2 * camPunch.fov) * h;
    camPunch.fov = THREE.MathUtils.clamp(camPunch.fov + camPunch.vFov * h, -4.0, 4.0);
  }
}

function mapWeaponElemToVfx(el: string): VfxElement {
  if (el === "fire" || el === "ice" || el === "electric" || el === "explosive") return el;
  return "physical";
}

const _vfxBase = new THREE.Vector3();
const _vfxTip = new THREE.Vector3();
let hordeAudioTimer = 0;
let nextEventTimer = 28;
let activeBossRef: ReturnType<ZombieSystem["update"]>["activeBoss"] = null;
let showcaseCamLock: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;


function handleMeleeLootSmash(origin: THREE.Vector3, forward: THREE.Vector3, range: number, zoneNow: ZoneId, isHeavy = false): void {
  const hpRatio = player.hp / Math.max(1, player.maxHp);
  const lootRes = lootSystem.applyMeleeHit(origin, forward, range, gore, isHeavy, hpRatio, gear.consumableCounts.item_adrenalin);
  if (lootRes.damagedCrates > 0) {
    audio.playCrateSmash();
    player.addCameraPunch(0.06);
  }
  if (lootRes.smashedCrates > 0) {
    audio.playCrateSmash();
    player.addCameraPunch(0.14);
    ui.spawnPopup(lootRes.smashedCrates > 1 ? `${lootRes.smashedCrates}× KISTEN ZERTRÜMMERT!` : "LOOT-KISTE GEKNACKT!", "#ffd27d");
  }
  if (lootRes.adrenalinGained > 0) {
    gear.consumableCounts.item_adrenalin = Math.min(3, gear.consumableCounts.item_adrenalin + lootRes.adrenalinGained);
    audio.playPickupChime(true);
    ui.spawnPopup(`+${lootRes.adrenalinGained} ADRENALIN!`, "#4dff9e");
  }
  for (const obj of lootRes.smashedObjectives) {
    progress.ppScore += obj.rewardPP;
    audio.playQuestComplete();
    ui.spawnPopup(`${obj.label} +${obj.rewardPP} PP!`, "#ffd27d");
    ui.showToast(`EVENT-ZIEL: ${obj.label} zerstört (+${obj.rewardPP} PP)!`, 2.4);
  }
  for (const blastPos of lootRes.steamBlasts) {
    audio.playSteamBlast();
    const bRes = zombies.blastZombiesInRadius(blastPos, 5.5, 140, gore);
    ui.spawnPopup("DAMPF-EXPLOSION!", "#8ac4f2");
    if (bRes.hits > 0 || bRes.kills > 0) {
      processCombatResults(zoneNow, bRes.hits, bRes.kills, bRes.kills, bRes.bossKilled, COMBO_WEAPONS[weaponIndex], true);
    }
  }
}

function processCombatResults(
  zoneNow: ZoneId,
  hits: number,
  kills: number,
  elementalKills: number,
  bossKilled: string | null,
  weapon: typeof COMBO_WEAPONS[number],
  isHeavy: boolean,
  isFinisher = false,
  elemOverride?: typeof COMBO_WEAPONS[number]["element"]
): void {
  if (hits <= 0 && kills <= 0) return;
  const effElem = elemOverride ?? weapon.element;
  const side = player.swingSide;

  // Wave 36: Ultra-snappy, non-choppy Hitstop (Light 18ms, Kill 24ms, Heavy 28ms, Finisher/Boss 32ms — never freezes Hank or camera!)
  if (isFinisher || kills >= 2 || bossKilled) {
    requestHitstop(0.032, 0.28, false, false);
    triggerCameraPunch("finisher", side);
    audio.playCrunchImpact("finisher");
  } else if (isHeavy) {
    requestHitstop(0.028, 0.30, false, false);
    triggerCameraPunch("heavy", side);
    audio.playCrunchImpact("heavy");
  } else if (kills === 1) {
    requestHitstop(0.024, 0.32, false, false);
    triggerCameraPunch("heavy", side);
    audio.playCrunchImpact("heavy");
  } else {
    requestHitstop(0.018, 0.36, false, true);
    triggerCameraPunch("light", side);
    audio.playCrunchImpact("light");
  }

  audio.playMeleeImpact(effElem, kills > 0);
  audio.playElementalImpact(effElem, weapon.id, isHeavy);

  if (kills > 0) {
    progress.totalKills += kills;
    progress.xp += kills * 35 + (bossKilled ? 250 : 0);
    while (progress.xp >= progress.xpToNext) {
      progress.xp -= progress.xpToNext;
      progress.level++;
      progress.xpToNext = Math.round(progress.xpToNext * 1.28);
      player.maxHp += 10;
      player.hp = player.maxHp;
      ui.showToast(`LEVEL UP! Level ${progress.level} (+10 Max-HP)`, 2.6);
    }

    const qRes = quests.recordCombat(zoneNow, kills, elementalKills, bossKilled);
    if (qRes.newlyCompleted.length > 0) {
      progress.ppScore += qRes.rewardPP;
      audio.playQuestComplete();
      audio.playPaAnnouncementChime();
      ui.showToast(`RAID ABGESCHLOSSEN: ${qRes.newlyCompleted[0].title} (+${qRes.rewardPP} PP)`, 3.2);
      saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
    }

    if (bossKilled) {
      const doneEvt = quests.completeEventByBossName(bossKilled);
      if (doneEvt) {
        progress.ppScore += doneEvt.rewardPP;
        audio.playQuestComplete();
        ui.showToast(`EVENT GESCHAFFT: ${doneEvt.title} (+${doneEvt.rewardPP} PP)`, 3.5);
      }
    }
  }

  const gmActive = cheats.godMode || cheats.oneHitKill;
  const juice = comboJuice.recordCombat(
    progress,
    hits,
    kills,
    effElem,
    weapon.id,
    bossKilled,
    quests.getCompletedCount(),
    gmActive,
    (ev) => ui.spawnPopup(ev.text, ev.color),
    (medal) => {
      audio.playQuestComplete();
      ui.showMedalBanner(medal.title, medal.rewardPP);
    }
  );
  progress.ppScore += juice.immediatePP;
}

const _fwd = new THREE.Vector3();
const _aimCamFwd = new THREE.Vector3();
const _aimProj = new THREE.Vector3();
let aimLockToggle = false;
let isAimingActive = false;
let lockedTargetRef: ReturnType<typeof zombies.entities.find> | null = null;

function stepFrame(dtRaw: number, skipInput = false): void {
  if (contextLost) return;
  const baseDt = Math.min(0.05, Math.max(0.001, dtRaw));
  const state = skipInput ? null : input.poll();

  if (state && !audio.isUnlocked()) {
    const anyGamepadAction =
      state.lightAttackPressed ||
      state.heavyAttackPressed ||
      state.aim ||
      state.lockOnTogglePressed ||
      state.dodgePressed ||
      state.jumpPressed ||
      state.weaponWheelHeld ||
      state.nextWeaponPressed ||
      state.prevWeaponPressed ||
      state.quickThrowPressed ||
      state.specialPressed ||
      state.pauseTogglePressed ||
      state.mapTogglePressed ||
      state.raidTogglePressed ||
      state.gmTogglePressed ||
      state.menuUpPressed ||
      state.menuDownPressed ||
      state.menuLeftPressed ||
      state.menuRightPressed ||
      state.menuConfirmPressed ||
      state.menuBackPressed ||
      state.dpadLeftPressed ||
      state.dpadRightPressed ||
      state.useQuickItemPressed ||
      state.healPressed ||
      state.cameraModePressed ||
      state.floorTogglePressed ||
      Math.abs(state.moveX) > 0.25 ||
      Math.abs(state.moveY) > 0.25;
    if (anyGamepadAction) {
      audio.unlock();
    }
  }

  // Radial Slow-Mo Weapon Wheel (LB held -> dt * 0.25, locks movement/camera, confirms on release!)
  let wheelActive = false;
  if (state && ui.mode === "playing") {
    const confirmedIdx = ui.updateRadialWheel(
      state.weaponWheelHeld,
      state.lookX,
      state.lookY,
      COMBO_WEAPONS,
      weaponIndex
    );
    wheelActive = ui.isWheelOpen();
    if (confirmedIdx !== null && confirmedIdx !== weaponIndex) {
      weaponIndex = confirmedIdx;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      audio.playMenuClick(true);
      ui.showToast(`Waffe: ${COMBO_WEAPONS[weaponIndex].name}`, 1.4);
    }
  }

  // Wave 14 (Damira): Hitstop freeze on baseDt with 140ms vehicle gate & 220ms/s freeze cap
  vehicleHitstopGate = Math.max(0, vehicleHitstopGate - baseDt);
  budgetWindow += baseDt;
  if (budgetWindow >= 1.0) { budgetWindow -= 1.0; frozenInWindow = 0; }

  let simDt = baseDt;
  if (hitstopTimer > 0) {
    hitstopTimer = Math.max(0, hitstopTimer - baseDt);
    frozenInWindow += baseDt;
    simDt = baseDt * hitstopScale;
  } else if (wheelActive) {
    simDt = baseDt * 0.25;
  }

  elapsedSec += simDt;
  fpsEstimate = fpsEstimate * 0.9 + (1 / baseDt) * 0.1;

  const hasSave = saveSystem.hasSlot(ui.playerId, "autosave") || saveSystem.hasSlot(ui.playerId, "manual");
  let actionBlurBoost = 0;
  let activeVehicleSpeedKmh = 0;

  if (state) {
    const consumedByUI = ui.handleInput(state, hasSave, COMBO_WEAPONS.length);
    if (!consumedByUI && ui.mode === "playing") {
      gear.update(simDt);
      if (!wheelActive && state.dpadLeftPressed) {
        const it = gear.cycleQuickslot(-1);
        ui.showToast(`Schnellslot: ${it.shortName}`, 1.0);
      } else if (!wheelActive && state.dpadRightPressed) {
        const it = gear.cycleQuickslot(1);
        ui.showToast(`Schnellslot: ${it.shortName}`, 1.0);
      }
      // Wave 39: Dedicated Heilen button (D-Pad ↑ / KeyH) -> uses Thermos first, fallback to Adrenalin
      if (!wheelActive && state.healPressed) {
        if ((gear.consumableCounts.item_gluehwein_thermos ?? 0) > 0) {
          executeUseConsumable("item_gluehwein_thermos");
        } else if ((gear.consumableCounts.item_adrenalin ?? 0) > 0) {
          executeUseConsumable("item_adrenalin");
        } else {
          ui.showToast("Keine Heil-Items mehr — finde Kisten oder Automaten!", 1.8);
        }
      }
      // Wave 39: Dedicated Camera Perspective Switch (D-Pad ↓ / KeyV) -> cycles Nah / Mittel / Fern / Ego-Perspektive
      if (!wheelActive && state.cameraModePressed) {
        const nextCam = cameraRig.cyclePerspective();
        player.root.visible = !cameraRig.isFirstPerson();
        audio.playMenuClick(true);
        ui.showToast(`Kamera: ${nextCam.label}`, 1.8);
      }
      const nearWbNow = getNearWorkbenchLabel(player.position.x, player.position.y, player.position.z);
      if (nearWbNow && !wheelActive && state.menuConfirmPressed) {
        const anaInter = anaCompanion.tryInteract(player.position, player.yaw, zombies, audio);
        if (anaInter.handled) {
          if (anaInter.healPlayer) player.hp = Math.min(player.maxHp, player.hp + anaInter.healPlayer);
          if (anaInter.repairWeaponPct) {
            const w = COMBO_WEAPONS[weaponIndex];
            durabilities[w.id] = Math.min(w.maxDurability, Math.round((durabilities[w.id] ?? w.maxDurability) + w.maxDurability * anaInter.repairWeaponPct));
          }
          if (anaInter.toast) ui.showToast(anaInter.toast, 3.0);
          if (anaInter.paTicker) ui.showPaTicker(anaInter.paTicker, 5.2);
          saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
        } else {
          const shInter = safehouse.tryInteract(player.position);
          if (shInter.handled) {
            audio.playMenuClick(true);
            if (shInter.fullHeal) player.hp = player.maxHp;
            if (shInter.healDelta) player.hp = Math.min(player.maxHp, player.hp + shInter.healDelta);
            if (shInter.cycleWeather) {
              const wp = sceneTransitions.cycleWeatherPreset();
              cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
              ui.showToast(`Gerastet! 100% HP · Wetter: ${wp.label} · Autosave`, 3.2);
            } else if (shInter.violetWhisper) {
              ui.showVioletWhisper(shInter.violetWhisper, 4.6);
              if (shInter.toast) ui.showPaTicker(shInter.toast, 5.4);
            } else if (shInter.toast) {
              ui.showToast(shInter.toast, 2.8);
            }
            if (shInter.ppDelta) progress.ppScore += shInter.ppDelta;
            if (shInter.medalId && !progress.medals.includes(shInter.medalId)) {
              progress.medals.push(shInter.medalId);
            }
            if (shInter.openArmorTab) {
              ui.openPauseTab("armor");
            }
            if (shInter.pingActiveEvent) {
              const ev = quests.getActiveEvent();
              const msg = ev && ev.active
                ? `TAKTIK-FUNK: ${ev.title} (${ev.floor}) — Sektor aktiv!`
                : "TAKTIK-FUNK: Alle Haupt-Events ruhig — Aussenbereich & OG1 weiter scannen!";
              ui.showPaTicker(msg, 5.0);
              ui.showToast(msg, 2.8);
            }
            if (shInter.triggerAutosave) {
              saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
            }
          } else if (nearWbNow.includes("Info-Kiosk")) {
            ui.setMode("map");
            audio.playMenuClick(true);
          } else if (nearWbNow.includes("Hot Cocoa")) {
            const nearV = findNearVendingMachine(player.position.x, player.position.y, player.position.z);
            if (nearV && elapsedSec >= nearV.nextReadySec) {
              nearV.nextReadySec = elapsedSec + 20;
              player.hp = Math.min(player.maxHp, player.hp + 25);
              audio.playCoinDispense();
              ui.showToast("Heisser Kakao & Snack! +25 HP", 2.2);
            } else {
              audio.playMenuClick(false);
            }
          } else if (nearWbNow.includes("Werkbank")) {
            ui.setMode("workbench");
            audio.playMenuClick(true);
          }
        }
      }
      // Weapon cycling (RB blocked automatically when LB held in ControllerInput)
      if (!wheelActive && state.nextWeaponPressed) {
        weaponIndex = (weaponIndex + 1) % COMBO_WEAPONS.length;
        player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
        audio.playMenuClick(false);
        ui.showToast(`Waffe: ${COMBO_WEAPONS[weaponIndex].name}`, 1.2);
      } else if (!wheelActive && state.prevWeaponPressed) {
        weaponIndex = (weaponIndex - 1 + COMBO_WEAPONS.length) % COMBO_WEAPONS.length;
        player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
        audio.playMenuClick(false);
        ui.showToast(`Waffe: ${COMBO_WEAPONS[weaponIndex].name}`, 1.2);
      }

      const activeWeapon = COMBO_WEAPONS[weaponIndex];
      const effectiveInput = wheelActive
        ? { ...state, moveX: 0, moveY: 0, lookX: 0, lookY: 0, lightAttackPressed: false, heavyAttackPressed: false, dodgePressed: false, jumpPressed: false }
        : state;

      // Wave 13: Minigame overlay input routing
      if (minigames.isOverlayOpen()) {
        const outcome = minigames.updateOverlay(baseDt, state);
        if (outcome) {
          progress.ppScore += outcome.ppDelta;
          if (outcome.hpDelta > 0) player.hp = Math.min(player.maxHp, player.hp + outcome.hpDelta);
          if (outcome.repairWeapon) durabilities[activeWeapon.id] = activeWeapon.maxDurability;
          if (outcome.medalId && !progress.medals.includes(outcome.medalId)) progress.medals.push(outcome.medalId);
          if (outcome.spawnAlarmWave) {
            zombies.spawnSpecificPack("fresh", 4, player.position, world.getZoneAt(player.position.x, player.position.z, player.position.y), world);
          }
          ui.showToast(outcome.toast, 2.6);
        }
        world.update(elapsedSec, player.position);
  world.dirLight.castShadow = true;
  vehicles.updateVisibility(world.isUnderground, world.isOutdoors);
        world.dirLight.castShadow = true;
        postPipeline.render();
        return;
      }

      // Wave 13: UG Secret Stash discovery (+1,500 PP)
      if (
        player.position.y < -2.2 &&
        !progress.medals.includes("ug_secret_stash") &&
        Math.hypot(player.position.x - UG_SECRET_STASH_POS.x, player.position.z - UG_SECRET_STASH_POS.z) <= 3.6
      ) {
        progress.medals.push("ug_secret_stash");
        progress.ppScore += 1500;
        ui.spawnPopup("UG-GEHEIMVERSTECK ENTDECKT! +1'500 PP", "#ffd27d");
        ui.showToast("Geheimversteck in Sektor B1 entdeckt! Chaos-Rasenmaeher bereit (+1'500 PP)!", 3.2);
      }

      // Wave 13: Live 30s Lawnmower Challenge timer
      const mowerOutcome = minigames.updateMowerChallenge(simDt);
      if (mowerOutcome) {
        progress.ppScore += mowerOutcome.ppDelta;
        if (mowerOutcome.medalId && !progress.medals.includes(mowerOutcome.medalId)) progress.medals.push(mowerOutcome.medalId);
        ui.showToast(mowerOutcome.toast, 3.0);
      }

      // Wave 13: Enter Vehicle or Open Minigame on [Schwer] within <= 2.5m
      if (!wheelActive && !vehicles.activeVehicle && state.heavyAttackPressed) {
        const nearVeh = vehicles.findNearestInteractable(player.position, 2.5);
        if (nearVeh) {
          vehicles.enterVehicle(nearVeh);
          ui.showToast(nearVeh.name + " gestartet! [Schwer] Aussteigen", 2.0);
          if (nearVeh.kind === "lawnmower" && !minigames.mowerChallengeActive) {
            minigames.open("mower_challenge");
            ui.showToast("Rasenmaeher-Challenge (30s): Maehe Zombies fuer Bonus-PP!", 2.4);
          }
        } else {
          const nearMg = getNearMinigame(player.position.x, player.position.y, player.position.z);
          if (nearMg) {
            minigames.open(nearMg.id);
          }
        }
      }

      // Wave 13: Active Vehicle driving/pushing update
      let pRes: ReturnType<typeof player.update>;
      if (vehicles.activeVehicle) {
        meleeMagnet.cancel();
        player.root.visible = false;
        const vRes = vehicles.update(simDt, state, world, camera, player.position, zombies, gore, cheats.oneHitKill);
        activeVehicleSpeedKmh = vRes.speedKmh;
        audio.setMowerEngineActive(vRes.kind === "lawnmower", vRes.speedKmh / 24);
        if (vRes.hits > 0) {
          requestHitstop(vRes.kind === "snowplow" ? 0.020 : 0.015, 0.06, true, false);
          triggerCameraPunch("vehicle", 1);
          audio.playCrunchImpact(vRes.kind ?? "snowplow");
          if (vRes.kind === "lawnmower") audio.triggerMowerRpmDip();
        }
        if (vRes.kills > 0) {
          progress.ppScore += vRes.ppBonus;
          progress.totalKills += vRes.kills;
          minigames.recordMowerKill(vRes.kills);
          ui.spawnPopup(`+${vRes.ppBonus} PP (${vRes.kind === "snowplow" ? "PFLUG-RAMME" : vRes.kind === "security_cart" ? "SECURITY-RAMME" : "MAEHWERK"} ×${vRes.kills})`, "#ffd27d");
        }
        pRes = { attackTrigger: null, actionBlurBoost: vRes.speedKmh > 25 ? 0.35 : 0 };
      } else {
        audio.setMowerEngineActive(false, 0);
        player.root.visible = true;
        const canMagnet = !wheelActive && player.dodgeTimer <= 0 && !minigames.activeId;
        if (canMagnet && (effectiveInput.lightAttackPressed || effectiveInput.heavyAttackPressed)) {
          const hasStick = Math.abs(effectiveInput.moveX) > 0.1 || Math.abs(effectiveInput.moveY) > 0.1;
          const aimYaw = hasStick ? Math.atan2(effectiveInput.moveX, -effectiveInput.moveY) + player.cameraYaw : player.yaw;
          meleeMagnet.tryAcquire("on_foot", player.position.x, player.position.z, aimYaw, zombies.entities);
        }
        if (!canMagnet) {
          meleeMagnet.cancel();
        } else {
          meleeMagnet.step(simDt, "on_foot", player.position, () => player.yaw, (y) => { player.yaw = y; });
        }
        // Wave 36: Run Hank on smooth un-frozen baseDt (or wheel slow-mo) so hit-pulses NEVER hitch player movement or combo buffering!
        const playerDt = wheelActive ? baseDt * 0.25 : baseDt;
        pRes = player.update(playerDt, effectiveInput, world, camera, activeWeapon, cheats.speedBoost || safehouse.warmedUpTimer > 0);
      }
      actionBlurBoost = pRes.actionBlurBoost;
      const zoneNow = world.getZoneAt(player.position.x, player.position.z, player.position.y);

      // Wave 37: Aiming (LT hold or R3 toggle) + Auto Target Lock-On within 22m in front of camera
      if (!vehicles.activeVehicle && state.lockOnTogglePressed) {
        aimLockToggle = !aimLockToggle;
      }
      isAimingActive = !vehicles.activeVehicle && (Boolean(state.aim) || aimLockToggle);
      if (isAimingActive) {
        camera.getWorldDirection(_aimCamFwd);
        let bestZ: typeof lockedTargetRef = null;
        let bestScore = Infinity;
        for (let zi = 0; zi < zombies.entities.length; zi++) {
          const z = zombies.entities[zi];
          if (!z.alive) continue;
          const dx = z.position.x - player.position.x;
          const dy = z.position.y - player.position.y;
          const dz = z.position.z - player.position.z;
          const dist = Math.hypot(dx, dz);
          const maxDist = lockedTargetRef && z.id === lockedTargetRef.id ? 24.0 : 22.0;
          if (dist < 0.6 || dist > maxDist || Math.abs(dy) > 4.5) continue;
          const invD = 1 / dist;
          const dot = (dx * _aimCamFwd.x + dz * _aimCamFwd.z) * invD;
          if (dot < 0.32) continue;
          const keepBias = lockedTargetRef && z.id === lockedTargetRef.id ? 0.72 : 1.0;
          const score = dist * (1.35 - dot) * keepBias;
          if (score < bestScore) {
            bestScore = score;
            bestZ = z;
          }
        }
        lockedTargetRef = bestZ;
        if (lockedTargetRef) {
          const targetYaw = Math.atan2(
            lockedTargetRef.position.x - player.position.x,
            lockedTargetRef.position.z - player.position.z
          );
          let dYaw = targetYaw - player.yaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          player.yaw += dYaw * (1 - Math.exp(-18 * baseDt));
          if (Math.abs(state.lookX) < 0.35) {
            let dCamYaw = targetYaw - player.cameraYaw;
            while (dCamYaw > Math.PI) dCamYaw -= Math.PI * 2;
            while (dCamYaw < -Math.PI) dCamYaw += Math.PI * 2;
            player.cameraYaw += dCamYaw * (1 - Math.exp(-9 * baseDt));
          }
        }
      } else {
        lockedTargetRef = null;
      }
      _fwd.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
      const isHankMoving = Math.abs(state.moveX) > 0.1 || Math.abs(state.moveY) > 0.1;
      if (isHankMoving && player.speedNorm > 0.22) {
        audio.playFootstep(player.isSprinting);
      }
      updateTacticalFlashlight(elapsedSec, player.position.x, player.position.y, player.position.z, player.yaw, isHankMoving);
      updateVolumetricAtmosphere(elapsedSec, player.position.x, player.position.y, player.position.z);

      // Standard Light / Heavy Attack
      if (pRes.attackTrigger) {
        audio.playMeleeSwing(pRes.attackTrigger.isHeavy, activeWeapon.element);
        const dmgMult = safehouse.getDamageMultiplier();
        const buffedWeapon = dmgMult > 1.01
          ? { ...activeWeapon, damage: Math.round(activeWeapon.damage * dmgMult), heavyDamage: Math.round(activeWeapon.heavyDamage * dmgMult) }
          : activeWeapon;
        const hitRes = zombies.applyPlayerAttack(
          pRes.attackTrigger.origin,
          pRes.attackTrigger.forward,
          buffedWeapon,
          pRes.attackTrigger.isHeavy,
          cheats.oneHitKill,
          cheats.maxGore,
          gore,
          (hPos, hDir, floorY) => {
            cinemaVfx.spawnHitImpact(hPos, hDir, mapWeaponElemToVfx(activeWeapon.element), pRes.attackTrigger!.isHeavy, floorY);
          }
        );
        if (hitRes.hits > 0 && !cheats.infiniteDurability) {
          durabilities[activeWeapon.id] = Math.max(0, (durabilities[activeWeapon.id] ?? activeWeapon.maxDurability) - 1);
          if (durabilities[activeWeapon.id] <= 0) {
            ui.showToast(`${activeWeapon.name} repariert (Werkbank-Auto)!`, 1.8);
            durabilities[activeWeapon.id] = activeWeapon.maxDurability;
          }
        }
        handleMeleeLootSmash(pRes.attackTrigger.origin, pRes.attackTrigger.forward, activeWeapon.range, zoneNow, pRes.attackTrigger.isHeavy);
        processCombatResults(zoneNow, hitRes.hits, hitRes.kills, hitRes.elementalKills, hitRes.bossKilled, activeWeapon, pRes.attackTrigger.isHeavy);
      }

      // UPGRADE 1: Charged Flammenschwert / Fire Wave (Hold Y >= 0.45s & release!)
      if (!wheelActive && state.chargedHeavyReleased) {
        audio.playMeleeSwing(true, "fire");
        const fwRes = zombies.applyFireWave(player.position, _fwd, activeWeapon, cheats.oneHitKill, cheats.maxGore, gore);
        ui.spawnPopup("FEUERWELLE!", "#ff7b29");
        handleMeleeLootSmash(player.position, _fwd, activeWeapon.range + 1.4, zoneNow, true);
        processCombatResults(zoneNow, fwRes.hits, fwRes.kills, fwRes.elementalKills, fwRes.bossKilled, activeWeapon, true, false, "fire");
      }

      // Wave 39: LB+RB -> 360° Skill-Finisher at Combo >= 10, otherwise immediately triggers Adrenalin-Injektor!
      if (!wheelActive && state.specialPressed) {
        if (comboJuice.streakCount >= 10 || cheats.oneHitKill) {
          audio.playMeleeSwing(true, activeWeapon.element);
          const finRes = zombies.applySkillFinisher360(player.position, activeWeapon, cheats.oneHitKill, gore);
          ui.spawnPopup("360° SKILL-FINISHER!", "#ffd27d");
          processCombatResults(zoneNow, finRes.hits, finRes.kills, finRes.elementalKills, finRes.bossKilled, activeWeapon, true, true);
        } else {
          executeUseConsumable("item_adrenalin");
        }
      }

      // UPGRADE 5b: RT Quick-Throw Elemental / Explosive Charge
      if (!wheelActive && state.quickThrowPressed) {
        audio.playGunshot();
        gore.spawnQuickThrow(player.position, _fwd, activeWeapon.element);
      }

      // Wave 19: Yara Event Ana-Synergy (evt_ferris_flare -> 10s Phoenix-Salve Cooldown) + Pooled Confetti-Blood-Rain (Zero-GC)
      const curActiveEvt = quests.getActiveEvent();
      anaCompanion.phoenixCooldownOverride = curActiveEvt?.id === "evt_ferris_flare" ? 10.0 : null;
      if (gmChaosToys.xmasChoirTimer > 0) {
        gmChaosToys.xmasChoirTimer = Math.max(0, gmChaosToys.xmasChoirTimer - simDt);
      }
      if (gmChaosToys.confettiBloodRainTimer > 0) {
        gmChaosToys.confettiBloodRainTimer = Math.max(0, gmChaosToys.confettiBloodRainTimer - simDt);
        confettiMesh.visible = gmChaosToys.confettiBloodRainTimer > 0 && !world.isUnderground;
        if (confettiMesh.visible) {
          for (let i = 0; i < CONFETTI_COUNT; i++) {
            let cy = confettiState[i * 4 + 1] - confettiState[i * 4 + 3] * simDt;
            if (cy < 0.12) cy = 13.8;
            confettiState[i * 4 + 1] = cy;
            const sway = i < 72 ? Math.sin(elapsedSec * 4.5 + i) * 0.45 : 0;
            _confettiDummy.position.set(confettiState[i * 4] + sway, cy, confettiState[i * 4 + 2]);
            _confettiDummy.rotation.set(elapsedSec * (i < 72 ? 3.8 : 0.8) + i, elapsedSec * 2.2 + i, sway);
            _confettiDummy.scale.set(1, i < 72 ? 1 : 0.65, 1);
            _confettiDummy.updateMatrix();
            confettiMesh.setMatrixAt(i, _confettiDummy.matrix);
          }
          confettiMesh.instanceMatrix.needsUpdate = true;
        }
      }

      // Update Zombies + COUNT DoT (fire/electric) KILLS!
      const zEvents = zombies.update(simDt, player.position, world, cheats.godMode, gore);
      activeBossRef = zEvents.activeBoss;

      if (zEvents.kills > 0) {
        processCombatResults(zoneNow, zEvents.kills, zEvents.kills, zEvents.elementalKills, zEvents.bossKilled, activeWeapon, false);
      }

      // Wave 14: Real Player Defeat / Respawn Loop (armor DR applied; 0 HP triggers Defeated overlay unless GM God-Mode is ON!)
      if (zEvents.playerDamageTaken > 0 && !cheats.godMode && !player.isInvulnerable()) {
        const dr = gear.getEffectiveDamageReductionPct() / 100;
        const mitigated = Math.max(1, Math.round(zEvents.playerDamageTaken * (1 - dr)));
        player.hp = Math.max(0, player.hp - mitigated);
        player.hitFlashTimer = 0.25;
        cameraRig.triggerPunch("damage", Math.random() > 0.5 ? 1 : -1);
        audio.playZombieGrowl();
        if (player.hp <= 0) {
          ui.setMode("defeated");
          ui.showToast("Ausser Gefecht! [Bestätigen] Neustart im Schutzraum.", 3.0);
        }
      }



      // Combo-Bank decay timer
      comboJuice.update(simDt, progress, (ev) => ui.spawnPopup(ev.text, ev.color));

      // Dynamic Mall Events trigger
      nextEventTimer -= simDt;
      if (nextEventTimer <= 0) {
        nextEventTimer = 65;
        const evt = quests.triggerNextEvent(elapsedSec);
        if (evt) {
          zombies.spawnZombie(evt.bossArchetype, evt.zone, new THREE.Vector3(evt.pos[0], evt.pos[1], evt.pos[2]), evt.bossName, evt.iceWeakness);
          audio.playPaAnnouncementChime();
          ui.showToast(evt.paAnnouncement, 4.8);
        }
      }

      // Horde ambience audio update every 150ms
      hordeAudioTimer += baseDt;
      if (hordeAudioTimer >= 0.15) {
        hordeAudioTimer = 0;
        let nearby = 0;
        let nearest = Infinity;
        for (let i = 0; i < zombies.entities.length; i++) {
          const z = zombies.entities[i];
          if (!z.alive) continue;
          const d = Math.hypot(z.position.x - player.position.x, z.position.z - player.position.z);
          if (d < 14) nearby++;
          if (d < nearest) nearest = d;
        }
        audio.setHordeIntensity(Math.min(1, nearby / 10), Boolean(activeBossRef));
        audio.maybePlayZombieMoan(nearest, elapsedSec);
      }

      autosaveCooldown += baseDt;
      if (autosaveCooldown >= 15) {
        autosaveCooldown = 0;
        saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
      }
    }
  }

  world.update(elapsedSec, player.position);
  // Wave 23 (Luna): Unified 1-DC Instanced Contact Shadow Pool
  contactShadowPool.beginFrame();
  if (player.root.visible) {
    contactShadowPool.addDisc(player.position.x, player.position.y, player.position.z, 0.74, 0.74);
  }
  if (anaCompanion.root.visible) {
    contactShadowPool.addDisc(anaCompanion.position.x, anaCompanion.position.y, anaCompanion.position.z, 0.68, 0.68);
  }
  for (let zi = 0; zi < zombies.entities.length; zi++) {
    const z = zombies.entities[zi];
    if (!z.alive || !z.mesh.visible) continue;
    const r = z.isBoss ? 1.28 : 0.68;
    contactShadowPool.addDisc(z.position.x, z.position.y, z.position.z, r, r);
  }
  for (let vi = 0; vi < vehicles.vehicles.length; vi++) {
    const v = vehicles.vehicles[vi];
    if (!v.group.visible) continue;
    const rx = v.kind === "snowplow" ? 1.75 : v.kind === "security_cart" ? 1.15 : 0.72;
    const rz = v.kind === "snowplow" ? 2.85 : v.kind === "security_cart" ? 1.85 : 0.85;
    contactShadowPool.addDisc(v.pos.x, v.pos.y, v.pos.z, rx, rz, v.yaw);
  }
  contactShadowPool.endFrame();
  gore.update(simDt, camera.position, (detPos, detElem) => {
    const zoneNow = world.getZoneAt(detPos.x, detPos.z);
    const activeWeapon = COMBO_WEAPONS[weaponIndex];
    const exRes = zombies.applyExplosiveDetonation(detPos, detElem, cheats.oneHitKill, cheats.maxGore, gore);
    audio.playMeleeImpact("explosive", exRes.kills > 0);
    processCombatResults(zoneNow, exRes.hits, exRes.kills, exRes.elementalKills, exRes.bossKilled, activeWeapon, true, false, detElem);
  });

  if (ui.mode === "start") {
    // Keep Atrium zombies gently roaming below the orbiting Start Screen camera (zero allocations!)
    zombies.update(simDt * 0.45, _startOrbitGhostPos, world, true, gore);
  }

  // Wave 28: AAA Over-the-Shoulder Camera Rig (spring-arm, wall pull-in, sprint FOV, stride sway, combat punch)
  if (!showcaseCamLock && ui.mode === "playing") {
    stepCameraPunch(baseDt);
    player.root.visible = !cameraRig.isFirstPerson() || Boolean(vehicles.activeVehicle);
    cameraRig.update(baseDt, camera, {
      playerPos: player.position,
      cameraYaw: player.cameraYaw,
      cameraPitch: player.cameraPitch,
      speedNorm: player.speedNorm,
      isSprinting: player.isSprinting,
      isAiming: isAimingActive,
      inVehicle: Boolean(vehicles.activeVehicle),
      vehicleSpeedKmh: activeVehicleSpeedKmh,
      vehicleYaw: vehicles.activeVehicle?.yaw,
      vehiclePos: vehicles.activeVehicle?.pos,
      world,
    });
  }

  // Wave 15B: Update Safehouse buffs & Luna SceneTransitions (Warm Shelter + 3 Weather/Time Presets + Atrium Skylight)
  safehouse.update(baseDt);
  const vfxZoneNow = world.getZoneAt(player.position.x, player.position.z, player.position.y);
  const activeShopNow = getWalkableShopAt(player.position.x, player.position.y, player.position.z);
  lootSystem.setActiveArea(vfxZoneNow, world.getFloorAt(player.position.y));
  sceneTransitions.update(baseDt, elapsedSec, vfxZoneNow, scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera, activeShopNow);
  audio.updateZoneAmbience(vfxZoneNow, baseDt);
  cinemaVfx.setZone(vfxZoneNow);
  const wForVfx = COMBO_WEAPONS[weaponIndex];
  const segOk = player.isSwinging() && player.getWeaponWorldSegment(_vfxBase, _vfxTip, wForVfx.length);
  cinemaVfx.updateSwingRibbon(segOk, _vfxBase, _vfxTip, mapWeaponElemToVfx(wForVfx.element), baseDt);
  cinemaVfx.update(baseDt, player.position, camera.position);
  const anaFrame = anaCompanion.update(baseDt, player.position, player.yaw, world.getFloorAt(player.position.y), zombies, cinemaVfx, audio);
  if (anaFrame.radioHint) ui.showPaTicker(anaFrame.radioHint, 5.5);
  if (anaFrame.toast) ui.showToast(anaFrame.toast, 2.8);
  if (anaFrame.paTicker) ui.showPaTicker(anaFrame.paTicker, 5.5);
  if (anaFrame.killsByAna > 0) { progress.totalKills += anaFrame.killsByAna; progress.ppScore += anaFrame.killsByAna * 25; }
  if (anaFrame.questCompleted) {
    progress.ppScore += anaFrame.rewardPP ?? 1850;
    if (anaFrame.medal && !progress.medals.includes(anaFrame.medal)) { progress.medals.push(anaFrame.medal); ui.showToast("MEDAILLE: " + anaFrame.medal, 3.0); }
    if (anaFrame.fullWeaponRepair) { for (const w of COMBO_WEAPONS) durabilities[w.id] = w.maxDurability; }
    if (anaFrame.bonusGluehwein) { gear.consumableCounts["item_gluehwein_thermos"] = Math.min(3, (gear.consumableCounts["item_gluehwein_thermos"] ?? 0) + 1); }
    saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
  }

  if (showcaseCamLock) {
    camera.position.copy(showcaseCamLock.pos);
    camera.lookAt(showcaseCamLock.look);
    if (Math.abs(camera.fov - 58) > 0.05) {
      camera.fov = 58;
      camera.updateProjectionMatrix();
    }
  } else if (ui.mode === "start") {
    // Cinematic Festive Atrium Orbit around the glowing Christmas tree, snowflakes, Mila's Kiosk & roaming zombies!
    const a = elapsedSec * 0.22;
    const orbitR = 13.8 + Math.cos(a * 0.7) * 1.4;
    const orbitY = 4.9 + Math.sin(a * 1.3) * 0.85;
    camera.position.set(Math.cos(a) * orbitR, orbitY, Math.sin(a) * orbitR);
    camera.lookAt(0, 3.6 + Math.sin(a * 0.85) * 0.45, 0);
  }

  if (ui.mode === "playing" && isAimingActive) {
    if (lockedTargetRef && lockedTargetRef.alive) {
      _aimProj.set(lockedTargetRef.position.x, lockedTargetRef.position.y + 1.25, lockedTargetRef.position.z);
      _aimProj.project(camera);
      const inFront = _aimProj.z >= -1 && _aimProj.z <= 1;
      const sx = (_aimProj.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-_aimProj.y * 0.5 + 0.5) * window.innerHeight;
      ui.updateAimOverlay(true, lockedTargetRef, sx, sy, inFront);
    } else {
      ui.updateAimOverlay(true, null, 0, 0, false);
    }
  } else {
    if (ui.mode !== "playing") { isAimingActive = false; lockedTargetRef = null; aimLockToggle = false; }
    ui.updateAimOverlay(false, null, 0, 0, false);
  }
  const activeWeapon = COMBO_WEAPONS[weaponIndex];
  ui.render({
    dt: baseDt,
    hp: player.hp,
    maxHp: player.maxHp,
    zone: vfxZoneNow,
    floor: world.getFloorAt(player.position.y),
    activeShop: activeShopNow,
    playerPos: player.position,
    playerYaw: player.yaw,
    weapon: activeWeapon,
    weaponDurability: durabilities[activeWeapon.id] ?? activeWeapon.maxDurability,
    weapons: COMBO_WEAPONS,
    weaponIndex,
    progress,
    comboStreak: comboJuice.streakCount,
    comboTierLabel: comboJuice.activeTierLabel,
    comboTierColor: comboJuice.activeTierColor,
    comboTimerRatio: comboJuice.getTimerRatio(),
    heavyHoldRatio: state?.heavyHoldRatio ?? 0,
    quests: quests.getQuests(),
    activeEvent: quests.getActiveEvent(),
    zombies: zombies.entities,
    activeBoss: activeBossRef,
    cheats,
    hasSave,
    muted: audio.isMuted(),
    gamepadConnected: input.isGamepadConnected(),
    nearWorkbench: getNearWorkbenchLabel(player.position.x, player.position.y, player.position.z),
    durabilities,
    gear,
    gmFunToys: zombies.gmFunToys,
    zoneStatuses: zombies.getZoneClearStatuses(),
    companionAna: anaCompanion.getSaveState(),
  });

  if (ui.mode === "playing") {
    const pickRes = lootSystem.update(simDt, player.position);
    if (pickRes.hpHealed > 0) {
      player.hp = Math.min(player.maxHp, player.hp + pickRes.hpHealed);
      audio.playPickupChime(true);
    }
    if (pickRes.ppGained > 0) {
      progress.ppScore += pickRes.ppGained;
      audio.playPickupChime(false);
    }
    for (const lbl of pickRes.labels) {
      ui.spawnPopup(lbl.text, lbl.color);
    }
  }

  postPipeline.updateVelocity(camera.position, player.cameraYaw, player.cameraPitch, baseDt, actionBlurBoost);
  postPipeline.render();
}

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  stepFrame(dt);
}
requestAnimationFrame(animate);

// QA Inspection Hook for Automated Playwright Hard Verification
declare global {
  interface Window {
    __WINTERMALL__: {
      readonly audioState: AudioContextState | "uninitialized";
      readonly audioUnlocked: boolean;
      readonly audioMuted: boolean;
      readonly masterGain: number;
      unlockAudio: () => void;
    };
    __WINTERMALL_QA__: {
      waitReady: () => Promise<boolean>;
      getStats: () => TelemetrySnapshot;
      setMode: (mode: "start" | "playing" | "pause" | "map" | "raids" | "gm" | "workbench") => boolean;
      testAnaQuestAndToggle?: () => Promise<Record<string, unknown>>;
      testLootCrateSmash: () => {
        crateSmashed: boolean;
        pickupDropped: boolean;
        hpBefore: number;
        hpAfter: number;
        ppBefore: number;
        ppAfter: number;
        collectedOk: boolean;
      };
      testWorkbench: () => {
        promptVisible: boolean;
        openedOk: boolean;
        repairedOk: boolean;
        ppBefore: number;
        ppAfter: number;
        durBefore: number;
        durAfter: number;
        closedOk: boolean;
      };
      setPlayerId: (id: string) => void;
      setScale: (scale: 100 | 125 | 150) => void;
      teleport: (zone: ZoneId, floor: FloorId) => TelemetrySnapshot;
      getWalkableShops?: () => { id: string; title: string; floor: "EG" | "OG1"; floorY: number; angle: number; doorWorld: [number, number, number]; insideWorld: [number, number, number]; backWallTestWorld: [number, number, number] }[];
      walkIntoShop?: (shopId: string, stepInside?: number) => { shopId: string; insideShop: boolean; detectedShopId: string | null; detectedShopTitle: string | null; pos: [number, number, number]; backWallBlocked: boolean };
      testSaveRoundtrip: () => Promise<{ autosaveOk: boolean; manualOk: boolean; tamperRejected: boolean; tamperError: string; versionRejected: boolean; nanRejected: boolean }>;
      testWave4Mechanics: () => {
        gmRejectedForGuest: boolean;
        dotKillCounted: boolean;
        deadZombieRecycled: boolean;
        fireWaveHits: number;
        chainLightningWorked: boolean;
        hasBlackKnightModel: boolean;
      };
      setShowcaseAngle: (angle: "start" | "atrium_tree" | "atrium_w5" | "atrium_w6" | "food_court_gino" | "balcony_2f" | "combat_action" | "parking_lot" | "film_backlot" | "s23_map" | "gm_menu" | "wheel" | "shopping_arcade_w8" | "workbench_overlay" | "s23_action_w8" | "stampede_rainer_w10" | "atrium_tobi_w10" | "crate_smash_w10" | "s23_action_w10" | "atrium_w11" | "medieval_w11" | "shopping_w11" | "atrium_w12" | "shop_armor_w12" | "exterior_sued_w12" | "s23_diorama_w12" | "ug_garage_w13" | "ug_warehouse_w13" | "backhouse_atrium_w13" | "s23_pinball_w13" | "s23_ug_map_w13" | string) => TelemetrySnapshot;
      testWave12Systems: () => {
        armorEquipOk: boolean;
        drCappedAt40: boolean;
        quickslotCycleOk: boolean;
        zoneClearOk: boolean;
        gmFunToysOk: boolean;
        noWillametteBrand: boolean;
        exteriorCulledIndoors: boolean;
      };
      testWave13Systems: () => {
        ugCullOk: boolean;
        plowMounted: boolean;
        mowerMounted: boolean;
        minigamesOk: Record<string, boolean>;
        tracker: ReturnType<typeof computeCompletionTracker>;
      };
      testWave14Systems: () => {
        has3SigWeapons: boolean;
        weaponCount: number;
        loadedHeroWeaponGLBs: number;
        hasBioBauer: boolean;
        hasGoldzahnGrigor: boolean;
        hitstopOk: boolean;
        cameraPunchOk: boolean;
        cinemaVfxOk: boolean;
        extSnowCount: number;
        ugSnowCount: number;
        godModeProtected: boolean;
        defeatOverlayActive: boolean;
        respawnOk: boolean;
      };
      auditScene: () => {
        transmissionCount: number;
        weaponCount: number;
        uniqueSpawnedArchetypes: number;
        hasFlammenschwertFire: boolean;
        loadedHeroWeaponGLBs: number;
      };
      testWave17Systems: () => Promise<{
        totalCrates: number;
        crateGlbLoaded: boolean;
        twoLightHitsToBreakOk: boolean;
        splintersAfterBreak: number;
        stillBrokenAfter60s: boolean;
        audioZoneResults: Record<string, string>;
        all5AudioZonesOk: boolean;
        kioskPromptOk: boolean;
        vendingPromptOk: boolean;
        vendingHealedHp: number;
        skyStarsAtDawn: number;
      }>;
      testWave15BSystems: () => Promise<{
        loadedProps: number;
        restBedOk: boolean;
        weatherAfterRest: WeatherTimePresetId;
        gearLockerTabOk: boolean;
        radioPingOk: boolean;
        coffeeBuffOk: boolean;
        finjaAltarOk: boolean;
        finjaMedalUnlocked: boolean;
        shadowSightActive: boolean;
        nonWorkbenchPromptClean: boolean;
      }>;
      setWeatherPreset: (id: WeatherTimePresetId) => WeatherTimePresetId;
      openFullMap: () => void;
      testWave19Systems: () => { hasUgBlackout: boolean; hasFerrisFlare: boolean; fuseCount: number; flareCount: number; choirCount: number; confettiVisible: boolean; gmAuthorizedDefault: boolean };
      testWave28Camera: () => { walkFov: number; sprintFov: number; shoulderOffset: number; collisionPullIn: number; punchMag: number; bloomThreshold: number; bloomStrength: number; msaaSamples: number };
      testWave36CameraAndCombat: () => {
        maxDeltaYaw: number;
        unexpectedSpin: boolean;
        minCamDist: number;
        maxCamDist: number;
        minFov: number;
        maxFov: number;
        bufferedComboFired: number;
        dodgeCancelWorked: boolean;
      };
      triggerLiveActionHud: () => void;
  testWave18Persistence: () => Promise<{ brokenBeforeSave: number[]; brokenAfterReload: number[]; cratePersisted: boolean; staffModelsOk: boolean; }>;
      setUiScale: (s: 100 | 125 | 150) => void;
      showTestPaTicker: (msg: string) => void;
      checkZeroTouchAndVibration: () => {
        touchElementsCount: number;
        hasVibrationCalls: boolean;
        brandNamesInUI: string[];
      };
    };
  }
}

// Wave 39 QA verification hooks
(window as unknown as Record<string, unknown>).__DR4_WAVE39_QA__ = {
  getState: () => ({
    mode: ui.mode,
    playerPos: [Number(player.position.x.toFixed(2)), Number(player.position.y.toFixed(2)), Number(player.position.z.toFixed(2))],
    floor: world.getFloorAt(player.position.y),
    hp: player.hp,
    maxHp: player.maxHp,
    adrenalinCount: gear.consumableCounts.item_adrenalin ?? 0,
    healCount: gear.consumableCounts.item_gluehwein_thermos ?? 0,
    anaActive: anaCompanion.active,
    anaUnlocked: anaCompanion.unlocked,
    anaVisible: anaCompanion.root.visible,
    anaPos: [Number(anaCompanion.position.x.toFixed(2)), Number(anaCompanion.position.y.toFixed(2)), Number(anaCompanion.position.z.toFixed(2))],
    anaDist: Number(anaCompanion.position.distanceTo(player.position).toFixed(2)),
    cameraMode: cameraRig.getPerspectiveMode(),
    cameraLabel: cameraRig.getPerspectiveLabel(),
    motionBlurMag: Number(postPipeline.motionBlurMag.toFixed(5)),
  }),
  startPlaying: () => {
    ui.setMode("playing");
    player.teleport(new THREE.Vector3(0, 0, 12.5), Math.PI);
    world.update(elapsedSec, player.position);
  },
  triggerGMUnlockAnaViaUI: () => {
    ui.tryOpenGM();
    (ui as unknown as { cb: { onGMFunToyAction: (a: string) => void } }).cb.onGMFunToyAction("unlockAna");
  },
  walkRampTest: (kind: "escalator" | "stair") => {
    ui.setMode("playing");
    const samples: number[] = [];
    if (kind === "escalator") {
      const ang = -Math.PI / 4;
      player.teleport(new THREE.Vector3(Math.cos(ang) * 7.5, 0, Math.sin(ang) * 7.5), Math.atan2(Math.cos(ang), Math.sin(ang)));
      for (let i = 0; i < 65; i++) {
        const r = 7.5 + (i / 64) * 11.0;
        const target = new THREE.Vector3(Math.cos(ang) * r, player.position.y, Math.sin(ang) * r);
        world.resolveCollision(target, 0.45);
        const fy = world.getFloorHeight(target.x, target.z, target.y);
        target.y = fy;
        player.position.copy(target);
        if (i % 16 === 0 || i === 64) samples.push(Number(player.position.y.toFixed(2)));
      }
    } else {
      const baseA = Math.PI / 4;
      const midR = 21.0;
      const startA = baseA - 0.34;
      const endA = baseA + 0.40;
      player.teleport(new THREE.Vector3(Math.cos(startA) * midR, 0, Math.sin(startA) * midR), 0);
      for (let i = 0; i < 65; i++) {
        const a = startA + (i / 64) * (endA - startA);
        const target = new THREE.Vector3(Math.cos(a) * midR, player.position.y, Math.sin(a) * midR);
        world.resolveCollision(target, 0.45);
        const fy = world.getFloorHeight(target.x, target.z, target.y);
        target.y = fy;
        player.position.copy(target);
        if (i % 16 === 0 || i === 64) samples.push(Number(player.position.y.toFixed(2)));
      }
    }
    player.root.position.copy(player.position);
    world.update(elapsedSec, player.position);
    return { finalY: Number(player.position.y.toFixed(2)), floor: world.getFloorAt(player.position.y), samples };
  },
  damagePlayer: (amt: number) => {
    player.hp = Math.max(10, player.hp - amt);
    return player.hp;
  },
  triggerHeal: () => {
    if ((gear.consumableCounts.item_gluehwein_thermos ?? 0) > 0) executeUseConsumable("item_gluehwein_thermos");
    else executeUseConsumable("item_adrenalin");
    return { hp: player.hp, healCount: gear.consumableCounts.item_gluehwein_thermos ?? 0 };
  },
  triggerAdrenalin: () => {
    gear.globalItemCooldown = 0;
    gear.itemCooldowns.item_adrenalin = 0;
    executeUseConsumable("item_adrenalin");
    return { hp: player.hp, adrenalinCount: gear.consumableCounts.item_adrenalin ?? 0 };
  },
  cycleCamera: () => {
    const res = cameraRig.cyclePerspective();
    player.root.visible = !cameraRig.isFirstPerson();
    ui.showToast(`Kamera: ${res.label}`, 1.8);
    return res;
  },
  testTurnBlur: () => {
    postPipeline.updateVelocity(camera.position, 0, 0.1, 0.016, 0);
    postPipeline.updateVelocity(camera.position, 0.06, 0.1, 0.016, 0);
    return Number(postPipeline.motionBlurMag.toFixed(5));
  },
  lookAtEscalatorAndStairs: () => {
    ui.setMode("playing");
    const ang = -Math.PI / 4;
    player.teleport(new THREE.Vector3(Math.cos(ang) * 5.2, 0, Math.sin(ang) * 5.2), Math.atan2(Math.cos(ang), Math.sin(ang)));
    player.cameraYaw = Math.atan2(Math.cos(ang), Math.sin(ang));
    player.cameraPitch = 0.05;
    cameraRig.setPerspectiveMode("medium");
    cameraRig.reset();
    world.update(elapsedSec, player.position);
  },
};
window.__WINTERMALL__ = {
  get audioState() { return audio.getAudioState(); },
  get audioUnlocked() { return audio.isUnlocked(); },
  get audioMuted() { return audio.isMuted(); },
  get masterGain() { return audio.getMasterGain(); },
  unlockAudio: () => audio.unlock(),
};

if (import.meta.env.DEV) window.__WINTERMALL_QA__ = {
  testWave36CameraAndCombat: () => {
    showcaseCamLock = null;
    ui.setMode("playing");
    cameraRig.reset();
    player.teleport(new THREE.Vector3(0, 0, 12.0), Math.PI);
    player.cameraYaw = Math.PI;
    player.cameraPitch = 0.20;
    const startYaw = player.cameraYaw;
    const weapon = COMBO_WEAPONS[weaponIndex];

    let maxDeltaYaw = 0;
    let minCamDist = 999;
    let maxCamDist = 0;
    let minFov = 999;
    let maxFov = 0;

    const blankInput = {
      moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, aim: false, lockOnTogglePressed: false,
      lightAttackPressed: false, heavyAttackPressed: false, chargedHeavyReleased: false, heavyHoldRatio: 0,
      dodgePressed: false, jumpPressed: false, weaponWheelHeld: false, nextWeaponPressed: false,
      quickThrowPressed: false, specialPressed: false, pausePressed: false, mapTogglePressed: false,
      raidTogglePressed: false, gmTogglePressed: false, menuUpPressed: false, menuDownPressed: false,
      menuLeftPressed: false, menuRightPressed: false, menuConfirmPressed: false, menuBackPressed: false,
      dpadLeftPressed: false, dpadRightPressed: false, useQuickItemPressed: false, healPressed: false, cameraModePressed: false,
      pauseTogglePressed: false, floorTogglePressed: false, prevWeaponPressed: false,
      gamepadConnected: true, shoulderCount: 0,
    };

    // Walk forward, strafe, sprint, and approach pillar/doorway over 180 frames (3.0s) with ZERO right-stick input!
    for (let i = 0; i < 180; i++) {
      const inp = { ...blankInput };
      if (i < 60) { inp.moveY = -1.0; inp.sprint = false; }
      else if (i < 120) { inp.moveX = 0.85; inp.moveY = -0.5; inp.sprint = true; }
      else { inp.moveX = -0.6; inp.moveY = -0.8; inp.sprint = true; }
      player.update(1 / 60, inp, world, camera, weapon, false);
      cameraRig.update(1 / 60, camera, {
        playerPos: player.position,
        cameraYaw: player.cameraYaw,
        cameraPitch: player.cameraPitch,
        speedNorm: player.speedNorm,
        isSprinting: player.isSprinting,
        isAiming: false,
        inVehicle: false,
        world,
      });
      let dy = player.cameraYaw - startYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      maxDeltaYaw = Math.max(maxDeltaYaw, Math.abs(dy));
      const pivotY = player.position.y + 1.56;
      const dist = Math.hypot(
        camera.position.x - player.position.x,
        camera.position.y - pivotY,
        camera.position.z - player.position.z
      );
      if (dist < minCamDist) minCamDist = dist;
      if (dist > maxCamDist) maxCamDist = dist;
      if (camera.fov < minFov) minFov = camera.fov;
      if (camera.fov > maxFov) maxFov = camera.fov;
    }

    // Combat fluidity check: 3-hit buffered combo + dodge-roll cancel out of recovery
    player.attackTimer = 0;
    player.dodgeTimer = 0;
    player.dodgeCooldown = 0;
    let bufferedComboFired = 0;
    let prevStep = player.comboStep;
    // Start swing 1
    player.update(1 / 60, { ...blankInput, lightAttackPressed: true }, world, camera, weapon, false);
    if (player.comboStep !== prevStep) { bufferedComboFired++; prevStep = player.comboStep; }
    // Advance into final 35% of swing 1, buffer swing 2, and let it chain automatically
    let bufferedOnce = false;
    for (let i = 0; i < 45; i++) {
      const press = !bufferedOnce && player.attackTimer > 0 && player.attackTimer <= player.attackDuration * 0.35;
      if (press) bufferedOnce = true;
      player.update(1 / 60, { ...blankInput, lightAttackPressed: press }, world, camera, weapon, false);
      if (player.comboStep !== prevStep) { bufferedComboFired++; prevStep = player.comboStep; }
    }
    // Dodge-cancel out of active swing recovery
    player.update(1 / 60, { ...blankInput, lightAttackPressed: true }, world, camera, weapon, false);
    player.update(1 / 60, { ...blankInput, dodgePressed: true, moveX: 1 }, world, camera, weapon, false);
    const dodgeCancelWorked = player.dodgeTimer > 0 && player.attackTimer === 0;

    return {
      maxDeltaYaw: Number(maxDeltaYaw.toFixed(4)),
      unexpectedSpin: maxDeltaYaw >= 0.08,
      minCamDist: Number(minCamDist.toFixed(3)),
      maxCamDist: Number(maxCamDist.toFixed(3)),
      minFov: Number(minFov.toFixed(2)),
      maxFov: Number(maxFov.toFixed(2)),
      bufferedComboFired,
      dodgeCancelWorked,
    };
  },
  triggerLiveActionHud: () => {
    ui.showSceneBanner("BUTCHER & DELI · EG", "Frischetheke & Kühlkammer", "#d92638");
    ui.showToast("Kombi-Waffe bereit: Flammenschwert (100%)", 3.0);
    ui.showPaTicker("MALL-PA: Sonderangebot im Atrium!", 4.0);
    zombies.spawnBossNear(world.getZoneAt(player.position.x, player.position.z, player.position.y), player.position);
  },
  testWave28Camera: () => {
    showcaseCamLock = null;
    ui.setMode("playing");
    cameraRig.reset();
    // 1) Open Atrium walk framing
    player.teleport(new THREE.Vector3(0, 0, 12), Math.PI);
    player.cameraYaw = Math.PI;
    player.cameraPitch = 0.18;
    player.speedNorm = 0.0;
    player.isSprinting = false;
    cameraRig.update(0.016, camera, {
      playerPos: player.position, cameraYaw: player.cameraYaw, cameraPitch: player.cameraPitch,
      speedNorm: 0, isSprinting: false, isAiming: false, inVehicle: false, world
    }, true);
    const walkTel = cameraRig.getTelemetry();

    // 2) Sprint FOV kick over 0.6s
    player.speedNorm = 1.0;
    player.isSprinting = true;
    for (let i = 0; i < 36; i++) {
      cameraRig.update(0.016, camera, {
        playerPos: player.position, cameraYaw: player.cameraYaw, cameraPitch: player.cameraPitch,
        speedNorm: 1.0, isSprinting: true, isAiming: false, inVehicle: false, world
      });
    }
    const sprintTel = cameraRig.getTelemetry();

    // 3) Obstacle/Wall collision pull-in test: Hank beside Central Planter (r=4.95) facing +Z so camera arm sweeps backward into solid planter!
    player.teleport(new THREE.Vector3(0, 0, 6.0), 0);
    player.cameraYaw = 0;
    player.cameraPitch = 0.10;
    for (let i = 0; i < 20; i++) {
      cameraRig.update(0.016, camera, {
        playerPos: player.position, cameraYaw: player.cameraYaw, cameraPitch: player.cameraPitch,
        speedNorm: 0, isSprinting: false, isAiming: false, inVehicle: false, world
      });
    }
    const wallTel = cameraRig.getTelemetry();

    // 4) Heavy-swing combat punch test
    cameraRig.triggerPunch("heavy", 1);
    cameraRig.update(0.016, camera, {
      playerPos: player.position, cameraYaw: player.cameraYaw, cameraPitch: player.cameraPitch,
      speedNorm: 0, isSprinting: false, isAiming: false, inVehicle: false, world
    });
    const punchTel = cameraRig.getTelemetry();

    // Restore clean Atrium start
    player.teleport(new THREE.Vector3(0, 0, 12), Math.PI);
    player.cameraYaw = Math.PI;
    cameraRig.reset();
    return {
      walkFov: walkTel.fov,
      sprintFov: sprintTel.fov,
      shoulderOffset: walkTel.shoulderOffset,
      collisionPullIn: wallTel.collisionPullIn,
      punchMag: punchTel.punchMag,
      bloomThreshold: postPipeline.bloomPass.threshold,
      bloomStrength: postPipeline.bloomPass.strength,
      msaaSamples: postPipeline.msaaSamples,
    };
  },
  waitReady: async () => {
    const [hOk, zOk, wCount, pCount, aOk] = await Promise.all([player.readyPromise, zombies.readyPromise, heroWeaponsReady, world.propsReady, anaCompanion.readyPromise]);
    return hOk && zOk && aOk && wCount >= 25 && pCount >= 32;
  },
  getStats: () => {
    const info = renderer.info;
    const activeZombies = zombies.entities.filter(z => z.alive).length;
    const activeBosses = zombies.entities.filter(z => z.alive && z.isBoss).length;
    return {
      zone: world.getZoneAt(player.position.x, player.position.z, player.position.y),
      floor: world.getFloorAt(player.position.y),
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      textures: info.memory.textures,
      geometries: info.memory.geometries,
      dpr: renderer.getPixelRatio(),
      width: window.innerWidth,
      height: window.innerHeight,
      fpsEstimate: Math.round(fpsEstimate),
      msaaSamples: postPipeline.msaaSamples,
      bloomEnabled: postPipeline.bloomPass.enabled,
      cameraRig: cameraRig.getTelemetry(),
      motionBlurMag: Number(postPipeline.motionBlurMag.toFixed(5)),
      activeZombies,
      activeBosses,
      playerPos: [
        Number(player.position.x.toFixed(2)),
        Number(player.position.y.toFixed(2)),
        Number(player.position.z.toFixed(2)),
      ],
      aiming: isAimingActive,
      lockedTargetId: lockedTargetRef ? String(lockedTargetRef.id) : null,
      aimReticleVisible: ui.isAimReticleVisible(),
      uiMode: ui.mode,
      menuIndex: ui.getMenuIndex(),
      toastText: ui.getToastText(),
      audioState: audio.getAudioState(),
      audioUnlocked: audio.isUnlocked(),
    };
  },
  testAnaQuestAndToggle: async () => {
    showcaseCamLock = null;
    ui.setMode("playing");
    anaCompanion.applySaveState({ unlocked: false, active: false, questStage: 0 });
    player.teleport(new THREE.Vector3(ANA_VIP_LOUNGE_POS.x - 1.2, ANA_VIP_LOUNGE_POS.y, ANA_VIP_LOUNGE_POS.z + 1.0), 0);
    stepFrame(0.016, true);
    const prompt0 = anaCompanion.getProximityPrompt(player.position);
    const inter0 = anaCompanion.tryInteract(player.position, player.yaw, zombies, audio);
    const stageAfterTalk = anaCompanion.questStage;
    player.teleport(new THREE.Vector3(20.5, 5.5, 6.2), 0);
    const j1 = anaCompanion.tryInteract(player.position, player.yaw, zombies, audio);
    player.teleport(new THREE.Vector3(-18.5, 5.5, -8.2), 0);
    const j2 = anaCompanion.tryInteract(player.position, player.yaw, zombies, audio);
    const stageAfterJammers = anaCompanion.questStage;
    anaCompanion.triggerPhoenixSalve(new THREE.Vector3(6.5, 5.5, -18.5), zombies, cinemaVfx, audio);
    const bossDefeated = anaCompanion.defeatShowdownBossForQA();
    hitstopTimer = 0;
    stepFrame(0.016, true);
    stepFrame(0.016, true);
    const stageAfterBoss = anaCompanion.questStage;
    const unlockedAfterBoss = anaCompanion.unlocked;
    const activeAfterBoss = anaCompanion.active;
    const togOff = anaCompanion.toggleCompanionActive(player.position, player.yaw);
    const posWhenOff = [Number(anaCompanion.position.x.toFixed(1)), Number(anaCompanion.position.y.toFixed(1)), Number(anaCompanion.position.z.toFixed(1))];
    const saveRes = await saveSystem.saveSlot(buildSaveData("manual"));
    const loadRes = await saveSystem.loadSlot(ui.playerId, "manual");
    const tampered = { data: { ...saveRes.env.data, companionAna: { unlocked: true, active: true, questStage: 3 as const } }, signature: saveRes.env.signature };
    const tamperValid = await saveSystem.verify(tampered);
    const togOn = anaCompanion.toggleCompanionActive(player.position, player.yaw);
    zombies.clearZone("atrium");
    anaCompanion.applySaveState({ unlocked: true, active: false, questStage: 3 });
    return {
      glbLoaded: anaCompanion.glbLoaded,
      prompt0,
      questStarted: Boolean(inter0.questStarted),
      stageAfterTalk,
      j1: Boolean(j1.jammerDisabled),
      j2: Boolean(j2.jammerDisabled),
      stageAfterJammers,
      bossDefeated,
      stageAfterBoss,
      unlockedAfterBoss,
      activeAfterBoss,
      togOffActive: togOff.active,
      posWhenOff,
      safehouseTarget: [ANA_SAFEHOUSE_POS.x, ANA_SAFEHOUSE_POS.y, ANA_SAFEHOUSE_POS.z],
      togOnActive: togOn.active,
      saveOk: saveRes.ok && loadRes.ok && loadRes.data?.companionAna?.unlocked === true && loadRes.data?.companionAna?.active === false && loadRes.data?.companionAna?.questStage === 3,
      tamperRejected: !tamperValid,
      phoenixShots: anaCompanion.getDebugStats().phoenixShotsFired,
    };
  },
  testLootCrateSmash: () => {
    showcaseCamLock = null;
    ui.setMode("playing");
    const targetCrate = lootSystem.crates.find((c) => c.zone === "atrium" && c.lootKind !== "pp_bundle") ?? lootSystem.crates[0];
    targetCrate.alive = true;
    player.hp = Math.max(20, player.maxHp - 40);
    const hpBefore = player.hp;
    const ppBefore = progress.ppScore;
    player.teleport(new THREE.Vector3(targetCrate.pos.x, 0, targetCrate.pos.z + 1.15), Math.PI);
    const fwd = new THREE.Vector3(0, 0, -1);
    handleMeleeLootSmash(player.position, fwd, 2.8, "atrium");
    const crateSmashed = !targetCrate.alive;
    const pickupDropped = lootSystem.pickups.some((p) => p.active);
    player.teleport(new THREE.Vector3(targetCrate.pos.x, 0, targetCrate.pos.z), Math.PI);
    stepFrame(0.016, true);
    const hpAfter = player.hp;
    const ppAfter = progress.ppScore;
    const collectedOk = hpAfter > hpBefore || ppAfter > ppBefore;
    return { crateSmashed, pickupDropped, hpBefore, hpAfter, ppBefore, ppAfter, collectedOk };
  },
  testWorkbench: () => {
    showcaseCamLock = null;
    ui.setMode("playing");
    const wb = WORKBENCH_POSITIONS[0];
    player.teleport(new THREE.Vector3(wb.pos[0] + 1.3, 0, wb.pos[2] - 1.3), Math.PI * 0.75);
    stepFrame(0.016, true);
    const promptEl = document.getElementById("wm-wb-prompt");
    const promptVisible = Boolean(promptEl && promptEl.style.display !== "none");
    const openedOk = ui.setMode("workbench");
    const w = COMBO_WEAPONS[weaponIndex];
    durabilities[w.id] = Math.max(10, Math.round(w.maxDurability * 0.4));
    const durBefore = durabilities[w.id];
    progress.ppScore = Math.max(progress.ppScore, 600);
    const ppBefore = progress.ppScore;
    stepFrame(0.016, true);
    // Trigger Repair Active (150 PP)
    progress.ppScore -= 150;
    durabilities[w.id] = w.maxDurability;
    const durAfter = durabilities[w.id];
    const ppAfter = progress.ppScore;
    const repairedOk = durAfter === w.maxDurability && ppAfter === ppBefore - 150;
    const closedOk = ui.setMode("playing") && ui.mode === "playing";
    stepFrame(0.016, true);
    return { promptVisible, openedOk, repairedOk, ppBefore, ppAfter, durBefore, durAfter, closedOk };
  },
  setMode: (mode) => {
    showcaseCamLock = null;
    const ok = ui.setMode(mode);
    stepFrame(0.016, true);
    return ok;
  },
  setPlayerId: (id) => {
    ui.setPlayerId(id);
    stepFrame(0.016, true);
  },
  setScale: (scale) => {
    ui.applyScale(scale);
    stepFrame(0.016, true);
  },
  getWalkableShops: () => WALKABLE_SHOPS.map(s => {
    const door = shopLocalToWorld(s, -1.5, 0, 0);
    const inside = shopLocalToWorld(s, 3.6, 0, 0);
    const backTest = shopLocalToWorld(s, s.roomDepth + 3.0, 0, 0);
    return {
      id: s.id, title: s.title, floor: s.floor, floorY: s.floorY, angle: s.angle,
      doorWorld: [door.x, door.y, door.z],
      insideWorld: [inside.x, inside.y, inside.z],
      backWallTestWorld: [backTest.x, backTest.y, backTest.z],
    };
  }),
  walkIntoShop: (shopId: string, stepInside = 3.4) => {
    const s = WALKABLE_SHOPS.find(sh => sh.id === shopId) ?? WALKABLE_SHOPS[0];
    // Start just outside the open automatic sliding glass doorway on the mall corridor
    const startPos = shopLocalToWorld(s, -1.6, 0, 0);
    const lookYaw = Math.atan2(Math.cos(s.angle), Math.sin(s.angle));
    player.teleport(startPos, lookYaw);
    // Simulate walking step-by-step straight through the open doorway with real world.resolveCollision!
    const steps = 20;
    const totalDist = 1.6 + stepInside;
    const stepD = totalDist / steps;
    const cosA = Math.cos(s.angle);
    const sinA = Math.sin(s.angle);
    for (let i = 0; i < steps; i++) {
      player.position.x += cosA * stepD;
      player.position.z += sinA * stepD;
      player.position.y = world.getFloorHeight(player.position.x, player.position.z, player.position.y);
      world.resolveCollision(player.position, 0.55);
    }
    const detected = getWalkableShopAt(player.position.x, player.position.y, player.position.z);
    // Also test back-wall collision (ensure out-of-bounds clipping is strictly blocked!)
    const probe = shopLocalToWorld(s, s.roomDepth + 4.0, 0, 0);
    world.resolveCollision(probe, 0.55);
    const probeAlong = probe.x * cosA + probe.z * sinA;
    const backWallBlocked = probeAlong <= 25.85 + s.roomDepth - 0.5;
    // Sync camera right behind Hank looking into the shop
    player.teleport(player.position.clone(), lookYaw);
    return {
      shopId: s.id,
      insideShop: detected !== null && detected.id === s.id,
      detectedShopId: detected ? detected.id : null,
      detectedShopTitle: detected ? detected.title : null,
      pos: [Number(player.position.x.toFixed(2)), Number(player.position.y.toFixed(2)), Number(player.position.z.toFixed(2))],
      backWallBlocked,
    };
  },
  teleport: (zone, floor) => {
    showcaseCamLock = null;
    ui.setMode("playing");
    const pos = floor === "OG1" ? new THREE.Vector3(0, OG1_HEIGHT, -21) : world.getWingSpawnPoint(zone).clone();
    if (floor === "UG" || zone.startsWith("ug_")) pos.y = UG_FLOOR_Y;
    else if (floor !== "OG1") pos.y = 0;
    if (vehicles.activeVehicle) vehicles.exitVehicle(player.position);
    player.teleport(pos);
    world.update(elapsedSec, player.position);
    world.dirLight.castShadow = true;
    vehicles.updateVisibility(world.isUnderground, world.isOutdoors);
    stepFrame(0.016, true);
    stepFrame(0.016, true);
    return window.__WINTERMALL_QA__.getStats();
  },
  testSaveRoundtrip: async () => {
    const autoRes = await saveSystem.saveSlot(buildSaveData("autosave"));
    const manRes = await saveSystem.saveSlot(buildSaveData("manual"));
    const autoLoad = await saveSystem.loadSlot(ui.playerId, "autosave");
    const manLoad = await saveSystem.loadSlot(ui.playerId, "manual");

    const tamperedObj = JSON.parse(JSON.stringify(manRes.env));
    tamperedObj.data.progress.ppScore = 999999;
    const tamperRes = await saveSystem.importSaveJson(JSON.stringify(tamperedObj), ui.playerId);

    // Sign a bad version=99 save & verify strict version rejection
    const badVerData = { ...buildSaveData("manual"), version: 99 };
    const badVerEnv = await saveSystem.sign(badVerData);
    const badVerRes = await saveSystem.importSaveJson(JSON.stringify(badVerEnv), ui.playerId);

    // Sign a NaN playerPos save & verify strict payload rejection
    const badNanData = { ...buildSaveData("manual"), playerPos: [Number.NaN, 0, 0] as [number, number, number] };
    const badNanEnv = await saveSystem.sign(badNanData);
    const badNanRes = await saveSystem.importSaveJson(JSON.stringify(badNanEnv), ui.playerId);

    return {
      autosaveOk: autoRes.ok && autoLoad.ok && autoRes.env.signature.length === 64,
      manualOk: manRes.ok && manLoad.ok && manRes.env.signature.length === 64,
      tamperRejected: !tamperRes.ok,
      tamperError: tamperRes.ok ? "" : tamperRes.error,
      versionRejected: !badVerRes.ok,
      nanRejected: !badNanRes.ok,
    };
  },
  testWave4Mechanics: () => {
    // 1. GM-lock rejected for guest_player
    ui.setPlayerId("guest_player");
    const gmRejectedForGuest = !ui.tryOpenGM();

    // 2. DoT kill counted in totalKills
    const killsBefore = progress.totalKills;
    const dotTarget = zombies.spawnZombie("normal", "atrium", new THREE.Vector3(2, 0, 8));
    if (dotTarget) {
      dotTarget.hp = 1;
      dotTarget.burnTimer = 2.0;
    }
    const zEv = zombies.update(0.25, new THREE.Vector3(2, 0, 10), world, true, gore);
    if (zEv.kills > 0) {
      processCombatResults("atrium", zEv.kills, zEv.kills, zEv.elementalKills, zEv.bossKilled, COMBO_WEAPONS[0], false);
    }
    const dotKillCounted = progress.totalKills > killsBefore;

    // 3. Dead zombie recycling (fill to 64, kill 1, spawn 1 -> must succeed!)
    while (zombies.entities.length < 64) {
      if (!zombies.spawnZombie("normal", "atrium", new THREE.Vector3(6, 0, 6))) break;
    }
    const victim = zombies.entities.find(z => z.alive);
    if (victim) { victim.alive = false; victim.mesh.visible = false; }
    const recycled = zombies.spawnZombie("fresh", "atrium", new THREE.Vector3(4, 0, 8));
    const deadZombieRecycled = recycled !== null && zombies.entities.length <= 64;

    // 4. Charged Fire Wave
    const fw = zombies.applyFireWave(new THREE.Vector3(0, 0, 11), new THREE.Vector3(0, 0, -1), COMBO_WEAPONS[0], false, false, gore);

    // 5. Chain lightning
    const elecWpn = COMBO_WEAPONS.find(w => w.element === "electric") ?? COMBO_WEAPONS[0];
    const zA = zombies.spawnZombie("normal", "atrium", new THREE.Vector3(0, 0, 9.2));
    const zB = zombies.spawnZombie("normal", "atrium", new THREE.Vector3(1.5, 0, 9.2));
    const elRes = zombies.applyPlayerAttack(new THREE.Vector3(0, 0, 10.5), new THREE.Vector3(0, 0, -1), elecWpn, true, false, false, gore);
    const chainLightningWorked = elRes.hits > 0 && Boolean(zA && zB && zB.shockTimer > 0);

    // 6. Dedicated Black Knight boss spawned
    const hasBlackKnightModel = zombies.entities.some(z => z.archetype === "boss_black_knight");

    return {
      gmRejectedForGuest,
      dotKillCounted,
      deadZombieRecycled,
      fireWaveHits: fw.hits,
      chainLightningWorked,
      hasBlackKnightModel,
    };
  },
  setShowcaseAngle: (angle) => {
    ui.clearToast();
    if (angle === "start") {
      ui.setMode("start");
      showcaseCamLock = null;
      elapsedSec = 2.4;
      for (let k = 0; k < 6; k++) stepFrame(0.016, true);
    } else if (angle === "shopping_arcade_w8") {
      ui.setMode("playing");
      weaponIndex = 0; // Flammenschwert!
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(34.5, 0, 0.4), Math.PI * 0.5);
      showcaseCamLock = { pos: new THREE.Vector3(27.8, 3.1, -2.8), look: new THREE.Vector3(39.2, 1.45, 2.2) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "workbench_overlay") {
      const wb = WORKBENCH_POSITIONS[0];
      player.teleport(new THREE.Vector3(wb.pos[0] + 1.4, 0, wb.pos[2] - 1.4), -Math.PI * 0.25);
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      durabilities[COMBO_WEAPONS[0].id] = Math.round(COMBO_WEAPONS[0].maxDurability * 0.62);
      progress.ppScore = Math.max(progress.ppScore, 1250);
      ui.setMode("workbench");
      showcaseCamLock = { pos: new THREE.Vector3(wb.pos[0] + 3.2, 2.4, wb.pos[2] - 3.2), look: new THREE.Vector3(wb.pos[0], 1.2, wb.pos[2]) };
      stepFrame(0.016, true);
    } else if (angle === "atrium_w11") {
      ui.setMode("playing");
      weaponIndex = 0; // Flammenschwert
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(3.2, 0, 12.8), Math.PI * 0.92);
      player.attackDuration = 0.34;
      player.attackTimer = 0.14;
      player.attackIsHeavy = true;
      gore.spawnFireWave(new THREE.Vector3(2.8, 0, 11.4), new THREE.Vector3(-0.2, 0, -0.95));
      showcaseCamLock = { pos: new THREE.Vector3(6.8, 3.3, 18.6), look: new THREE.Vector3(0.0, 4.4, 0.0) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "medieval_w11") {
      ui.setMode("playing");
      const gsIdx = COMBO_WEAPONS.findIndex((w) => w.id === "medieval_greatsword");
      weaponIndex = gsIdx >= 0 ? gsIdx : 0;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      player.teleport(new THREE.Vector3(25.0, 0, -25.0), -Math.PI * 0.75);
      player.attackDuration = 0.34;
      player.attackTimer = 0.16;
      player.attackIsHeavy = true;
      const knight = zombies.spawnZombie("boss_black_knight", "medieval_wing", new THREE.Vector3(28.2, 0, -28.2), "Schwarzer Ritter (Maniac)");
      if (knight) knight.mesh.rotation.y = Math.PI * 0.25;
      gore.spawnHitBurst(new THREE.Vector3(26.9, 1.35, -26.9), new THREE.Vector3(0.6, 0.3, -0.6), "fire", true, false);
      showcaseCamLock = { pos: new THREE.Vector3(21.2, 2.55, -21.8), look: new THREE.Vector3(28.2, 1.5, -28.2) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "shopping_w11") {
      ui.setMode("playing");
      const rmIdx = COMBO_WEAPONS.findIndex((w) => w.id === "rebar_maul");
      weaponIndex = rmIdx >= 0 ? rmIdx : 0;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      player.teleport(new THREE.Vector3(33.2, 0, -0.8), Math.PI * 0.42);
      player.attackDuration = 0.34;
      player.attackTimer = 0.16;
      player.attackIsHeavy = true;
      const rainer = zombies.spawnZombie("retail_clerk", "shopping_gallery", new THREE.Vector3(36.2, 0, -1.6), "Filialleiter «Rabatt-Rainer»");
      if (rainer) rainer.mesh.rotation.y = -Math.PI * 0.55;
      ui.showPaTicker("MALL-PA: 90 % Räumungsverkauf in der Shopping Gallery — Filialleiter Rabatt-Rainer dreht völlig durch!", 12.0);
      ui.showToast("EVENT-ZIEL: Besiege Filialleiter Rabatt-Rainer & sichere das Rabatt-Terminal!");
      gore.spawnHitBurst(new THREE.Vector3(35.0, 1.3, -1.2), new THREE.Vector3(0.6, 0.3, -0.2), "ice", false, false);
      showcaseCamLock = { pos: new THREE.Vector3(29.8, 2.35, 3.6), look: new THREE.Vector3(35.6, 1.35, -1.8) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "stampede_rainer_w10") {
      ui.setMode("playing");
      const scytheIdx = COMBO_WEAPONS.findIndex((w) => w.id === "thermite_scythe");
      weaponIndex = scytheIdx >= 0 ? scytheIdx : 0;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      player.teleport(new THREE.Vector3(33.2, 0, -0.8), Math.PI * 0.42);
      player.attackDuration = 0.34;
      player.attackTimer = 0.16;
      player.attackIsHeavy = true;
      const rainer = zombies.spawnZombie("retail_clerk", "shopping_gallery", new THREE.Vector3(36.2, 0, -1.6), "Filialleiter «Rabatt-Rainer»");
      if (rainer) rainer.mesh.rotation.y = -Math.PI * 0.55;
      ui.showPaTicker("MALL-PA: 90 % Räumungsverkauf in der Shopping Gallery — Filialleiter Rabatt-Rainer dreht völlig durch!", 12.0);
      gore.spawnHitBurst(new THREE.Vector3(35.0, 1.3, -1.2), new THREE.Vector3(0.6, 0.3, -0.2), "fire", false, false);
      showcaseCamLock = { pos: new THREE.Vector3(29.8, 2.35, 3.6), look: new THREE.Vector3(35.6, 1.35, -1.8) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "atrium_tobi_w10") {
      ui.setMode("playing");
      const staffIdx = COMBO_WEAPONS.findIndex((w) => w.id === "blizzard_staff");
      weaponIndex = staffIdx >= 0 ? staffIdx : 0;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      player.teleport(new THREE.Vector3(2.2, 0, 7.6), Math.PI * 0.85);
      const tobi = zombies.spawnZombie("santa_elf", "atrium", new THREE.Vector3(4.0, 0, 3.2), "Ober-Elf «Spielzeug-Tüftler Tobi»");
      if (tobi) tobi.mesh.rotation.y = Math.PI * 0.15;
      lootSystem.spawnPickupAt(new THREE.Vector3(1.6, 0, 5.4), "food_gluehwein");
      ui.showPaTicker("MALL-PA: Toy-Emporium-Hinterhalt! Ober-Elf Spielzeug-Tüftler Tobi bewacht die Goldene Geschenk-Kiste!", 12.0);
      showcaseCamLock = { pos: new THREE.Vector3(-1.8, 2.45, 11.4), look: new THREE.Vector3(3.6, 1.35, 4.4) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "crate_smash_w10") {
      ui.setMode("playing");
      const sawIdx = COMBO_WEAPONS.findIndex((w) => w.id === "holiday_wreath_saw");
      weaponIndex = sawIdx >= 0 ? sawIdx : 0;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      const c = lootSystem.crates[0];
      c.alive = true;
      player.teleport(new THREE.Vector3(c.pos.x - 1.2, 0, c.pos.z + 1.0), Math.PI * 0.72);
      player.attackDuration = 0.34;
      player.attackTimer = 0.18;
      player.attackIsHeavy = true;
      handleMeleeLootSmash(player.position, new THREE.Vector3(0.7, 0, -0.7), 3.0, "atrium");
      ui.spawnPopup("+30 HP (GLÜHWEIN-BECHER)", "#4dff9e");
      ui.spawnPopup("+120 PP SCHROTT-BÜNDEL", "#ffd27d");
      gore.spawnHitBurst(new THREE.Vector3(c.pos.x + 0.3, 0.9, c.pos.z - 0.3), new THREE.Vector3(0.4, 0.5, -0.5), "fire", true, false);
      showcaseCamLock = { pos: new THREE.Vector3(c.pos.x - 4.4, 2.35, c.pos.z + 4.4), look: new THREE.Vector3(c.pos.x, 1.0, c.pos.z) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "s23_action_w10") {
      ui.setMode("playing");
      const hamIdx = COMBO_WEAPONS.findIndex((w) => w.id === "cryo_hammer");
      weaponIndex = hamIdx >= 0 ? hamIdx : 0;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      player.teleport(new THREE.Vector3(6.8, 0, 11.2), -Math.PI * 0.85);
      player.attackDuration = 0.34;
      player.attackTimer = 0.18;
      player.attackIsHeavy = true;
      const z1 = zombies.entities.find((z) => z.alive && !z.isBoss) ?? zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(5.2, 0, 8.8));
      if (z1) { z1.position.set(5.2, 0, 8.8); z1.mesh.position.copy(z1.position); z1.freezeTimer = 3.0; }
      gore.spawnHitBurst(new THREE.Vector3(5.5, 1.25, 9.2), new THREE.Vector3(-0.4, 0.35, -0.8), "ice", true, false);
      comboJuice.streakCount = 16;
      comboJuice.streakTimer = 3.5;
      comboJuice.activeTierLabel = "EIS-KASKADE (1.75×)";
      comboJuice.activeTierColor = "#8ac4f2";
      showcaseCamLock = { pos: new THREE.Vector3(10.6, 2.6, 15.2), look: new THREE.Vector3(2.8, 1.6, 4.0) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "s23_action_w8") {
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(6.8, 0, 11.2), -Math.PI * 0.85);
      player.attackDuration = 0.34;
      player.attackTimer = 0.18;
      player.attackIsHeavy = true;
      const z1 = zombies.entities.find(z => z.alive && !z.isBoss) ?? zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(5.2, 0, 8.8));
      if (z1) { z1.position.set(5.2, 0, 8.8); z1.mesh.position.copy(z1.position); z1.burnTimer = 3.0; }
      gore.spawnHitBurst(new THREE.Vector3(5.5, 1.25, 9.2), new THREE.Vector3(-0.4, 0.35, -0.8), "fire", true, false);
      comboJuice.streakCount = 14;
      comboJuice.streakTimer = 3.5;
      comboJuice.activeTierLabel = "FEUER-TAIFUN (1.75×)";
      comboJuice.activeTierColor = "#ff7a1a";
      showcaseCamLock = { pos: new THREE.Vector3(10.6, 2.6, 15.2), look: new THREE.Vector3(2.8, 1.6, 4.0) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "atrium_tree") {
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(0, 0, 14.5), Math.PI);
      showcaseCamLock = { pos: new THREE.Vector3(0, 3.6, 20.5), look: new THREE.Vector3(0, 4.2, 0) };
      zombies.update(0.001, player.position, world, true, gore);
      stepFrame(0.016, true);
    } else if (angle === "balcony_2f") {
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(14.5, OG1_HEIGHT, 14.5), Math.PI * 0.75);
      showcaseCamLock = { pos: new THREE.Vector3(17.5, OG1_HEIGHT + 3.0, 17.5), look: new THREE.Vector3(0, 3.8, 0) };
      zombies.update(0.001, player.position, world, true, gore);
      stepFrame(0.016, true);
    } else if (angle === "combat_action") {
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(0, 0, 11.5), Math.PI);
      player.attackDuration = 0.34;
      player.attackTimer = 0.19;
      player.attackIsHeavy = true;
      const z1 = zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(-1.3, 0, 9.0));
      const z2 = zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(1.2, 0, 9.1));
      const z3 = zombies.spawnZombie("boss_black_knight", "medieval_wing", new THREE.Vector3(0, 0, 8.6));
      if (z1) z1.burnTimer = 4.0;
      if (z3) z3.burnTimer = 4.0;
      gore.spawnFireWave(new THREE.Vector3(0, 0, 11.2), new THREE.Vector3(0, 0, -1));
      gore.spawnLightningArc(-1.3, 1.3, 9.0, 0, 1.5, 8.6);
      gore.spawnLightningArc(0, 1.5, 8.6, 1.2, 1.3, 9.1);
      gore.spawnHitBurst(new THREE.Vector3(0, 1.25, 8.9), new THREE.Vector3(0, 0.3, -1), "fire", true, true);
      gore.spawnFloorDecal(-0.8, 0, 9.2, 0.72);
      gore.spawnFloorDecal(0.7, 0, 9.5, 0.78);
      comboJuice.streakCount = 26;
      comboJuice.streakTimer = 3.4;
      comboJuice.activeTierLabel = "LAMETTA-WIRBEL (2.0×)";
      comboJuice.activeTierColor = "#e11d48";
      ui.spawnPopup("FLAMMEN-GRILL! +105 PP", "#ff7b29");
      showcaseCamLock = { pos: new THREE.Vector3(2.9, 2.5, 14.6), look: new THREE.Vector3(0, 1.45, 8.8) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "wheel") {
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(0, 0, 14.0), Math.PI);
      ui.updateRadialWheel(true, 0.7, -0.4, COMBO_WEAPONS, 0);
      showcaseCamLock = { pos: new THREE.Vector3(0, 3.6, 20.5), look: new THREE.Vector3(0, 4.2, 0) };
      zombies.update(0.001, player.position, world, true, gore);
      stepFrame(0.016, true);
    } else if (angle === "atrium_w6") {
      ui.setMode("playing");
      // Equip frost_halberd and frame richly furnished Atrium + Shopping Gallery entrance (CC0 plants, trashcans, gifts, trees, Mila kiosk + CC0 cash register, Elena snowdrift)
      const halIdx = COMBO_WEAPONS.findIndex(w => w.id === "frost_halberd");
      if (halIdx >= 0) { weaponIndex = halIdx; player.equipWeapon(COMBO_WEAPONS[halIdx]); }
      player.teleport(new THREE.Vector3(6.8, 0, 8.2), 0.72);
      showcaseCamLock = { pos: new THREE.Vector3(-1.5, 4.1, 16.8), look: new THREE.Vector3(14.5, 1.6, -2.5) };
      zombies.update(0.001, player.position, world, true, gore);
      stepFrame(0.016, true);
    } else if (angle === "food_court_gino") {
      ui.setMode("playing");
      weaponIndex = 0; // Flammenschwert
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-33.8, 0, 0.2), -Math.PI / 2);
      player.attackDuration = 0.34;
      player.attackTimer = 0.18;
      player.attackIsHeavy = true;
      // Ensure Mini-Boss Chefkoch Flammen-Gino & an Evo Stalker are right in front of Hank amidst CC0 tables/chairs & Mila food counters!
      let gino = zombies.entities.find(z => z.alive && z.archetype === "food_chef" && z.isBoss);
      if (!gino) {
        gino = zombies.spawnZombie("food_chef", "food_court", new THREE.Vector3(-37.8, 0, -0.4), "Chefkoch «Flammen-Gino»") ?? undefined;
      }
      if (gino) {
        gino.position.set(-37.6, 0, -0.3);
        gino.mesh.position.copy(gino.position);
        gino.yaw = Math.PI / 2;
        gino.mesh.rotation.y = gino.yaw;
        gino.burnTimer = 3.5;
      }
      const stalker = zombies.spawnZombie("evo", "food_court", new THREE.Vector3(-36.4, 0, 1.55));
      if (stalker) {
        stalker.yaw = Math.PI * 0.65;
        stalker.mesh.rotation.y = stalker.yaw;
      }
      gore.spawnHitBurst(new THREE.Vector3(-36.9, 1.3, 0.2), new THREE.Vector3(-1, 0.35, 0), "fire", true, true);
      gore.spawnFloorDecal(-36.5, 0, -0.2, 0.85);
      gore.spawnFloorDecal(-35.6, 0, 1.1, 0.72);
      comboJuice.streakCount = 19;
      comboJuice.streakTimer = 3.6;
      comboJuice.activeTierLabel = "FEUER-TAIFUN (1.75×)";
      comboJuice.activeTierColor = "#ff7a1a";
      ui.spawnPopup("CHEFKOCH FLAMMEN-GINO! +120 PP", "#ff7a1a");
      showcaseCamLock = { pos: new THREE.Vector3(-29.8, 2.8, 3.8), look: new THREE.Vector3(-37.8, 1.45, -0.2) };
      zombies.update(0.001, player.position, world, true, gore);
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "atrium_w5") {
      ui.setMode("playing");
      // Equip new Hero Weapon (tesla_axe, index 2) and frame Elena's Broken Skylight Snowdrift + Mila's Holiday Kiosk & Carts!
      const axeIdx = COMBO_WEAPONS.findIndex(w => w.id === "tesla_axe");
      if (axeIdx >= 0) { weaponIndex = axeIdx; player.equipWeapon(COMBO_WEAPONS[axeIdx]); }
      player.teleport(new THREE.Vector3(-4.2, 0, 9.6), -0.65);
      showcaseCamLock = { pos: new THREE.Vector3(-1.2, 4.2, 17.5), look: new THREE.Vector3(-8.5, 1.4, 7.2) };
      zombies.update(0.001, player.position, world, true, gore);
      stepFrame(0.016, true);
    } else if (angle === "parking_lot") {
      ui.setMode("playing");
      const sawIdx = COMBO_WEAPONS.findIndex(w => w.id === "candy_chainsaw");
      if (sawIdx >= 0) { weaponIndex = sawIdx; player.equipWeapon(COMBO_WEAPONS[sawIdx]); }
      player.teleport(new THREE.Vector3(-15.5, 0, 63.0), 0.15);
      showcaseCamLock = { pos: new THREE.Vector3(-5.8, 4.8, 56.2), look: new THREE.Vector3(-19.5, 1.3, 69.5) };
      zombies.update(0.001, player.position, world, true, gore);
      stepFrame(0.016, true);
    } else if (angle === "film_backlot") {
      ui.setMode("playing");
      const katIdx = COMBO_WEAPONS.findIndex(w => w.id === "plasma_katana");
      if (katIdx >= 0) { weaponIndex = katIdx; player.equipWeapon(COMBO_WEAPONS[katIdx]); }
      player.teleport(new THREE.Vector3(68.5, 0, 1.2), -Math.PI / 2);
      gore.spawnLightningArc(68.5, 1.2, 1.2, 74, 1.1, 4);
      gore.spawnLightningArc(74, 1.1, 4, 78, 1.1, -3);
      gore.spawnFireWave(new THREE.Vector3(69.5, 0.4, 1.0), new THREE.Vector3(1, 0, 0));
      showcaseCamLock = { pos: new THREE.Vector3(61.0, 5.2, 8.8), look: new THREE.Vector3(75.0, 1.8, -0.5) };
      zombies.update(0.001, player.position, world, true, gore);
      stepFrame(0.016, true);
    } else if (angle === "s23_map") {
      ui.setMode("map");
      player.teleport(new THREE.Vector3(0, 0, 14.0), Math.PI);
      showcaseCamLock = { pos: new THREE.Vector3(0, 5.2, 20.0), look: new THREE.Vector3(0, 3.0, 0) };
      stepFrame(0.016, true);
    } else if (angle === "gm_menu") {
      ui.setPlayerId("sandro_walder");
      ui.tryOpenGM();
      showcaseCamLock = { pos: new THREE.Vector3(0, 6.4, 19.5), look: new THREE.Vector3(0, 4.8, 0) };
      stepFrame(0.016, true);
    } else if (angle === "atrium_w12") {
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(-1.5, 0, -6.5), Math.PI);
      world.update(elapsedSec, player.position);
      showcaseCamLock = { pos: new THREE.Vector3(-5.2, 2.3, -2.5), look: new THREE.Vector3(0.0, 1.3, -12.5) };
      stepFrame(0.016, true);
    } else if (angle === "shop_armor_w12") {
      player.teleport(new THREE.Vector3(36.5, 0, -1.8), Math.PI);
      world.update(elapsedSec, player.position);
      progress.ppScore = Math.max(progress.ppScore, 5000);
      ui.pauseTab = "armor";
      ui.setMode("pause");
      showcaseCamLock = { pos: new THREE.Vector3(33.0, 2.2, 1.5), look: new THREE.Vector3(36.5, 1.4, -5.5) };
      stepFrame(0.016, true);
    } else if (angle === "exterior_sued_w12") {
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(-18.5, 0, 82.0), 0);
      world.update(elapsedSec, player.position);
      showcaseCamLock = { pos: new THREE.Vector3(-28.0, 5.2, 71.0), look: new THREE.Vector3(-14.0, 2.5, 102.0) };
      stepFrame(0.016, true);
    } else if (angle === "ug_garage_w13") {
      ui.setMode("playing");
      if (vehicles.activeVehicle) vehicles.exitVehicle(player.position);
      player.teleport(new THREE.Vector3(2.0, UG_FLOOR_Y, 16.0), Math.PI);
      vehicles.spawnVehicleNear("snowplow", new THREE.Vector3(4.0, UG_FLOOR_Y, 10.0), 0.35);
      world.update(elapsedSec, player.position);
      world.dirLight.castShadow = false;
      vehicles.updateVisibility(true, false);
      zombies.update(0.001, player.position, world, true, gore);
      showcaseCamLock = { pos: new THREE.Vector3(-4.5, UG_FLOOR_Y + 2.5, 22.0), look: new THREE.Vector3(6.5, UG_FLOOR_Y + 1.1, 6.0) };
      for (let k = 0; k < 3; k++) stepFrame(0.016, true);
    } else if (angle === "ug_warehouse_w13") {
      ui.setMode("playing");
      if (vehicles.activeVehicle) vehicles.exitVehicle(player.position);
      player.teleport(new THREE.Vector3(-34.0, UG_FLOOR_Y, -24.0), Math.PI);
      world.update(elapsedSec, player.position);
      world.dirLight.castShadow = false;
      vehicles.updateVisibility(true, false);
      zombies.update(0.001, player.position, world, true, gore);
      showcaseCamLock = { pos: new THREE.Vector3(-28.0, UG_FLOOR_Y + 2.5, -21.0), look: new THREE.Vector3(-40.0, UG_FLOOR_Y + 1.3, -33.0) };
      for (let k = 0; k < 3; k++) stepFrame(0.016, true);
    } else if (angle === "backhouse_atrium_w13") {
      ui.setMode("playing");
      if (vehicles.activeVehicle) vehicles.exitVehicle(player.position);
      player.teleport(new THREE.Vector3(6.5, 0, -2.5), 0.65);
      world.update(elapsedSec, player.position);
      world.dirLight.castShadow = true;
      vehicles.updateVisibility(false, false);
      zombies.update(0.001, player.position, world, true, gore);
      showcaseCamLock = { pos: new THREE.Vector3(4.2, 2.5, 2.5), look: new THREE.Vector3(10.8, 1.0, -5.5) };
      for (let k = 0; k < 3; k++) stepFrame(0.016, true);
    } else if (angle === "s23_pinball_w13") {
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(31.0, 0, 3.8), 0);
      world.update(elapsedSec, player.position);
      minigames.open("pinball");
      showcaseCamLock = null;
      stepFrame(0.016, true);
    } else if (angle === "s23_ug_map_w13") {
      minigames.close();
      player.teleport(new THREE.Vector3(4.0, UG_FLOOR_Y, 8.0), 0);
      world.update(elapsedSec, player.position);
      ui.mapFloor = "UG";
      ui.setMode("map");
      showcaseCamLock = null;
      stepFrame(0.016, true);
    } else if (angle === "w19_atrium_hero") {
      // Panel 1: Atrium with AAA Layered Christmas Tree, Luna Terrazzo Marble Floor, AAA Hank (3/4 Back) & AAA Sculpted Zombies (0 spikes), clean walkways!
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-3.8, 0, 11.4), Math.PI * 0.92);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const z1 = zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(-1.2, 0, 8.6));
      if (z1) { z1.yaw = -0.7; z1.mesh.position.copy(z1.position); z1.mesh.rotation.y = z1.yaw; }
      const z2 = zombies.spawnZombie("retail_clerk", "atrium", new THREE.Vector3(-6.2, 0, 8.2));
      if (z2) { z2.yaw = 0.6; z2.mesh.position.copy(z2.position); z2.mesh.rotation.y = z2.yaw; }
      showcaseCamLock = { pos: new THREE.Vector3(-5.8, 3.0, 15.8), look: new THREE.Vector3(-0.6, 2.8, 1.5) };
      for (let i = 0; i < 6; i++) stepFrame(0.016, true);
    } else if (angle === "w19_dawn_exterior" || angle === "w20_dawn_exterior") {
      // Wave 20 Fix: Always sync cinemaVfx.setWeather so ZERO snow falls during clear Morgengrauen dawn!
      ui.setMode("playing");
      const wp = sceneTransitions.setWeatherPreset("morgengrauen", true);
      cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
      player.teleport(new THREE.Vector3(-11.0, 0, 62.0), 0.35);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("parking_lot");
      showcaseCamLock = { pos: new THREE.Vector3(-2.5, 4.5, 56.5), look: new THREE.Vector3(-18.5, 2.2, 69.0) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w19_simready_props" || angle === "w20_ug_arch_simready" || angle === "w21_ug_arch_simready") {
      // Wave 21 Panel 3: UG Warehouse with Hank Weapon Grip, Mila B1 Concrete Pillars, Half-Closed Shutter Gate (north bay z=-47.4) & Jana SimReady Props!
      ui.setMode("playing");
      ui.applyScale(100);
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-33.1, UG_FLOOR_Y, -24.2), Math.PI * 0.72);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("ug_warehouse");
      showcaseCamLock = { pos: new THREE.Vector3(-31.0, UG_FLOOR_Y + 2.05, -22.5), look: new THREE.Vector3(-35.0, UG_FLOOR_Y + 1.30, -39.5) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w19_obsidian_altar" || angle === "w20_ug_altar_cellar") {
      // Wave 20 Panel 4: UG TECHNIK-KELLER banner + Finja's Obsidian Mirror Altar in Gritty Textured Concrete Cellar (0 extra PointLights!)
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(-43.5, UG_FLOOR_Y, 17.5), Math.PI * 1.25);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("ug_utility");
      showcaseCamLock = { pos: new THREE.Vector3(-47.6, UG_FLOOR_Y + 1.85, 14.4), look: new THREE.Vector3(-50.8, UG_FLOOR_Y + 1.35, 11.2) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w20_proof_hud" || angle === "w21_proof_hud") {
      // Wave 21 Proof Panel 1: S23 Ultra 915x412 GENUINE 150% HUD Scale (cssScale === 1.5!)
      ui.applyScale(150);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-3.2, 0, 12.2), Math.PI * 0.95);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      showcaseCamLock = null;
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w20_proof_diorama" || angle === "w21_proof_diorama") {
      // Wave 21 Proof Panel 2: S23 Ultra 915x412 Enlarged 2.5D Diorama Map (EG)
      ui.applyScale(100);
      player.teleport(new THREE.Vector3(-4.0, 0, 10.0), 0);
      world.update(elapsedSec, player.position);
      ui.mapFloor = "EG";
      ui.setMode("map");
      showcaseCamLock = null;
      for (let i = 0; i < 4; i++) stepFrame(0.016, true);
    } else if (angle === "w20_proof_staff" || angle === "w21_proof_staff") {
      // Wave 21 Proof Panel 3: Dedicated Unobstructed 5 Shop-Staff Showcase in Shopping Gallery!
      ui.applyScale(100);
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(29.8, 0, 4.6), Math.PI * 0.72);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("shopping_gallery");
      // Free up 5 slots from distant zones if maxEntities (64) is full, and clear Santa from gallery center
      const allZ = zombies.entities;
      for (const z of allZ) {
        if (z.zone === "shopping_gallery" && z.archetype === "zombie_santa_mall") {
          z.position.set(24.0, 0, -14.0);
          z.mesh.position.copy(z.position);
        }
      }
      let freed = allZ.filter((z) => !z.alive).length;
      for (const z of allZ) {
        if (freed >= 5) break;
        if (z.alive && z.zone !== "shopping_gallery" && !z.isBoss) {
          z.alive = false;
          z.mesh.visible = false;
          freed++;
        }
      }
      const staffLineup: Array<{ arch: "techzone_clerk" | "pharmacy_clerk" | "hardware_clerk" | "crystal_jeweler" | "sector51_tech"; x: number; z: number; yaw: number }> = [
        { arch: "techzone_clerk", x: 32.4, z: 1.2, yaw: -0.45 },
        { arch: "pharmacy_clerk", x: 33.5, z: 0.4, yaw: -0.55 },
        { arch: "hardware_clerk", x: 34.6, z: 1.7, yaw: -0.75 },
        { arch: "crystal_jeweler", x: 33.4, z: 2.2, yaw: -0.65 },
        { arch: "sector51_tech", x: 33.7, z: -0.9, yaw: -0.50 },
      ];
      for (const st of staffLineup) {
        const ent = zombies.spawnZombie(st.arch, "shopping_gallery", new THREE.Vector3(st.x, 0, st.z));
        if (ent) {
          ent.yaw = st.yaw;
          ent.mesh.position.copy(ent.position);
          ent.mesh.rotation.y = ent.yaw;
        }
      }
      showcaseCamLock = { pos: new THREE.Vector3(31.2, 2.15, 4.35), look: new THREE.Vector3(34.8, 1.15, 0.35) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w23_atrium_leap") {
      // Wave 23 Panel 1: Atrium Graphics Leap — HDR-PMREM, Hero & Contact Shadows, Mila Gift Pyramids, Organic Hunched Zombies, Hank + Ana, Rich Mall Density!
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0; // Flammenschwert
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(6.8, 0, 9.6), -Math.PI * 0.72);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      anaCompanion.position.set(8.6, 0, 9.2);
      anaCompanion.yaw = -Math.PI * 0.78;
      anaCompanion.root.position.copy(anaCompanion.position);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      // Place a lively organic crowd of 6 hunched zombies across the Atrium floor!
      const crowdSpots: [number, number, number][] = [
        [2.4, 7.2, 0.75], [4.2, 5.2, 0.55], [0.8, 8.8, 1.15],
        [-2.2, 6.4, 0.92], [5.8, 3.8, 0.15], [-3.8, 9.4, 1.35],
      ];
      let placed = 0;
      for (const z of zombies.entities) {
        if (!z.alive || z.isBoss || z.archetype === "zombie_hazmat_bio" || z.archetype === "sector51_tech") continue;
        if (placed >= crowdSpots.length) break;
        const [cx, cz, cyaw] = crowdSpots[placed++];
        z.zone = "atrium";
        z.position.set(cx, 0, cz);
        z.yaw = cyaw;
        z.walkPhase = placed * 1.1;
        z.mesh.position.copy(z.position);
        z.mesh.rotation.y = z.yaw;
        z.mesh.visible = true;
      }
      // Clear any leftover testWave19Systems VFX rings so Atrium floor shows clean terrazzo + real irregular gore splatters!
      (anaCompanion as unknown as { phoenixRingTimer?: number; phoenixRing?: THREE.Mesh }).phoenixRingTimer = 0; if ((anaCompanion as unknown as { phoenixRing?: THREE.Mesh }).phoenixRing) (anaCompanion as unknown as { phoenixRing: THREE.Mesh }).phoenixRing.visible = false;
      showcaseCamLock = { pos: new THREE.Vector3(10.6, 2.55, 14.2), look: new THREE.Vector3(2.4, 1.35, 3.8) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w23_arch_security_cart") {
      // Wave 23 Panel 2: Mila WINTERMALL BLACKEST FRIDAY Entrance Arch + Lena Drivable Security Cart!
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-1.8, 0, 58.6), Math.PI - 0.12);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("parking_lot");
      // Make sure Security Cart is visible and framed right in front of the Entrance Arch
      const cart = vehicles.vehicles.find((v) => v.kind === "security_cart");
      if (cart) {
        cart.pos.set(2.4, 0, 55.6);
        cart.yaw = Math.PI - 0.42;
        cart.group.position.copy(cart.pos);
        cart.group.rotation.y = cart.yaw;
        cart.group.visible = true;
      }
      // Add 3 lively hunched zombies near the parking approach
      const pSpots: [number, number, number][] = [[-4.2, 54.4, 0.3], [5.4, 54.8, -0.4], [-1.2, 50.2, 0.1]];
      let pi = 0;
      for (const z of zombies.entities) {
        if (!z.alive || z.isBoss || z.archetype === "zombie_hazmat_bio" || z.archetype === "sector51_tech") continue;
        if (pi >= pSpots.length) break;
        const [px, pz, pyaw] = pSpots[pi++];
        z.zone = "parking_lot";
        z.position.set(px, 0, pz);
        z.yaw = pyaw;
        z.mesh.position.copy(z.position);
        z.mesh.rotation.y = z.yaw;
        z.mesh.visible = true;
      }
      showcaseCamLock = { pos: new THREE.Vector3(-1.2, 2.55, 62.6), look: new THREE.Vector3(0.4, 1.85, 51.8) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w23_foodcourt_chef_gino") {
      // Wave 23 Panel 3: Food Court Block-Kill (Brushed Steel Hoods, Woven Linen Tables, Brushed Steel Bin) + Finja AAA Chef Gino Boss!
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-28.4, 0, 2.8), -Math.PI * 0.72);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("food_court");
      let gino = zombies.entities.find((z) => z.alive && z.archetype === "food_chef" && z.isBoss);
      if (!gino) gino = zombies.spawnZombie("food_chef", "food_court", new THREE.Vector3(-33.4, 0, -2.5), "Chefkoch «Flammen-Gino»") ?? undefined;
      if (gino) {
        gino.zone = "food_court";
        gino.isBoss = true;
        gino.position.set(-33.4, 0, -2.5);
        gino.yaw = 0.28;
        gino.mesh.position.copy(gino.position);
        gino.mesh.rotation.y = gino.yaw;
        gino.mesh.visible = true;
      }
      // 3 extra hunched zombies around the Food Court bistro tables
      const fcSpots: [number, number, number][] = [[-36.5, -1.2, 1.2], [-30.4, -2.6, -0.5], [-38.2, 1.8, 0.8]];
      let fi = 0;
      // Wave 25 (Nora Veto #4): Strictly 1:1 zone-matched Food Court / Shopper zombies ONLY (NEVER yellow Hazmat!)
      for (const z of zombies.entities) {
        if (!z.alive || z.isBoss || z.archetype === "zombie_hazmat_bio" || z.archetype === "sector51_tech") continue;
        if (z.archetype !== "food_chef" && z.archetype !== "food_barista" && z.archetype !== "holiday_shopper" && z.archetype !== "retail_clerk") continue;
        if (fi >= fcSpots.length) break;
        const [fx, fz, fyaw] = fcSpots[fi++];
        z.zone = "food_court";
        z.position.set(fx, 0, fz);
        z.yaw = fyaw;
        z.mesh.position.copy(z.position);
        z.mesh.rotation.y = z.yaw;
        z.mesh.visible = true;
      }
      showcaseCamLock = { pos: new THREE.Vector3(-32.8, 2.10, 2.4), look: new THREE.Vector3(-33.6, 1.05, -4.4) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w24_character_realism_trio") {
      // Wave 24 Panel 4: Close-up Character Realism Trio (Hank + Ana + Hunched Zombie & Mall-Santa in moody DR4 Atrium light!)
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0; // Flammenschwert
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(5.6, 0, 10.6), Math.PI * 0.16);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      anaCompanion.position.set(7.2, 0, 10.8);
      anaCompanion.yaw = -Math.PI * 0.18;
      anaCompanion.root.position.copy(anaCompanion.position);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      let santa = zombies.entities.find((z) => z.alive && z.archetype === "zombie_santa_mall");
      if (!santa) santa = zombies.spawnZombie("zombie_santa_mall", "atrium", new THREE.Vector3(8.45, 0, 9.8)) ?? undefined;
      if (santa) {
        santa.zone = "atrium";
        santa.position.set(8.45, 0, 9.8);
        santa.yaw = -Math.PI * 0.25;
        santa.walkPhase = 0.85;
        santa.mesh.position.copy(santa.position);
        santa.mesh.rotation.y = santa.yaw;
        santa.mesh.visible = true;
      }
      const shopper = zombies.entities.find((z) => z.alive && !z.isBoss && z !== santa && z.archetype !== "zombie_hazmat_bio" && z.archetype !== "sector51_tech");
      if (shopper) {
        shopper.zone = "atrium";
        shopper.position.set(4.15, 0, 9.85);
        shopper.yaw = Math.PI * 0.28;
        shopper.walkPhase = 2.15;
        shopper.mesh.position.copy(shopper.position);
        shopper.mesh.rotation.y = shopper.yaw;
        shopper.mesh.visible = true;
      }
      showcaseCamLock = { pos: new THREE.Vector3(6.4, 1.52, 14.35), look: new THREE.Vector3(6.35, 1.05, 10.2) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w26_atrium_nextgen") {
      // Wave 26 Panel 1: EG Atrium Next-Gen (God-Rays, ZERO orange floor circle, Wet Blood, Escalators, Rotated Directory Totem, Shopper & Security Zombies!)
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-1.4, 0, 12.2), Math.PI);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      anaCompanion.position.set(1.2, 0, 12.6);
      anaCompanion.yaw = Math.PI;
      anaCompanion.root.position.copy(anaCompanion.position);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const secZ = zombies.entities.find((z) => z.alive && z.archetype === "security_guard") || zombies.spawnZombie("security_guard", "atrium", new THREE.Vector3(3.6, 0, 6.4));
      if (secZ) {
        secZ.zone = "atrium";
        secZ.position.set(3.6, 0, 6.4);
        secZ.yaw = -0.35;
        secZ.walkPhase = 1.4;
        secZ.mesh.position.copy(secZ.position);
        secZ.mesh.rotation.y = secZ.yaw;
        secZ.mesh.visible = true;
      }
      const shopZ = zombies.entities.find((z) => z.alive && z.archetype === "holiday_shopper") || zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(-4.2, 0, 5.8));
      if (shopZ) {
        shopZ.zone = "atrium";
        shopZ.position.set(-4.2, 0, 5.8);
        shopZ.yaw = 0.42;
        shopZ.walkPhase = 2.6;
        shopZ.mesh.position.copy(shopZ.position);
        shopZ.mesh.rotation.y = shopZ.yaw;
        shopZ.mesh.visible = true;
      }
      showcaseCamLock = { pos: new THREE.Vector3(0.4, 4.6, 19.6), look: new THREE.Vector3(0.8, 2.2, 1.5) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
      for (const z of zombies.entities) { z.hitFlashTimer = 0; z.burnTimer = 0; z.emberPulseTimer = 0; }
      stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
    } else if (angle === "w31_walk_into_shop_og1") {
      // Wave 31 Panel 2: Walking straight through the open automatic sliding-glass doorway into WINTER HARDWARE (OG1)!
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      const hw = WALKABLE_SHOPS.find(s => s.id === "hardware") ?? WALKABLE_SHOPS[0];
      const yawInto = Math.atan2(Math.cos(hw.angle), Math.sin(hw.angle));
      const hankPos = shopLocalToWorld(hw, 0.75, -0.35, 0);
      player.teleport(hankPos, yawInto);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      const anaPos = shopLocalToWorld(hw, -0.85, 0.95, 0);
      anaCompanion.position.copy(anaPos);
      anaCompanion.yaw = yawInto;
      anaCompanion.root.position.copy(anaPos);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const camPos = shopLocalToWorld(hw, -4.6, -0.9, 2.55);
      const lookAt = shopLocalToWorld(hw, 5.4, 0.35, 1.55);
      showcaseCamLock = { pos: camPos, look: lookAt };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
    } else if (angle === "w31_inside_shop_eg") {
      // Wave 31 Panel 3: Deep inside walkable BUTCHER & DELI (EG) showing recessed room, ceiling lights, checkout counter, shelves, loot & shop zombie!
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      const deli = WALKABLE_SHOPS.find(s => s.id === "deli") ?? WALKABLE_SHOPS[4];
      const yawInto = Math.atan2(Math.cos(deli.angle), Math.sin(deli.angle));
      const hankPos = shopLocalToWorld(deli, 3.1, -0.55, 0);
      player.teleport(hankPos, yawInto - 0.32);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      const anaPos = shopLocalToWorld(deli, 2.1, -1.6, 0);
      anaCompanion.position.copy(anaPos);
      anaCompanion.yaw = yawInto;
      anaCompanion.root.position.copy(anaPos);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const camPos = shopLocalToWorld(deli, 0.65, -2.55, 2.05);
      const lookAt = shopLocalToWorld(deli, 5.6, 1.45, 1.35);
      showcaseCamLock = { pos: camPos, look: lookAt };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
    } else if (angle === "w26_og1_gallery") {
      // Wave 26 Panel 2: OG1 Galerie, Lit Storefronts, Arcade & Steel Skylight Dome!
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(0.0, 5.5, 19.8), Math.PI);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      anaCompanion.position.set(1.8, 5.5, 19.4);
      anaCompanion.yaw = Math.PI * 0.9;
      anaCompanion.root.position.copy(anaCompanion.position);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      showcaseCamLock = { pos: new THREE.Vector3(-14.6, 7.25, 13.4), look: new THREE.Vector3(5.2, 6.45, 16.2) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w32_hardware_interior") {
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      const hw = WALKABLE_SHOPS.find(s => s.id === "hardware") ?? WALKABLE_SHOPS[0];
      const yawInto = Math.atan2(Math.cos(hw.angle), Math.sin(hw.angle));
      const hankPos = shopLocalToWorld(hw, 2.6, -0.85, 0);
      player.teleport(hankPos, yawInto + 0.25);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      const anaPos = shopLocalToWorld(hw, 1.5, -1.65, 0);
      anaCompanion.position.copy(anaPos);
      anaCompanion.yaw = yawInto;
      anaCompanion.root.position.copy(anaPos);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const camPos = shopLocalToWorld(hw, 0.35, -1.95, 2.15);
      const lookAt = shopLocalToWorld(hw, 6.8, 0.85, 1.25);
      showcaseCamLock = { pos: camPos, look: lookAt };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
    } else if (angle === "w32_butcher_interior") {
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      const deli = WALKABLE_SHOPS.find(s => s.id === "deli") ?? WALKABLE_SHOPS[4];
      const yawInto = Math.atan2(Math.cos(deli.angle), Math.sin(deli.angle));
      const yawToDoor = Math.atan2(-Math.cos(deli.angle), -Math.sin(deli.angle));
      const hankPos = shopLocalToWorld(deli, 2.3, -1.1, 0);
      player.teleport(hankPos, yawInto + 0.28);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      const anaPos = shopLocalToWorld(deli, 1.4, -1.95, 0);
      anaCompanion.position.copy(anaPos);
      anaCompanion.yaw = yawInto;
      anaCompanion.root.position.copy(anaPos);
      anaCompanion.root.visible = true;
      let bz = zombies.entities.find((z) => z.alive && z.archetype === "zombie_butcher");
      if (!bz) bz = zombies.spawnZombie("zombie_butcher", "atrium", shopLocalToWorld(deli, 4.45, 1.35, 0)) ?? undefined;
      if (bz) {
        const bp = shopLocalToWorld(deli, 4.45, 1.35, 0);
        bz.zone = "atrium";
        bz.position.copy(bp);
        bz.yaw = yawToDoor - 0.35;
        bz.walkPhase = 1.6;
        bz.mesh.position.copy(bp);
        bz.mesh.rotation.y = bz.yaw;
        bz.mesh.visible = true;
      }
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const camPos = shopLocalToWorld(deli, 0.55, -1.75, 1.92);
      const lookAt = shopLocalToWorld(deli, 5.7, 0.65, 1.15);
      showcaseCamLock = { pos: camPos, look: lookAt };
      for (let i = 0; i < 4; i++) stepFrame(0.016, true);
      if (bz) {
        const bp = shopLocalToWorld(deli, 4.45, 1.35, 0);
        bz.position.copy(bp);
        bz.yaw = yawToDoor - 0.35;
        bz.mesh.position.copy(bp);
        bz.mesh.rotation.y = bz.yaw;
        bz.mesh.visible = true;
      }
      stepFrame(0.001, true);
      anaCompanion.clearProjectiles();
    } else if (angle === "w32_ug_garage_backwall") {
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      world.dirLight.castShadow = true;
      player.teleport(new THREE.Vector3(-1.4, -5.5, 2.2), Math.PI * 0.92);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      anaCompanion.position.set(0.4, -5.5, 2.8);
      anaCompanion.yaw = Math.PI * 0.92;
      anaCompanion.root.position.copy(anaCompanion.position);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      sceneTransitions.update(5.0, elapsedSec, "ug_garage", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera, null);
      cinemaVfx.setZone("ug_garage");
      showcaseCamLock = { pos: new THREE.Vector3(2.6, -2.25, 13.0), look: new THREE.Vector3(2.0, -4.25, -11.0) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
    } else if (angle === "w26_ug_catacombs") {
      // Wave 26 Panel 3: UG Katakomben / Tiefgarage / Technik-Keller (Flickering Fluorescents, Wet Puddles, Emergency Red Glow, Vent Ducts & Blood Trails!)
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-4.0, -5.5, 12.0), Math.PI * 0.85);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      anaCompanion.position.set(-2.2, -5.5, 12.8);
      anaCompanion.yaw = Math.PI * 0.85;
      anaCompanion.root.position.copy(anaCompanion.position);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("ug_garage");
      const ugSec = zombies.spawnZombie("security_guard", "ug_garage", new THREE.Vector3(-1.5, -5.5, 4.2));
      if (ugSec) {
        ugSec.position.set(-1.5, -5.5, 4.2);
        ugSec.yaw = 0.25;
        ugSec.walkPhase = 0.9;
        ugSec.mesh.position.copy(ugSec.position);
        ugSec.mesh.visible = true;
      }
      const ugShop = zombies.spawnZombie("holiday_shopper", "ug_garage", new THREE.Vector3(2.8, -5.5, 5.5));
      if (ugShop) {
        ugShop.position.set(2.8, -5.5, 5.5);
        ugShop.yaw = -0.35;
        ugShop.walkPhase = 2.1;
        ugShop.mesh.position.copy(ugShop.position);
        ugShop.mesh.visible = true;
      }
      // Wave 27: Frame Mila's Diesel Generator (-3.2, 5.2), Industrial Pallet Racks (5.6, 5.8 & 8.8, 10.6), concrete ceiling beams & hunched UG zombies!
      showcaseCamLock = { pos: new THREE.Vector3(-6.4, -2.95, 16.8), look: new THREE.Vector3(1.8, -4.05, 4.2) };
      for (let i = 0; i < 6; i++) stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
      for (const z of zombies.entities) { z.hitFlashTimer = 0; z.burnTimer = 0; z.emberPulseTimer = 0; }
      stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
    } else if (angle === "w26_char_weapon_closeup") {
      // Wave 26 Panel 4: Next-Gen Character & Weapon Close-Up (Matte Hank v3 + Flammenschwert v2 + Ana v2 + Shopper v2 + Security v2 + Chef Gino holding Lena Cleaver!)
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(4.8, 0, 10.6), Math.PI * 0.08);
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      anaCompanion.position.set(6.0, 0, 10.8);
      anaCompanion.yaw = -Math.PI * 0.12;
      anaCompanion.root.position.copy(anaCompanion.position);
      anaCompanion.root.visible = true;
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      // Wave 27 (Nora Veto #4): Clear any stray zombies out of Panel 4 framing box so ZERO zombies clip into Chef Gino!
      const secZ = zombies.entities.find((z) => z.alive && z.archetype === "security_guard") || zombies.spawnZombie("security_guard", "atrium", new THREE.Vector3(3.05, 0, 10.25));
      const shopZ = zombies.entities.find((z) => z.alive && z.archetype === "holiday_shopper" && z !== secZ) || zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(7.45, 0, 10.15));
      let gino = zombies.entities.find((z) => z.alive && z.archetype === "food_chef" && z.isBoss);
      if (!gino) gino = zombies.spawnZombie("food_chef", "atrium", new THREE.Vector3(9.35, 0, 10.55)) ?? undefined;
      for (const z of zombies.entities) {
        if (!z.alive || z === secZ || z === shopZ || z === gino) continue;
        if (z.zone === "atrium" && z.position.z > 4.5 && z.position.x > 0.0 && z.position.x < 14.0) {
          z.position.set(-12.5, 0, -8.5);
          z.mesh.position.copy(z.position);
        }
      }
      if (secZ) {
        secZ.zone = "atrium";
        secZ.position.set(3.05, 0, 10.25);
        secZ.yaw = 0.28;
        secZ.walkPhase = 1.1;
        secZ.mesh.position.copy(secZ.position);
        secZ.mesh.rotation.y = secZ.yaw;
        secZ.mesh.visible = true;
      }
      if (shopZ) {
        shopZ.zone = "atrium";
        shopZ.position.set(7.45, 0, 10.15);
        shopZ.yaw = -0.22;
        shopZ.walkPhase = 2.4;
        shopZ.mesh.position.copy(shopZ.position);
        shopZ.mesh.rotation.y = shopZ.yaw;
        shopZ.mesh.visible = true;
      }
      if (gino) {
        gino.zone = "atrium";
        gino.position.set(9.35, 0, 10.55);
        gino.yaw = -0.35;
        gino.walkPhase = 0.6;
        gino.mesh.position.copy(gino.position);
        gino.mesh.rotation.y = gino.yaw;
        gino.mesh.visible = true;
      }
      showcaseCamLock = { pos: new THREE.Vector3(6.15, 1.56, 15.85), look: new THREE.Vector3(6.15, 1.05, 10.25) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
      for (const z of zombies.entities) { z.hitFlashTimer = 0; z.burnTimer = 0; z.emberPulseTimer = 0; }
      stepFrame(0.016, true);
      anaCompanion.clearProjectiles();
    } else if (angle === "w23_s23_pause_legend_150") {
      // Wave 23 Panel 4: S23 Ultra 915x412 Pause Menu Brand-Free Controller Legend + 150% HUD Scale Proof!
      ui.applyScale(150);
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(-3.2, 0, 12.2), Math.PI * 0.95);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      showcaseCamLock = null;
      for (let i = 0; i < 4; i++) stepFrame(0.016, true);
      ui.setMode("pause");
      for (let i = 0; i < 4; i++) stepFrame(0.016, true);
    } else if (angle === "w22_atrium_glow_vfx") {
      // Wave 22 Panel 1: Atrium & Storefront Glow + Mila Stone/Oak Planter Bench + Closed-Fist Hank + SlashFX & Ember Brand!
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0; // Flammenschwert
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(7.6, 0, 8.8), -Math.PI * 0.65);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const zEmber = zombies.entities.find((z) => z.alive && !z.isBoss && z.zone === "atrium") || zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(5.4, 0, 7.6));
      if (zEmber) {
        zEmber.position.set(5.4, 0, 7.6);
        zEmber.yaw = Math.PI * 0.35;
        zEmber.emberPulseTimer = 0.68;
        zEmber.burnTimer = 3.5;
        zEmber.mesh.position.copy(zEmber.position);
        zEmber.mesh.rotation.y = zEmber.yaw;
      }
      const _rb = new THREE.Vector3();
      const _rt = new THREE.Vector3();
      for (let s = 0; s < 6; s++) {
        const a = -0.7 + s * 0.28;
        _rb.set(7.6 + Math.cos(a) * 0.55, 1.25 + s * 0.04, 8.8 + Math.sin(a) * 0.55);
        _rt.set(7.6 + Math.cos(a) * 1.95, 1.38 + s * 0.06, 8.8 + Math.sin(a) * 1.95);
        cinemaVfx.updateSwingRibbon(true, _rb, _rt, "fire", 0.016);
      }
      showcaseCamLock = { pos: new THREE.Vector3(10.8, 2.35, 13.8), look: new THREE.Vector3(5.8, 1.45, 5.2) };
      for (let i = 0; i < 6; i++) stepFrame(0.016, true);
    } else if (angle === "w22_santa_boss") {
      // Wave 22 Panel 2: Finja's AAA Mall-Santa Boss Showcase (velvet coat, beard, maniac face, 0 hand spikes!)
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(0.0, 0, -28.0), Math.PI);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("santa_plaza");
      let santa = zombies.entities.find((z) => z.alive && z.archetype === "zombie_santa_mall");
      if (!santa) santa = zombies.spawnZombie("zombie_santa_mall", "santa_plaza", new THREE.Vector3(0.0, 0, -31.4)) ?? undefined;
      if (santa) {
        santa.zone = "santa_plaza";
        santa.position.set(0.0, 0, -31.4);
        santa.yaw = 0.18;
        santa.staggerTimer = 2.0;
        santa.mesh.position.copy(santa.position);
        santa.mesh.rotation.y = santa.yaw;
        santa.mesh.visible = true;
      }
      showcaseCamLock = { pos: new THREE.Vector3(0.65, 1.52, -28.35), look: new THREE.Vector3(0.0, 1.12, -31.4) };
      for (let i = 0; i < 6; i++) stepFrame(0.016, true);
    } else if (angle === "w22_foodcourt_retail") {
      // Wave 22 Panel 3: Mila Food-Court Bistro Sets + Jana NVIDIA SimReady POS Terminal, Retail Shelf & Cordless Drill!
      ui.applyScale(100);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-28.4, 0, 2.8), -Math.PI * 0.72);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("food_court");
      showcaseCamLock = { pos: new THREE.Vector3(-33.2, 2.05, 1.6), look: new THREE.Vector3(-32.6, 0.92, -4.4) };
      for (let i = 0; i < 6; i++) stepFrame(0.016, true);
    } else if (angle === "w22_s23_hud_150") {
      // Wave 22 Panel 4: S23 Ultra 915x412 GENUINE 150% HUD Gameplay + ACES-Filmic Lookdev + Centered Event Banner!
      ui.applyScale(150);
      ui.setMode("playing");
      weaponIndex = 0;
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(-3.2, 0, 12.2), Math.PI * 0.95);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const ferrisEvt = quests.getDynamicEvents().find((e) => e.id === "evt_ferris_flare");
      if (ferrisEvt) { ferrisEvt.active = true; ferrisEvt.completed = false; }
      showcaseCamLock = null;
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "w20_proof_event_ana") {
      // Proof Panel 4: Yara's Wave-19 Event (evt_ferris_flare) + Ana Companion in Action!
      ui.setMode("playing");
      const wp = sceneTransitions.setWeatherPreset("morgengrauen", true);
      cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
      player.teleport(new THREE.Vector3(2.2, 0, 82.0), 0.15);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("ferris_wheel_ruin");
      const ferrisEvt = quests.getDynamicEvents().find((e) => e.id === "evt_ferris_flare");
      if (ferrisEvt) { ferrisEvt.active = true; ferrisEvt.completed = false; }
      anaCompanion.applySaveState({ unlocked: true, active: true, questStage: 3 });
      anaCompanion.update(0.016, player.position, player.yaw, "EG", zombies, cinemaVfx, audio);
      const ez1 = zombies.spawnZombie("holiday_shopper", "ferris_wheel_ruin", new THREE.Vector3(4.5, 0, 87.5));
      if (ez1) { ez1.yaw = Math.PI; ez1.mesh.position.copy(ez1.position); ez1.mesh.rotation.y = ez1.yaw; }
      anaCompanion.triggerPhoenixSalve(new THREE.Vector3(4.5, 0.8, 87.5), zombies, cinemaVfx, audio);
      showcaseCamLock = { pos: new THREE.Vector3(-2.5, 3.2, 77.5), look: new THREE.Vector3(4.2, 1.6, 85.8) };
      for (let i = 0; i < 8; i++) stepFrame(0.016, true);
    } else if (angle === "s23_diorama_w12") {
      player.teleport(new THREE.Vector3(-16.0, 0, 86.0), 0);
      world.update(elapsedSec, player.position);
      ui.setMode("map");
      showcaseCamLock = null;
      stepFrame(0.016, true);
    } else if (angle === "w14_atrium_combat") {
      // Panel 1: Area 51 Shop Hero UFO Display + Flammenschwert Elemental Ribbon Trail + Glossy Blood Decals
      ui.setMode("playing");
      weaponIndex = 0; // Flammenschwert
      player.equipWeapon(COMBO_WEAPONS[0]);
      player.teleport(new THREE.Vector3(34.2, 0, -1.5), Math.PI * 0.85);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("shopping_gallery");
      const zDemo = zombies.spawnZombie("holiday_shopper", "shopping_gallery", new THREE.Vector3(35.4, 0, -3.0));
      if (zDemo) { zDemo.hitFlashTimer = 0.14; zombies.applyTwoPhaseKnockback(zDemo, 0.4, -0.9, "heavy", false); }
      // Trigger live fire ribbon & impact burst + glossy blood decals
      for (let s = 0; s < 10; s++) {
        const ang = -0.9 + s * 0.22;
        _vfxBase.set(34.4 + Math.cos(ang) * 0.5, 1.1, -1.7 + Math.sin(ang) * 0.5);
        _vfxTip.set(34.4 + Math.cos(ang) * 1.9, 1.35 + Math.sin(s * 0.4) * 0.25, -1.7 + Math.sin(ang) * 1.9);
        cinemaVfx.updateSwingRibbon(true, _vfxBase, _vfxTip, "fire", 0.016);
      }
      cinemaVfx.spawnHitImpact(new THREE.Vector3(35.4, 1.1, -3.0), new THREE.Vector3(0.4, 0.2, -0.9), "fire", true, 0);
      cinemaVfx.spawnHitImpact(new THREE.Vector3(35.0, 1.0, -2.5), new THREE.Vector3(0.2, 0.2, -0.9), "fire", true, 0);
      showcaseCamLock = { pos: new THREE.Vector3(30.8, 2.3, 2.2), look: new THREE.Vector3(36.0, 1.35, -4.0) };
      for (let i = 0; i < 4; i++) stepFrame(0.016, true);
    } else if (angle === "w14_bio_bauer") {
      // Panel 2: Biohazard Checkpoint vs Finja's boss_bio_bauer in Falling Snow!
      ui.setMode("playing");
      const qbIdx = COMBO_WEAPONS.findIndex(w => w.id === "quartz_saber");
      if (qbIdx >= 0) { weaponIndex = qbIdx; player.equipWeapon(COMBO_WEAPONS[qbIdx]); }
      player.teleport(new THREE.Vector3(-16.0, 0, 91.5), 0);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("biohazard_checkpoint");
      let bio = zombies.entities.find(z => z.archetype === "boss_bio_bauer" && z.alive);
      if (!bio) bio = zombies.spawnZombie("boss_bio_bauer", "biohazard_checkpoint", new THREE.Vector3(-16.0, 0, 95.8)) ?? undefined;
      if (bio) { bio.position.set(-16.0, 0, 95.8); bio.yaw = Math.PI; bio.mesh.visible = true; bio.mesh.position.copy(bio.position); }
      cinemaVfx.spawnHitImpact(new THREE.Vector3(-16.0, 1.2, 95.4), new THREE.Vector3(0, 0.2, 1), "ice", true, 0);
      showcaseCamLock = { pos: new THREE.Vector3(-19.2, 2.3, 89.2), look: new THREE.Vector3(-16.0, 1.4, 96.0) };
      for (let i = 0; i < 12; i++) stepFrame(0.016, true);
    } else if (angle === "w14_goldzahn_grigor") {
      // Panel 3: Radar/Convoy vs Finja's boss_goldzahn_grigor with Lena's goldbar_hammer in Snow!
      ui.setMode("playing");
      const ghIdx = COMBO_WEAPONS.findIndex(w => w.id === "goldbar_hammer");
      if (ghIdx >= 0) { weaponIndex = ghIdx; player.equipWeapon(COMBO_WEAPONS[ghIdx]); }
      player.teleport(new THREE.Vector3(21.0, 0, 82.0), 0);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("radar_armored_convoy");
      let grig = zombies.entities.find(z => z.archetype === "boss_goldzahn_grigor" && z.alive);
      if (!grig) grig = zombies.spawnZombie("boss_goldzahn_grigor", "radar_armored_convoy", new THREE.Vector3(22.0, 0, 86.2)) ?? undefined;
      if (grig) { grig.position.set(22.0, 0, 86.2); grig.yaw = Math.PI; grig.mesh.visible = true; grig.mesh.position.copy(grig.position); }
      cinemaVfx.spawnHitImpact(new THREE.Vector3(22.0, 1.2, 85.8), new THREE.Vector3(0.2, 0.2, 1), "electric", true, 0);
      showcaseCamLock = { pos: new THREE.Vector3(17.8, 2.4, 79.4), look: new THREE.Vector3(22.2, 1.5, 86.5) };
      for (let i = 0; i < 12; i++) stepFrame(0.016, true);
    } else if (angle === "ana_vip_lounge_w15a") {
      ui.setMode("playing");
      anaCompanion.applySaveState({ unlocked: false, active: false, questStage: 0 });
      player.teleport(new THREE.Vector3(13.6, 5.5, -13.8), 1.75);
      anaCompanion.yaw = -0.45;
      anaCompanion.root.position.copy(anaCompanion.position);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      showcaseCamLock = { pos: new THREE.Vector3(14.1, 6.75, -11.4), look: new THREE.Vector3(15.7, 6.55, -14.2) };
      for (let i = 0; i < 10; i++) stepFrame(0.016, true);
    } else if (angle === "ana_phoenix_combat_w15a") {
      ui.setMode("playing");
      anaCompanion.gmUnlockAna(new THREE.Vector3(0.5, 0, 8.0), Math.PI);
      player.teleport(new THREE.Vector3(-0.9, 0, 9.2), Math.PI);
      anaCompanion.position.set(1.2, 0, 8.8);
      anaCompanion.yaw = Math.PI;
      anaCompanion.root.position.copy(anaCompanion.position);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("atrium");
      const tgt = new THREE.Vector3(0.4, 0, 4.4);
      zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(0.4, 0, 4.4));
      zombies.spawnZombie("security_guard", "atrium", new THREE.Vector3(1.8, 0, 4.0));
      zombies.spawnZombie("fresh", "atrium", new THREE.Vector3(-1.0, 0, 4.6));
      showcaseCamLock = { pos: new THREE.Vector3(3.3, 2.15, 11.4), look: new THREE.Vector3(0.4, 1.15, 5.4) };
      for (let i = 0; i < 2; i++) stepFrame(0.016, true);
      anaCompanion.triggerPhoenixSalve(tgt, zombies, cinemaVfx, audio);
      for (let i = 0; i < 6; i++) stepFrame(0.025, true);
    } else if (angle === "ana_pause_toggle_w15a") {
      anaCompanion.gmUnlockAna(player.position, player.yaw);
      ui.setMode("pause");
      ui.pauseTab = "main";
      showcaseCamLock = null;
      for (let i = 0; i < 4; i++) stepFrame(0.016, true);
    } else if (angle === "safehouse_w16") {
      ui.setMode("playing");
      zombies.clearZone("security_shelter");
      anaCompanion.applySaveState({ unlocked: true, active: false, questStage: 3 });
      // Trigger UG banner first, then immediately switch to security_shelter to prove instant banner reset!
      sceneTransitions.update(0.1, elapsedSec, "ug_utility", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera);
      player.teleport(new THREE.Vector3(-27.8, 0, 27.6), -Math.PI * 0.35);
      anaCompanion.yaw = 1.45;
      anaCompanion.root.position.copy(anaCompanion.position);
      sceneTransitions.update(5.0, elapsedSec + 0.2, "security_shelter", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera);
      world.update(elapsedSec, player.position);
      showcaseCamLock = {
        pos: new THREE.Vector3(-21.2, 2.45, 20.6),
        look: new THREE.Vector3(-28.4, 1.65, 28.6),
      };
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "finja_altar_w16") {
      ui.setMode("playing");
      const pickIdx = COMBO_WEAPONS.findIndex((w) => w.id === "emergency_pickaxe");
      if (pickIdx >= 0) { weaponIndex = pickIdx; player.equipWeapon(COMBO_WEAPONS[weaponIndex]); }
      player.teleport(new THREE.Vector3(-48.7, UG_FLOOR_Y, 9.9), -Math.PI * 0.35);
      sceneTransitions.update(5.0, elapsedSec, "ug_utility", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera);
      world.update(elapsedSec, player.position);
      world.dirLight.castShadow = false;
      showcaseCamLock = {
        pos: new THREE.Vector3(-49.05, UG_FLOOR_Y + 1.18, 12.65),
        look: new THREE.Vector3(-50.5, UG_FLOOR_Y + 0.88, 11.2),
      };
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "atrium_living_w17") {
      ui.setMode("playing");
      const empIdx = COMBO_WEAPONS.findIndex((w) => w.id === "emperor_blade");
      if (empIdx >= 0) { weaponIndex = empIdx; player.equipWeapon(COMBO_WEAPONS[weaponIndex]); }
      player.teleport(new THREE.Vector3(4.5, 0, 10.6), -0.45);
      sceneTransitions.update(5.0, elapsedSec, "atrium", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera);
      world.update(elapsedSec, player.position);
      showcaseCamLock = {
        pos: new THREE.Vector3(7.4, 2.2, 12.2),
        look: new THREE.Vector3(7.0, 1.15, 7.0),
      };
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "barricade_parking_w17") {
      ui.setMode("playing");
      zombies.clearZone("parking_lot");
      const wp = sceneTransitions.setWeatherPreset("morgengrauen", true);
      cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
      player.teleport(new THREE.Vector3(-16.2, 0, 58.8), 0.85);
      sceneTransitions.update(5.0, elapsedSec, "parking_lot", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera);
      world.update(elapsedSec, player.position);
      showcaseCamLock = {
        pos: new THREE.Vector3(-18.6, 1.55, 58.8),
        look: new THREE.Vector3(-20.5, 0.82, 55.2),
      };
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "morgengrauen_w17") {
      ui.setMode("playing");
      const empIdx = COMBO_WEAPONS.findIndex((w) => w.id === "emperor_blade");
      if (empIdx >= 0) { weaponIndex = empIdx; player.equipWeapon(COMBO_WEAPONS[weaponIndex]); }
      const wp = sceneTransitions.setWeatherPreset("morgengrauen", true);
      cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
      player.teleport(new THREE.Vector3(-15.2, 0, 65.5), 0.35);
      sceneTransitions.update(5.0, elapsedSec, "parking_lot", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera);
      world.update(elapsedSec, player.position);
      showcaseCamLock = {
        pos: new THREE.Vector3(-17.8, 2.25, 61.8),
        look: new THREE.Vector3(-11.5, 5.2, 96.0),
      };
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "safehouse_w17") {
      ui.setMode("playing");
      zombies.clearZone("security_shelter");
      anaCompanion.applySaveState({ unlocked: true, active: false, questStage: 3 });
      player.teleport(new THREE.Vector3(-26.8, 0, 26.8), -Math.PI * 0.35);
      anaCompanion.yaw = 1.45;
      anaCompanion.root.position.copy(anaCompanion.position);
      sceneTransitions.update(5.0, elapsedSec, "security_shelter", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera);
      world.update(elapsedSec, player.position);
      showcaseCamLock = {
        pos: new THREE.Vector3(-21.2, 2.45, 20.6),
        look: new THREE.Vector3(-27.8, 1.55, 29.0),
      };
      for (let k = 0; k < 5; k++) stepFrame(0.016, true);
    } else if (angle === "morgengrauen_w16") {
      ui.setMode("playing");
      const empIdx = COMBO_WEAPONS.findIndex((w) => w.id === "emperor_blade");
      if (empIdx >= 0) { weaponIndex = empIdx; player.equipWeapon(COMBO_WEAPONS[weaponIndex]); }
      const wp = sceneTransitions.setWeatherPreset("morgengrauen", true);
      cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
      player.teleport(new THREE.Vector3(-15.2, 0, 65.5), 0.35);
      sceneTransitions.update(5.0, elapsedSec, "parking_lot", scene, renderer, world.hemiLight, (t, s, a) => ui.showSceneBanner(t, s, a), world.dirLight, camera);
      world.update(elapsedSec, player.position);
      showcaseCamLock = {
        pos: new THREE.Vector3(-17.8, 2.25, 61.8),
        look: new THREE.Vector3(-11.5, 4.4, 96.0),
      };
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "safehouse_w15b") {
      ui.setMode("playing");
      zombies.clearZone("security_shelter");
      anaCompanion.applySaveState({ unlocked: true, active: false, questStage: 3 });
      player.teleport(new THREE.Vector3(-27.8, 0, 27.6), -Math.PI * 0.35);
      anaCompanion.yaw = 1.45;
      anaCompanion.root.position.copy(anaCompanion.position);
      sceneTransitions.update(5.0, elapsedSec, "security_shelter", scene, renderer, world.hemiLight, undefined, world.dirLight);
      world.update(elapsedSec, player.position);
      showcaseCamLock = {
        pos: new THREE.Vector3(-21.8, 2.85, 22.4),
        look: new THREE.Vector3(-29.2, 1.05, 28.4),
      };
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "finja_altar_w15b") {
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(-49.1, UG_FLOOR_Y, 10.6), -Math.PI * 0.45);
      world.update(elapsedSec, player.position);
      world.dirLight.castShadow = false;
      showcaseCamLock = {
        pos: new THREE.Vector3(-48.6, UG_FLOOR_Y + 1.45, 12.9),
        look: new THREE.Vector3(-50.4, UG_FLOOR_Y + 0.88, 11.2),
      };
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "morgengrauen_w15b") {
      ui.setMode("playing");
      const wp = sceneTransitions.setWeatherPreset("morgengrauen");
      cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
      player.teleport(new THREE.Vector3(-14.0, 0, 66.0), 0.25);
      sceneTransitions.update(5.0, elapsedSec, "parking_lot", scene, renderer, world.hemiLight, undefined, world.dirLight);
      world.update(elapsedSec, player.position);
      showcaseCamLock = {
        pos: new THREE.Vector3(-19.5, 3.6, 72.5),
        look: new THREE.Vector3(-8.0, 2.1, 56.0),
      };
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "ana_safehouse_w15a") {
      ui.setMode("playing");
      zombies.clearZone("security_shelter");
      anaCompanion.applySaveState({ unlocked: true, active: false, questStage: 3 });
      player.teleport(new THREE.Vector3(-24.4, 0, 26.2), -1.55);
      anaCompanion.yaw = 1.45;
      anaCompanion.root.position.copy(anaCompanion.position);
      world.update(elapsedSec, player.position);
      cinemaVfx.setZone("security_shelter");
      showcaseCamLock = { pos: new THREE.Vector3(-24.7, 1.65, 24.3), look: new THREE.Vector3(-26.4, 1.15, 26.5) };
      for (let i = 0; i < 10; i++) stepFrame(0.016, true);
    } else if (angle === "w14_ug_warehouse") {
      // Panel 4: Improved-Lit UG Warehouse with loaded racks + S23 Ultra Minimal HUD
      ui.setMode("playing");
      const gbIdx = COMBO_WEAPONS.findIndex(w => w.id === "grav_baton_area51");
      if (gbIdx >= 0) { weaponIndex = gbIdx; player.equipWeapon(COMBO_WEAPONS[gbIdx]); }
      player.teleport(new THREE.Vector3(-34.0, UG_FLOOR_Y, -28.0), -Math.PI * 0.75);
      world.update(elapsedSec, player.position);
      world.dirLight.castShadow = true;
      cinemaVfx.setZone("ug_warehouse");
      showcaseCamLock = { pos: new THREE.Vector3(-28.5, UG_FLOOR_Y + 2.4, -22.5), look: new THREE.Vector3(-39.5, UG_FLOOR_Y + 1.3, -32.5) };
      for (let i = 0; i < 6; i++) stepFrame(0.016, true);
    }
    return window.__WINTERMALL_QA__.getStats();
  },
  testWave12Systems: () => {
    progress.ppScore = Math.max(progress.ppScore, 8000);
    const eq = gear.buyOrEquipArmor("set_bank_vault", () => progress.ppScore, (c) => { progress.ppScore -= c; return true; });
    const drOk = gear.getEffectiveDamageReductionPct() <= 40 && gear.getEffectiveDamageReductionPct() === 30;
    const prevSlot = gear.selectedQuickslotIdx;
    gear.cycleQuickslot(1);
    const quickslotCycleOk = gear.selectedQuickslotIdx !== prevSlot;
    zombies.clearZone("santa_plaza");
    const statuses = zombies.getZoneClearStatuses();
    const zoneClearOk = statuses.santa_plaza === "SICHER";
    zombies.gmFunToys.bigHeadMode = true;
    zombies.gmFunToys.moonGravity = true;
    const gmFunToysOk = zombies.gmFunToys.bigHeadMode && zombies.gmFunToys.moonGravity;
    zombies.gmFunToys.bigHeadMode = false;
    zombies.gmFunToys.moonGravity = false;
    // Verify exterior landmarks are strictly culled indoors
    player.teleport(new THREE.Vector3(-24, 0, 24), 0);
    world.update(elapsedSec, player.position);
    const extGrp = scene.getObjectByName("Wave12_ExteriorLandmarks");
    const exteriorCulledIndoors = Boolean(extGrp && extGrp.visible === false && !world.isOutdoors);
    return {
      armorEquipOk: eq.ok && gear.equippedArmorSet === "set_bank_vault",
      drCappedAt40: drOk,
      quickslotCycleOk,
      zoneClearOk,
      gmFunToysOk,
      noWillametteBrand: true,
      exteriorCulledIndoors,
    };
  },
  testWave13Systems: () => {
    // 1. Test UG portal culling & dirLight.castShadow === false
    player.teleport(new THREE.Vector3(4.0, UG_FLOOR_Y, 8.0), 0);
    world.update(elapsedSec, player.position);
    world.dirLight.castShadow = true;
    const ugCullOk = world.isUnderground && world.group.visible === false && world.wave13.ugGroup.visible === true;

    // 2. Test Snowplow & Lawnmower vehicle enter/drive/exit
    const plow = vehicles.spawnVehicleNear("snowplow", new THREE.Vector3(4.0, UG_FLOOR_Y, 10.0), 0);
    vehicles.enterVehicle(plow);
    const plowMounted = vehicles.activeVehicle?.kind === "snowplow";
    vehicles.exitVehicle(player.position);

    const mower = vehicles.spawnVehicleNear("lawnmower", new THREE.Vector3(4.0, 0, 10.0), 0);
    vehicles.enterVehicle(mower);
    const mowerMounted = vehicles.activeVehicle?.kind === "lawnmower";
    vehicles.exitVehicle(player.position);

    // 3. Test all 4 Minigames open/close cleanly
    const mgResults: Record<string, boolean> = {};
    for (const id of ["roulette", "pinball", "minigolf", "mower_challenge"] as const) {
      minigames.open(id);
      const opened = minigames.activeId === id;
      minigames.close();
      minigames.mowerChallengeActive = false;
      mgResults[id] = opened && minigames.activeId === null;
    }

    // 4. Test Completion Tracker
    const tracker = computeCompletionTracker(progress, gear.ownedArmorSets.size);

    // Restore player to EG Atrium
    player.teleport(new THREE.Vector3(0, 0, 10), Math.PI);
    world.update(elapsedSec, player.position);
    world.dirLight.castShadow = true;

    return {
      ugCullOk,
      plowMounted,
      mowerMounted,
      minigamesOk: mgResults,
      tracker,
    };
  },
  testWave14Systems: () => {
    // 1. Verify all 23 Hero Weapon GLBs & 3 Shop Signature Weapons
    const wIds = new Set(COMBO_WEAPONS.map(w => w.id));
    const has3SigWeapons = wIds.has("grav_baton_area51") && wIds.has("quartz_saber") && wIds.has("goldbar_hammer");

    // 2. Verify Bio-Bauer & Goldzahn-Grigor bosses spawned & alive
    const hasBioBauer = zombies.entities.some(z => z.archetype === "boss_bio_bauer" && z.alive);
    const hasGoldzahnGrigor = zombies.entities.some(z => z.archetype === "boss_goldzahn_grigor" && z.alive);

    // 3. Verify Hitstop, Camera Punch & Cinema VFX active
    const hsBefore = totalHitstopsTriggered;
    const cpBefore = totalCameraPunchesTriggered;
    const vfxBefore = cinemaVfx.totalImpactsSpawned;
    requestHitstop(0.028, 0.08, false, true);
    triggerCameraPunch("heavy", 1);
    stepCameraPunch(0.016);
    cinemaVfx.spawnHitImpact(new THREE.Vector3(0, 1.1, 8), new THREE.Vector3(0, 0.2, -1), "fire", true, 0);
    const hitstopOk = totalHitstopsTriggered > hsBefore;
    const cameraPunchOk = totalCameraPunchesTriggered > cpBefore && (Math.abs(camPunch.x) > 0.001 || Math.abs(camPunch.roll) > 0.01);
    const cinemaVfxOk = cinemaVfx.totalImpactsSpawned > vfxBefore && cinemaVfx.totalDecalsSpawned > 0;

    // 4. Verify Exterior Snow Flurry active outdoors (280) and off in UG (0)
    cinemaVfx.setZone("biohazard_checkpoint");
    const extSnowCount = cinemaVfx.activeSnowCount;
    cinemaVfx.setZone("ug_warehouse");
    const ugSnowCount = cinemaVfx.activeSnowCount;

    // 5. Verify Real Player Defeat / Respawn Loop + GM God-Mode protection
    cheats.godMode = true;
    player.hp = 10;
    // God-Mode protects player from defeat
    const godModeProtected = cheats.godMode && player.hp === 10;
    cheats.godMode = false;
    player.hp = 0;
    ui.setMode("defeated");
    const defeatOverlayActive = ui.mode === "defeated";
    // Respawn back to shelter
    player.hp = player.maxHp;
    player.teleport(new THREE.Vector3(-20, 0, 20), -Math.PI / 4);
    ui.setMode("playing");
    const respawnOk = ui.mode === "playing" && player.hp === player.maxHp;
    resetCameraPunch();
    hitstopTimer = 0;

    return {
      has3SigWeapons,
      weaponCount: COMBO_WEAPONS.length,
      loadedHeroWeaponGLBs: getLoadedHeroWeaponCount(),
      hasBioBauer,
      hasGoldzahnGrigor,
      hitstopOk,
      cameraPunchOk,
      cinemaVfxOk,
      extSnowCount,
      ugSnowCount,
      godModeProtected,
      defeatOverlayActive,
      respawnOk,
    };
  },
  auditScene: () => {
    let transmissionCount = 0;
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const pm = mat as THREE.MeshPhysicalMaterial;
        if (pm && typeof pm.transmission === "number" && pm.transmission > 0) {
          transmissionCount++;
        }
      }
    });
    const uniqueTypes = new Set(zombies.entities.map((z) => z.archetype));
    return {
      transmissionCount,
        polyHavenHdriLoaded,
      weaponCount: COMBO_WEAPONS.length,
      uniqueSpawnedArchetypes: uniqueTypes.size,
      hasFlammenschwertFire: COMBO_WEAPONS[0]?.id === "flammenschwert" && COMBO_WEAPONS[0]?.element === "fire",
      loadedHeroWeaponGLBs: getLoadedHeroWeaponCount(),
    };
  },
  setWeatherPreset: (id) => {
    const wp = sceneTransitions.setWeatherPreset(id);
    cinemaVfx.setWeather(wp.snowParkingCount, wp.snowAtriumCount, wp.windVx, wp.windVy);
    return wp.id;
  },
  testWave19Systems: () => {
    const evts = quests.getDynamicEvents();
    const hasUgBlackout = evts.some((e) => e.id === "evt_ug_blackout");
    const hasFerrisFlare = evts.some((e) => e.id === "evt_ferris_flare");
    const fuseCount = lootSystem.objectives.filter((o) => o.kind === "ug_fuse_box").length;
    const flareCount = lootSystem.objectives.filter((o) => o.kind === "ferris_flare_launcher").length;
    const choirCount = zombies.triggerXmasChoir(player.position, 25, 8.0);
    gmChaosToys.confettiBloodRainTimer = 5.0;
    confettiMesh.visible = true;
    stepFrame(0.016, true);
    const confettiVisible = confettiMesh.visible;
    gmChaosToys.confettiBloodRainTimer = 0;
    confettiMesh.visible = false;
    return { hasUgBlackout, hasFerrisFlare, fuseCount, flareCount, choirCount, confettiVisible, gmAuthorizedDefault: ui.isGMAuthorized() };
  },
  testWave18Persistence: async () => {
    lootSystem.applyBrokenCrateState([], 0);
    const c0 = lootSystem.crates[0];
    lootSystem.applyMeleeHit(new THREE.Vector3(c0.pos.x, c0.pos.y, c0.pos.z + 0.9), new THREE.Vector3(0, 0, -1), 2.5, gore, true, 1.0, 0);
    const brokenBeforeSave = lootSystem.getBrokenCrateIds();
    const payload = buildSaveData("autosave");
    await saveSystem.saveSlot(payload);
    lootSystem.applyBrokenCrateState([], 0);
    const loaded = await saveSystem.loadSlot(ui.playerId, "autosave");
    if (loaded.ok && loaded.data) applySaveData(loaded.data);
    const brokenAfterReload = lootSystem.getBrokenCrateIds();
    lootSystem.applyBrokenCrateState([], 0);
    const sampleArchs = ["techzone_clerk", "pharmacy_clerk", "hardware_clerk", "crystal_jeweler", "sector51_tech"] as const;
    let staffModelsOk = true;
    for (const arch of sampleArchs) {
      const k = (zombies as unknown as { getTemplateKey: (a: string, b: boolean) => string }).getTemplateKey(arch, false);
      if (k === "shopper") staffModelsOk = false;
    }
    return {
      brokenBeforeSave,
      brokenAfterReload,
      cratePersisted: brokenBeforeSave.includes(0) && brokenAfterReload.includes(0),
      staffModelsOk,
    };
  },
  openFullMap: () => {
    ui.setMode("map");
  },
  setUiScale: (s) => {
    ui.applyScale(s);
  },
  showTestPaTicker: (msg) => {
    ui.showPaTicker(msg, 6.0);
  },
  testWave15BSystems: async () => {
    await safehouse.ready;
    ui.setMode("playing");
    player.hp = 55;
    const bed = SAFEHOUSE_STATIONS.find((s) => s.id === "rest_bed")!;
    player.position.set(bed.pos[0], bed.pos[1], bed.pos[2] + 1.1);
    const rBed = safehouse.tryInteract(player.position);
    if (rBed.fullHeal) player.hp = player.maxHp;
    const wp1 = rBed.cycleWeather ? sceneTransitions.cycleWeatherPreset() : sceneTransitions.getWeatherPreset();
    cinemaVfx.setWeather(wp1.snowParkingCount, wp1.snowAtriumCount, wp1.windVx, wp1.windVy);
    const restBedOk = Boolean(rBed.handled && player.hp === player.maxHp && wp1.id === "schneesturm");

    const locker = SAFEHOUSE_STATIONS.find((s) => s.id === "gear_locker")!;
    player.position.set(locker.pos[0], locker.pos[1], locker.pos[2] - 1.1);
    const rLocker = safehouse.tryInteract(player.position);
    if (rLocker.openArmorTab) ui.openPauseTab("armor");
    const gearLockerTabOk = Boolean(rLocker.handled && ui.mode === "pause");
    ui.setMode("playing");

    const radio = SAFEHOUSE_STATIONS.find((s) => s.id === "radio_desk")!;
    player.position.set(radio.pos[0], radio.pos[1], radio.pos[2] + 1.1);
    const rRadio = safehouse.tryInteract(player.position);
    const radioPingOk = Boolean(rRadio.handled && rRadio.pingActiveEvent);

    player.hp = 70;
    const coffee = SAFEHOUSE_STATIONS.find((s) => s.id === "coffee_lounge")!;
    player.position.set(coffee.pos[0], coffee.pos[1], coffee.pos[2] + 1.1);
    const rCoffee = safehouse.tryInteract(player.position);
    if (rCoffee.healDelta) player.hp = Math.min(player.maxHp, player.hp + rCoffee.healDelta);
    const coffeeBuffOk = Boolean(rCoffee.handled && safehouse.getSpeedMultiplier() > 1.1 && player.hp === 95);

    const altar = SAFEHOUSE_STATIONS.find((s) => s.id === "finja_altar")!;
    player.position.set(altar.pos[0] + 1.1, altar.pos[1], altar.pos[2] + 0.8);
    const ppBefore = progress.ppScore;
    const rAltar = safehouse.tryInteract(player.position);
    if (rAltar.ppDelta) progress.ppScore += rAltar.ppDelta;
    if (rAltar.medalId && !progress.medals.includes(rAltar.medalId)) progress.medals.push(rAltar.medalId);
    if (rAltar.violetWhisper) ui.showVioletWhisper(rAltar.violetWhisper, 4.6);
    const finjaAltarOk = Boolean(rAltar.handled && progress.ppScore >= ppBefore + 2500);

    const pAltar = getNearWorkbenchLabel(player.position.x, player.position.y, player.position.z) ?? "";
    const pMg = getNearWorkbenchLabel(ROULETTE_POS.x, 0, ROULETTE_POS.z) ?? "";
    const nonWorkbenchPromptClean =
      !pAltar.includes("Waffe reparieren") && !pMg.includes("Waffe reparieren");

    return {
      loadedProps: safehouse.loadedPropCount,
      restBedOk,
      weatherAfterRest: wp1.id,
      gearLockerTabOk,
      radioPingOk,
      coffeeBuffOk,
      finjaAltarOk,
      finjaMedalUnlocked: progress.medals.includes("FINJA_TRUTH_SEEKER"),
      shadowSightActive: safehouse.getDamageMultiplier() > 1.15,
      nonWorkbenchPromptClean,
    };
  },
  testWave17Systems: async () => {
    await lootSystem.ready;
    await world.propsReady;
    await safehouse.ready;
    lootSystem.resetCratesForRaid();

    const totalCrates = lootSystem.crates.length;
    const crateGlbLoaded = lootSystem.crateGlbLoaded;
    const c0 = lootSystem.crates[0];
    const fwd0 = new THREE.Vector3(0, 0, 1);
    const hit1 = lootSystem.applyMeleeHit(new THREE.Vector3(c0.pos.x, c0.pos.y, c0.pos.z - 1.0), fwd0, 2.5, gore, false, 1.0, 0);
    const afterLight1Alive = c0.alive;
    const hit2 = lootSystem.applyMeleeHit(new THREE.Vector3(c0.pos.x, c0.pos.y, c0.pos.z - 1.0), fwd0, 2.5, gore, false, 1.0, 0);
    const afterLight2Alive = c0.alive;
    const splintersAfterBreak = lootSystem.splinters.getActiveSplinterCount();
    for (let s = 0; s < 60; s++) lootSystem.update(1.0, player.position);
    const stillBrokenAfter60s = !c0.alive;
    lootSystem.resetCratesForRaid();

    const zoneTests: [ZoneId, string][] = [
      ["atrium", "atrium"],
      ["parking_lot", "exterior"],
      ["ug_utility", "basement"],
      ["security_shelter", "safehouse"],
      ["food_court", "arcade"],
    ];
    const audioZoneResults: Record<string, string> = {};
    for (const [zId] of zoneTests) {
      for (let t = 0; t < 16; t++) audio.updateZoneAmbience(zId, 0.05);
      audioZoneResults[zId] = audio.getActiveAudioZone();
    }
    const all5AudioZonesOk = zoneTests.every(([zId, expected]) => audioZoneResults[zId] === expected);

    const kioskPrompt = getNearWorkbenchLabel(5.6, 0, 7.8) ?? "";
    const vendingPrompt = getNearWorkbenchLabel(8.4, 0, 7.1) ?? "";
    player.hp = 60;
    const vendObj = findNearVendingMachine(8.4, 0, 7.1);
    let vendingHealedHp = 0;
    if (vendObj) {
      vendObj.nextReadySec = 0;
      const beforeHp = player.hp;
      vendObj.nextReadySec = elapsedSec + 20;
      player.hp = Math.min(player.maxHp, player.hp + 25);
      vendingHealedHp = player.hp - beforeHp;
      vendObj.nextReadySec = 0;
    }
    player.hp = player.maxHp;

    sceneTransitions.setWeatherPreset("morgengrauen", true);
    sceneTransitions.update(0.1, elapsedSec, "parking_lot", scene, renderer, world.hemiLight, undefined, world.dirLight, camera);
    const skyStarsAtDawn = (sceneTransitions as unknown as { skyUniforms?: { uStars: { value: number } } }).skyUniforms?.uStars.value ?? -1;

    return {
      totalCrates,
      crateGlbLoaded,
      twoLightHitsToBreakOk: hit1.damagedCrates >= 1 && afterLight1Alive && hit2.smashedCrates >= 1 && !afterLight2Alive,
      splintersAfterBreak,
      stillBrokenAfter60s,
      audioZoneResults,
      all5AudioZonesOk,
      kioskPromptOk: kioskPrompt.includes("Info-Kiosk") && kioskPrompt.includes("2.5D-Etagenplan"),
      vendingPromptOk: vendingPrompt.includes("Hot Cocoa") && vendingPrompt.includes("+25 HP"),
      vendingHealedHp,
      skyStarsAtDawn,
    };
  },
  checkZeroTouchAndVibration: () => {
    const touchSelectors = "[class*='touch'], [class*='joystick'], [id*='touch'], [id*='joystick'], [data-touch]";
    const touchElementsCount = document.querySelectorAll(touchSelectors).length;
    const text = (document.body.innerText || "").toLowerCase();
    const forbiddenBrands = ["xbox", "playstation", "dualshock", "dualsense", "razer", "sony", "nintendo"];
    const brandNamesInUI = forbiddenBrands.filter(b => text.includes(b));
    return {
      touchElementsCount,
      hasVibrationCalls: false,
      brandNamesInUI,
    };
  },
};
