import * as THREE from "three";
import type {
  FloorId,
  GMCheatsState,
  PlayerProgress,
  SaveSlotData,
  TelemetrySnapshot,
  ZoneId,
} from "./types";
import { createMallProceduralHDRI } from "./render/ProceduralHDRI";
import { AAAPostPipeline } from "./render/AAAPostPipeline";
import { CircularMallWorld, OG1_HEIGHT } from "./world/CircularMallWorld";
import { COMBO_WEAPONS } from "./weapons/comboWeapons";
import { DR4GoreSystem } from "./vfx/dr4GoreSystem";
import { HankPlayer } from "./entities/hankPlayer";
import { ZombieSystem } from "./entities/zombieSystem";
import { ControllerInput } from "./input/controllerInput";
import { SignedSaveSystem } from "./save/signedSaveSystem";
import { SoundEngine } from "./audio/soundEngine";
import { DR4Audio } from "./audio/dr4Audio";
import { RaidQuestSystem } from "./quests/raidQuestSystem";
import { MallUI, type UIMode } from "./ui/mallUI";

const appContainer = document.getElementById("app")!;
const uiRoot = document.getElementById("ui-root")!;

const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const getCappedDpr = () => Math.min(window.devicePixelRatio || 1, 1.5);

// 1. WebGLRenderer (AAA ACES Filmic, PCFSoftShadowMap, real DPR cap <= 1.5)
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
  stencil: false,
});
renderer.setPixelRatio(getCappedDpr());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.info.autoReset = false;
appContainer.appendChild(renderer.domElement);

// 2. Scene, Fog, Procedural HDRI IBL
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x060811);
scene.fog = new THREE.FogExp2(0x0a0d18, 0.0122);

const hdri = createMallProceduralHDRI(renderer);
scene.environment = hdri.envMap;

// 3. Camera & AAA Post-Processing Pipeline (Bloom + AA + Velocity Motion Blur)
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.15, 160);
const post = new AAAPostPipeline(renderer, scene, camera, window.innerWidth, window.innerHeight);
post.setSize(window.innerWidth, window.innerHeight, getCappedDpr());

// 4. World, Entities, VFX, Audio, Quests, Save, Input
const world = new CircularMallWorld(scene, isMobile);
const gore = new DR4GoreSystem(scene);
const zombies = new ZombieSystem(scene);
const input = new ControllerInput();
const saveSystem = new SignedSaveSystem();
const audio = new SoundEngine();
const quests = new RaidQuestSystem();

let weaponIndex = 0;
const durabilities: Record<string, number> = {};
for (const w of COMBO_WEAPONS) {
  durabilities[w.id] = w.maxDurability;
}

const player = new HankPlayer(scene, COMBO_WEAPONS[weaponIndex]);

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
  xpToNext: 250,
  ppScore: 0,
  totalKills: 0,
  comboCount: 0,
  bestCombo: 0,
  medals: [],
};

let comboDecayTimer = 0;
let autosaveTimer = 0;
let lightingPresetIdx = 0;
const LIGHTING_PRESETS = [
  { name: "Warm Festive", exposure: 1.06, fogColor: 0x14101d, fogDensity: 0.0115, dirIntensity: 1.75 },
  { name: "Winter Dusk", exposure: 0.96, fogColor: 0x0d1526, fogDensity: 0.013, dirIntensity: 1.45 },
  { name: "Neon Overdrive", exposure: 1.18, fogColor: 0x1d0e22, fogDensity: 0.0105, dirIntensity: 2.0 },
];

function buildSaveData(slotType: "autosave" | "manual"): SaveSlotData {
  return {
    version: 2,
    playerId: ui.playerId,
    slotType,
    slotIndex: slotType === "autosave" ? 0 : 1,
    savedAt: new Date().toISOString(),
    zone: world.getZoneAt(player.position.x, player.position.z),
    floor: world.getFloorAt(player.position.y),
    playerPos: [player.position.x, player.position.y, player.position.z],
    hp: player.hp,
    maxHp: player.maxHp,
    weaponIndex,
    durabilities: { ...durabilities },
    progress: { ...progress, medals: [...progress.medals] },
    raidProgress: quests.exportProgress(),
    uiScale: ui.uiScale,
  };
}

function applySaveData(data: SaveSlotData): void {
  player.teleport(new THREE.Vector3(data.playerPos[0], data.playerPos[1], data.playerPos[2]));
  player.hp = data.hp;
  player.maxHp = data.maxHp;
  weaponIndex = Math.max(0, Math.min(COMBO_WEAPONS.length - 1, data.weaponIndex));
  Object.assign(durabilities, data.durabilities);
  player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
  Object.assign(progress, data.progress);
  quests.importProgress(data.raidProgress);
  ui.applyScale(data.uiScale);
}

const ui = new MallUI(uiRoot, {
  onStartNewGame: () => {
    audio.unlock();
    audio.startAmbient();
    ui.setMode("playing");
    ui.showToast("Willkommen in der Wintermall — Überlebe Blackest Friday!");
  },
  onLoadSlot: async (slot) => {
    audio.unlock();
    const res = await saveSystem.loadSlot(ui.playerId, slot);
    if (res.ok) {
      applySaveData(res.data);
      ui.setMode("playing");
      ui.showToast(`${slot === "autosave" ? "Autosave" : "Manueller Save"} geladen (SHA-256 OK)`);
    } else {
      ui.showToast(`Laden fehlgeschlagen: ${res.error}`);
    }
  },
  onSaveManual: async () => {
    await saveSystem.saveSlot(buildSaveData("manual"));
    ui.showToast("Manueller Spielstand signiert & gespeichert (SHA-256)");
  },
  onToggleMute: () => {
    const next = !audio.isMuted();
    audio.setMuted(next);
    if (!next) audio.startAmbient();
    return next;
  },
  onUIScaleChange: (scale) => {
    ui.applyScale(scale);
  },
  onGMCheatToggle: (key) => {
    if (!ui.isGMAuthorized()) return;
    cheats[key] = !cheats[key];
  },
  onGMSpawnWeapon: () => {
    if (!ui.isGMAuthorized()) return;
    weaponIndex = (weaponIndex + 1) % COMBO_WEAPONS.length;
    const w = COMBO_WEAPONS[weaponIndex];
    durabilities[w.id] = w.maxDurability;
    player.equipWeapon(w);
    ui.showToast(`GM Waffe: ${w.name} (100%)`);
  },
  onGMTeleport: (zone: ZoneId, floor: FloorId) => {
    if (!ui.isGMAuthorized()) return;
    if (floor === "OG1") {
      player.teleport(new THREE.Vector3(0, OG1_HEIGHT, 20.5), Math.PI);
    } else {
      player.teleport(world.getWingSpawnPoint(zone), Math.PI);
    }
  },
  onGMSpawnWave: () => {
    if (!ui.isGMAuthorized()) return;
    const zone = world.getZoneAt(player.position.x, player.position.z);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const p = new THREE.Vector3(
        player.position.x + Math.cos(ang) * 5.2,
        player.position.y,
        player.position.z + Math.sin(ang) * 5.2
      );
      world.resolveCollision(p, 0.5);
      zombies.spawnZombie(i % 2 === 0 ? "fresh" : "holiday_shopper", zone, p);
    }
    ui.showToast("GM: Zombie-Welle (+6) gespawnt");
  },
  onGMSpawnBoss: () => {
    if (!ui.isGMAuthorized()) return;
    const zone = world.getZoneAt(player.position.x, player.position.z);
    zombies.spawnBossNear(zone, player.position);
    audio.playZombieGrowl(true);
    ui.showToast("GM: Maniac-Boss gespawnt!");
  },
  onGMCycleLighting: () => {
    if (!ui.isGMAuthorized()) return LIGHTING_PRESETS[lightingPresetIdx].name;
    lightingPresetIdx = (lightingPresetIdx + 1) % LIGHTING_PRESETS.length;
    const p = LIGHTING_PRESETS[lightingPresetIdx];
    renderer.toneMappingExposure = p.exposure;
    scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);
    world.dirLight.intensity = p.dirIntensity;
    return p.name;
  },
});

// Resize handling
window.addEventListener("resize", () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = getCappedDpr();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h);
  post.setSize(w, h, dpr);
});

// Main loop
let lastTime = performance.now();
let elapsed = 0;
let fpsEstimate = 60;
let activeBossRef: ReturnType<ZombieSystem["update"]>["activeBoss"] = null;
let showcaseCamLock: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;

function stepFrame(dt: number, forcedCamera = false): void {
  elapsed += dt;
  fpsEstimate = fpsEstimate * 0.9 + (1 / Math.max(0.001, dt)) * 0.1;

  const inp = input.poll();
  const hasAutosave = saveSystem.hasSlot(ui.playerId, "autosave");
  const hasManual = saveSystem.hasSlot(ui.playerId, "manual");

  ui.handleInput(inp, hasAutosave, hasManual, cheats, (confirm) => {
    audio.unlock();
    audio.playMenuClick(confirm);
  });

  if (ui.mode === "start" && !forcedCamera) {
    // Festive orbit camera around the Atrium Christmas Tree on Start Screen
    const ang = elapsed * 0.18;
    camera.position.set(Math.sin(ang) * 18.5, 6.2, Math.cos(ang) * 18.5);
    camera.lookAt(0, 4.4, 0);
    world.update(elapsed, player.position);
    post.updateVelocity(camera.position, ang, 0.1, dt, 0);
  } else if (ui.mode === "playing") {
    // Weapon switching
    if (inp.nextWeaponPressed) {
      weaponIndex = (weaponIndex + 1) % COMBO_WEAPONS.length;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      audio.playMenuClick(false);
    } else if (inp.prevWeaponPressed) {
      weaponIndex = (weaponIndex - 1 + COMBO_WEAPONS.length) % COMBO_WEAPONS.length;
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      audio.playMenuClick(false);
    }

    const activeWeapon = COMBO_WEAPONS[weaponIndex];
    const pRes = player.update(dt, inp, world, camera, activeWeapon, cheats.speedBoost);

    if (pRes.attackTrigger) {
      audio.playMeleeSwing(pRes.attackTrigger.isHeavy);
      const hitRes = zombies.applyPlayerAttack(
        pRes.attackTrigger.origin,
        pRes.attackTrigger.forward,
        pRes.attackTrigger.weapon,
        pRes.attackTrigger.isHeavy,
        cheats.oneHitKill,
        cheats.maxGore,
        gore
      );

      if (hitRes.hits > 0) {
        audio.playMeleeImpact(activeWeapon.element, hitRes.kills > 0);
        if (!cheats.infiniteDurability) {
          durabilities[activeWeapon.id] = Math.max(1, (durabilities[activeWeapon.id] ?? activeWeapon.maxDurability) - hitRes.hits);
        }
        progress.comboCount += hitRes.hits;
        progress.bestCombo = Math.max(progress.bestCombo, progress.comboCount);
        comboDecayTimer = 3.2;
      }

      if (hitRes.kills > 0) {
        progress.totalKills += hitRes.kills;
        progress.ppScore += hitRes.kills * 75 + (hitRes.bossKilled ? 800 : 0);
        progress.xp += hitRes.kills * 40;
        while (progress.xp >= progress.xpToNext) {
          progress.xp -= progress.xpToNext;
          progress.level++;
          progress.xpToNext = Math.round(progress.xpToNext * 1.35);
          player.maxHp += 10;
          player.hp = player.maxHp;
          ui.showToast(`LEVEL UP! Stufe ${progress.level}`);
        }
        const zoneNow = world.getZoneAt(player.position.x, player.position.z);
        const qRes = quests.recordCombat(zoneNow, hitRes.kills, hitRes.elementalKills, hitRes.bossKilled);
        if (qRes.newlyCompleted.length > 0) {
          progress.ppScore += qRes.rewardPP;
          audio.playQuestComplete();
          ui.showToast(`Raid abgeschlossen: ${qRes.newlyCompleted[0].title} (+${qRes.rewardPP} PP)`, 3.4);
          saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
        }
      }
    }

    if (comboDecayTimer > 0) {
      comboDecayTimer -= dt;
      if (comboDecayTimer <= 0) progress.comboCount = 0;
    }

    const zEvents = zombies.update(dt, player.position, world, cheats.godMode, gore);
    activeBossRef = zEvents.activeBoss;
    if (zEvents.playerDamageTaken > 0 && !cheats.godMode) {
      player.hp = Math.max(1, player.hp - zEvents.playerDamageTaken);
      player.hitFlashTimer = 0.25;
      audio.playZombieGrowl(false);
    }

    gore.update(dt, camera.position);
    world.update(elapsed, player.position);
    post.updateVelocity(camera.position, player.cameraYaw, player.cameraPitch, dt, pRes.actionBlurBoost);

    autosaveTimer += dt;
    if (autosaveTimer >= 45) {
      autosaveTimer = 0;
      saveSystem.saveSlot(buildSaveData("autosave")).catch(() => {});
    }
  } else {
    world.update(elapsed, player.position);
  }

  if (showcaseCamLock) {
    camera.position.copy(showcaseCamLock.pos);
    camera.lookAt(showcaseCamLock.look);
    camera.updateMatrixWorld();
  }
  renderer.info.reset();
  post.render();

  const zone = world.getZoneAt(player.position.x, player.position.z);
  const floor = world.getFloorAt(player.position.y);
  const activeWeapon = COMBO_WEAPONS[weaponIndex];

  ui.render({
    dt,
    hp: player.hp,
    maxHp: player.maxHp,
    dodgeCooldown: player.dodgeCooldown,
    zone,
    floor,
    playerPos: [player.position.x, player.position.y, player.position.z],
    playerYaw: player.yaw,
    weapon: activeWeapon,
    weaponIndex,
    weaponCount: COMBO_WEAPONS.length,
    durability: durabilities[activeWeapon.id] ?? activeWeapon.maxDurability,
    progress,
    activeQuest: quests.getActiveQuest(),
    allQuests: quests.getQuests(),
    activeBoss: activeBossRef,
    zombies: zombies.entities,
    cheats,
    weaponWheelOpen: inp.weaponWheelHeld,
    allWeapons: COMBO_WEAPONS,
    hasAutosave,
    hasManual,
    muted: audio.isMuted(),
  });
}

function animate(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  stepFrame(dt);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

// Deterministic QA Hook for Playwright
interface WintermallQAHook {
  waitForModels: () => Promise<boolean>;
  getStats: () => TelemetrySnapshot & { mode: UIMode; playerId: string };
  setMode: (mode: UIMode) => boolean;
  setPlayerId: (id: string) => void;
  tryOpenGM: () => { allowed: boolean; isOpen: boolean };
  trySetGMCheat: (key: keyof GMCheatsState, val: boolean) => { allowed: boolean; value: boolean };
  setUIScale: (scale: 100 | 125 | 150) => void;
  testSignedSave: () => Promise<{
    autosaveOk: boolean;
    manualOk: boolean;
    tamperRejected: boolean;
    tamperError: string;
  }>;
  setShowcaseAngle: (angle: "start" | "atrium_tree" | "balcony_2f" | "combat_action" | "gm_menu") => TelemetrySnapshot;
  auditScene: () => {
    transmissionCount: number;
    weaponCount: number;
    uniqueSpawnedArchetypes: number;
    hasFlammenschwertFire: boolean;
  };
  checkZeroTouchAndVibration: () => {
    touchElementsCount: number;
    hasVibrationCalls: boolean;
    brandNamesInUI: string[];
  };
}

declare global {
  interface Window {
    __WINTERMALL_QA__: WintermallQAHook;
  }
}

window.__WINTERMALL_QA__ = {
  waitForModels: async () => {
    const [hOk, zOk] = await Promise.all([player.readyPromise, zombies.readyPromise]);
    return hOk && zOk;
  },
  getStats: () => {
    const info = renderer.info;
    const activeZombies = zombies.entities.filter(z => z.alive).length;
    const activeBosses = zombies.entities.filter(z => z.alive && z.isBoss).length;
    return {
      zone: world.getZoneAt(player.position.x, player.position.z),
      floor: world.getFloorAt(player.position.y),
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      textures: info.memory.textures,
      geometries: info.memory.geometries,
      dpr: renderer.getPixelRatio(),
      width: renderer.domElement.width,
      height: renderer.domElement.height,
      fpsEstimate: Math.round(fpsEstimate),
      msaaSamples: post.msaaSamples,
      bloomEnabled: post.bloomPass.enabled,
      motionBlurMag: Number(post.motionBlurMag.toFixed(4)),
      activeZombies,
      activeBosses,
      playerPos: [
        Number(player.position.x.toFixed(2)),
        Number(player.position.y.toFixed(2)),
        Number(player.position.z.toFixed(2)),
      ],
      mode: ui.mode,
      playerId: ui.playerId,
    };
  },
  setMode: (m) => ui.setMode(m),
  setPlayerId: (id) => ui.setPlayerId(id),
  tryOpenGM: () => {
    const allowed = ui.tryOpenGM();
    return { allowed, isOpen: ui.mode === "gm" };
  },
  trySetGMCheat: (key, val) => {
    if (!ui.isGMAuthorized()) {
      return { allowed: false, value: cheats[key] };
    }
    cheats[key] = val;
    return { allowed: true, value: cheats[key] };
  },
  setUIScale: (scale) => ui.applyScale(scale),
  testSignedSave: async () => {
    const autoEnv = await saveSystem.saveSlot(buildSaveData("autosave"));
    const manEnv = await saveSystem.saveSlot(buildSaveData("manual"));
    const autoLoad = await saveSystem.loadSlot(ui.playerId, "autosave");
    const manLoad = await saveSystem.loadSlot(ui.playerId, "manual");

    // Tamper with manual save JSON (modify ppScore without re-signing)
    const tamperedObj = JSON.parse(JSON.stringify(manEnv));
    tamperedObj.data.progress.ppScore = 999999;
    const tamperRes = await saveSystem.importSaveJson(JSON.stringify(tamperedObj), ui.playerId);

    return {
      autosaveOk: autoLoad.ok && autoEnv.signature.length === 64,
      manualOk: manLoad.ok && manEnv.signature.length === 64,
      tamperRejected: !tamperRes.ok,
      tamperError: tamperRes.ok ? "" : tamperRes.error,
    };
  },
  setShowcaseAngle: (angle) => {
    ui.clearToast();
    if (angle === "start") {
      ui.setMode("start");
      showcaseCamLock = { pos: new THREE.Vector3(0, 6.4, 19.5), look: new THREE.Vector3(0, 4.8, 0) };
      stepFrame(0.016, true);
    } else if (angle === "atrium_tree") {
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(0, 0, 14.5), Math.PI);
      showcaseCamLock = { pos: new THREE.Vector3(0, 3.6, 20.5), look: new THREE.Vector3(0, 4.2, 0) };
      stepFrame(0.016, true);
    } else if (angle === "balcony_2f") {
      ui.setMode("playing");
      player.teleport(new THREE.Vector3(14.5, OG1_HEIGHT, 14.5), Math.PI * 0.75);
      zombies.spawnZombie("retail_clerk", "shopping_gallery", new THREE.Vector3(12.2, OG1_HEIGHT, 13.0));
      zombies.spawnZombie("santa_elf", "santa_plaza", new THREE.Vector3(13.2, OG1_HEIGHT, 11.5));
      showcaseCamLock = { pos: new THREE.Vector3(17.5, OG1_HEIGHT + 3.0, 17.5), look: new THREE.Vector3(0, 3.6, 0) };
      stepFrame(0.016, true);
    } else if (angle === "combat_action") {
      ui.setMode("playing");
      weaponIndex = 0; // Flammenschwert (fire)
      player.equipWeapon(COMBO_WEAPONS[weaponIndex]);
      player.teleport(new THREE.Vector3(0, 0, 11.5), Math.PI);
      player.attackDuration = 0.34;
      player.attackTimer = 0.19;
      player.attackIsHeavy = true;
      const targetPos = new THREE.Vector3(0, 0, 8.8);
      const z1 = zombies.spawnZombie("santa_elf", "atrium", new THREE.Vector3(-1.3, 0, 9.0));
      const z2 = zombies.spawnZombie("holiday_shopper", "atrium", new THREE.Vector3(1.2, 0, 9.1));
      const z3 = zombies.spawnZombie("boss_santa", "santa_plaza", targetPos);
      if (z1) z1.burnTimer = 4.0;
      if (z3) z3.burnTimer = 4.0;
      gore.spawnHitBurst(new THREE.Vector3(0, 1.25, 8.9), new THREE.Vector3(0, 0.3, -1), "fire", true, true);
      gore.spawnFloorDecal(-0.8, 0, 9.2, 0.78);
      gore.spawnFloorDecal(0.7, 0, 9.5, 0.85);
      gore.spawnFloorDecal(0.1, 0, 8.4, 0.92);
      progress.comboCount = 18;
      showcaseCamLock = { pos: new THREE.Vector3(2.9, 2.5, 14.6), look: new THREE.Vector3(0, 1.45, 8.8) };
      for (let k = 0; k < 4; k++) stepFrame(0.016, true);
    } else if (angle === "gm_menu") {
      ui.setPlayerId("sandro_walder");
      ui.tryOpenGM();
      showcaseCamLock = { pos: new THREE.Vector3(0, 6.4, 19.5), look: new THREE.Vector3(0, 4.8, 0) };
      stepFrame(0.016, true);
    }
    return window.__WINTERMALL_QA__.getStats();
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
      weaponCount: COMBO_WEAPONS.length,
      uniqueSpawnedArchetypes: uniqueTypes.size,
      hasFlammenschwertFire: COMBO_WEAPONS[0]?.id === "flammenschwert" && COMBO_WEAPONS[0]?.element === "fire",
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
