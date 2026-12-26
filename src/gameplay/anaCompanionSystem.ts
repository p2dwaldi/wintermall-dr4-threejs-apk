import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CompanionAnaSaveState, FloorId } from "../types";
import type { ZombieEntity, ZombieSystem } from "../entities/zombieSystem";
import type { Wave14CinemaVfx } from "../render/wave14CinemaVfx";
import type { SoundEngine } from "../audio/soundEngine";
import { applyFresnelRim } from "../render/fresnelRim";
import { getContactShadowTexture, getCharacterMicroDetailBump , tuneCharacterMaterialRealism } from "../world/proceduralTextures";

export const ANA_VIP_LOUNGE_POS = new THREE.Vector3(15.8, 5.5, -14.2);
export const ANA_SAFEHOUSE_POS = new THREE.Vector3(-26.5, 0.0, 26.5);
export const ANA_JAMMER_POSITIONS: readonly [number, number, number][] = [
  [20.5, 5.5, 5.5],
  [-18.5, 5.5, -9.0],
];

const ANA_COMBAT_CALLOUTS = [
  "ANA: «Bleib in Bewegung — ich räum dir d'Flanke frei!»",
  "ANA: «Phoenix-Salve bereit! Mach Platz, Chef!»",
  "ANA: «Saubere Treffer! Die Horde het kei Chance gegen eus!»",
  "ANA: «Rügge isch gedeckt — vollgas wiiter!»",
] as const;

const ANA_SAFEHOUSE_LINES = [
  "ANA: «Uf OG1 isch es chalt gsi — da im Schutzraum chasch endlich chli durchatme.»",
  "ANA: «Ich ha dini Werkbank kurz sortiert. Wenn's losgaht, schalt mi im Pause-Menü uf EIN!»",
  "ANA: «Nimm en heisse Glühwein — die Wintermall da usse wartet nöd uf eus.»",
  "ANA: «Kabel-Kurt het kei Chance gha gegen eusi Phoenix-Salve, oder?»",
  "ANA: «Mini Seitenwaffe isch frisch poliert. Ein Knopfdruck und ich bin wieder a dinere Siite!»",
  "ANA: «Guet gmacht hüt, Chef — chli Ruhe im Quartier tuet guet.»",
] as const;

interface PooledProjectile {
  active: boolean;
  isPhoenix: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  damage: number;
  mesh: THREE.Mesh;
}

interface AnaJammerProp {
  id: string;
  pos: THREE.Vector3;
  alive: boolean;
  group: THREE.Group;
  ledMat: THREE.MeshStandardMaterial;
}

export interface AnaInteractOutcome {
  handled: boolean;
  toast?: string;
  paTicker?: string;
  healPlayer?: number;
  repairWeaponPct?: number;
  questStarted?: boolean;
  jammerDisabled?: boolean;
  toggledFollow?: boolean;
}

export interface AnaFrameOutcome {
  radioHint?: string;
  toast?: string;
  paTicker?: string;
  questCompleted?: boolean;
  rewardPP?: number;
  medal?: string;
  fullWeaponRepair?: boolean;
  bonusGluehwein?: boolean;
  killsByAna: number;
  phoenixTriggered: boolean;
}

export class AnaCompanionSystem {
  public readonly root = new THREE.Group();
  public readonly vipLoungeGroup = new THREE.Group();
  public readonly position = new THREE.Vector3().copy(ANA_VIP_LOUNGE_POS);
  public yaw = Math.PI * 0.78;

  public unlocked = false;
  public active = false;
  public questStage: 0 | 1 | 2 | 3 = 0;
  public jammersDisabled = 0;
  public glbLoaded = false;
  public readonly readyPromise: Promise<boolean>;

  private readonly bodyGroup = new THREE.Group();
  private readonly fallbackGroup = new THREE.Group();
  private glbRoot: THREE.Object3D | null = null;
  private glbNodes: Partial<Record<"Torso" | "Head" | "ArmL" | "ArmR" | "LegL" | "LegR", THREE.Object3D>> = {};
  private glbRestQuats: Partial<Record<"Torso" | "Head" | "ArmL" | "ArmR" | "LegL" | "LegR", THREE.Quaternion>> = {};
  private readonly _anaEuler = new THREE.Euler(0, 0, 0, "XZY");
  private readonly _anaQuat = new THREE.Quaternion();
  private readonly contactShadow: THREE.Mesh;

  private readonly jammers: AnaJammerProp[] = [];
  private readonly projectiles: PooledProjectile[] = [];
  private readonly phoenixRing: THREE.Mesh;
  private readonly phoenixRingMat: THREE.MeshBasicMaterial;
  private phoenixRingAge = -1;

  private kabelKurtBoss: ZombieEntity | null = null;
  private radioHintPlayed = false;
  private safehousePerkClaimed = false;
  private safehouseLineIdx = 0;
  private combatCalloutIdx = 0;
  private combatCalloutCooldown = 4.0;

  private fireCooldown = 0;
  private phoenixCooldown = 0;
  public phoenixCooldownOverride: number | null = null;
  private kneelTimer = 0;
  private shootAnimTimer = 0;
  private walkCycle = 0;
  private elapsed = 0;
  private speedSmoothed = 0;
  private phoenixShotsFired = 0;
  private regularShotsFired = 0;

  private readonly _targetPos = new THREE.Vector3();
  private readonly _toTarget = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _muzzlePos = new THREE.Vector3();
  private readonly _impactNormal = new THREE.Vector3(0, 1, 0);

  constructor(private readonly scene: THREE.Scene) {
    this.root.name = "AnaCompanionNPC";
    this.root.position.copy(this.position);
    this.root.add(this.bodyGroup);
    this.bodyGroup.add(this.fallbackGroup);
    scene.add(this.root);

    const fbMat = new THREE.MeshStandardMaterial({ color: 0x8a1824, roughness: 0.5, metalness: 0.1 });
    const fbBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.12, 4, 8), fbMat);
    fbBody.position.y = 0.86;
    this.fallbackGroup.add(fbBody);

    const shadowTex = getContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.02;
    this.contactShadow.visible = false; // Wave 23: unified ContactShadowPool
    this.root.add(this.contactShadow);

    this.buildVipLoungeProps();
    this.buildJammers();

    const tracerGeo = new THREE.SphereGeometry(0.085, 6, 5);
    const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });
    const phoenixGeo = new THREE.SphereGeometry(0.10, 8, 6);
    const phoenixMat = new THREE.MeshBasicMaterial({ color: 0xff4b1f });
    for (let i = 0; i < 6; i++) {
      const isPhoenix = i >= 3;
      const mesh = new THREE.Mesh(isPhoenix ? phoenixGeo : tracerGeo, isPhoenix ? phoenixMat : tracerMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.projectiles.push({
        active: false,
        isPhoenix,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: isPhoenix ? 1.1 : 0.65,
        damage: isPhoenix ? 140 : 28,
        mesh,
      });
    }

    this.phoenixRingMat = new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.phoenixRing = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.44, 18), this.phoenixRingMat);
    this.phoenixRing.rotation.x = -Math.PI / 2;
    this.phoenixRing.visible = false;
    scene.add(this.phoenixRing);

    this.readyPromise = this.loadAnaGLB();
  }

  private async loadAnaGLB(): Promise<boolean> {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync("./models/characters/npc_ana_companion.glb");
      const model = gltf.scene;
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
              const sm = mat as THREE.MeshStandardMaterial;
              tuneCharacterMaterialRealism(sm);
              applyFresnelRim(sm, 0xffc88a, 0.14, 3.6);
            }
          }
        }
        if (obj.name === "Torso" || obj.name === "Head" || obj.name === "ArmL" || obj.name === "ArmR" || obj.name === "LegL" || obj.name === "LegR") {
          this.glbNodes[obj.name] = obj;
        }
      });
      for (const k of ["Torso", "Head", "ArmL", "ArmR", "LegL", "LegR"] as const) {
        if (this.glbNodes[k]) this.glbRestQuats[k] = this.glbNodes[k]!.quaternion.clone();
      }
      model.rotation.y = Math.PI;
      this.glbRoot = model;
      this.fallbackGroup.visible = false;
      this.bodyGroup.add(model);
      this.glbLoaded = true;
      return true;
    } catch (err) {
      console.warn("[AnaCompanionSystem] Failed to load npc_ana_companion.glb:", err);
      return false;
    }
  }

  private buildVipLoungeProps(): void {
    this.vipLoungeGroup.name = "AnaVipLounge";
    this.vipLoungeGroup.position.copy(ANA_VIP_LOUNGE_POS);

    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x262830, roughness: 0.42, metalness: 0.78 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a844, roughness: 0.28, metalness: 0.88 });
    const crimsonVelvet = new THREE.MeshStandardMaterial({ color: 0x821826, roughness: 0.82, metalness: 0.05 });
    const lampShadeMat = new THREE.MeshStandardMaterial({
      color: 0xffd28a,
      emissive: new THREE.Color(0xff9a3c),
      emissiveIntensity: 0.40,
      roughness: 0.45,
    });

    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.85, 8), goldMat);
    lampPole.position.set(1.15, 0.925, -0.85);
    this.vipLoungeGroup.add(lampPole);

    const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.30, 0.34, 10), lampShadeMat);
    lampShade.position.set(1.15, 1.88, -0.85);
    this.vipLoungeGroup.add(lampShade);

    const crateMat = new THREE.MeshStandardMaterial({ color: 0x5c222a, roughness: 0.75 });
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 0.58), crateMat);
    crate.position.set(-1.05, 0.28, -0.65);
    crate.rotation.y = 0.28;
    this.vipLoungeGroup.add(crate);

    const radioBox = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.26), darkMetal);
    radioBox.position.set(-1.05, 0.67, -0.65);
    radioBox.rotation.y = 0.28;
    this.vipLoungeGroup.add(radioBox);

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 1.15, 6), goldMat);
    antenna.position.set(-0.92, 1.25, -0.62);
    this.vipLoungeGroup.add(antenna);

    const rug = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.03, 2.5), crimsonVelvet);
    rug.position.set(0, 0.015, -0.2);
    this.vipLoungeGroup.add(rug);

    for (const sx of [-1.45, 1.45]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.92, 8), goldMat);
      post.position.set(sx, 0.46, 0.95);
      this.vipLoungeGroup.add(post);
    }

    this.scene.add(this.vipLoungeGroup);
  }

  private buildJammers(): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x222630, roughness: 0.48, metalness: 0.72 });
    const dishMat = new THREE.MeshStandardMaterial({ color: 0x454d5e, roughness: 0.42, metalness: 0.68 });

    ANA_JAMMER_POSITIONS.forEach((coords, idx) => {
      const g = new THREE.Group();
      g.name = "AnaJammer_" + (idx + 1);
      g.position.set(coords[0], coords[1], coords[2]);
      g.visible = false;

      const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.15, 0.46), bodyMat);
      box.position.y = 0.58;
      g.add(box);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.95, 6), dishMat);
      mast.position.y = 1.52;
      g.add(mast);

      const ledMat = new THREE.MeshStandardMaterial({
        color: 0xff3038,
        emissive: new THREE.Color(0xff2430),
        emissiveIntensity: 0.42,
        roughness: 0.3,
      });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), ledMat);
      led.position.y = 2.02;
      g.add(led);

      this.scene.add(g);
      this.jammers.push({
        id: "ana_jammer_" + (idx + 1),
        pos: new THREE.Vector3(coords[0], coords[1], coords[2]),
        alive: true,
        group: g,
        ledMat,
      });
    });
  }

  public isFollowing(): boolean {
    if (this.questStage === 1 || this.questStage === 2) return true;
    return this.unlocked && this.active;
  }

  public getSaveState(): CompanionAnaSaveState {
    return {
      unlocked: this.unlocked,
      active: this.unlocked ? this.active : false,
      questStage: this.questStage,
    };
  }

  public applySaveState(state?: CompanionAnaSaveState): void {
    const s: CompanionAnaSaveState = state ?? { unlocked: false, active: false, questStage: 0 };
    this.unlocked = Boolean(s.unlocked);
    this.active = this.unlocked ? Boolean(s.active) : false;
    this.questStage = s.questStage;
    this.jammersDisabled = this.questStage >= 2 ? this.jammers.length : 0;
    this.kabelKurtBoss = null;
    this.safehousePerkClaimed = false;

    for (const j of this.jammers) {
      j.alive = this.questStage === 1;
      j.group.visible = this.questStage === 1;
    }

    if (this.questStage === 0) {
      this.position.copy(ANA_VIP_LOUNGE_POS);
      this.yaw = Math.PI * 0.78;
    } else if (this.unlocked && !this.active) {
      this.position.copy(ANA_SAFEHOUSE_POS);
      this.yaw = 0.65;
    }
    this.root.position.copy(this.position);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
  }

  public toggleCompanionActive(playerPos: THREE.Vector3, playerYaw: number): { active: boolean; toast: string } {
    if (!this.unlocked) {
      return {
        active: false,
        toast: "Ana noch nicht entdeckt — such das Funksignal auf OG1!",
      };
    }
    this.active = !this.active;
    if (this.active) {
      this.safehousePerkClaimed = false;
      this.snapBehindPlayer(playerPos, playerYaw);
      return { active: true, toast: "Begleiter: Ana [EIN] — folgt dir durch die Wintermall!" };
    } else {
      this.position.copy(ANA_SAFEHOUSE_POS);
      this.yaw = 0.65;
      this.root.position.copy(this.position);
      this.bodyGroup.rotation.set(0, this.yaw, 0);
      this.safehousePerkClaimed = false;
      return { active: false, toast: "Begleiter: Ana [AUS] — ruht im Sicherheits-Schutzraum." };
    }
  }

  public gmUnlockAna(playerPos: THREE.Vector3, playerYaw: number): void {
    this.unlocked = true;
    this.active = true;
    this.questStage = 3;
    this.jammersDisabled = this.jammers.length;
    for (const j of this.jammers) {
      j.alive = false;
      j.group.visible = false;
    }
    this.snapBehindPlayer(playerPos, playerYaw);
  }

  public snapBehindPlayer(playerPos: THREE.Vector3, playerYaw: number): void {
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);
    const fwdX = Math.sin(playerYaw);
    const fwdZ = Math.cos(playerYaw);
    // Wave 39: Place Ana ~1.8 m right beside Hank on Hank's exact floor/Y & force visible
    this.position.set(
      playerPos.x + rightX * 1.65 - fwdX * 0.65,
      playerPos.y,
      playerPos.z + rightZ * 1.65 - fwdZ * 0.65
    );
    this.yaw = playerYaw;
    this.root.position.copy(this.position);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
    this.root.visible = true;
  }

  public getProximityPrompt(playerPos: THREE.Vector3): string | null {
    if (this.questStage === 1) {
      for (const j of this.jammers) {
        if (!j.alive) continue;
        if (Math.abs(playerPos.y - j.pos.y) < 1.8 && playerPos.distanceTo(j.pos) <= 2.5) {
          return "Störsender kappen · [Bestätigen] oder Nahkampf";
        }
      }
    }
    if (this.questStage === 0) {
      if (Math.abs(playerPos.y - this.position.y) < 1.8 && playerPos.distanceTo(this.position) <= 2.5) {
        return "Ana ansprechen · Geheimes Funksignal ([Bestätigen])";
      }
    }
    if (this.unlocked && !this.active) {
      if (Math.abs(playerPos.y - this.position.y) < 1.8 && playerPos.distanceTo(this.position) <= 2.5) {
        return this.safehousePerkClaimed
          ? "[Bestätigen] Ana im Quartier · Wieder mitnehmen"
          : "[Bestätigen] Mit Ana plaudern · Quartier-Bonus";
      }
    }
    return null;
  }

  public tryInteract(
    playerPos: THREE.Vector3,
    playerYaw: number,
    zombies: ZombieSystem,
    audio: SoundEngine
  ): AnaInteractOutcome {
    if (this.questStage === 1) {
      for (const j of this.jammers) {
        if (!j.alive) continue;
        if (Math.abs(playerPos.y - j.pos.y) < 1.8 && playerPos.distanceTo(j.pos) <= 2.5) {
          return this.disableJammer(j, zombies, audio);
        }
      }
    }
    if (this.questStage === 0) {
      if (Math.abs(playerPos.y - this.position.y) < 1.8 && playerPos.distanceTo(this.position) <= 2.5) {
        this.questStage = 1;
        this.jammersDisabled = 0;
        for (const j of this.jammers) {
          j.alive = true;
          j.group.visible = true;
        }
        audio.playQuestComplete();
        return {
          handled: true,
          questStarted: true,
          toast: "QUEST GESTARTET: ANAS FUNKSIGNAL (0/2 Störsender auf OG1)",
          paTicker: "ANA: «Sali! Ändli eine mit Plan! Zwei Störsänder uf OG1 blockiered mis Signal — kapp si mit mir, ich gib dir Deckig!»",
        };
      }
    }
    if (this.unlocked && !this.active) {
      if (Math.abs(playerPos.y - this.position.y) < 1.8 && playerPos.distanceTo(this.position) <= 2.5) {
        const line = ANA_SAFEHOUSE_LINES[this.safehouseLineIdx % ANA_SAFEHOUSE_LINES.length];
        this.safehouseLineIdx++;
        audio.playPickupChime(true);
        if (!this.safehousePerkClaimed) {
          this.safehousePerkClaimed = true;
          const giveHeal = this.safehouseLineIdx % 2 === 1;
          return {
            handled: true,
            paTicker: line,
            healPlayer: giveHeal ? 35 : 0,
            repairWeaponPct: giveHeal ? 0 : 0.25,
            toast: giveHeal
              ? "Anas Quartier-Bonus: +35 HP (Heisser Glühwein)"
              : "Anas Quartier-Bonus: +25% Waffen-Haltbarkeit",
          };
        } else {
          this.active = true;
          this.safehousePerkClaimed = false;
          this.snapBehindPlayer(playerPos, playerYaw);
          return {
            handled: true,
            toggledFollow: true,
            toast: "Begleiter: Ana [EIN] — wieder an deiner Seite!",
            paTicker: "ANA: «Bin parat! Zeige mer dene Zombies wer da Chef isch!»",
          };
        }
      }
    }
    return { handled: false };
  }

  public checkMeleeJammerHit(
    origin: THREE.Vector3,
    range: number,
    zombies: ZombieSystem,
    audio: SoundEngine
  ): AnaInteractOutcome {
    if (this.questStage !== 1) return { handled: false };
    for (const j of this.jammers) {
      if (!j.alive) continue;
      if (Math.abs(origin.y - (j.pos.y + 1.0)) < 2.2 && origin.distanceTo(j.pos) <= range + 1.2) {
        return this.disableJammer(j, zombies, audio);
      }
    }
    return { handled: false };
  }

  private disableJammer(j: AnaJammerProp, zombies: ZombieSystem, audio: SoundEngine): AnaInteractOutcome {
    j.alive = false;
    j.group.visible = false;
    this.jammersDisabled++;
    audio.playCrateSmash();

    if (this.jammersDisabled >= this.jammers.length) {
      this.startShowdown(zombies, audio);
      return {
        handled: true,
        jammerDisabled: true,
        toast: "ALLE STÖRSENDER GEKAPPT! SHOWDOWN: KABEL-KURT (760 HP)!",
        paTicker: "ANA: «Achtig! Signal-Störer Kabel-Kurt & 10er-Horde uf OG1 — ich zünde d'Phoenix-Salve!»",
      };
    }
    return {
      handled: true,
      jammerDisabled: true,
      toast: "Störsender gekappt (" + this.jammersDisabled + "/2) — weiter zum zweiten auf OG1!",
      paTicker: "ANA: «Eis wäg! Noch ein Störsänder uf OG1 — ich deck di!»",
    };
  }

  private freeZombieSlot(zombies: ZombieSystem, nearPos: THREE.Vector3): void {
    let farthest: ZombieEntity | null = null;
    let farDist = -1;
    for (let i = 0; i < zombies.entities.length; i++) {
      const z = zombies.entities[i];
      if (!z.alive || z.isBoss) continue;
      const d = z.position.distanceTo(nearPos);
      if (d > farDist) { farDist = d; farthest = z; }
    }
    if (farthest) { farthest.alive = false; farthest.hp = 0; farthest.mesh.visible = false; }
  }

  private startShowdown(zombies: ZombieSystem, audio: SoundEngine): void {
    this.questStage = 2;
    audio.playPaAnnouncementChime();
    const bossPos = new THREE.Vector3(6.5, 5.5, -18.5);
    let boss = zombies.spawnZombie("security_guard", "atrium", bossPos, "Signal-Störer «Kabel-Kurt»");
    if (!boss) {
      this.freeZombieSlot(zombies, bossPos);
      boss = zombies.spawnZombie("security_guard", "atrium", bossPos, "Signal-Störer «Kabel-Kurt»");
    }
    if (!boss) {
      const donor = zombies.entities.find(z => !z.isBoss);
      if (donor) {
        donor.alive = true; donor.position.copy(bossPos); donor.mesh.position.copy(bossPos);
        donor.mesh.visible = true; donor.displayName = "Signal-Störer «Kabel-Kurt»";
        boss = donor;
      }
    }
    if (boss) {
      boss.hp = 760;
      boss.maxHp = 760;
      boss.isBoss = true;
      boss.mesh.scale.setScalar(1.24);
      this.kabelKurtBoss = boss;
    }
    const archetypes = ["holiday_shopper", "security_guard", "fresh", "retail_clerk"] as const;
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      zombies.spawnZombie(archetypes[i % archetypes.length], "atrium", new THREE.Vector3(bossPos.x + Math.cos(ang) * 4.5, 5.5, bossPos.z + Math.sin(ang) * 4.5));
    }
    this.phoenixCooldown = 0;
  }

  public defeatShowdownBossForQA(): boolean {
    if (this.kabelKurtBoss && this.kabelKurtBoss.alive) {
      this.kabelKurtBoss.hp = 0;
      this.kabelKurtBoss.alive = false;
      this.kabelKurtBoss.mesh.visible = false;
      return true;
    }
    return false;
  }

  public triggerPhoenixSalve(
    targetPos: THREE.Vector3,
    zombies: ZombieSystem,
    vfx: Wave14CinemaVfx,
    audio: SoundEngine
  ): boolean {
    this._dir.subVectors(targetPos, this.position);
    this._dir.y = 0;
    const len = this._dir.length();
    if (len < 0.01) this._dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    else this._dir.divideScalar(len);

    this.yaw = Math.atan2(this._dir.x, this._dir.z);
    this.shootAnimTimer = 0.48;
    this.phoenixCooldown = this.phoenixCooldownOverride ?? 18.0;
    this.phoenixShotsFired++;

    const spreadAngles = [-0.20, 0.0, 0.20];
    this._muzzlePos.set(this.position.x, this.position.y + 1.28, this.position.z);
    for (let k = 0; k < 3; k++) {
      const p = this.projectiles[3 + k];
      const ang = spreadAngles[k];
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const vx = this._dir.x * ca - this._dir.z * sa;
      const vz = this._dir.x * sa + this._dir.z * ca;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.85;
      p.damage = 140;
      p.pos.copy(this._muzzlePos);
      p.vel.set(vx * 18.5, 0.0, vz * 18.5);
      p.mesh.position.copy(p.pos);
      p.mesh.scale.setScalar(1.15);
      p.mesh.visible = true;
    }

    this.phoenixRing.position.set(targetPos.x, targetPos.y + 0.14, targetPos.z);
    this.phoenixRing.scale.setScalar(0.6);
    this.phoenixRing.visible = true;
    this.phoenixRingAge = 0;

    vfx.spawnHitImpact(targetPos, this._impactNormal, "fire", true);
    audio.playSteamBlast();
    audio.playMeleeImpact("explosive", true);

    for (let i = 0; i < zombies.entities.length; i++) {
      const z = zombies.entities[i];
      if (!z.alive) continue;
      if (Math.abs(z.position.y - targetPos.y) > 2.4) continue;
      const dx = z.position.x - targetPos.x;
      const dz = z.position.z - targetPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 5.5) {
        z.hp -= 140;
        z.burnTimer = 4.0;
        z.hitFlashTimer = 0.22;
        z.staggerTimer = Math.max(z.staggerTimer, 0.45);
        const invD = dist > 0.01 ? 1 / dist : 1;
        z.knockVx += dx * invD * 9.5;
        z.knockVz += dz * invD * 9.5;
        if (z.hp <= 0) {
          z.alive = false;
          z.mesh.visible = false;
        }
      }
    }
    return true;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerYaw: number,
    playerFloor: FloorId,
    zombies: ZombieSystem,
    vfx: Wave14CinemaVfx,
    audio: SoundEngine
  ): AnaFrameOutcome {
    this.elapsed += dt;
    const out: AnaFrameOutcome = { killsByAna: 0, phoenixTriggered: false };

    const inUG = playerFloor === "UG" || playerPos.y < -2.5;
    this.vipLoungeGroup.visible = !inUG && playerFloor === "OG1" && playerPos.distanceTo(ANA_VIP_LOUNGE_POS) < 22.0;

    if (this.questStage === 1) {
      const pulse = 0.24 + 0.18 * (0.5 + 0.5 * Math.sin(this.elapsed * 5.5));
      for (const j of this.jammers) {
        j.group.visible = !inUG && j.alive;
        if (j.alive) j.ledMat.emissiveIntensity = pulse;
      }
    }

    if (this.questStage === 0) {
      this.root.visible = !inUG && playerFloor === "OG1" && playerPos.distanceTo(ANA_VIP_LOUNGE_POS) < 22.0;
      this.bodyGroup.rotation.set(0, this.yaw, 0);
      for (let i = 0; i < this.projectiles.length; i++) { this.projectiles[i].active = false; this.projectiles[i].mesh.visible = false; }
      if (!this.radioHintPlayed && playerFloor === "OG1" && playerPos.distanceTo(ANA_VIP_LOUNGE_POS) < 12.0) {
        this.radioHintPlayed = true;
        out.radioHint = "FUNK (schwach): «...chhhk... Hallo? Isch da usse na öpper läbig? Chumm ufe id VIP-Lounge uf OG1...»";
      }
      this.animateRig(0, dt);
      this.updateProjectiles(dt, zombies, vfx, audio, out);
      return out;
    }

    if (this.questStage === 2 && this.kabelKurtBoss && !this.kabelKurtBoss.alive) {
      this.questStage = 3;
      this.unlocked = true;
      this.active = true;
      this.kabelKurtBoss = null;
      audio.playQuestComplete();
      out.questCompleted = true;
      out.rewardPP = 1850;
      out.medal = "ANAS_PARTNER";
      out.fullWeaponRepair = true;
      out.bonusGluehwein = true;
      out.toast = "QUEST ABGESCHLOSSEN: ANAS FUNKSIGNAL (+1'850 PP · Ana als Begleiterin freigeschaltet!)";
      out.paTicker = "ANA: «Yes!! Kabel-Kurt isch Gschicht! Ab sofort bini dini Begleiterin — schalt mi im Pause-Menü jederziit EIN oder AUS!»";
    }

    if (!this.isFollowing()) {
      this.root.visible = !inUG && playerFloor === "EG" && playerPos.distanceTo(ANA_SAFEHOUSE_POS) < 20.0;
      this.position.copy(ANA_SAFEHOUSE_POS);
      const d = this.position.distanceTo(playerPos);
      if (d < 8.0 && Math.abs(playerPos.y - this.position.y) < 1.8) {
        const targetYaw = Math.atan2(playerPos.x - this.position.x, playerPos.z - this.position.z);
        this.yaw += Math.atan2(Math.sin(targetYaw - this.yaw), Math.cos(targetYaw - this.yaw)) * Math.min(1, dt * 4.5);
      }
      this.root.position.copy(this.position);
      this.bodyGroup.rotation.set(0, this.yaw, 0);
      this.animateRig(0, dt);
      this.updateProjectiles(dt, zombies, vfx, audio, out);
      return out;
    }

    this.root.visible = true;
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.phoenixCooldown > 0) this.phoenixCooldown -= dt;
    if (this.shootAnimTimer > 0) this.shootAnimTimer -= dt;
    if (this.combatCalloutCooldown > 0) this.combatCalloutCooldown -= dt;
    if (this.kneelTimer > 0) {
      this.kneelTimer -= dt;
      this.animateRig(0, dt);
      this.updateProjectiles(dt, zombies, vfx, audio, out);
      return out;
    }

    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);
    const fwdX = Math.sin(playerYaw);
    const fwdZ = Math.cos(playerYaw);
    this._targetPos.set(
      playerPos.x - fwdX * 1.9 + rightX * 1.45,
      playerPos.y,
      playerPos.z - fwdZ * 1.9 + rightZ * 1.45
    );

    const distToPlayer = this.position.distanceTo(playerPos);
    const floorDiff = Math.abs(this.position.y - playerPos.y);
    if (distToPlayer > 22.0 || floorDiff > 2.2) {
      this.position.copy(this._targetPos);
      this.speedSmoothed = 0;
    } else {
      this._toTarget.subVectors(this._targetPos, this.position);
      this._toTarget.y = 0;
      const dist = this._toTarget.length();
      if (dist > 0.65) {
        const moveSpeed = dist > 5.5 ? 8.2 : 5.4;
        const step = Math.min(dist, moveSpeed * dt);
        this.position.x += (this._toTarget.x / dist) * step;
        this.position.z += (this._toTarget.z / dist) * step;
        this.position.y = THREE.MathUtils.lerp(this.position.y, playerPos.y, Math.min(1, dt * 10));
        const moveYaw = Math.atan2(this._toTarget.x, this._toTarget.z);
        this.yaw += Math.atan2(Math.sin(moveYaw - this.yaw), Math.cos(moveYaw - this.yaw)) * Math.min(1, dt * 8.5);
        this.speedSmoothed = THREE.MathUtils.lerp(this.speedSmoothed, Math.min(1, moveSpeed / 6.5), Math.min(1, dt * 8));
      } else {
        this.position.y = THREE.MathUtils.lerp(this.position.y, playerPos.y, Math.min(1, dt * 10));
        this.speedSmoothed = THREE.MathUtils.lerp(this.speedSmoothed, 0, Math.min(1, dt * 8));
      }
    }

    let nearest: ZombieEntity | null = null;
    let nearestDist = 14.0;
    let nearCount = 0;
    let bossTarget: ZombieEntity | null = null;
    const list = zombies.entities;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive) continue;
      if (Math.abs(z.position.y - this.position.y) > 2.2) continue;
      const d = this.position.distanceTo(z.position);
      if (d < 11.0) nearCount++;
      if (z.isBoss && d < 14.0) bossTarget = z;
      if (d < nearestDist) {
        nearestDist = d;
        nearest = z;
      }
    }

    const phoenixTarget = bossTarget ?? nearest;
    if (phoenixTarget && this.phoenixCooldown <= 0 && (nearCount >= 3 || bossTarget !== null)) {
      this.triggerPhoenixSalve(phoenixTarget.position, zombies, vfx, audio);
      out.phoenixTriggered = true;
      if (this.combatCalloutCooldown <= 0) {
        this.combatCalloutCooldown = 20.0;
        out.toast = "ANA: «Phoenix-Salve!!»";
      }
    } else if (nearest && this.fireCooldown <= 0) {
      this.fireSidearm(nearest, vfx, audio);
      if (this.combatCalloutCooldown <= 0 && nearCount >= 2) {
        this.combatCalloutCooldown = 20.0;
        out.toast = ANA_COMBAT_CALLOUTS[this.combatCalloutIdx % ANA_COMBAT_CALLOUTS.length];
        this.combatCalloutIdx++;
      }
    }

    this.root.position.copy(this.position);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
    this.animateRig(this.speedSmoothed, dt);
    this.updateProjectiles(dt, zombies, vfx, audio, out);
    return out;
  }

  private fireSidearm(target: ZombieEntity, vfx: Wave14CinemaVfx, audio: SoundEngine): void {
    this.fireCooldown = 0.85;
    this.shootAnimTimer = 0.24;
    this.regularShotsFired++;
    this._dir.subVectors(target.position, this.position);
    this._dir.y = 0;
    const len = this._dir.length();
    if (len > 0.01) {
      this._dir.divideScalar(len);
      this.yaw = Math.atan2(this._dir.x, this._dir.z);
    }
    for (let i = 0; i < 3; i++) {
      const p = this.projectiles[i];
      if (!p.active) {
        p.active = true;
        p.age = 0;
        p.maxAge = 0.55;
        p.damage = 28;
        p.pos.set(this.position.x, this.position.y + 1.24, this.position.z);
        p.vel.set(this._dir.x * 26.0, 0, this._dir.z * 26.0);
        p.mesh.position.copy(p.pos);
        p.mesh.visible = true;
        break;
      }
    }
    audio.playMeleeImpact("fire", false);
    this._muzzlePos.set(this.position.x + this._dir.x * 0.55, this.position.y + 1.24, this.position.z + this._dir.z * 0.55);
    vfx.spawnHitImpact(this._muzzlePos, this._dir, "fire", false);
  }

  private updateProjectiles(
    dt: number,
    zombies: ZombieSystem,
    vfx: Wave14CinemaVfx,
    audio: SoundEngine,
    out: AnaFrameOutcome
  ): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      const list = zombies.entities;
      for (let zi = 0; zi < list.length; zi++) {
        const z = list[zi];
        if (!z.alive) continue;
        if (Math.abs(z.position.y + 1.0 - p.pos.y) > 1.8) continue;
        const dx = z.position.x - p.pos.x;
        const dz = z.position.z - p.pos.z;
        const hitR = p.isPhoenix ? 1.55 : 0.95;
        if (dx * dx + dz * dz <= hitR * hitR) {
          if (!p.isPhoenix) {
            z.hp -= p.damage;
            z.hitFlashTimer = 0.16;
            vfx.spawnHitImpact(p.pos, this._impactNormal, "fire", false);
            if (z.hp <= 0) {
              z.alive = false;
              z.mesh.visible = false;
              out.killsByAna++;
              audio.playMeleeImpact("fire", true);
            }
          }
          p.active = false;
          p.mesh.visible = false;
          break;
        }
      }
    }

    if (this.phoenixRingAge >= 0) {
      this.phoenixRingAge += dt;
      const t = this.phoenixRingAge / 0.55;
      if (t >= 1.0) {
        this.phoenixRingAge = -1;
        this.phoenixRing.visible = false;
      } else {
        this.phoenixRing.scale.setScalar(0.6 + t * 5.2);
        this.phoenixRingMat.opacity = (1.0 - t) * 0.72;
      }
    }
  }

  private animateRig(speedNorm: number, dt: number): void {
    if (speedNorm > 0.05) {
      this.walkCycle += dt * (7.2 + speedNorm * 4.2);
    }
    const swing = speedNorm > 0.05 ? Math.sin(this.walkCycle) * 0.52 * speedNorm : 0;
    const idleBreath = Math.sin(this.elapsed * 2.2) * 0.03;
    if (this.glbRoot) {
      const rq = this.glbRestQuats;
      if (this.glbNodes.LegL) {
        if (rq.LegL && Math.abs(rq.LegL.x) > 0.5) {
          this.glbNodes.LegL.quaternion.copy(rq.LegL);
          this.glbNodes.LegL.rotateX(-swing - 0.08);
        } else {
          this.glbNodes.LegL.rotation.x = -swing - 0.08;
        }
      }
      if (this.glbNodes.LegR) {
        if (rq.LegR && Math.abs(rq.LegR.x) > 0.5) {
          this.glbNodes.LegR.quaternion.copy(rq.LegR);
          this.glbNodes.LegR.rotateX(swing + 0.09);
        } else {
          this.glbNodes.LegR.rotation.x = swing + 0.09;
        }
      }
      if (this.glbNodes.ArmL) {
        this._anaEuler.set(0.16 + swing * 0.45, 0.06, -0.66 + Math.sin(this.elapsed * 2.1) * 0.025);
        this._anaQuat.setFromEuler(this._anaEuler);
        if (rq.ArmL) this.glbNodes.ArmL.quaternion.copy(this._anaQuat).multiply(rq.ArmL);
        else this.glbNodes.ArmL.quaternion.copy(this._anaQuat);
      }
      if (this.glbNodes.ArmR) {
        this._anaEuler.set(
          this.shootAnimTimer > 0 ? 1.15 : 0.24 - swing * 0.38,
          this.shootAnimTimer > 0 ? -0.10 : -0.05,
          0.64 - (this.shootAnimTimer > 0 ? 0.10 : 0)
        );
        this._anaQuat.setFromEuler(this._anaEuler);
        if (rq.ArmR) this.glbNodes.ArmR.quaternion.copy(this._anaQuat).multiply(rq.ArmR);
        else this.glbNodes.ArmR.quaternion.copy(this._anaQuat);
      }
      if (this.glbNodes.Torso) {
        this.glbNodes.Torso.rotation.set(
          this.kneelTimer > 0 ? 0.35 : -0.04 + idleBreath,
          0.08 + Math.sin(this.elapsed * 1.1) * 0.04,
          Math.sin(this.elapsed * 1.4) * 0.025
        );
      }
      if (this.glbNodes.Head) {
        this.glbNodes.Head.rotation.set(0.03, -0.06 + Math.sin(this.elapsed * 0.9) * 0.10, Math.sin(this.elapsed * 1.3) * 0.03);
      }
    }
  }

  public clearProjectiles(): void {
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    this.phoenixRingAge = 99;
    this.phoenixRing.visible = false;
    this.phoenixRingMat.opacity = 0;
  }

  public getDebugStats() {
    return {
      glbLoaded: this.glbLoaded,
      unlocked: this.unlocked,
      active: this.active,
      questStage: this.questStage,
      jammersDisabled: this.jammersDisabled,
      pos: [
        Number(this.position.x.toFixed(2)),
        Number(this.position.y.toFixed(2)),
        Number(this.position.z.toFixed(2)),
      ],
      regularShotsFired: this.regularShotsFired,
      phoenixShotsFired: this.phoenixShotsFired,
    };
  }
}
