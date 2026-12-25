import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { ElementType, WeaponDef, ZombieArchetype, ZoneId } from "../types";
import { CircularMallWorld, WINGS } from "../world/CircularMallWorld";
import { DR4GoreSystem } from "../vfx/dr4GoreSystem";
import { applyFresnelRim } from "../render/fresnelRim";
import { VolumetricFireEmitter } from "../vfx/volumetricFireVFX";
import { ensureUV2, getContactShadowTexture, getPBRTextures } from "../world/proceduralTextures";

export interface ZombieEntity {
  burnVfx?: VolumetricFireEmitter;
  id: number;
  archetype: ZombieArchetype;
  displayName: string;
  zone: ZoneId;
  isBoss: boolean;
  mesh: THREE.Group;
  glbNodes?: Partial<Record<"Torso" | "Head" | "ArmL" | "ArmR" | "LegL" | "LegR", THREE.Object3D>>;
  position: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  radius: number;
  attackCooldown: number;
  staggerTimer: number;
  hitFlashTimer: number;
  burnTimer: number;
  freezeTimer: number;
  shockTimer: number;
  knockVx: number;
  knockVz: number;
  alive: boolean;
  walkPhase: number;
  telegraphTimer: number;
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
  boss_santa: { name: "SANTA MANIAC", hp: 780, speed: 2.85, damage: 19, scale: 1.48, shirtColor: 0xb81d2a, pantsColor: 0x961722, skinColor: 0xc79b88, hatColor: 0xc9202e, isBoss: true },
  boss_black_knight: { name: "BLACK KNIGHT MANIAC", hp: 860, speed: 2.65, damage: 22, scale: 1.52, shirtColor: 0x1e2129, pantsColor: 0x15171d, skinColor: 0x30333b, hatColor: 0x262a33, isBoss: true }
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
  private readonly maxEntities = 64;
  private glbTemplates: Partial<Record<"shopper" | "staff" | "boss", THREE.Group>> = {};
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
  private readonly _scale = new THREE.Vector3();
  private readonly _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _killPos = new THREE.Vector3();
  private readonly _killUp = new THREE.Vector3(0, 1, 0);
  private elapsedTime = 0;

  constructor(scene: THREE.Scene) {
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
    scene.add(this.contactShadows);

    this.spawnInitialMallPopulation();

    const loader = new GLTFLoader();
    const loadOne = (key: "shopper" | "staff" | "boss", url: string) =>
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

    this.readyPromise = Promise.all([
      loadOne("shopper", "/models/zombie_shopper.glb"),
      loadOne("staff", "/models/zombie_staff.glb"),
      loadOne("boss", "/models/boss_maniac.glb"),
    ]).then((results) => {
      // Upgrade already-spawned zombies seamlessly to sculpted Blender GLBs
      for (const z of this.entities) {
        if (!z.alive) continue;
        this.attachSculptedModelToEntity(z);
      }
      return results.every(Boolean);
    });
  }

  private getTemplateKey(archetype: ZombieArchetype, isBoss: boolean): "shopper" | "staff" | "boss" {
    if (isBoss) return "boss";
    if (
      archetype === "food_chef" ||
      archetype === "food_barista" ||
      archetype === "security_guard" ||
      archetype === "retail_clerk" ||
      archetype === "santa_elf"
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

    const clone = SkeletonUtils.clone(tpl);
    clone.rotation.y = Math.PI; // Blender +Y -> glTF -Z -> rotate PI so zombie faces +Z forward
    const nodes: NonNullable<ZombieEntity["glbNodes"]> = {};

    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        ensureUV2(mesh.geometry);
        // Clone materials so each zombie can flash red / burn / freeze / tint uniform independently
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => {
            const cm = m.clone();
            const sm = cm as THREE.MeshStandardMaterial;
            if (sm.isMeshStandardMaterial) {
              sm.envMapIntensity = 1.4;
              applyFresnelRim(sm, z.isBoss ? 0xff6b52 : 0x8ac4f2, z.isBoss ? 0.68 : 0.44, 2.4);
            }
            if (cm.name.includes("UniformMat") || cm.name.includes("CoatMat")) {
              sm.color.setHex(spec.shirtColor);
            }
            return cm;
          });
        } else if (mesh.material) {
          const cm = mesh.material.clone();
          const sm = cm as THREE.MeshStandardMaterial;
          if (sm.isMeshStandardMaterial) {
            sm.envMapIntensity = 1.4;
            applyFresnelRim(sm, z.isBoss ? 0xff6b52 : 0x8ac4f2, z.isBoss ? 0.68 : 0.44, 2.4);
          }
          if (cm.name.includes("UniformMat") || (key === "shopper" && cm.name.includes("CoatMat"))) {
            sm.color.setHex(spec.shirtColor);
          }
          mesh.material = cm;
        }
      }
      if (["Torso", "Head", "ArmL", "ArmR", "LegL", "LegR"].includes(obj.name)) {
        nodes[obj.name as keyof typeof nodes] = obj;
      }
    });

    // Outstretched zombie arm pose (separate shoulder pivots -> zero coat stretching!)
    if (nodes.ArmL) nodes.ArmL.rotation.x = 0.88;
    if (nodes.ArmR) nodes.ArmR.rotation.x = 0.88;

    z.mesh.add(clone);
    // Boss GLB is already 2.15m tall; normalize scale nicely
    z.mesh.scale.setScalar(z.isBoss ? 1.0 : spec.scale);
    z.glbNodes = nodes;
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
      roughness: isMetal ? 0.36 : 0.84,
      metalness: isMetal ? 0.82 : 0.06,
      envMapIntensity: isMetal ? 1.45 : 0.9
    });

    const pantsMat = new THREE.MeshStandardMaterial({
      map: fabricTex.map,
      normalMap: fabricTex.normalMap,
      roughnessMap: fabricTex.roughnessMap,
      aoMap: fabricTex.aoMap,
      color: spec.pantsColor,
      roughness: 0.86,
      metalness: 0.05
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
        emissive: archetype === "boss_santa" ? 0xff4422 : 0x8b3dff,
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

  public spawnZombie(archetype: ZombieArchetype, zone: ZoneId, pos: THREE.Vector3): ZombieEntity | null {
    if (this.entities.length >= this.maxEntities) return null;
    const spec = ARCHETYPE_SPECS[archetype];
    const mesh = this.buildZombieMesh(spec, archetype);
    mesh.position.copy(pos);
    this.group.add(mesh);

    const entity: ZombieEntity = {
      id: this.nextId++,
      archetype,
      displayName: spec.name,
      zone,
      isBoss: Boolean(spec.isBoss),
      mesh,
      position: pos.clone(),
      yaw: Math.random() * Math.PI * 2,
      hp: spec.hp,
      maxHp: spec.hp,
      speed: spec.speed,
      damage: spec.damage,
      radius: 0.45 * spec.scale,
      attackCooldown: 0,
      staggerTimer: 0,
      hitFlashTimer: 0,
      burnTimer: 0,
      freezeTimer: 0,
      shockTimer: 0,
      knockVx: 0,
      knockVz: 0,
      alive: true,
      walkPhase: Math.random() * Math.PI * 2,
      telegraphTimer: 0
    };
    this.attachSculptedModelToEntity(entity);
    this.entities.push(entity);
    return entity;
  }

  private spawnInitialMallPopulation(): void {
    // 1. Atrium: Normal, Fresh, Evo, Holiday Shoppers & 1 Brute
    const atriumTypes: ZombieArchetype[] = [
      "normal", "fresh", "holiday_shopper", "normal", "evo",
      "holiday_shopper", "fresh", "normal", "brute", "holiday_shopper"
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

    // 2. North: Santa's Winter Plaza (Santa Elves, Shoppers + SANTA MANIAC BOSS)
    spawnInWing("santa_plaza", ["santa_elf", "santa_elf", "holiday_shopper", "fresh", "boss_santa"]);

    // 3. West: Festive Food Court (STRICTLY Shop-Matched Food Court Chefs & Baristas!)
    spawnInWing("food_court", ["food_chef", "food_chef", "food_barista", "food_barista", "normal", "fresh"]);

    // 4. North-East: Medieval Christmas Wing (Medieval Reenactors + BLACK KNIGHT MANIAC BOSS)
    spawnInWing("medieval_wing", ["medieval_reenactor", "medieval_reenactor", "evo", "brute", "boss_black_knight"]);

    // 5. South-West: Security & Shelter Hub (Mall Security Guards)
    spawnInWing("security_shelter", ["security_guard", "security_guard", "security_guard", "normal"]);

    // 6. East: Shopping & Arcade Gallery (Retail Clerks & Holiday Shoppers)
    spawnInWing("shopping_gallery", ["retail_clerk", "retail_clerk", "holiday_shopper", "fresh", "evo"]);
  }

  public spawnBossNear(zone: ZoneId, pos: THREE.Vector3): ZombieEntity | null {
    const bossType: ZombieArchetype = zone === "medieval_wing" ? "boss_black_knight" : "boss_santa";
    return this.spawnZombie(bossType, zone, pos.clone().add(new THREE.Vector3(0, 0, -4.5)));
  }

  public applyPlayerAttack(
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    weapon: WeaponDef,
    isHeavy: boolean,
    oneHitKill: boolean,
    maxGore: boolean,
    gore: DR4GoreSystem
  ): { hits: number; kills: number; bossKilled: string | null; elementalKills: number } {
    let hits = 0;
    let kills = 0;
    let bossKilled: string | null = null;
    let elementalKills = 0;

    const minDot = Math.cos(THREE.MathUtils.degToRad(weapon.arcDeg * 0.55));
    const dmg = oneHitKill ? 9999 : isHeavy ? weapon.heavyDamage : weapon.damage;

    for (const z of this.entities) {
      if (!z.alive) continue;
      const dx = z.position.x - origin.x;
      const dy = (z.position.y + 1.0) - origin.y;
      const dz = z.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > weapon.range + z.radius || Math.abs(dy) > 2.2) continue;

      const invD = dist > 0.001 ? 1 / dist : 1;
      const dot = (dx * invD) * forward.x + (dz * invD) * forward.z;
      if (dist > 1.0 && dot < minDot) continue;

      hits++;
      z.hp -= dmg;
      z.hitFlashTimer = 0.16;
      z.staggerTimer = z.isBoss ? 0.18 : 0.36;

      // Knockback
      const kb = z.isBoss ? 3.5 : isHeavy ? 8.5 : 5.5;
      z.knockVx = dx * invD * kb;
      z.knockVz = dz * invD * kb;

      // Elemental status effects
      if (weapon.element === "fire") z.burnTimer = 4.0;
      if (weapon.element === "ice") z.freezeTimer = 3.5;
      if (weapon.element === "electric") z.shockTimer = 2.5;

      const killed = z.hp <= 0;
      if (killed) {
        z.alive = false;
        z.mesh.visible = false;
        kills++;
        if (weapon.element !== "none") elementalKills++;
        if (z.isBoss) bossKilled = z.displayName;
      }

      const hitPos = new THREE.Vector3(z.position.x, z.position.y + 1.15, z.position.z);
      const impactDir = new THREE.Vector3(dx * invD, 0.25, dz * invD).normalize();
      gore.spawnHitBurst(hitPos, impactDir, weapon.element, killed, maxGore);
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

    for (let i = 0; i < this.entities.length; i++) {
      const z = this.entities[i];
      if (!z.alive) {
        this.contactShadows.setMatrixAt(i, this._zeroMat);
        continue;
      }

      const dx = playerPos.x - z.position.x;
      const dz = playerPos.z - z.position.z;
      const dist = Math.hypot(dx, dz);
      const visibleNow = z.isBoss ? dist < 32 : dist < 20;
      z.mesh.visible = visibleNow;
      if (!visibleNow) {
        this.contactShadows.setMatrixAt(i, this._zeroMat);
        continue;
      }
      const castNow = dist < 10;
      z.mesh.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = castNow;
      });

      // Shadow budget: castShadow ONLY for nearby zombies (<= 18 m) & bosses!
      const shouldCastShadow = dist <= 18.0 || z.isBoss;
      for (const child of z.mesh.children) {
        if (child.castShadow !== shouldCastShadow) child.castShadow = shouldCastShadow;
      }

      if (z.isBoss && dist < 24.0) {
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
        z.burnVfx.group.visible = false;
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

      // Knockback decay
      if (Math.abs(z.knockVx) > 0.05 || Math.abs(z.knockVz) > 0.05) {
        z.position.x += z.knockVx * dt;
        z.position.z += z.knockVz * dt;
        z.knockVx *= Math.pow(0.08, dt);
        z.knockVz *= Math.pow(0.08, dt);
      }

      if (z.staggerTimer > 0) z.staggerTimer -= dt;
      if (z.attackCooldown > 0) z.attackCooldown -= dt;
      if (z.hitFlashTimer > 0) z.hitFlashTimer -= dt;

      // Chase & Attack AI
      const aggroDist = z.isBoss ? 22.0 : 16.0;
      const speedMult = z.freezeTimer > 0 ? 0.35 : z.shockTimer > 0 ? 0.5 : 1.0;

      if (z.staggerTimer <= 0 && dist < aggroDist && Math.abs(playerPos.y - z.position.y) < 3.0) {
        z.yaw = Math.atan2(dx, dz);
        const attackRange = z.isBoss ? 2.4 : 1.55;
        if (dist > attackRange) {
          const step = z.speed * speedMult * dt;
          z.position.x += (dx / dist) * step;
          z.position.z += (dz / dist) * step;
          z.walkPhase += dt * z.speed * 2.6 * speedMult;
        } else if (z.attackCooldown <= 0) {
          z.attackCooldown = z.isBoss ? 1.45 : 1.25;
          if (!godMode) {
            playerDamageTaken += z.damage;
          }
        }
      }

      world.resolveCollision(z.position, z.radius);
      z.position.y = world.getFloorHeight(z.position.x, z.position.z, z.position.y);

      z.mesh.visible = dist < 36.0;
      z.mesh.position.copy(z.position);
      z.mesh.rotation.y = z.yaw;
      z.mesh.rotation.z = z.staggerTimer > 0 ? 0.22 : Math.sin(z.walkPhase) * 0.06;

      // Hit-flash / elemental emissive feedback on torso
      const torso = z.mesh.children[0] as THREE.Mesh;
      const mat = torso.material as THREE.MeshStandardMaterial;
      if (mat && mat.emissive) {
      if (z.hitFlashTimer > 0) {
        mat.emissive.setHex(0x991111);
        mat.emissiveIntensity = 1.4;
      } else if (z.burnTimer > 0) {
        mat.emissive.setHex(0xff5511);
        mat.emissiveIntensity = 0.85;
      } else if (z.freezeTimer > 0) {
        mat.emissive.setHex(0x44b8ff);
        mat.emissiveIntensity = 0.7;
      } else if (z.shockTimer > 0) {
        mat.emissive.setHex(0xffe044);
        mat.emissiveIntensity = 0.8;
      } else {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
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

    return { hits: 0, kills, bossKilled, elementalKills, playerDamageTaken, activeBoss };
  }
}
