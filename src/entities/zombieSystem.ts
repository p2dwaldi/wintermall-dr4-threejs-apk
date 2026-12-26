import { WALKABLE_SHOPS, shopLocalToWorld } from "../world/walkableShops";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { ElementType, GMFunToysState, WeaponDef, ZombieArchetype, ZoneClearStatus, ZoneId } from "../types";
import { FORBIDDEN_SHOPS } from "../gameplay/forbiddenGearSystem";
import { CircularMallWorld, WINGS } from "../world/CircularMallWorld";
import { DR4GoreSystem } from "../vfx/dr4GoreSystem";
import { applyFresnelRim } from "../render/fresnelRim";
import { VolumetricFireEmitter } from "../vfx/volumetricFireVFX";
import { ensureUV2, getContactShadowTexture, getPBRTextures, getCharacterMicroDetailBump, tuneCharacterMaterialRealism } from "../world/proceduralTextures";

export interface ZombieEntity {
  burnVfx?: VolumetricFireEmitter;
  id: number;
  archetype: ZombieArchetype;
  displayName: string;
  zone: ZoneId;
  isBoss: boolean;
  mesh: THREE.Group;
  glbNodes?: Partial<Record<"Torso" | "Head" | "ArmL" | "ArmR" | "LegL" | "LegR", THREE.Object3D>>;
  glbRestQuats?: Partial<Record<"Torso" | "Head" | "ArmL" | "ArmR" | "LegL" | "LegR", THREE.Quaternion>>;
  glbHasPosedArms?: boolean;
  glbIsNativePlusZ?: boolean;
  position: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  radius: number;
  attackCooldown: number;
  attackWindup: number;
  staggerTimer: number;
  hitFlashTimer: number;
  emberPulseTimer: number;
  frostPulseTimer: number;
  burnTimer: number;
  freezeTimer: number;
  shockTimer: number;
  hitMaterials: THREE.MeshStandardMaterial[];
  knockVx: number;
  knockVz: number;
  knockAge: number;
  knockV0: number;
  knockDrag: number;
  knockDirX: number;
  knockDirZ: number;
  knockPitch: number;
  knockRoll: number;
  vy: number;
  airborne: boolean;
  alive: boolean;
  walkPhase: number;
  telegraphTimer: number;
  chorusTimer: number;
  iceWeakness?: boolean;
}

interface ArchetypeSpec {
  name: string;
  hp: number;
  speed: number;
  damage: number;
  scale: number;
  shirtColor: number;
  pantsColor: number;
  skinColor: number;
  hatColor?: number;
  isBoss?: boolean;
}

const ARCHETYPE_SPECS: Record<ZombieArchetype, ArchetypeSpec> = {
  normal: { name: "Mall Zombie", hp: 85, speed: 2.35, damage: 8, scale: 1.0, shirtColor: 0x5c6873, pantsColor: 0x2c323b, skinColor: 0x7c8f78 },
  fresh: { name: "Fresh Runner", hp: 70, speed: 3.85, damage: 11, scale: 0.96, shirtColor: 0x9c3d3d, pantsColor: 0x242830, skinColor: 0x998e7c },
  evo: { name: "Evo Feral", hp: 145, speed: 3.45, damage: 16, scale: 1.1, shirtColor: 0x38323e, pantsColor: 0x1e1d24, skinColor: 0x627366 },
  brute: { name: "Holiday Brute", hp: 260, speed: 1.95, damage: 18, scale: 1.32, shirtColor: 0x334736, pantsColor: 0x22262b, skinColor: 0x6b7c68 },
  food_chef: { name: "Food Court Chef", hp: 90, speed: 2.4, damage: 10, scale: 1.02, shirtColor: 0xe6e6e0, pantsColor: 0x26262b, skinColor: 0x82917b, hatColor: 0xf5f5f0 },
  food_barista: { name: "Coffee Barista", hp: 80, speed: 2.75, damage: 9, scale: 0.98, shirtColor: 0x225c3a, pantsColor: 0x28282c, skinColor: 0x889480 },
  security_guard: { name: "Mall Security", hp: 130, speed: 2.55, damage: 13, scale: 1.06, shirtColor: 0x1f3554, pantsColor: 0x182130, skinColor: 0x7d8c78, hatColor: 0x172438 },
  santa_elf: { name: "Santa's Helper", hp: 75, speed: 3.1, damage: 9, scale: 0.9, shirtColor: 0x26733b, pantsColor: 0x9e242c, skinColor: 0x8c9984, hatColor: 0xc22732 },
  holiday_shopper: { name: "Black Friday Shopper", hp: 85, speed: 2.5, damage: 10, scale: 1.0, shirtColor: 0xb03a48, pantsColor: 0x323b4a, skinColor: 0x81917c },
  medieval_reenactor: { name: "Mittelalter-Wache", hp: 150, speed: 2.25, damage: 15, scale: 1.08, shirtColor: 0x4c525e, pantsColor: 0x2a2726, skinColor: 0x778774, hatColor: 0x616978 },
  retail_clerk: { name: "Boutique Clerk", hp: 82, speed: 2.6, damage: 9, scale: 0.98, shirtColor: 0x7a2b4a, pantsColor: 0x222228, skinColor: 0x85947e },
  techzone_clerk: { name: "TechZone-Berater", hp: 86, speed: 2.65, damage: 10, scale: 0.99, shirtColor: 0x1b4f72, pantsColor: 0x1c2129, skinColor: 0x83917d, hatColor: 0x2e86c1 },
  pharmacy_clerk: { name: "Apotheken-Mitarbeiter", hp: 84, speed: 2.55, damage: 9, scale: 0.98, shirtColor: 0xdbe8e2, pantsColor: 0x23332d, skinColor: 0x879580, hatColor: 0x2e8b6a },
  hardware_clerk: { name: "Baumarkt-Fachkraft", hp: 104, speed: 2.45, damage: 12, scale: 1.04, shirtColor: 0xc2591a, pantsColor: 0x2a2e36, skinColor: 0x7e8e79, hatColor: 0xd9a12b },
  sector51_tech: { name: "Sektor-51-Techniker", hp: 112, speed: 2.7, damage: 13, scale: 1.02, shirtColor: 0x2c4b6e, pantsColor: 0x1b2330, skinColor: 0x7c907d, hatColor: 0x56b4e9 },
  crystal_jeweler: { name: "Kristall-Juwelier", hp: 96, speed: 2.6, damage: 11, scale: 1.0, shirtColor: 0x243b5e, pantsColor: 0x181c26, skinColor: 0x859482, hatColor: 0x8ac4f2 },
  zombie_santa_mall: { name: "Mall-Santa", hp: 115, speed: 2.45, damage: 13, scale: 1.06, shirtColor: 0xa81c24, pantsColor: 0x222228, skinColor: 0x82917b, hatColor: 0xa81c24 },
  zombie_hazmat_bio: { name: "Hazmat Bio-Zombie", hp: 135, speed: 2.65, damage: 14, scale: 1.04, shirtColor: 0xc9a66b, pantsColor: 0x2b3038, skinColor: 0x6f8470, hatColor: 0xd9a520 },
  zombie_warehouse_boss: { name: "Lager-Vorarbeiter", hp: 240, speed: 2.35, damage: 17, scale: 1.16, shirtColor: 0xd4a024, pantsColor: 0x242830, skinColor: 0x778675, hatColor: 0xe6b800 },
  zombie_vault_guard: { name: "Tresor-Wache", hp: 195, speed: 2.55, damage: 16, scale: 1.12, shirtColor: 0x1a2638, pantsColor: 0x141a24, skinColor: 0x7b8979, hatColor: 0x1f2d42 },
  zombie_butcher: { name: "Metzgerei-Zombie", hp: 135, speed: 2.45, damage: 14, scale: 1.0, shirtColor: 0xd8d4cc, pantsColor: 0x26282e, skinColor: 0x7a8a78 },
  zombie_winter_coat: { name: "Winterparka-Zombie", hp: 110, speed: 2.55, damage: 11, scale: 1.0, shirtColor: 0x3a523e, pantsColor: 0x2a3444, skinColor: 0x7d8d7a },
  boss_santa: { name: "SANTA MANIAC", hp: 780, speed: 2.85, damage: 19, scale: 1.48, shirtColor: 0xb81d2a, pantsColor: 0x961722, skinColor: 0xc79b88, hatColor: 0xc9202e, isBoss: true },
  boss_black_knight: { name: "BLACK KNIGHT MANIAC", hp: 860, speed: 2.65, damage: 22, scale: 1.52, shirtColor: 0x1e2129, pantsColor: 0x15171d, skinColor: 0x30333b, hatColor: 0x262a33, isBoss: true },
  boss_bio_bauer: { name: "Bio-Bauer (Dekon-Boss)", hp: 460, speed: 2.35, damage: 22, scale: 1.0, shirtColor: 0xd9a520, pantsColor: 0x23262d, skinColor: 0x6d826e, hatColor: 0xd9a520, isBoss: true },
  boss_goldzahn_grigor: { name: "Goldzahn-Grigor (Tresor-Boss)", hp: 510, speed: 2.4, damage: 24, scale: 1.0, shirtColor: 0x1c2533, pantsColor: 0x151922, skinColor: 0x778578, hatColor: 0xc9a66b, isBoss: true },
};

export interface CombatEvents {
  hits: number;
  kills: number;
  bossKilled: string | null;
  elementalKills: number;
  playerDamageTaken: number;
  activeBoss: ZombieEntity | null;
}

export class ZombieSystem {
  public readonly entities: ZombieEntity[] = [];
  private nextId = 1;
  private readonly group = new THREE.Group();
  private readonly contactShadows: THREE.InstancedMesh;
  private readonly maxEntities = 68;
  private glbTemplates: Partial<Record<"shopper" | "staff" | "security" | "boss" | "black_knight" | "evo_stalker" | "boss_chef_gino" | "boss_rabatt_rainer" | "boss_tueftler_tobi" | "zombie_santa_mall" | "zombie_hazmat_bio" | "zombie_warehouse_boss" | "zombie_vault_guard" | "zombie_butcher" | "zombie_winter_coat" | "boss_bio_bauer" | "boss_goldzahn_grigor", THREE.Group>> = {};
  private chefCleaverTemplate: THREE.Group | null = null;
  public gmFunToys: GMFunToysState = {
    spawnDensity: "normal",
    respawnMode: "normal",
    bigHeadMode: false,
    zombieScale: 1.0,
    danceWave: false,
    moonGravity: false,
    hordeMagnet: false,
    freezeZombies: false,
    extraGore: false,
  };
  private clearedZones = new Set<ZoneId>();
  private zoneHadZombies = new Set<ZoneId>();
  private stragglerTimer = 0;
  private readonly burnVfxPool: { emitter: VolumetricFireEmitter; ownerId: number | null }[] = [];
  private readonly _hitPos = new THREE.Vector3();
  private readonly _impactDir = new THREE.Vector3();
  public readonly readyPromise: Promise<boolean>;

  // Shared geometries for low memory & high batching efficiency
  private readonly torsoGeo = ensureUV2(new THREE.BoxGeometry(0.5, 0.66, 0.28));
  private readonly headGeo = ensureUV2(new THREE.SphereGeometry(0.17, 10, 8));
  private readonly armGeo = ensureUV2(new THREE.BoxGeometry(0.14, 0.56, 0.14));
  private readonly legGeo = ensureUV2(new THREE.BoxGeometry(0.16, 0.68, 0.16));
  private readonly hatGeo = ensureUV2(new THREE.ConeGeometry(0.19, 0.34, 8));
  private readonly bossWeaponGeo = ensureUV2(new THREE.BoxGeometry(0.16, 1.55, 0.12));

  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _armQuat = new THREE.Quaternion();
  private readonly _armEuler = new THREE.Euler();
  private readonly _scale = new THREE.Vector3();
  private readonly _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _killPos = new THREE.Vector3();
  private readonly _killUp = new THREE.Vector3(0, 1, 0);
  private elapsedTime = 0;
  // Wave 36: Super-slim, text-free micro HP bar pool (ONLY shown on damaged regular zombies < 10m; 0 DC when none damaged!)
  private readonly microHpPool: THREE.InstancedMesh;
  private readonly _hpDummy = new THREE.Object3D();
  private readonly _hpCol = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const hpGeo = new THREE.PlaneGeometry(0.54, 0.055);
    const hpMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.88, depthTest: true, depthWrite: false });
    this.microHpPool = new THREE.InstancedMesh(hpGeo, hpMat, 16);
    this.microHpPool.name = "wave36_damaged_zombie_micro_hp";
    this.microHpPool.count = 0;
    this.microHpPool.visible = false;
    this.microHpPool.frustumCulled = false;
    this.group.add(this.microHpPool);
    this.group.name = "ZombieSystem";
    scene.add(this.group);

    // 1 single DrawCall for all dynamic zombie + boss contact shadows!
    const csGeo = new THREE.PlaneGeometry(1.15, 1.15);
    csGeo.rotateX(-Math.PI / 2);
    const csMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72
    });
    this.contactShadows = new THREE.InstancedMesh(csGeo, csMat, this.maxEntities);
    this.contactShadows.frustumCulled = false;
    this.contactShadows.visible = false; // Wave 23: unified into Luna's 1-DC ContactShadowPool
    scene.add(this.contactShadows);

    this.spawnInitialMallPopulation();

    const loader = new GLTFLoader();
    const loadOne = (key: "shopper" | "staff" | "security" | "boss" | "black_knight" | "evo_stalker" | "boss_chef_gino" | "boss_rabatt_rainer" | "boss_tueftler_tobi" | "zombie_santa_mall" | "zombie_hazmat_bio" | "zombie_warehouse_boss" | "zombie_vault_guard" | "zombie_butcher" | "zombie_winter_coat" | "boss_bio_bauer" | "boss_goldzahn_grigor", url: string) =>
      new Promise<boolean>((resolve) => {
        loader.load(
          url,
          (gltf) => {
            this.glbTemplates[key] = gltf.scene;
            resolve(true);
          },
          undefined,
          () => resolve(false)
        );
      });

    // Pre-allocate fixed pool of 6 burning VolumetricFireEmitters (0 leaks on zombie burn/death!)
    for (let i = 0; i < 6; i++) {
      const em = new VolumetricFireEmitter({ width: 0.62, height: 1.25, withLight: false });
      em.group.visible = false;
      this.group.add(em.group);
      this.burnVfxPool.push({ emitter: em, ownerId: null });
    }

    this.readyPromise = Promise.all([
      loadOne("shopper", "./models/zombie_shopper.glb"),
      loadOne("staff", "./models/zombie_staff.glb"),
      loadOne("security", "./models/zombie_security.glb"),
      new Promise<boolean>((resolve) => {
        loader.load(
          "./models/weapons/chef_cleaver.glb",
          (gltf) => {
            this.chefCleaverTemplate = gltf.scene;
            resolve(true);
          },
          undefined,
          () => resolve(false)
        );
      }),
      loadOne("boss", "./models/boss_maniac.glb"),
      loadOne("black_knight", "./models/boss_black_knight.glb"),
      loadOne("evo_stalker", "./models/zombie_evo_stalker.glb"),
      loadOne("boss_chef_gino", "./models/boss_chef_gino.glb"),
      loadOne("boss_rabatt_rainer", "./models/boss_rabatt_rainer.glb"),
      loadOne("boss_tueftler_tobi", "./models/boss_tueftler_tobi.glb"),
      loadOne("zombie_santa_mall", "./models/characters/zombie_santa_mall.glb"),
      loadOne("zombie_hazmat_bio", "./models/characters/zombie_hazmat_bio.glb"),
      loadOne("zombie_warehouse_boss", "./models/characters/zombie_warehouse_boss.glb"),
      loadOne("zombie_vault_guard", "./models/characters/zombie_vault_guard.glb"),
      loadOne("zombie_butcher", "./models/characters/zombie_butcher_aaa.glb"),
      loadOne("zombie_winter_coat", "./models/characters/zombie_winter_coat_aaa.glb"),
      loadOne("boss_bio_bauer", "./models/characters/boss_bio_bauer.glb"),
      loadOne("boss_goldzahn_grigor", "./models/characters/boss_goldzahn_grigor.glb"),
    ]).then((results) => {
      // Upgrade already-spawned zombies seamlessly to sculpted Blender GLBs
      for (const z of this.entities) {
        if (!z.alive) continue;
        this.attachSculptedModelToEntity(z);
      }
      return results.every(Boolean);
    });
  }

  private getTemplateKey(archetype: ZombieArchetype, isBoss: boolean): "shopper" | "staff" | "security" | "boss" | "black_knight" | "evo_stalker" | "boss_chef_gino" | "boss_rabatt_rainer" | "boss_tueftler_tobi" | "zombie_santa_mall" | "zombie_hazmat_bio" | "zombie_warehouse_boss" | "zombie_vault_guard" | "zombie_butcher" | "zombie_winter_coat" | "boss_bio_bauer" | "boss_goldzahn_grigor" {
    if (archetype === "boss_black_knight") return "black_knight";
    if (archetype === "boss_bio_bauer") return "boss_bio_bauer";
    if (archetype === "boss_goldzahn_grigor") return "boss_goldzahn_grigor";
    if (archetype === "food_chef" && isBoss) return "boss_chef_gino";
    if (archetype === "retail_clerk" && isBoss) return "boss_rabatt_rainer";
    if (archetype === "santa_elf" && isBoss) return "boss_tueftler_tobi";
    if (archetype === "zombie_santa_mall") return "zombie_santa_mall";
    if (archetype === "zombie_hazmat_bio") return "zombie_hazmat_bio";
    if (archetype === "zombie_warehouse_boss") return "zombie_warehouse_boss";
    if (archetype === "zombie_vault_guard") return "zombie_vault_guard";
    if (archetype === "zombie_butcher") return "zombie_butcher";
    if (archetype === "zombie_winter_coat") return "zombie_winter_coat";
    if (archetype === "evo") return "evo_stalker";
    if (isBoss) return "boss";
    if (archetype === "sector51_tech") return "zombie_hazmat_bio";
    if (archetype === "security_guard") return "security";
    if (
      archetype === "food_chef" ||
      archetype === "food_barista" ||
      archetype === "retail_clerk" ||
      archetype === "santa_elf" ||
      archetype === "techzone_clerk" ||
      archetype === "pharmacy_clerk" ||
      archetype === "hardware_clerk" ||
      archetype === "crystal_jeweler"
    ) {
      return "staff";
    }
    return "shopper";
  }

  private attachSculptedModelToEntity(z: ZombieEntity): void {
    const spec = ARCHETYPE_SPECS[z.archetype];
    const key = this.getTemplateKey(z.archetype, z.isBoss);
    const tpl = this.glbTemplates[key];
    if (!tpl) return;

    // Clear fallback children
    while (z.mesh.children.length > 0) {
      z.mesh.remove(z.mesh.children[0]);
    }

    const isWave32ShopZombie = key === "zombie_butcher" || key === "zombie_winter_coat";
    const clone = SkeletonUtils.clone(tpl);
    clone.rotation.y = isWave32ShopZombie ? 0 : Math.PI; // Wave-32 Finja shop zombies are native Front +Z!
    const nodes: NonNullable<ZombieEntity["glbNodes"]> = {};
    z.hitMaterials = [];

    const tuneMat = (cm: THREE.Material) => {
      const sm = cm as THREE.MeshStandardMaterial;
      if (sm.isMeshStandardMaterial) {
        tuneCharacterMaterialRealism(sm);
        if (isWave32ShopZombie) {
          const mn = (sm.name || "").toLowerCase();
          if (mn.includes("apron") || mn.includes("leather") || mn.includes("boot") || mn.includes("blood")) {
            sm.roughness = 0.38;
            sm.metalness = 0.06;
            sm.envMapIntensity = 0.55;
          } else if (mn.includes("skin") || mn.includes("face")) {
            sm.roughness = 0.72;
            sm.metalness = 0.0;
            sm.envMapIntensity = 0.28;
          } else {
            // Matte fabric roughness 0.85..0.92 on cloth (shirt, parka, scarf, jeans, pants)
            sm.roughness = 0.89;
            sm.metalness = 0.0;
            sm.envMapIntensity = 0.22;
          }
        } else if (!z.isBoss) {
          sm.color.multiplyScalar(0.78);
          sm.color.lerp(new THREE.Color(0x3a1c1a), 0.12);
        }
        if (sm.bumpMap) sm.bumpScale = Math.max(sm.bumpScale || 0.03, 0.044);
        applyFresnelRim(sm, z.isBoss ? 0xff6e4a : 0x9ad2ff, z.isBoss ? 0.26 : 0.10, 3.8);
        z.hitMaterials.push(sm);
      }
      if ((key === "staff" && cm.name.includes("UniformMat")) || (key === "shopper" && cm.name.includes("CoatMat"))) {
        sm.color.setHex(spec.shirtColor);
      }
      return cm;
    };

    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        ensureUV2(mesh.geometry);
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => tuneMat(m.clone()));
        } else if (mesh.material) {
          mesh.material = tuneMat(mesh.material.clone());
        }
      }
      if (["Torso", "Head", "ArmL", "ArmR", "LegL", "LegR"].includes(obj.name)) {
        nodes[obj.name as keyof typeof nodes] = obj;
      } else if (obj.name === "Spine") {
        nodes.Torso = obj;
      } else if (obj.name === "LeftUpperArm") {
        nodes.ArmL = obj;
      } else if (obj.name === "RightUpperArm") {
        nodes.ArmR = obj;
      } else if (obj.name === "LeftUpperLeg") {
        nodes.LegL = obj;
      } else if (obj.name === "RightUpperLeg") {
        nodes.LegR = obj;
      }
    });

    const restQuats: NonNullable<ZombieEntity["glbRestQuats"]> = {};
    for (const k of ["Torso", "Head", "ArmL", "ArmR", "LegL", "LegR"] as const) {
      if (nodes[k]) restQuats[k] = nodes[k]!.quaternion.clone();
    }
    const armLQ = restQuats.ArmL;
    z.glbHasPosedArms = Boolean(armLQ && (Math.abs(armLQ.x) > 0.12 || Math.abs(armLQ.y) > 0.12 || Math.abs(armLQ.z) > 0.12));
    z.glbIsNativePlusZ = isWave32ShopZombie;
    z.glbRestQuats = restQuats;

    // Wave 26 (Nora Veto #1): Seat Lena's sculpted AAA Butcher Cleaver GLB dead-center inside Chef Gino's right FIST!
    // In ArmR's flipped bone-local space (rot=-0.88,0.33,0.33,0.12), +Y points down the arm to the wrist/fist at +0.56!
    if (key === "boss_chef_gino" && nodes.ArmR) {
      const cleaverRoot = new THREE.Group();
      cleaverRoot.name = "ChefGino_ButcherCleaver";
      if (this.chefCleaverTemplate) {
        const cl = this.chefCleaverTemplate.clone(true);
        cl.scale.setScalar(1.18);
        cleaverRoot.add(cl);
      } else {
        const bladeMat = new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.28, metalness: 0.88, envMapIntensity: 1.35 });
        const handleMat = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.78, metalness: 0.05 });
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.18, 0.05), handleMat);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.32, 0.15), bladeMat);
        blade.position.set(0, 0.24, 0.03);
        cleaverRoot.add(handle, blade);
      }
      cleaverRoot.position.set(0.0, 0.56, 0.02);
      cleaverRoot.rotation.set(Math.PI * 0.48, 0.12, 0.0);
      nodes.ArmR.add(cleaverRoot);
    }

    z.mesh.add(clone);
    z.mesh.scale.setScalar(z.isBoss ? 1.0 : spec.scale);
    z.glbNodes = nodes;
    // Apply immediate organic hunched rest pose so frame-0 / distant zombies NEVER render in bind A-pose!
    this._armEuler.order = "XZY";
    const isPlusZ = Boolean(z.glbIsNativePlusZ);
    const isButcherInit = key === "zombie_butcher";
    // Wave 33 (Nora Veto #1): Native +Z shop zombies (clone.rotation.y=0) need NEGATIVE reachX to swing arms FORWARD (+Z) and gentler tuckZ so both arms clear thick apron/coat with ZERO torso clipping!
    const initTuck = isPlusZ ? (isButcherInit ? 0.34 : 0.22) : (z.glbHasPosedArms ? 0.72 : 0.74);
    const initReachL = isPlusZ ? -0.62 : 0.55;
    const initReachR = isPlusZ ? -0.44 : 0.28;
    if (nodes.Torso) nodes.Torso.rotation.set(isPlusZ ? 0.14 : -0.26, 0.08, 0.04);
    if (nodes.Head) nodes.Head.rotation.set(isPlusZ ? -0.08 : 0.14, -0.06, 0.10);
    if (nodes.ArmL) {
      this._armEuler.set(initReachL, isPlusZ ? -0.08 : 0.08, -initTuck);
      this._armQuat.setFromEuler(this._armEuler);
      if (z.glbHasPosedArms && restQuats.ArmL) nodes.ArmL.quaternion.copy(this._armQuat).multiply(restQuats.ArmL);
      else { nodes.ArmL.rotation.order = "XZY"; nodes.ArmL.rotation.set(initReachL, 0.08, -initTuck); }
    }
    if (nodes.ArmR) {
      this._armEuler.set(initReachR, isPlusZ ? 0.08 : -0.08, initTuck);
      this._armQuat.setFromEuler(this._armEuler);
      if (z.glbHasPosedArms && restQuats.ArmR) nodes.ArmR.quaternion.copy(this._armQuat).multiply(restQuats.ArmR);
      else { nodes.ArmR.rotation.order = "XZY"; nodes.ArmR.rotation.set(initReachR, -0.08, initTuck); }
    }
  }

  private buildZombieMesh(spec: ArchetypeSpec, archetype: ZombieArchetype): THREE.Group {
    const fabricTex = getPBRTextures("fabricDark", 1, 1);
    const skinTex = getPBRTextures("snowPlaster", 1, 1);
    const metalTex = getPBRTextures("gunmetal", 1, 1);

    const isMetal = archetype === "boss_black_knight" || archetype === "medieval_reenactor";
    const shirtMat = new THREE.MeshStandardMaterial({
      map: (isMetal ? metalTex : fabricTex).map,
      normalMap: (isMetal ? metalTex : fabricTex).normalMap,
      roughnessMap: (isMetal ? metalTex : fabricTex).roughnessMap,
      aoMap: (isMetal ? metalTex : fabricTex).aoMap,
      color: spec.shirtColor,
      roughness: isMetal ? 0.36 : 0.90,
      metalness: isMetal ? 0.82 : 0.02,
      envMapIntensity: isMetal ? 1.45 : 0.28
    });

    const pantsMat = new THREE.MeshStandardMaterial({
      map: fabricTex.map,
      normalMap: fabricTex.normalMap,
      roughnessMap: fabricTex.roughnessMap,
      aoMap: fabricTex.aoMap,
      color: spec.pantsColor,
      roughness: 0.90,
      metalness: 0.02,
      envMapIntensity: 0.28
    });

    const skinMat = new THREE.MeshStandardMaterial({
      map: skinTex.map,
      normalMap: skinTex.normalMap,
      roughnessMap: skinTex.roughnessMap,
      aoMap: skinTex.aoMap,
      color: spec.skinColor,
      roughness: 0.68,
      metalness: 0.04
    });

    const g = new THREE.Group();
    const torso = new THREE.Mesh(this.torsoGeo, shirtMat);
    torso.position.y = 1.12;
    g.add(torso);

    const head = new THREE.Mesh(this.headGeo, skinMat);
    head.position.y = 1.66;
    g.add(head);

    if (spec.hatColor !== undefined) {
      const hatMat = new THREE.MeshStandardMaterial({
        map: fabricTex.map,
        normalMap: fabricTex.normalMap,
        roughnessMap: fabricTex.roughnessMap,
        aoMap: fabricTex.aoMap,
        color: spec.hatColor,
        roughness: 0.65,
        metalness: isMetal ? 0.8 : 0.05
      });
      const hat = new THREE.Mesh(this.hatGeo, hatMat);
      hat.position.y = 1.94;
      g.add(hat);
    }

    // Outstretched zombie arms
    const lArm = new THREE.Mesh(this.armGeo, shirtMat);
    lArm.position.set(-0.33, 1.32, 0.24);
    lArm.rotation.x = -Math.PI * 0.42;
    g.add(lArm);

    const rArm = new THREE.Mesh(this.armGeo, shirtMat);
    rArm.position.set(0.33, 1.32, 0.24);
    rArm.rotation.x = -Math.PI * 0.42;
    g.add(rArm);

    const lLeg = new THREE.Mesh(this.legGeo, pantsMat);
    lLeg.position.set(-0.14, 0.36, 0);
    g.add(lLeg);

    const rLeg = new THREE.Mesh(this.legGeo, pantsMat);
    rLeg.position.set(0.14, 0.36, 0);
    g.add(rLeg);

    // Boss weapon (Candy-Cane Chainsaw for Santa / Greatsword for Black Knight)
    if (spec.isBoss) {
      const wMat = new THREE.MeshStandardMaterial({
        map: metalTex.map,
        normalMap: metalTex.normalMap,
        roughnessMap: metalTex.roughnessMap,
        aoMap: metalTex.aoMap,
        color: archetype === "boss_santa" ? 0xd92638 : 0x2f343d,
        emissive: archetype === "boss_santa" ? 0xff4422 : 0xcc2233,
        emissiveIntensity: 1.4,
        roughness: 0.28,
        metalness: 0.85
      });
      const bossW = new THREE.Mesh(this.bossWeaponGeo, wMat);
      bossW.position.set(0.46, 1.35, 0.58);
      bossW.rotation.x = Math.PI * 0.28;
      g.add(bossW);
    }

    g.scale.setScalar(spec.scale);
    return g;
  }

  private releaseBurnVfx(z: ZombieEntity): void {
    for (const slot of this.burnVfxPool) {
      if (slot.ownerId === z.id) {
        slot.ownerId = null;
        slot.emitter.group.visible = false;
      }
    }
    z.burnVfx = undefined;
  }

  private acquireBurnVfx(z: ZombieEntity): VolumetricFireEmitter | undefined {
    if (z.burnVfx) return z.burnVfx;
    const free = this.burnVfxPool.find(s => s.ownerId === null);
    if (!free) return undefined;
    free.ownerId = z.id;
    free.emitter.group.visible = true;
    z.burnVfx = free.emitter;
    return free.emitter;
  }

  private disposeZombieMesh(mesh: THREE.Group): void {
    mesh.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        if (Array.isArray(m.material)) m.material.forEach(mat => mat.dispose());
        else m.material?.dispose();
      }
    });
    this.group.remove(mesh);
  }

  public spawnZombie(archetype: ZombieArchetype, zone: ZoneId, pos: THREE.Vector3, overrideName?: string, iceWeakness?: boolean): ZombieEntity | null {
    // Recycle dead zombie slots so maxEntities (64) NEVER locks full!
    let reuseIdx = -1;
    if (this.entities.length >= this.maxEntities) {
      reuseIdx = this.entities.findIndex(e => !e.alive);
      if (reuseIdx < 0) return null;
      const old = this.entities[reuseIdx];
      this.releaseBurnVfx(old);
      this.disposeZombieMesh(old.mesh);
    }
    const spec = ARCHETYPE_SPECS[archetype];
    const mesh = this.buildZombieMesh(spec, archetype);
    mesh.position.copy(pos);
    this.group.add(mesh);

    const entity: ZombieEntity = {
      id: this.nextId++,
      archetype,
      displayName: overrideName ?? spec.name,
      zone,
      isBoss: Boolean(spec.isBoss || overrideName !== undefined),
      mesh,
      position: pos.clone(),
      yaw: Math.random() * Math.PI * 2,
      hp: overrideName && !spec.isBoss ? Math.round(spec.hp * 2.8) : spec.hp,
      maxHp: overrideName && !spec.isBoss ? Math.round(spec.hp * 2.8) : spec.hp,
      speed: spec.speed,
      damage: overrideName && !spec.isBoss ? Math.round(spec.damage * 1.4) : spec.damage,
      radius: 0.45 * spec.scale,
      attackCooldown: 0,
      attackWindup: 0,
      staggerTimer: 0,
      hitFlashTimer: 0,
      emberPulseTimer: 0,
      frostPulseTimer: 0,
      burnTimer: 0,
      freezeTimer: 0,
      shockTimer: 0,
      hitMaterials: [],
      knockVx: 0,
      knockVz: 0,
      knockAge: 99,
      knockV0: 0,
      knockDrag: 4.0,
      knockDirX: 0,
      knockDirZ: 1,
      knockPitch: 0,
      knockRoll: 0,
      vy: 0,
      airborne: false,
      alive: true,
      walkPhase: Math.random() * Math.PI * 2,
      telegraphTimer: 0,
      chorusTimer: 0,
      iceWeakness: Boolean(iceWeakness),
    };
    this.zoneHadZombies.add(zone);
    this.clearedZones.delete(zone);
    mesh.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
        if (m && m.isMeshStandardMaterial) entity.hitMaterials.push(m);
      }
    });
    this.attachSculptedModelToEntity(entity);
    if (reuseIdx >= 0) {
      this.entities[reuseIdx] = entity;
    } else {
      this.entities.push(entity);
    }
    return entity;
  }

  private spawnInitialMallPopulation(): void {
    // 0. Wave 14: Guaranteed Exterior Event Mini-Bosses (Finja AAA GLBs)
    this.spawnZombie("boss_bio_bauer", "biohazard_checkpoint", new THREE.Vector3(-16.0, 0, 96.0));
    this.spawnZombie("boss_goldzahn_grigor", "radar_armored_convoy", new THREE.Vector3(22.0, 0, 86.0));
    // 0. Wave 12/15B: 5 Forbidden-Places Strict 1:1 Named Shop Staff + Mall-Santa & Hazmat Bio-Zombies!
    const forbiddenStaffMap: Record<string, ZombieArchetype> = {
      emp_area51: "sector51_tech",
      emp_crystal_cave: "crystal_jeweler",
      emp_bank_vault: "zombie_vault_guard",
      emp_terracotta: "medieval_reenactor",
      emp_prepper: "zombie_hazmat_bio",
    };
    for (const shop of FORBIDDEN_SHOPS) {
      const arch: ZombieArchetype = forbiddenStaffMap[shop.employeeId] ?? "retail_clerk";
      this.spawnZombie(arch, shop.zone, new THREE.Vector3(shop.pos[0], 0, shop.pos[2] + (shop.pos[2] >= 0 ? -2.2 : 2.2)));
    }
    // Mall-Santas in Atrium (near Santa Throne) & Shopping Gallery
    this.spawnZombie("zombie_santa_mall", "atrium", new THREE.Vector3(-4.2, 0, -10.5));
    this.spawnZombie("zombie_santa_mall", "atrium", new THREE.Vector3(4.5, 0, -9.8));
    this.spawnZombie("zombie_santa_mall", "shopping_gallery", new THREE.Vector3(34.5, 0, 2.2));
    // Hazmat Bio-Zombies at Biohazard Checkpoint & Doomsday Bunker
    this.spawnZombie("zombie_hazmat_bio", "biohazard_checkpoint", new THREE.Vector3(-19.5, 0, 93.0));
    this.spawnZombie("zombie_hazmat_bio", "biohazard_checkpoint", new THREE.Vector3(-12.5, 0, 94.5));
    this.spawnZombie("zombie_hazmat_bio", "doomsday_bunker", new THREE.Vector3(-49.0, 0, 82.0));
    this.spawnZombie("zombie_hazmat_bio", "ferris_wheel_ruin", new THREE.Vector3(8.5, 0, 114.0));
    this.spawnZombie("security_guard", "radar_armored_convoy", new THREE.Vector3(21.5, 0, 86.5));

    // 1. Atrium: Shoppers/Normal + 4 matching retail_clerk staff at the 4 Atrium Holiday Kiosks (1:1 Shop-Staff!)
    const kioskAngles = [Math.PI * 0.25, -Math.PI * 0.75];
    kioskAngles.forEach((ka) => {
      this.spawnZombie("retail_clerk", "atrium", new THREE.Vector3(Math.cos(ka) * 13.8, 0, Math.sin(ka) * 13.8));
    });
    const atriumTypes: ZombieArchetype[] = [
      "normal", "fresh", "evo", "brute"
    ];
    atriumTypes.forEach((t, i) => {
      const a = (i / atriumTypes.length) * Math.PI * 2 + 0.3;
      const r = 9.5 + (i % 3) * 3.8;
      this.spawnZombie(t, "atrium", new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    });

    // Helper to spawn inside a specific radial wing (Shop-Matched Mall Staff!)
    const spawnInWing = (zone: ZoneId, types: ZombieArchetype[]) => {
      const w = WINGS.find(x => x.id === zone)!;
      const cosA = Math.cos(w.angleRad);
      const sinA = Math.sin(w.angleRad);
      types.forEach((t, i) => {
        const along = 30 + (i % 4) * 5.2;
        const perp = ((i % 3) - 1) * 3.6;
        const x = cosA * along - sinA * perp;
        const z = sinA * along + cosA * perp;
        this.spawnZombie(t, zone, new THREE.Vector3(x, 0, z));
      });
    };

    // 2. North: Santa's Winter Plaza (STRICTLY 1:1 Santa Plaza Elves, Mall-Santa + SANTA MANIAC BOSS)
    spawnInWing("santa_plaza", ["santa_elf", "santa_elf", "zombie_santa_mall", "boss_santa"]);

    // 3. West: Festive Food Court (STRICTLY 1:1 Food Court Chefs & Baristas!)
    spawnInWing("food_court", ["food_chef", "food_chef", "food_barista", "food_barista", "food_chef", "food_barista"]);
    this.spawnZombie("food_chef", "food_court", new THREE.Vector3(-37.5, 0, 0.2), "Chefkoch «Flammen-Gino»");

    // 4. North-East: Medieval Christmas Wing + WINTER HARDWARE (STRICTLY 1:1 Medieval Reenactors, Hardware Clerk + BLACK KNIGHT BOSS)
    spawnInWing("medieval_wing", ["medieval_reenactor", "medieval_reenactor", "medieval_reenactor", "hardware_clerk", "boss_black_knight"]);

    // 5. South-West: Security & Shelter Hub + TECHZONE + HOLIDAY PHARMACY (STRICTLY 1:1 Security Guards & Tech/Pharmacy Clerks)
    spawnInWing("security_shelter", ["security_guard", "security_guard", "techzone_clerk", "pharmacy_clerk"]);

    // 6. East: Shopping & Arcade Gallery (STRICTLY 1:1 Retail Clerks & Boutique Mall-Santa)
    spawnInWing("shopping_gallery", ["retail_clerk", "retail_clerk", "retail_clerk", "zombie_santa_mall"]);

    // 7. South/West Exterior: Snowy Black-Friday Parking Lot Zombies
    this.spawnZombie("holiday_shopper", "parking_lot", new THREE.Vector3(-20, 0, 64));
    this.spawnZombie("security_guard", "parking_lot", new THREE.Vector3(-12, 0, 69));
    this.spawnZombie("fresh", "parking_lot", new THREE.Vector3(-24, 0, 72));
    this.spawnZombie("holiday_shopper", "parking_lot", new THREE.Vector3(-14, 0, 76));

    // 8. East Exterior: Winter Film-Set Backlot Crew & Stunt Zombies
    this.spawnZombie("fresh", "film_backlot", new THREE.Vector3(68, 0, -4));
    this.spawnZombie("evo", "film_backlot", new THREE.Vector3(74, 0, 4));
    this.spawnZombie("security_guard", "film_backlot", new THREE.Vector3(78, 0, -3));
    this.spawnZombie("holiday_shopper", "film_backlot", new THREE.Vector3(71, 0, 6));

    // 9. North Exterior: Outdoor Holiday Market Zombies
    this.spawnZombie("santa_elf", "holiday_market", new THREE.Vector3(-5, 0, -68));
    this.spawnZombie("holiday_shopper", "holiday_market", new THREE.Vector3(6, 0, -72));

    // 10. Wave 13: 1:1 Zone-Staff Underground, Loading Dock, Backhouse & Vault Guard Zombies
    this.spawnZombie("zombie_vault_guard", "radar_armored_convoy", new THREE.Vector3(24.0, 0, 85.0));
    this.spawnZombie("zombie_vault_guard", "ug_garage", new THREE.Vector3(6.0, -5.5, 4.0));
    this.spawnZombie("security_guard", "ug_garage", new THREE.Vector3(-8.0, -5.5, 14.0));
    this.spawnZombie("fresh", "ug_garage", new THREE.Vector3(14.0, -5.5, 12.0));
    this.spawnZombie("zombie_hazmat_bio", "ug_utility", new THREE.Vector3(-38.0, -5.5, 24.0));
    this.spawnZombie("zombie_warehouse_boss", "ug_warehouse", new THREE.Vector3(-34.0, -5.5, -30.0));
    this.spawnZombie("zombie_warehouse_boss", "ug_warehouse", new THREE.Vector3(-42.0, -5.5, -26.0));
    this.spawnZombie("zombie_warehouse_boss", "loading_dock", new THREE.Vector3(-62.0, 0, 28.0));
    this.spawnZombie("retail_clerk", "backhouse_corridor", new THREE.Vector3(-57.0, 0, -6.0));

    // 11. Wave 31: Shop-Matched Zombies INSIDE the 6 Truly Walkable DR4 Shops!
    const shopArchetype: Record<string, ZombieArchetype> = {
      hardware: "hardware_clerk",
      toys: "santa_elf",
      sports: "zombie_winter_coat",
      fashion: "zombie_winter_coat",
      deli: "zombie_butcher",
      pharmacy: "pharmacy_clerk",
    };
    for (const shop of WALKABLE_SHOPS) {
      const arch = shopArchetype[shop.id] ?? "retail_clerk";
      this.spawnZombie(arch, "atrium", shopLocalToWorld(shop, 4.6, 0.75, 0));
    }

  }

  public spawnBossNear(zone: ZoneId, pos: THREE.Vector3): ZombieEntity | null {
    const bossType: ZombieArchetype =
      zone === "medieval_wing" ? "boss_black_knight"
      : zone === "biohazard_checkpoint" ? "boss_bio_bauer"
      : zone === "radar_armored_convoy" ? "boss_goldzahn_grigor"
      : "boss_santa";
    return this.spawnZombie(bossType, zone, pos.clone().add(new THREE.Vector3(0, 0, -4.5)));
  }

  /** Wave 14 (Damira): 2-Phase Punchy Knockback (Impact-Snap 0-90ms -> Stagger Decay 90-420ms) + Horde Bowling. */
  public applyTwoPhaseKnockback(
    z: ZombieEntity,
    dirX: number,
    dirZ: number,
    kind: "light" | "heavy" | "finisher" | "boss" | "snowplow" | "lawnmower" | "security_cart",
    doBowling = false
  ): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    let v0 = 6.0, drag = 4.6, vy = 0, pitch = 0.24, roll = 0.14;
    if (z.isBoss && kind !== "snowplow") {
      v0 = 3.5; drag = 5.0; vy = 0; pitch = 0.14; roll = 0.08;
    } else if (kind === "heavy") {
      v0 = 8.5; drag = 3.8; vy = 1.6; pitch = 0.36; roll = 0.24;
    } else if (kind === "finisher") {
      v0 = 10.5; drag = 3.1; vy = 3.2; pitch = 0.48; roll = 0.32;
    } else if (kind === "snowplow") {
      v0 = 11.0; drag = 3.0; vy = 4.2; pitch = 0.52; roll = 0.35;
    } else if (kind === "security_cart") {
      v0 = 9.2; drag = 3.4; vy = 2.6; pitch = 0.44; roll = 0.28;
    } else if (kind === "lawnmower") {
      v0 = 6.5; drag = 4.2; vy = 0.8; pitch = 0.30; roll = 0.22;
    }
    z.knockAge = 0;
    z.knockV0 = v0;
    z.knockDrag = drag;
    z.knockDirX = nx;
    z.knockDirZ = nz;
    z.knockVx = nx * v0;
    z.knockVz = nz * v0;
    z.knockPitch = pitch;
    z.knockRoll = (z.id % 2 === 0 ? 1 : -1) * roll;
    if (vy > 0) {
      z.vy = Math.max(z.vy, vy);
      z.airborne = true;
    }
    z.staggerTimer = Math.max(z.staggerTimer, z.isBoss ? 0.22 : 0.42);

    // Horde-Bowling: nudge up to 2 alive neighbors within 1.45m behind struck zombie (0 damage)
    if (doBowling) {
      let bowled = 0;
      for (let i = 0; i < this.entities.length && bowled < 2; i++) {
        const nb = this.entities[i];
        if (!nb.alive || nb.id === z.id) continue;
        const bx = nb.position.x - z.position.x;
        const bz = nb.position.z - z.position.z;
        const dSq = bx * bx + bz * bz;
        if (dSq > 0.01 && dSq <= 1.45 * 1.45) {
          this.applyTwoPhaseKnockback(nb, nx, nz, "light", false);
          nb.knockV0 *= 0.55;
          nb.knockVx *= 0.55;
          nb.knockVz *= 0.55;
          bowled++;
        }
      }
    }
  }

  public applyPlayerAttack(
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    weapon: WeaponDef,
    isHeavy: boolean,
    oneHitKill: boolean,
    maxGore: boolean,
    gore: DR4GoreSystem,
    onHit?: (pos: THREE.Vector3, dir: THREE.Vector3, floorY: number) => void
  ): { hits: number; kills: number; bossKilled: string | null; elementalKills: number } {
    let hits = 0;
    let kills = 0;
    let bossKilled: string | null = null;
    let elementalKills = 0;

    const minDot = Math.cos(THREE.MathUtils.degToRad(Math.min(240, weapon.arcDeg * 0.62)));
    const baseDmg = oneHitKill ? 9999 : isHeavy ? weapon.heavyDamage : weapon.damage;

    const killZombie = (z: ZombieEntity, elem: WeaponDef["element"], dxN: number, dzN: number) => {
      z.alive = false;
      z.mesh.visible = false;
      this.releaseBurnVfx(z);
      kills++;
      if (elem !== "none") elementalKills++;
      if (z.isBoss) bossKilled = z.displayName;
      this._hitPos.set(z.position.x, z.position.y + 1.15, z.position.z);
      this._impactDir.set(dxN, 0.28, dzN).normalize();
      gore.spawnHitBurst(this._hitPos, this._impactDir, elem, true, maxGore);
    };

    for (let i = 0; i < this.entities.length; i++) {
      const z = this.entities[i];
      if (!z.alive) continue;
      const dx = z.position.x - origin.x;
      const dy = (z.position.y + 1.0) - origin.y;
      const dz = z.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > weapon.range + z.radius + 0.32 || Math.abs(dy) > 2.3) continue;

      const invD = dist > 0.001 ? 1 / dist : 1;
      const dxN = dx * invD;
      const dzN = dz * invD;
      const dot = dxN * forward.x + dzN * forward.z;
      if (dist > 1.35 && dot < minDot) continue;

      hits++;
      // 1.6x Ice Weakness for Chefkoch Flammen-Gino!
      let dmg = baseDmg;
      if (weapon.element === "ice" && z.iceWeakness) dmg = Math.round(dmg * 1.6);

      // UPGRADE 2: Frost-Shatter Chain Finisher (heavy hit on frozen zombie -> burst + 2.6m chain shatter!)
      const wasFrozen = z.freezeTimer > 0;
      if (isHeavy && weapon.element === "ice" && wasFrozen) {
        dmg = Math.round(dmg * 2.1);
      }

      z.hp -= dmg;
      z.hitFlashTimer = 0.16;
      z.staggerTimer = z.isBoss ? 0.18 : 0.36;

      this.applyTwoPhaseKnockback(z, dxN, dzN, z.isBoss ? "boss" : isHeavy ? "heavy" : "light", isHeavy);
      if (z.chorusTimer > 0) {
        z.knockVx *= 1.5;
        z.knockVz *= 1.5;
        z.knockV0 *= 1.5;
      }
      if (onHit) {
        this._hitPos.set(z.position.x, z.position.y + 1.15, z.position.z);
        this._impactDir.set(dxN, 0.25, dzN).normalize();
        onHit(this._hitPos, this._impactDir, z.position.y);
      }

      if (weapon.element === "fire") { z.burnTimer = 4.0; z.emberPulseTimer = 0.7; }
      if (weapon.element === "ice") { z.freezeTimer = 3.5; z.frostPulseTimer = 0.7; }
      if (weapon.element === "electric") z.shockTimer = 2.5;

      const killed = z.hp <= 0;
      if (killed) {
        killZombie(z, weapon.element, dxN, dzN);
      } else {
        this._hitPos.set(z.position.x, z.position.y + 1.15, z.position.z);
        this._impactDir.set(dxN, 0.25, dzN).normalize();
        gore.spawnHitBurst(this._hitPos, this._impactDir, weapon.element, false, maxGore);
      }

      // Trigger Frost-Shatter 2.6m chain on frozen targets
      if (isHeavy && weapon.element === "ice" && wasFrozen) {
        let shattered = 0;
        for (let j = 0; j < this.entities.length && shattered < 6; j++) {
          const other = this.entities[j];
          if (!other.alive || other.id === z.id || other.freezeTimer <= 0) continue;
          const od = Math.hypot(other.position.x - z.position.x, other.position.z - z.position.z);
          if (od <= 2.6) {
            shattered++;
            other.hp -= Math.round(baseDmg * 1.4);
            other.hitFlashTimer = 0.18;
            other.frostPulseTimer = 0.7;
            if (other.hp <= 0) {
              killZombie(other, "ice", (other.position.x - z.position.x) / Math.max(0.1, od), (other.position.z - z.position.z) / Math.max(0.1, od));
            } else {
              this._hitPos.set(other.position.x, other.position.y + 1.1, other.position.z);
              this._impactDir.set(0, 0.6, 0);
              gore.spawnHitBurst(this._hitPos, this._impactDir, "ice", false, maxGore);
            }
          }
        }
      }

      // UPGRADE 3: Real Chain Lightning (electric heavy hit arcs up to 4 nearby zombies within 4.5m!)
      if (isHeavy && weapon.element === "electric") {
        let chained = 0;
        let prevX = z.position.x, prevY = z.position.y + 1.25, prevZ = z.position.z;
        for (let j = 0; j < this.entities.length && chained < 4; j++) {
          const other = this.entities[j];
          if (!other.alive || other.id === z.id) continue;
          const od = Math.hypot(other.position.x - prevX, other.position.z - prevZ);
          if (od <= 4.5) {
            chained++;
            gore.spawnLightningArc(prevX, prevY, prevZ, other.position.x, other.position.y + 1.25, other.position.z);
            other.shockTimer = 2.5;
            other.hitFlashTimer = 0.18;
            other.hp -= Math.round(baseDmg * 0.55);
            if (other.hp <= 0) {
              killZombie(other, "electric", (other.position.x - prevX) / Math.max(0.1, od), (other.position.z - prevZ) / Math.max(0.1, od));
            }
            prevX = other.position.x;
            prevY = other.position.y + 1.25;
            prevZ = other.position.z;
          }
        }
      }

      // UPGRADE 5a: Explosive 3.5m AoE Shockwave on explosive heavy hit
      if (isHeavy && weapon.element === "explosive") {
        for (let j = 0; j < this.entities.length; j++) {
          const other = this.entities[j];
          if (!other.alive || other.id === z.id) continue;
          const ox = other.position.x - z.position.x;
          const oz = other.position.z - z.position.z;
          const od = Math.hypot(ox, oz);
          if (od <= 3.5) {
            const invO = od > 0.01 ? 1 / od : 1;
            other.hp -= Math.round(baseDmg * 0.65);
            other.knockVx = ox * invO * 10.5;
            other.knockVz = oz * invO * 10.5;
            other.hitFlashTimer = 0.18;
            other.staggerTimer = 0.45;
            if (other.hp <= 0) {
              killZombie(other, "explosive", ox * invO, oz * invO);
            }
          }
        }
      }
    }

    return { hits, kills, bossKilled, elementalKills };
  }

  // UPGRADE 1: Charged Flammenschwert / Fire Wave (7m blazing ground wave igniting all zombies in path)
  public applyFireWave(
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    weapon: WeaponDef,
    oneHitKill: boolean,
    maxGore: boolean,
    gore: DR4GoreSystem
  ): { hits: number; kills: number; bossKilled: string | null; elementalKills: number } {
    gore.spawnFireWave(origin, forward);
    let hits = 0, kills = 0, elementalKills = 0;
    let bossKilled: string | null = null;
    const dmg = oneHitKill ? 9999 : Math.round(weapon.heavyDamage * 1.15);

    for (let i = 0; i < this.entities.length; i++) {
      const z = this.entities[i];
      if (!z.alive) continue;
      const dx = z.position.x - origin.x;
      const dz = z.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 7.2 || Math.abs(z.position.y - origin.y) > 2.2) continue;
      const invD = dist > 0.01 ? 1 / dist : 1;
      const dot = (dx * invD) * forward.x + (dz * invD) * forward.z;
      if (dist > 1.0 && dot < 0.45) continue;

      hits++;
      z.hp -= dmg;
      z.burnTimer = 4.5;
      z.hitFlashTimer = 0.18;
      z.staggerTimer = 0.4;
      z.knockVx = dx * invD * 9.0;
      z.knockVz = dz * invD * 9.0;
      const killed = z.hp <= 0;
      if (killed) {
        z.alive = false;
        z.mesh.visible = false;
        this.releaseBurnVfx(z);
        kills++;
        elementalKills++;
        if (z.isBoss) bossKilled = z.displayName;
      }
      this._hitPos.set(z.position.x, z.position.y + 1.1, z.position.z);
      this._impactDir.set(dx * invD, 0.35, dz * invD).normalize();
      gore.spawnHitBurst(this._hitPos, this._impactDir, "fire", killed, maxGore);
    }
    return { hits, kills, bossKilled, elementalKills };
  }

  // UPGRADE 4: LB+RB 360-deg DR4 Skill-Finisher (unlocked at Combo >= 10)
  public applySkillFinisher360(
    origin: THREE.Vector3,
    weapon: WeaponDef,
    oneHitKill: boolean,
    gore: DR4GoreSystem
  ): { hits: number; kills: number; bossKilled: string | null; elementalKills: number } {
    let hits = 0, kills = 0, elementalKills = 0;
    let bossKilled: string | null = null;
    const dmg = oneHitKill ? 9999 : Math.round(weapon.heavyDamage * 2.2);

    for (let i = 0; i < this.entities.length; i++) {
      const z = this.entities[i];
      if (!z.alive) continue;
      const dx = z.position.x - origin.x;
      const dz = z.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 4.6 || Math.abs(z.position.y - origin.y) > 2.4) continue;
      const invD = dist > 0.01 ? 1 / dist : 1;
      hits++;
      z.hp -= dmg;
      z.hitFlashTimer = 0.22;
      z.knockVx = dx * invD * 12.5;
      z.knockVz = dz * invD * 12.5;
      const killed = z.hp <= 0;
      if (killed) {
        z.alive = false;
        z.mesh.visible = false;
        this.releaseBurnVfx(z);
        kills++;
        if (weapon.element !== "none") elementalKills++;
        if (z.isBoss) bossKilled = z.displayName;
      }
      this._hitPos.set(z.position.x, z.position.y + 1.2, z.position.z);
      this._impactDir.set(dx * invD, 0.45, dz * invD).normalize();
      gore.spawnHitBurst(this._hitPos, this._impactDir, weapon.element, killed, true);
    }
    return { hits, kills, bossKilled, elementalKills };
  }

  // UPGRADE 5b: RT Quick-Throw Detonation (3.8m AoE blast)
  public applyExplosiveDetonation(
    pos: THREE.Vector3,
    element: WeaponDef["element"],
    oneHitKill: boolean,
    maxGore: boolean,
    gore: DR4GoreSystem
  ): { hits: number; kills: number; bossKilled: string | null; elementalKills: number } {
    let hits = 0, kills = 0, elementalKills = 0;
    let bossKilled: string | null = null;
    const dmg = oneHitKill ? 9999 : 88;
    for (let i = 0; i < this.entities.length; i++) {
      const z = this.entities[i];
      if (!z.alive) continue;
      const dx = z.position.x - pos.x;
      const dz = z.position.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 3.8 || Math.abs(z.position.y - pos.y) > 2.6) continue;
      const invD = dist > 0.01 ? 1 / dist : 1;
      hits++;
      z.hp -= (element === "ice" && z.iceWeakness) ? Math.round(dmg * 1.6) : dmg;
      if (element === "fire") z.burnTimer = 4.0;
      if (element === "ice") z.freezeTimer = 3.5;
      if (element === "electric") z.shockTimer = 2.5;
      z.knockVx = dx * invD * 11.0;
      z.knockVz = dz * invD * 11.0;
      z.hitFlashTimer = 0.2;
      const killed = z.hp <= 0;
      if (killed) {
        z.alive = false;
        z.mesh.visible = false;
        this.releaseBurnVfx(z);
        kills++;
        elementalKills++;
        if (z.isBoss) bossKilled = z.displayName;
      }
      this._hitPos.set(z.position.x, z.position.y + 1.1, z.position.z);
      this._impactDir.set(dx * invD, 0.5, dz * invD).normalize();
      gore.spawnHitBurst(this._hitPos, this._impactDir, element, killed, maxGore);
    }
    return { hits, kills, bossKilled, elementalKills };
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    world: CircularMallWorld,
    godMode: boolean,
    gore: DR4GoreSystem
  ): CombatEvents {
    let playerDamageTaken = 0;
    let kills = 0;
    let bossKilled: string | null = null;
    let elementalKills = 0;
    let activeBoss: ZombieEntity | null = null;

    let visibleRegularCount = 0;
    for (let i = 0; i < this.entities.length; i++) {
      const z = this.entities[i];
      if (!z.alive) {
        this.contactShadows.setMatrixAt(i, this._zeroMat);
        continue;
      }

      if (Math.abs(playerPos.y - z.position.y) > 3.2) {
        z.mesh.visible = false;
        this.contactShadows.setMatrixAt(i, this._zeroMat);
        continue;
      }
      const dx = playerPos.x - z.position.x;
      const dz = playerPos.z - z.position.z;
      const dist = Math.hypot(dx, dz);

      // Viktoria B9: sync hit radius & mesh scale with GM zombieScale
      const baseScale = ARCHETYPE_SPECS[z.archetype].scale;
      const effScale = baseScale * this.gmFunToys.zombieScale;
      z.radius = 0.45 * effScale;
      z.mesh.scale.setScalar(effScale);
      if (z.glbNodes?.Head) {
        const headSc = this.gmFunToys.bigHeadMode ? 2.35 : 1.0;
        z.glbNodes.Head.scale.setScalar(headSc);
      }

      // Viktoria B5/B7: Freeze & Horde Magnet run BEFORE >32m distance culling!
      if (this.gmFunToys.freezeZombies) {
        z.mesh.visible = dist < 28 || (z.isBoss && dist < 36);
        continue;
      }
      if (z.chorusTimer > 0) {
        z.chorusTimer = Math.max(0, z.chorusTimer - dt);
        z.mesh.visible = dist < 32 || (z.isBoss && dist < 40);
        const beat = Math.sin(this.elapsedTime * Math.PI * 4.0);
        z.mesh.rotation.z = beat * 0.16;
        z.mesh.scale.y = (ARCHETYPE_SPECS[z.archetype].scale * this.gmFunToys.zombieScale) * (1.0 + Math.abs(beat) * 0.08);
        if (z.chorusTimer <= 0) {
          z.mesh.rotation.z = 0;
          z.mesh.scale.y = ARCHETYPE_SPECS[z.archetype].scale * this.gmFunToys.zombieScale;
        }
        continue;
      }
      if (this.gmFunToys.hordeMagnet && dist > 3.2 && dist < 90) {
        const pullSpeed = z.speed * 1.45;
        z.position.x += (dx / dist) * pullSpeed * dt;
        z.position.z += (dz / dist) * pullSpeed * dt;
        z.yaw = Math.atan2(dx, dz);
        z.mesh.position.copy(z.position);
      }

      // Viktoria B8: Moon Gravity vertical physics
      if (z.airborne || z.vy !== 0) {
        z.position.y += z.vy * dt;
        z.vy -= (this.gmFunToys.moonGravity ? 6.5 : 22.0) * dt;
        const groundY = world.getFloorHeight(z.position.x, z.position.z, z.position.y);
        if (z.position.y <= groundY) {
          z.position.y = groundY;
          z.vy = 0;
          z.airborne = false;
        }
      }

      // Mobile 60-FPS distance culling for far-zone / exterior zombies
      const inRenderRange = dist < 32 || (z.isBoss && dist < 44);
      z.mesh.visible = inRenderRange;
      if (!inRenderRange) continue;
      const regCap = (playerPos.y > 3.0 || Math.hypot(playerPos.x, playerPos.z) > 26) ? 3 : 4;
      const visibleNow = z.isBoss ? dist < 30 : (dist < 16.5 && visibleRegularCount < regCap);
      if (visibleNow && !z.isBoss) visibleRegularCount++;
      z.mesh.visible = visibleNow;
      if (!visibleNow) {
        this.contactShadows.setMatrixAt(i, this._zeroMat);
        // Still tick active burn/shock DoT so off-screen burning zombies die cleanly!
        if (z.burnTimer > 0 || z.shockTimer > 0) {
          if (z.burnTimer > 0) { z.burnTimer = Math.max(0, z.burnTimer - dt); z.hp -= 16 * dt; }
          if (z.shockTimer > 0) { z.shockTimer = Math.max(0, z.shockTimer - dt); z.hp -= 12 * dt; }
          if (z.hp <= 0) {
            z.alive = false;
            this.releaseBurnVfx(z);
            kills++;
            elementalKills++;
            if (z.isBoss) bossKilled = z.displayName;
          }
        }
        continue;
      }
      const castNow = false;
      z.mesh.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = castNow;
      });

      // Shadow budget: castShadow ONLY for nearby zombies (<= 18 m) & bosses!
      const shouldCastShadow = dist <= 18.0 || z.isBoss;
      for (const child of z.mesh.children) {
        if (child.castShadow !== shouldCastShadow) child.castShadow = shouldCastShadow;
      }

      if (z.isBoss && dist < 18.0 && Math.abs(z.position.y - playerPos.y) < 3.5) {
        activeBoss = z;
      }

      // Elemental DoTs (burn / shock) + Volumetric GPU Fire on ignited zombies!
      if (z.burnTimer > 0) {
        z.burnTimer -= dt;
        z.hp -= 14 * dt;
        if (!z.burnVfx) {
          z.burnVfx = new VolumetricFireEmitter({ width: z.isBoss ? 0.85 : 0.56, height: z.isBoss ? 1.6 : 1.15, withLight: false });
          z.burnVfx.group.position.set(0, 0.55, 0);
          z.mesh.add(z.burnVfx.group);
        }
        z.burnVfx.group.visible = true;
        z.burnVfx.update(this.elapsedTime, 0.4, 1.05);
      } else if (z.burnVfx) {
        this.releaseBurnVfx(z);
      }
      if (z.freezeTimer > 0) {
        z.freezeTimer -= dt;
      }
      if (z.shockTimer > 0) {
        z.shockTimer -= dt;
        z.hp -= 10 * dt;
      }
      if (z.hp <= 0) {
        z.alive = false;
        z.mesh.visible = false;
        kills++;
        elementalKills++;
        if (z.isBoss) bossKilled = z.displayName;
        this._killPos.set(z.position.x, z.position.y + 1.1, z.position.z);
        gore.spawnHitBurst(this._killPos, this._killUp, z.burnTimer > 0 ? "fire" : "electric", true, false);
        this.contactShadows.setMatrixAt(i, this._zeroMat);
        continue;
      }

      // Wave 14 (Damira): 2-Phase Punchy Knockback (Phase A 0-90ms Snap -> Phase B 90-420ms Decay)
      if (z.knockAge < 0.42 && z.knockV0 > 0.01) {
        z.knockAge += dt;
        let speedNow = 0;
        if (z.knockAge <= 0.09) {
          speedNow = z.knockV0;
        } else if (z.knockAge < 0.42) {
          const tB = z.knockAge - 0.09;
          const u = tB / 0.33;
          speedNow = z.knockV0 * Math.exp(-z.knockDrag * tB) * Math.pow(1 - u, 1.5);
        }
        z.knockVx = z.knockDirX * speedNow;
        z.knockVz = z.knockDirZ * speedNow;
        z.position.x += z.knockVx * dt;
        z.position.z += z.knockVz * dt;
      } else if (Math.abs(z.knockVx) > 0.05 || Math.abs(z.knockVz) > 0.05) {
        z.position.x += z.knockVx * dt;
        z.position.z += z.knockVz * dt;
        z.knockVx *= Math.pow(0.04, dt);
        z.knockVz *= Math.pow(0.04, dt);
      }

      if (z.staggerTimer > 0) z.staggerTimer -= dt;
      if (z.attackCooldown > 0) z.attackCooldown -= dt;
      if (z.hitFlashTimer > 0) z.hitFlashTimer -= dt;
      if (z.emberPulseTimer > 0) z.emberPulseTimer = Math.max(0, z.emberPulseTimer - dt);
      if (z.frostPulseTimer > 0) z.frostPulseTimer = Math.max(0, z.frostPulseTimer - dt);

      // Chase & Attack AI
      const aggroDist = z.isBoss ? 22.0 : 16.0;
      const speedMult = z.freezeTimer > 0 ? 0.35 : z.shockTimer > 0 ? 0.5 : 1.0;

      if (z.staggerTimer <= 0 && dist < aggroDist && Math.abs(playerPos.y - z.position.y) < 3.0) {
        z.yaw = Math.atan2(dx, dz);
        const attackRange = z.isBoss ? (z.radius + 1.35) : (z.radius + 0.98);
        if (z.attackWindup > 0) {
          z.attackWindup -= dt;
          if (z.attackWindup <= 0) {
            z.attackWindup = 0;
            z.attackCooldown = z.isBoss ? 1.35 : 1.15;
            if (!godMode && dist <= attackRange + 0.35) {
              playerDamageTaken += z.damage;
            }
          }
        } else if (dist > attackRange) {
          const step = z.speed * speedMult * dt;
          z.position.x += (dx / dist) * step;
          z.position.z += (dz / dist) * step;
          z.walkPhase += dt * z.speed * 2.6 * speedMult;
        } else if (z.attackCooldown <= 0) {
          z.attackWindup = z.isBoss ? 0.48 : 0.36;
        }
      } else {
        z.attackWindup = 0;
      }

      world.resolveCollision(z.position, z.radius);
      if (!z.airborne) z.position.y = world.getFloorHeight(z.position.x, z.position.z, z.position.y);

      z.mesh.visible = dist < 36.0;
      z.mesh.position.copy(z.position);
      const cullDist = z.isBoss ? 32 : 19;
      const dSqCull = (z.position.x - playerPos.x) ** 2 + (z.position.z - playerPos.z) ** 2;
      z.mesh.visible = dSqCull <= cullDist * cullDist;
      z.mesh.rotation.y = z.yaw;
      z.mesh.rotation.z = z.staggerTimer > 0 ? 0.22 : Math.sin(z.walkPhase) * 0.06;

      // Wave 23: Organic Gritty Hunched Asymmetric Zombie Posture (Zero stiff T-pose, Zero-GC!)
      if (z.glbNodes && z.mesh.visible) {
        const n = z.glbNodes;
        const seed = (z.id * 1.6180339) % 1;
        const seed2 = (z.id * 2.7182818) % 1;
        const asym = seed > 0.5 ? 1 : -1;
        const breath = Math.sin(this.elapsedTime * (2.1 + seed * 0.8) + z.id) * 0.04;
        const stride = Math.sin(z.walkPhase);
        const limpStride = Math.sin(z.walkPhase + 0.32 * asym);
        const sway = Math.cos(z.walkPhase * 0.5);
        const lunge = z.attackCooldown > 0.75 ? Math.sin(((z.attackCooldown - 0.75) / 0.7) * Math.PI) : 0;
        const isStalker = z.archetype === "evo";
        const isChef = z.archetype === "food_chef";

        let kPitch = 0;
        let kRoll = 0;
        if (z.knockAge < 0.42) {
          if (z.knockAge <= 0.09) {
            const pA = z.knockAge / 0.09;
            kPitch = -z.knockPitch * pA;
            kRoll = z.knockRoll * pA;
          } else {
            const u = (z.knockAge - 0.09) / 0.33;
            kPitch = -z.knockPitch * (1 - u);
            kRoll = Math.sin(z.knockAge * 28) * 0.14 * (1 - u);
          }
        }

        const rq = z.glbRestQuats;
        // Wave 27 ROOT-CAUSE ZERO T/A-POSE: Staggered lurching legs (never stiff parallel legs even when idle!)
        const idleStrideOffset = (seed - 0.5) * 0.42;
        const legSwingL = stride * (isStalker ? 0.52 : 0.36) + idleStrideOffset;
        const legSwingR = -limpStride * (isStalker ? 0.48 : 0.30) - idleStrideOffset * 0.85;
        if (n.LegL) {
          if (rq?.LegL && Math.abs(rq.LegL.x) > 0.5) {
            n.LegL.quaternion.copy(rq.LegL);
            n.LegL.rotateX(legSwingL);
          } else {
            n.LegL.rotation.set(legSwingL, 0, 0.04 * asym);
          }
        }
        if (n.LegR) {
          if (rq?.LegR && Math.abs(rq.LegR.x) > 0.5) {
            n.LegR.quaternion.copy(rq.LegR);
            n.LegR.rotateX(legSwingR);
          } else {
            n.LegR.rotation.set(legSwingR, 0, -0.04 * asym);
          }
        }

        // Wave 35 Horror-Director Stalking Gait: organic shoulder-lead twist + eerie asymmetric head-tilt & subtle stalker twitch!
        const hunch = (isStalker ? 0.38 : z.isBoss ? 0.26 : 0.25 + seed * 0.14) + lunge * 0.24 + breath;
        const shoulderLead = stride * 0.14 + sway * 0.09;
        const eerieTwitch = Math.pow(Math.max(0, Math.sin(this.elapsedTime * (1.3 + seed * 0.9) + z.id * 2.1)), 7) * 0.14 * asym;
        if (n.Torso) {
          n.Torso.rotation.set(
            -hunch - kPitch,
            asym * (0.13 + seed2 * 0.12) + shoulderLead,
            sway * 0.11 + asym * 0.08 + kRoll
          );
        }
        if (n.Head) {
          n.Head.rotation.set(
            hunch * 0.54 + Math.sin(z.walkPhase * 0.5) * 0.08 + kPitch * 0.45,
            -asym * (0.11 + seed * 0.12) + eerieTwitch * 0.5,
            asym * (0.18 + seed2 * 0.11) + eerieTwitch - sway * 0.11 - kRoll * 0.8
          );
        }

        const windupRaise = z.attackWindup > 0 ? Math.sin(Math.min(1, z.attackWindup / 0.42) * Math.PI) * 0.85 : 0;
        const idleSway = Math.sin(this.elapsedTime * (1.7 + seed * 0.6) + z.id * 1.3) * 0.10;
        // Wave 27 VERIFIED 3D SKIN-SPACE ZERO T/A-POSE:
        // Verified via inverseBindMatrices on every character GLB:
        // Bind-pose ArmL has splay=32°..41° outward (+X). Pre-multiplying parent-space tuckZ=-0.68..-0.78 drops splay to -2°..+4° (ZERO A/T-pose!).
        // Asymmetric forward reach (one arm grabbing higher, one arm dragging lower) breaks all mannequin symmetry!
        const isSanta = z.archetype === "zombie_santa_mall" || z.archetype === "boss_santa";
        const isPlusZ = Boolean(z.glbIsNativePlusZ);
        const isButcher = z.archetype === "zombie_butcher";
        // Wave 33 (Nora Veto #1): Native +Z shop zombies (zombie_butcher_aaa & zombie_winter_coat_aaa) face +Z natively,
        // so R_x(reachX < 0) swings downward arms FORWARD (+Z), and gentle tuckZ keeps both arms 100% clear of thick apron/winter coat!
        const baseTuck = isPlusZ ? (isButcher ? 0.34 : 0.22) : (z.glbHasPosedArms ? 0.70 : 0.72);
        const tuckZL = -(isSanta ? 0.76 : baseTuck + seed * (isPlusZ ? 0.04 : 0.08)) + sway * 0.04;
        const tuckZR =  (isSanta ? 0.74 : baseTuck + seed2 * (isPlusZ ? 0.04 : 0.08)) - sway * 0.04;
        const highArmL = asym > 0;
        const rawReachL = (isSanta ? 0.56 : isStalker ? 0.84 : isPlusZ ? (highArmL ? 0.68 : 0.46) : highArmL ? (0.58 + seed * 0.28) : (0.16 + seed * 0.22)) + lunge * 0.45 + windupRaise * 0.35 + stride * 0.18 + idleSway;
        const rawReachR = (isSanta ? 0.42 : isChef ? 0.62 : isStalker ? 0.72 : isPlusZ ? (highArmL ? 0.44 : 0.66) : highArmL ? (0.18 + seed2 * 0.22) : (0.56 + seed2 * 0.28)) + lunge * 0.52 + windupRaise * 0.65 - stride * 0.18 - idleSway;
        const reachXL = isPlusZ ? -rawReachL : rawReachL;
        const reachXR = isPlusZ ? -rawReachR : rawReachR;
        const twistY = asym * (isPlusZ ? -0.09 : 0.11);
        if (z.glbHasPosedArms && rq?.ArmL && rq?.ArmR) {
          this._armEuler.order = "XZY";
          if (n.ArmL) {
            this._armEuler.set(reachXL, twistY, tuckZL);
            this._armQuat.setFromEuler(this._armEuler);
            n.ArmL.quaternion.copy(this._armQuat).multiply(rq.ArmL);
          }
          if (n.ArmR) {
            this._armEuler.set(reachXR, -twistY, tuckZR);
            this._armQuat.setFromEuler(this._armEuler);
            n.ArmR.quaternion.copy(this._armQuat).multiply(rq.ArmR);
          }
        } else {
          if (n.ArmL) {
            n.ArmL.rotation.order = "XZY";
            n.ArmL.rotation.set(reachXL, twistY, tuckZL);
          }
          if (n.ArmR) {
            n.ArmR.rotation.order = "XZY";
            n.ArmR.rotation.set(reachXR, -twistY, tuckZR);
          }
        }

        if (this.gmFunToys.danceWave) {
          const dance = Math.sin(this.elapsedTime * 7.5 + z.id);
          if (n.ArmL) n.ArmL.rotation.z = 0.6 + dance * 0.55;
          if (n.ArmR) n.ArmR.rotation.z = -0.6 - dance * 0.55;
          if (n.Torso) n.Torso.rotation.y = dance * 0.28;
        }
      }

      // Wave 14 (Damira): Real GLB Mesh Hit-Flash & Elemental Emissive Feedback (Zero-GC!)
      const hm = z.hitMaterials;
      if (hm && hm.length > 0) {
        let emHex = 0x000000;
        let emInt = 0;
        if (z.hitFlashTimer > 0.07) {
          emHex = 0x551010; // Wave 27: Grounded dark-crimson hit tint (ZERO snow-white emissive blowout!)
          emInt = 0.32;
        } else if (z.hitFlashTimer > 0) {
          emHex = 0x3a0b0b; // Subtle crimson decay
          emInt = 0.20;
        } else if (z.emberPulseTimer > 0) {
          // Wave 22 (GameDev-AI Ember Brand): Smooth 0.7s fire-hit charring pulse (em <= 0.44, 0 extra DC!)
          const u = z.emberPulseTimer / 0.7;
          emHex = 0xff5a1f;
          emInt = 0.44 * u * u;
        } else if (z.frostPulseTimer > 0) {
          // Wave 22 (GameDev-AI Frost Shatter): Smooth 0.7s crystalline frost glaze pulse (em <= 0.38, 0 extra DC!)
          const u = z.frostPulseTimer / 0.7;
          emHex = 0x7fd4ff;
          emInt = 0.38 * u;
        } else if (z.burnTimer > 0) {
          emHex = 0xff5a1f;
          emInt = 0.36;
        } else if (z.freezeTimer > 0) {
          emHex = 0x7fd4ff;
          emInt = 0.32;
        } else if (z.shockTimer > 0) {
          emHex = 0xffe044;
          emInt = 0.75;
        }
        for (let mIdx = 0; mIdx < hm.length; mIdx++) {
          const mat = hm[mIdx];
          if (mat.emissive) {
            mat.emissive.setHex(emHex);
            mat.emissiveIntensity = emInt;
          }
        }
      }

      // Grounded Contact Shadow instance
      const csScale = z.isBoss ? 1.85 : 1.1;
      this._pos.set(z.position.x, z.position.y + 0.02, z.position.z);
      this._quat.identity();
      this._scale.set(csScale, 1, csScale);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.contactShadows.setMatrixAt(i, this._mat);
    }

    for (let i = this.entities.length; i < this.maxEntities; i++) {
      this.contactShadows.setMatrixAt(i, this._zeroMat);
    }
    this.contactShadows.instanceMatrix.needsUpdate = true;

    // Wave 36: Update super-slim text-free micro HP bars ONLY for damaged regular zombies within < 10m
    let hpIdx = 0;
    for (let i = 0; i < this.entities.length && hpIdx < 16; i++) {
      const z = this.entities[i];
      if (!z.alive || z.isBoss || z.hp >= z.maxHp - 0.5) continue;
      const dx = z.position.x - playerPos.x;
      const dy = z.position.y - playerPos.y;
      const dz = z.position.z - playerPos.z;
      if (Math.abs(dy) > 3.0 || dx * dx + dz * dz > 100.0) continue;
      const ratio = Math.max(0.06, Math.min(1, z.hp / Math.max(1, z.maxHp)));
      this._hpDummy.position.set(z.position.x, z.position.y + 2.02, z.position.z);
      this._hpDummy.rotation.set(0, Math.atan2(playerPos.x - z.position.x, playerPos.z - z.position.z), 0);
      this._hpDummy.scale.set(ratio, 1, 1);
      this._hpDummy.updateMatrix();
      this.microHpPool.setMatrixAt(hpIdx, this._hpDummy.matrix);
      this._hpCol.setHex(ratio > 0.5 ? 0xf59e0b : 0xef4444);
      this.microHpPool.setColorAt(hpIdx, this._hpCol);
      hpIdx++;
    }
    this.microHpPool.count = hpIdx;
    this.microHpPool.visible = hpIdx > 0;
    if (hpIdx > 0) {
      this.microHpPool.instanceMatrix.needsUpdate = true;
      if (this.microHpPool.instanceColor) this.microHpPool.instanceColor.needsUpdate = true;
    }

    return { hits: 0, kills, bossKilled, elementalKills, playerDamageTaken, activeBoss };
  }

  /** Steam-valve radial blast that damages & knocks back zombies in radius. */
  public blastZombiesInRadius(
    center: THREE.Vector3,
    radius: number,
    damage: number,
    gore?: DR4GoreSystem
  ): { hits: number; kills: number; bossKilled: string | null } {
    let hits = 0;
    let kills = 0;
    let bossKilled: string | null = null;
    for (const z of this.entities) {
      if (!z.alive) continue;
      if (Math.abs(z.position.y - center.y) > 2.2) continue;
      const dx = z.position.x - center.x;
      const dz = z.position.z - center.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;
      hits++;
      z.hp -= damage;
      z.hitFlashTimer = 0.25;
      const nx = dist > 0.01 ? dx / dist : 1;
      const nz = dist > 0.01 ? dz / dist : 0;
      z.knockVx = nx * 9.5;
      z.knockVz = nz * 9.5;
      if (gore) {
        this._hitPos.set(z.position.x, z.position.y + 1.1, z.position.z);
        this._impactDir.set(nx, 0.3, nz);
        gore.spawnHitBurst(this._hitPos, this._impactDir, "fire", z.hp <= 0, false);
      }
      if (z.hp <= 0) {
        z.alive = false;
        z.mesh.visible = false;
        kills++;
        if (z.isBoss) bossKilled = z.displayName;
      }
    }
    return { hits, kills, bossKilled };
  }

  /**
   * Viktoria's Fair Zone-Clearing & Straggler Respawn Tick (called only during playing mode with simDt).
   */
  public tickZoneClearingAndStragglers(simDt: number, playerPos: THREE.Vector3, currentZone: ZoneId, world: CircularMallWorld): void {
    // Check which zones are now cleared
    const aliveByZone = new Map<ZoneId, number>();
    for (const z of this.entities) {
      if (!z.alive) continue;
      aliveByZone.set(z.zone, (aliveByZone.get(z.zone) ?? 0) + 1);
    }
    for (const zId of this.zoneHadZombies) {
      if ((aliveByZone.get(zId) ?? 0) === 0) {
        this.clearedZones.add(zId);
      }
    }

    if (this.gmFunToys.spawnDensity === "peaceful" || this.gmFunToys.respawnMode === "off") return;

    const interval =
      this.gmFunToys.respawnMode === "instant" ? 4.5 :
      this.gmFunToys.respawnMode === "slow" ? 42.0 : 24.0;

    this.stragglerTimer += simDt;
    if (this.stragglerTimer < interval) return;
    this.stragglerTimer = 0;

    // For a cleared zone, allow at most 1-2 occasional stragglers spawned >18m away (never instant spam!)
    const curCount = aliveByZone.get(currentZone) ?? 0;
    const isCleared = this.clearedZones.has(currentZone);
    const maxCap =
      this.gmFunToys.spawnDensity === "apocalypse" ? 12 :
      this.gmFunToys.spawnDensity === "stampede" ? 8 :
      isCleared || this.gmFunToys.spawnDensity === "cleared" ? 2 : 5;

    if (curCount >= maxCap) return;
    const toSpawn = isCleared ? 1 : (this.gmFunToys.spawnDensity === "apocalypse" ? 3 : 1);
    for (let k = 0; k < toSpawn; k++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 19.5 + Math.random() * 6.0;
      const p = new THREE.Vector3(playerPos.x + Math.cos(ang) * dist, 0, playerPos.z + Math.sin(ang) * dist);
      world.resolveCollision(p, 0.5);
      p.y = world.getFloorHeight(p.x, p.z, 0);
      const arch: ZombieArchetype =
        currentZone === "biohazard_checkpoint" || currentZone === "doomsday_bunker"
          ? "zombie_hazmat_bio"
          : currentZone === "food_court"
            ? "food_chef"
            : currentZone === "shopping_gallery"
              ? "retail_clerk"
              : currentZone === "security_shelter" || currentZone === "backhouse_corridor" || currentZone === "ug_garage"
                ? "security_guard"
                : currentZone === "ug_utility" || currentZone === "ug_warehouse" || currentZone === "loading_dock"
                  ? "sector51_tech"
                  : currentZone === "atrium"
                    ? "zombie_santa_mall"
                    : "holiday_shopper";
      const spawned = this.spawnZombie(arch, currentZone, p);
      // Keep zone marked cleared if it was only a lone straggler!
      if (spawned && isCleared) this.clearedZones.add(currentZone);
    }
  }

  public getZoneClearStatuses(): Record<ZoneId, ZoneClearStatus> {
    const counts = new Map<ZoneId, { reg: number; boss: number }>();
    for (const z of this.entities) {
      if (!z.alive) continue;
      const c = counts.get(z.zone) ?? { reg: 0, boss: 0 };
      if (z.isBoss) c.boss++;
      else c.reg++;
      counts.set(z.zone, c);
    }
    const zones: ZoneId[] = [
      "atrium", "santa_plaza", "food_court", "medieval_wing", "security_shelter",
      "shopping_gallery", "parking_lot", "film_backlot", "holiday_market",
      "biohazard_checkpoint", "doomsday_bunker", "radar_armored_convoy", "ferris_wheel_ruin",
    ];
    const out = {} as Record<ZoneId, ZoneClearStatus>;
    for (const zid of zones) {
      const c = counts.get(zid) ?? { reg: 0, boss: 0 };
      if (c.boss > 0) out[zid] = "BOSS";
      else if (c.reg === 0 || (this.clearedZones.has(zid) && c.reg <= 2)) out[zid] = "SICHER";
      else if (c.reg >= 5) out[zid] = "GEFAHR";
      else out[zid] = "AKTIV";
    }
    return out;
  }

  public triggerXmasChoir(origin: THREE.Vector3, radius = 18, duration = 8.0): number {
    let affected = 0;
    for (let i = 0; i < this.entities.length; i++) {
      const z = this.entities[i];
      if (!z.alive) continue;
      const d = Math.hypot(z.position.x - origin.x, z.position.z - origin.z);
      if (d <= radius && Math.abs(z.position.y - origin.y) < 4.5) {
        z.chorusTimer = duration;
        affected++;
      }
    }
    return affected;
  }

  public clearZone(zone: ZoneId): number {
    let removed = 0;
    for (const z of this.entities) {
      if (!z.alive) continue;
      if (z.zone === zone) {
        z.alive = false;
        z.mesh.visible = false;
        this.releaseBurnVfx(z);
        removed++;
      }
    }
    this.clearedZones.add(zone);
    return removed;
  }

  public spawnSpecificPack(archetype: ZombieArchetype, count: number, playerPos: THREE.Vector3, zone: ZoneId, world: CircularMallWorld): number {
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2;
      const p = new THREE.Vector3(playerPos.x + Math.cos(ang) * 7.5, 0, playerPos.z + Math.sin(ang) * 7.5);
      world.resolveCollision(p, 0.5);
      p.y = world.getFloorHeight(p.x, p.z, playerPos.y);
      if (this.spawnZombie(archetype, zone, p)) spawned++;
    }
    return spawned;
  }

  public spawnBossParty(playerPos: THREE.Vector3, zone: ZoneId, world: CircularMallWorld): number {
    const specs: [ZombieArchetype, string][] = [
      ["boss_santa", "SANTA MANIAC"],
      ["boss_black_knight", "SCHWARZER RITTER"],
      ["boss_bio_bauer", "BIO-BAUER (DEKON-BOSS)"],
      ["boss_goldzahn_grigor", "GOLDZAHN-GRIGOR (TRESOR-BOSS)"],
    ];
    let spawned = 0;
    specs.forEach(([arch, name], idx) => {
      const ang = (idx / specs.length) * Math.PI * 2;
      const p = new THREE.Vector3(playerPos.x + Math.cos(ang) * 8.5, 0, playerPos.z + Math.sin(ang) * 8.5);
      world.resolveCollision(p, 0.7);
      p.y = world.getFloorHeight(p.x, p.z, playerPos.y);
      if (this.spawnZombie(arch, zone, p, name)) spawned++;
    });
    return spawned;
  }
}
