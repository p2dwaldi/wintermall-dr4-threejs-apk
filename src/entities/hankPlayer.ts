import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { InputState, WeaponDef } from "../types";
import { CircularMallWorld } from "../world/CircularMallWorld";
import { ensureUV2, getContactShadowTexture, getPBRTextures, getCharacterMicroDetailBump, tuneCharacterMaterialRealism } from "../world/proceduralTextures";
import { buildWeaponMesh, updateWeaponVFX } from "../weapons/comboWeapons";
import { applyFresnelRim } from "../render/fresnelRim";
import { SwingArcTrail } from "../vfx/volumetricFireVFX";

export interface AttackTrigger {
  origin: THREE.Vector3;
  forward: THREE.Vector3;
  isHeavy: boolean;
  weapon: WeaponDef;
}

/**
 * Hank South (Frank West) articulated 3D protagonist with fluid hack-and-slash melee,
 * dodge roll, sprint, jump, and zero-clipping third-person camera.
 */
export class HankPlayer {
  public readonly root = new THREE.Group();
  public readonly position = new THREE.Vector3(0, 0, 12.5);
  public yaw = Math.PI; // Facing North toward the Christmas Tree!
  public cameraYaw = Math.PI;
  public speedNorm = 0;
  public isSprinting = false;
  public cameraPitch = 0.24;

  public hp = 100;
  public maxHp = 100;
  public vy = 0;
  public grounded = true;

  public attackTimer = 0;
  public attackDuration = 0.34;
  public attackIsHeavy = false;
  public comboStep = 0;
  public dodgeTimer = 0;
  public dodgeCooldown = 0;
  public hitFlashTimer = 0;
  private bufferedAttack: { heavy: boolean; timer: number } | null = null;
  private cameraPunch = 0;
  private dodgeDirX = 0;
  private dodgeDirZ = 1;

  public get swingSide(): number {
    return this.comboStep % 2 === 0 ? 1 : -1;
  }

  public isSwinging(): boolean {
    return this.attackTimer > 0;
  }

  /** Zero-GC world-space weapon base & tip sampling for Wave 14 elemental ribbon trail. */
  public getWeaponWorldSegment(outBase: THREE.Vector3, outTip: THREE.Vector3, weaponLen: number): boolean {
    const src = this.currentWeaponMesh ?? this.weaponSocket;
    if (!src) return false;
    src.updateWorldMatrix(true, false);
    outBase.set(0, 0.12, 0).applyMatrix4(src.matrixWorld);
    outTip.set(0, Math.max(0.9, weaponLen), 0).applyMatrix4(src.matrixWorld);
    return true;
  }

  public addCameraPunch(strength: number): void {
    this.cameraPunch = Math.min(0.42, Math.max(this.cameraPunch, strength));
  }
  public walkCycle = 0;

  private readonly bodyGroup = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly weaponSocket = new THREE.Group();
  private readonly contactShadow: THREE.Mesh;
  public readonly weaponLight: THREE.PointLight; // 6th & final PointLight in scene

  private currentWeaponMesh: THREE.Group | null = null;
  private fallbackGroup = new THREE.Group();
  private glbRoot: THREE.Object3D | null = null;
  private glbNodes: Partial<Record<"Torso" | "Head" | "ArmL" | "ArmR" | "LegL" | "LegR" | "WeaponMount", THREE.Object3D>> = {};
  public readonly readyPromise: Promise<boolean>;
  private attackHitPending = false;
  private attackHitDelay = 0;
  private pendingHeavy = false;
  // Stride Three.js Locomotion state & zero-alloc scratch buffers
  private velX = 0;
  private velZ = 0;
  private bankAngle = 0;
  private landingSquash = 0;
  private elapsedTime = 0;
  private readonly swingTrail: SwingArcTrail;
  private readonly _targetLook = new THREE.Vector3();
  private readonly _desiredCam = new THREE.Vector3();
  private readonly _attackOrigin = new THREE.Vector3();
  private readonly _attackForward = new THREE.Vector3();

  constructor(scene: THREE.Scene, initialWeapon: WeaponDef) {
    this.root.name = "HankPlayer";
    this.root.position.copy(this.position);
    this.root.add(this.bodyGroup);
    this.bodyGroup.add(this.fallbackGroup);
    scene.add(this.root);

    const fabricTex = getPBRTextures("fabricDark", 1, 1);
    const leatherTex = getPBRTextures("darkWood", 1, 1);
    const skinTex = getPBRTextures("snowPlaster", 1, 1);

    const jacketMat = new THREE.MeshStandardMaterial({
      map: leatherTex.map,
      normalMap: leatherTex.normalMap,
      roughnessMap: leatherTex.roughnessMap,
      aoMap: leatherTex.aoMap,
      color: 0x3b2b23,
      roughness: 0.62,
      metalness: 0.08,
      envMapIntensity: 1.1
    });

    const pantsMat = new THREE.MeshStandardMaterial({
      map: fabricTex.map,
      normalMap: fabricTex.normalMap,
      roughnessMap: fabricTex.roughnessMap,
      aoMap: fabricTex.aoMap,
      color: 0x2a3340,
      roughness: 0.85,
      metalness: 0.05,
      envMapIntensity: 0.9
    });

    const skinMat = new THREE.MeshStandardMaterial({
      map: skinTex.map,
      normalMap: skinTex.normalMap,
      roughnessMap: skinTex.roughnessMap,
      aoMap: skinTex.aoMap,
      color: 0xd9a88c,
      roughness: 0.58,
      metalness: 0.02,
      envMapIntensity: 0.95
    });

    const hairMat = new THREE.MeshStandardMaterial({
      map: fabricTex.map,
      normalMap: fabricTex.normalMap,
      roughnessMap: fabricTex.roughnessMap,
      aoMap: fabricTex.aoMap,
      color: 0x2b221e,
      roughness: 0.82
    });

    const makePart = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      ensureUV2(geo);
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };

    // Torso (leather winter jacket)
    const torso = makePart(new THREE.BoxGeometry(0.54, 0.68, 0.30), jacketMat);
    torso.position.y = 1.18;
    this.fallbackGroup.add(torso);

    // Scarf (festive dark red accent)
    const scarfMat = new THREE.MeshStandardMaterial({
      map: fabricTex.map,
      normalMap: fabricTex.normalMap,
      roughnessMap: fabricTex.roughnessMap,
      aoMap: fabricTex.aoMap,
      color: 0x9c1f2b,
      roughness: 0.85
    });
    const scarf = makePart(new THREE.CylinderGeometry(0.18, 0.21, 0.14, 10), scarfMat);
    scarf.position.y = 1.54;
    this.fallbackGroup.add(scarf);

    // Head + Hair
    const head = makePart(new THREE.SphereGeometry(0.175, 12, 10), skinMat);
    head.position.y = 1.72;
    this.fallbackGroup.add(head);

    const hair = makePart(new THREE.SphereGeometry(0.182, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
    hair.position.set(0, 1.75, -0.02);
    this.fallbackGroup.add(hair);

    // Arms
    this.rightArmPivot.position.set(0.35, 1.46, 0);
    const rArm = makePart(new THREE.CapsuleGeometry(0.085, 0.44, 4, 8), jacketMat);
    rArm.position.y = -0.26;
    this.rightArmPivot.add(rArm);
    this.weaponSocket.position.set(0, -0.54, 0.08);
    this.weaponSocket.rotation.x = Math.PI * 0.42;
    this.rightArmPivot.add(this.weaponSocket);
    this.fallbackGroup.add(this.rightArmPivot);

    this.leftArmPivot.position.set(-0.35, 1.46, 0);
    const lArm = makePart(new THREE.CapsuleGeometry(0.085, 0.44, 4, 8), jacketMat);
    lArm.position.y = -0.26;
    this.leftArmPivot.add(lArm);
    this.fallbackGroup.add(this.leftArmPivot);

    // Legs
    this.leftLegPivot.position.set(-0.15, 0.84, 0);
    const lLeg = makePart(new THREE.CapsuleGeometry(0.095, 0.58, 4, 8), pantsMat);
    lLeg.position.y = -0.36;
    this.leftLegPivot.add(lLeg);
    this.fallbackGroup.add(this.leftLegPivot);

    this.rightLegPivot.position.set(0.15, 0.84, 0);
    const rLeg = makePart(new THREE.CapsuleGeometry(0.095, 0.58, 4, 8), pantsMat);
    rLeg.position.y = -0.36;
    this.rightLegPivot.add(rLeg);
    this.fallbackGroup.add(this.rightLegPivot);

    // Grounded Contact Shadow plane
    const csGeo = new THREE.PlaneGeometry(1.15, 1.15);
    csGeo.rotateX(-Math.PI / 2);
    const csMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.78
    });
    this.contactShadow = new THREE.Mesh(csGeo, csMat);
    this.contactShadow.position.y = 0.02;
    this.contactShadow.visible = false; // Wave 23: unified ContactShadowPool
    this.root.add(this.contactShadow);

    // Dynamic Elemental Weapon Glow Light (6th PointLight in scene)
    this.weaponLight = new THREE.PointLight(0xffdca8, 0.45, 2.6, 2.0);
    this.weaponLight.position.set(0.3, 1.2, 0.7);
    this.root.add(this.weaponLight);

    this.swingTrail = new SwingArcTrail(scene);
    this.equipWeapon(initialWeapon);

    // Load sculpted Blender 5.3.1 PBR GLB for Hank (1.82m, feet strictly at Y=0, wired AO)
    const loader = new GLTFLoader();
    this.readyPromise = new Promise<boolean>((resolve) => {
      loader.load(
        "./models/hank_hero.glb",
        (gltf) => {
          const model = gltf.scene;
          // Blender +Y nose exports to glTF -Z; rotate PI around Y so Hank faces +Z local forward
          model.rotation.y = Math.PI;
          model.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              const mName = (Array.isArray(mesh.material) ? mesh.material[0]?.name : mesh.material?.name || mesh.name || "").toLowerCase();
              const isMicroDetail = mName.includes("eye") || mName.includes("iris") || mName.includes("pupil") || mName.includes("lip") || mName.includes("brass") || mName.includes("buckle") || mName.includes("teeth") || mName.includes("sclera") || mName.includes("brow");
              mesh.castShadow = !isMicroDetail;
              mesh.receiveShadow = true;
              ensureUV2(mesh.geometry);
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const sm = m as THREE.MeshStandardMaterial;
                if (sm && sm.isMeshStandardMaterial) {
                  tuneCharacterMaterialRealism(sm);
                  const matL = (sm.name || "").toLowerCase();
                  const isTrouser = matL.includes("pant") || matL.includes("trouser") || matL.includes("jean") || matL.includes("leg") || matL.includes("boot") || matL.includes("shoe") || mName.includes("leg") || mName.includes("pant");
                  if (isTrouser) {
                    // Wave 32 (Nora Fix #1): Strict matte denim/wool trousers — ZERO white specular/Fresnel sticker outline!
                    sm.roughness = 0.91;
                    sm.metalness = 0.0;
                    sm.envMapIntensity = 0.14;
                  } else if (matL.includes("jacket") || matL.includes("leather") || matL.includes("coat") || matL.includes("torso")) {
                    sm.roughness = 0.86;
                    sm.metalness = 0.03;
                    sm.envMapIntensity = 0.26;
                    applyFresnelRim(sm, 0xffd9b0, 0.12, 3.8);
                  } else if (matL.includes("skin") || matL.includes("face") || matL.includes("head") || matL.includes("hand")) {
                    sm.roughness = 0.72;
                    sm.metalness = 0.0;
                    sm.envMapIntensity = 0.22;
                    applyFresnelRim(sm, 0xffd9b0, 0.10, 4.0);
                  } else {
                    sm.roughness = Math.max(sm.roughness, 0.82);
                    sm.envMapIntensity = Math.min(sm.envMapIntensity ?? 1.0, 0.24);
                  }
                }
              }
            }
            if (["Torso", "Head", "ArmL", "ArmR", "LegL", "LegR", "WeaponMount"].includes(obj.name)) {
              this.glbNodes[obj.name as keyof typeof this.glbNodes] = obj;
            }
          });
          this.glbRoot = model;
          this.bodyGroup.add(model);
          this.fallbackGroup.visible = false;

          // Wave 33 (Nora Veto #1): In hank_hero.glb rotated PI around Y, ArmL (+X glTF -> -X world) is Hank's true RIGHT arm!
          // Mount Flammenschwert cleanly in Hank's RIGHT hand, blade (+Y) extending forward (-Z glTF = +Z world) & slightly down-right (+X glTF = screen right) with ZERO hip/wrist clipping!
          const rightHandArm = this.glbNodes.ArmL || this.glbNodes.WeaponMount || this.glbNodes.ArmR;
          if (rightHandArm) {
            if (rightHandArm === this.glbNodes.ArmL) {
              this.weaponSocket.position.set(0.175, -0.525, -0.265);
              this.weaponSocket.rotation.set(-Math.PI * 0.38, 0.14, -0.22);
            } else {
              this.weaponSocket.position.set(0.048, -0.014, 0.044);
              this.weaponSocket.rotation.set(-Math.PI * 0.38, -0.14, 0.22);
            }
            rightHandArm.add(this.weaponSocket);
          }
          resolve(true);
        },
        undefined,
        () => resolve(false)
      );
    });
  }

  public equipWeapon(weapon: WeaponDef): void {
    if (this.currentWeaponMesh) {
      const fire = this.currentWeaponMesh.userData.volumetricFire as { dispose?: () => void } | undefined;
      if (fire?.dispose) fire.dispose();
      this.currentWeaponMesh.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj.userData.owned) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach(mat => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
      this.weaponSocket.remove(this.currentWeaponMesh);
    }
    this.currentWeaponMesh = buildWeaponMesh(weapon);
    this.weaponSocket.add(this.currentWeaponMesh);

    if (weapon.element !== "none") {
      this.weaponLight.color.setHex(0xffdca8);
      this.weaponLight.intensity = 0.55;
    } else {
      this.weaponLight.intensity = 0;
    }
  }

  public isInvulnerable(): boolean {
    return this.dodgeTimer > 0.04;
  }

  private animateArticulatedRig(speedNorm: number): void {
    const legSwing = speedNorm > 0.05 ? Math.sin(this.walkCycle) * 0.65 * speedNorm : 0;
    this.leftLegPivot.rotation.x = legSwing;
    this.rightLegPivot.rotation.x = -legSwing;
    this.leftArmPivot.rotation.x = -legSwing * 0.7;

    if (this.attackTimer > 0) {
      const p = 1.0 - this.attackTimer / Math.max(0.01, this.attackDuration);
      const swing = Math.sin(p * Math.PI);
      const side = this.comboStep % 2 === 0 ? 1 : -1;
      this.rightArmPivot.rotation.x = -1.45 + swing * (this.attackIsHeavy ? 2.5 : 2.0);
      this.rightArmPivot.rotation.z = side * (0.45 - swing * 1.15);
    } else {
      this.rightArmPivot.rotation.x = -0.32 + legSwing * 0.45;
      this.rightArmPivot.rotation.z = -0.14;
    }

    if (this.glbRoot) {
      const breath = Math.sin(this.elapsedTime * 2.4) * 0.032;
      const idleShift = Math.sin(this.elapsedTime * 1.25) * 0.025;
      const swing = speedNorm > 0.05 ? Math.sin(this.walkCycle) * 0.62 * speedNorm : 0;
      const isDodging = this.dodgeTimer > 0;
      const dodgeU = isDodging ? Math.sin((this.dodgeTimer / 0.36) * Math.PI) : 0;

      if (this.glbNodes.LegL) {
        this.glbNodes.LegL.rotation.x = isDodging ? -0.52 * dodgeU : -swing - 0.07;
      }
      if (this.glbNodes.LegR) {
        this.glbNodes.LegR.rotation.x = isDodging ? 0.38 * dodgeU : swing + 0.08;
      }
      // Wave 33: ArmL (glTF +X -> world -X after PI rot) is Hank's true RIGHT weapon arm; ArmR is his off-hand LEFT arm!
      if (this.glbNodes.ArmL) {
        if (this.attackTimer > 0) {
          const t = 1 - this.attackTimer / Math.max(0.01, this.attackDuration);
          const side = this.comboStep % 2 === 0 ? 1 : -1;
          const heavyBoost = this.attackIsHeavy ? 1.28 : 1.0;
          let pitch = -0.26;
          let roll = -0.14;
          if (t < 0.22) {
            const w = t / 0.22;
            pitch = -0.26 - w * 1.15 * heavyBoost;
            roll = -side * w * 0.42;
          } else if (t < 0.58) {
            const s = (t - 0.22) / 0.36;
            const ease = 1 - Math.pow(1 - s, 3);
            pitch = (-1.41 * heavyBoost) + ease * (2.45 * heavyBoost);
            roll = -side * (0.42 - ease * 0.96);
          } else {
            const r = (t - 0.58) / 0.42;
            pitch = (1.04 * heavyBoost) * (1 - r) - 0.26 * r;
            roll = -side * (-0.54) * (1 - r) - 0.14 * r;
          }
          this.glbNodes.ArmL.rotation.set(pitch, 0, roll);
        } else if (isDodging) {
          this.glbNodes.ArmL.rotation.set(-0.62 * dodgeU, 0, 0.22 * dodgeU);
        } else {
          // Relaxed combat-ready right-hand weapon stance (Z=-0.16 clears right hip cleanly, blade extends forward/down-right!)
          this.glbNodes.ArmL.rotation.set(-0.22 - swing * 0.46 - breath * 1.1, 0.04, -0.16 + idleShift);
        }
      }
      if (this.glbNodes.ArmR) {
        if (isDodging) {
          this.glbNodes.ArmR.rotation.set(-0.85 * dodgeU, -0.38 * dodgeU, -0.22 * dodgeU);
        } else if (this.attackTimer > 0) {
          const t = 1 - this.attackTimer / Math.max(0.01, this.attackDuration);
          const cb = Math.sin(t * Math.PI);
          this.glbNodes.ArmR.rotation.set(-0.28 + cb * 0.55, 0, -0.14 - cb * 0.18);
        } else {
          // Relaxed athletic off-hand stance tucked cleanly beside left hip
          this.glbNodes.ArmR.rotation.set(-0.14 + swing * 0.64 + breath, -0.06, 0.24 - idleShift);
        }
      }
      if (this.glbNodes.Torso) {
        if (this.attackTimer > 0) {
          const t = 1 - this.attackTimer / Math.max(0.01, this.attackDuration);
          const side = this.comboStep % 2 === 0 ? 1 : -1;
          const twist = t < 0.22
            ? -side * (t / 0.22) * 0.34
            : t < 0.58
              ? side * (-0.34 + ((t - 0.22) / 0.36) * 0.78)
              : side * 0.44 * (1 - (t - 0.58) / 0.42);
          this.glbNodes.Torso.rotation.set(0.14 + (this.attackIsHeavy ? 0.12 : 0), twist, -twist * 0.16);
        } else if (isDodging) {
          // Forward athletic crouch/evade tuck
          this.glbNodes.Torso.rotation.set(0.56 * dodgeU, 0, 0);
        } else {
          this.glbNodes.Torso.rotation.set(0.06 + speedNorm * 0.10 + breath * 0.6, idleShift * 0.8, -this.bankAngle * 0.28);
        }
      }
      if (this.glbNodes.Head) {
        this.glbNodes.Head.rotation.set(-breath * 0.5, -idleShift * 0.6, 0);
      }
    }

    const swingActivity = this.attackTimer > 0 ? 1.0 : speedNorm * 0.55;
    updateWeaponVFX(this.currentWeaponMesh, this.elapsedTime, swingActivity);
  }

  public teleport(pos: THREE.Vector3, faceYaw?: number): void {
    this.position.copy(pos);
    this.velX = 0;
    this.velZ = 0;
    this.vy = 0;
    this.bankAngle = 0;
    this.grounded = true;
    if (faceYaw !== undefined) {
      this.yaw = faceYaw;
      this.cameraYaw = faceYaw;
    }
    this.animateArticulatedRig(0);
    this.root.position.copy(this.position);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
  }

  public update(
    dt: number,
    input: InputState,
    world: CircularMallWorld,
    camera: THREE.PerspectiveCamera,
    weapon: WeaponDef,
    speedBoost: boolean
  ): { attackTrigger: AttackTrigger | null; actionBlurBoost: number } {
    this.elapsedTime += dt;
    let attackTrigger: AttackTrigger | null = null;
    let actionBlurBoost = 0;

    // Wave 36: Rock-solid camera orbit from right stick / keyboard look with clean ±PI wrap normalization
    const lookSpeed = 2.25;
    if (Math.abs(input.lookX) > 0.0001) {
      this.cameraYaw -= input.lookX * lookSpeed * dt;
      while (this.cameraYaw > Math.PI) this.cameraYaw -= Math.PI * 2;
      while (this.cameraYaw < -Math.PI) this.cameraYaw += Math.PI * 2;
    }
    if (Math.abs(input.lookY) > 0.0001) {
      this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + input.lookY * 1.45 * dt, -0.12, 0.72);
    }

    if (this.dodgeCooldown > 0) this.dodgeCooldown -= dt;
    if (this.hitFlashTimer > 0) this.hitFlashTimer -= dt;
    if (this.landingSquash > 0) this.landingSquash = Math.max(0, this.landingSquash - dt * 5.2);

    if (this.cameraPunch > 0) this.cameraPunch = Math.max(0, this.cameraPunch - dt * 4.8);

    // Wave 36: Crisp 3-hit combo input buffer (final 35% of swing queues the next swing seamlessly!)
    if (this.bufferedAttack) {
      this.bufferedAttack.timer -= dt;
      if (this.bufferedAttack.timer <= 0) this.bufferedAttack = null;
    }
    const inBufferWindow = this.attackTimer > 0 && this.attackTimer <= Math.max(0.14, this.attackDuration * 0.38);
    if (inBufferWindow && (input.lightAttackPressed || input.heavyAttackPressed)) {
      this.bufferedAttack = { heavy: input.heavyAttackPressed, timer: 0.28 };
    }

    // Wave 36: Stick-directed Dodge Roll with crisp i-frames + smooth Dodge-Cancel out of attack recovery!
    if (input.dodgePressed && this.dodgeTimer <= 0 && this.dodgeCooldown <= 0) {
      this.attackTimer = 0;
      this.attackHitPending = false;
      this.bufferedAttack = null;
      this.dodgeTimer = 0.34;
      this.dodgeCooldown = 0.52;
      const fX = Math.sin(this.cameraYaw);
      const fZ = Math.cos(this.cameraYaw);
      const rX = -fZ;
      const rZ = fX;
      const moveMag = Math.hypot(input.moveX, input.moveY);
      if (moveMag > 0.15) {
        const dx = fX * -input.moveY + rX * input.moveX;
        const dz = fZ * -input.moveY + rZ * input.moveX;
        const len = Math.max(0.001, Math.hypot(dx, dz));
        this.dodgeDirX = dx / len;
        this.dodgeDirZ = dz / len;
        this.yaw = Math.atan2(this.dodgeDirX, this.dodgeDirZ);
      } else {
        this.dodgeDirX = Math.sin(this.yaw);
        this.dodgeDirZ = Math.cos(this.yaw);
      }
    }

    // Wave 36: Fluid Melee Attack Trigger (consumes buffered combo seamlessly with zero dropped swings!)
    if (this.attackTimer <= 0.025 && this.dodgeTimer <= 0) {
      const wantsLight = input.lightAttackPressed || (this.bufferedAttack !== null && !this.bufferedAttack.heavy);
      const wantsHeavy = input.heavyAttackPressed || (this.bufferedAttack !== null && this.bufferedAttack.heavy);
      if (wantsLight || wantsHeavy) {
        this.bufferedAttack = null;
        this.attackIsHeavy = wantsHeavy;
        this.attackDuration = this.attackIsHeavy ? weapon.cooldown * 1.32 : weapon.cooldown * 0.94;
        this.attackTimer = this.attackDuration;
        this.comboStep = (this.comboStep + 1) % 3;
        this.attackHitPending = true;
        this.attackHitDelay = this.attackDuration * 0.22;
        this.pendingHeavy = this.attackIsHeavy;
        const lunge = this.attackIsHeavy ? 5.8 : 3.9;
        this.velX += Math.sin(this.yaw) * lunge;
        this.velZ += Math.cos(this.yaw) * lunge;
      }
    }

    if (this.attackTimer > 0) {
      this.attackTimer -= dt;
      actionBlurBoost = Math.max(actionBlurBoost, this.attackIsHeavy ? 0.9 : 0.45);
      if (this.attackHitPending) {
        this.attackHitDelay -= dt;
        if (this.attackHitDelay <= 0) {
          this.attackHitPending = false;
          this._attackForward.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).normalize();
          this._attackOrigin.set(this.position.x, this.position.y + 1.15, this.position.z);
          this.swingTrail.trigger(this.position, this.yaw, weapon.accentColor || 0xff8c24, this.pendingHeavy);
          attackTrigger = {
            origin: this._attackOrigin,
            forward: this._attackForward,
            isHeavy: this.pendingHeavy,
            weapon
          };
        }
      }
    }
    this.swingTrail.update(dt);

    // Stride Locomotion: smooth analog acceleration/deceleration + turn banking
    const moveMag = Math.min(1, Math.hypot(input.moveX, input.moveY));
    const maxSpeed = (input.sprint ? 9.0 : 5.8) * (speedBoost ? 1.55 : 1.0);
    let yawDiff = 0;

    if (this.dodgeTimer > 0) {
      this.dodgeTimer -= dt;
      actionBlurBoost = 1.0;
      const dodgeSpeed = 12.6 * (speedBoost ? 1.35 : 1.0);
      this.velX = Math.sin(this.yaw) * dodgeSpeed;
      this.velZ = Math.cos(this.yaw) * dodgeSpeed;
    } else if (moveMag > 0.05) {
      const forwardX = Math.sin(this.cameraYaw);
      const forwardZ = Math.cos(this.cameraYaw);
      const rightX = -Math.cos(this.cameraYaw);
      const rightZ = Math.sin(this.cameraYaw);

      const wx = forwardX * (-input.moveY) + rightX * input.moveX;
      const wz = forwardZ * (-input.moveY) + rightZ * input.moveX;
      const len = Math.hypot(wx, wz) || 1;
      const targetVx = (wx / len) * maxSpeed * moveMag;
      const targetVz = (wz / len) * maxSpeed * moveMag;

      const accelBlend = 1 - Math.exp(-22 * dt);
      this.velX += (targetVx - this.velX) * accelBlend;
      this.velZ += (targetVz - this.velZ) * accelBlend;

      const targetYaw = Math.atan2(wx / len, wz / len);
      yawDiff = targetYaw - this.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      this.yaw += yawDiff * Math.min(1, dt * 14);
    } else {
      const decelBlend = Math.exp(-16 * dt);
      this.velX *= decelBlend;
      this.velZ *= decelBlend;
      if (Math.hypot(this.velX, this.velZ) < 0.04) {
        this.velX = 0;
        this.velZ = 0;
      }
    }

    this.position.x += this.velX * dt;
    this.position.z += this.velZ * dt;

    const horizSpeed = Math.hypot(this.velX, this.velZ);
    const speedNorm = Math.min(1, horizSpeed / Math.max(0.1, maxSpeed));
    this.speedNorm = speedNorm;
    this.isSprinting = Boolean(input.sprint && speedNorm > 0.25);
    if (horizSpeed > 0.25 && this.grounded) {
      this.walkCycle += dt * (horizSpeed * 1.48);
    }

    // Subtle Stride turn banking
    const targetBank = THREE.MathUtils.clamp(-yawDiff * speedNorm * 0.28, -0.18, 0.18);
    this.bankAngle += (targetBank - this.bankAngle) * Math.min(1, dt * 12);

    // Jump & Gravity + Foot-Matched Smooth Stair/Escalator Ground-Snapping (stairGround)
    const wasGrounded = this.grounded;
    if (input.jumpPressed && this.grounded) {
      this.vy = 6.7;
      this.grounded = false;
    }
    this.vy -= 18.0 * dt;
    this.position.y += this.vy * dt;

    world.resolveCollision(this.position, 0.45);
    const floorY = world.getFloorHeight(this.position.x, this.position.z, this.position.y);
    const stairDelta = floorY - this.position.y;

    if (this.grounded && this.vy <= 0 && Math.abs(stairDelta) < 1.35) {
      // Smooth spring-damped stair/escalator ascent & descent (zero snapping or foot sliding!)
      this.position.y += stairDelta * (1 - Math.exp(-24 * dt));
      this.vy = 0;
    } else if (this.position.y <= floorY) {
      if (!wasGrounded && this.vy < -4.5) {
        this.landingSquash = 1.0;
      }
      this.position.y = floorY;
      this.vy = 0;
      this.grounded = true;
    }

    // Apply transform + weighty landing squash + turn banking
    this.root.position.copy(this.position);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.rotation.z = this.bankAngle;
    const sq = 1 - this.landingSquash * 0.10;
    this.bodyGroup.scale.set(1 + this.landingSquash * 0.05, sq, 1 + this.landingSquash * 0.05);

    if (this.dodgeTimer > 0) {
      const p = 1.0 - this.dodgeTimer / 0.36;
      this.bodyGroup.rotation.x = p * Math.PI * 2;
      this.bodyGroup.position.y = Math.sin(p * Math.PI) * 0.35;
    } else {
      this.bodyGroup.rotation.x = 0;
      this.bodyGroup.position.y = speedNorm > 0.05 ? Math.abs(Math.sin(this.walkCycle)) * 0.045 * speedNorm : 0;
    }

    this.animateArticulatedRig(speedNorm);

    // Wave 36: AAACameraRig in main.ts is the SOLE owner of camera.position/lookAt (eliminates dual-camera fighting!)
    void camera;

    return { attackTrigger, actionBlurBoost };
  }
}
