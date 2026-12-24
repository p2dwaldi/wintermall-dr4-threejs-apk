import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { InputState, WeaponDef } from "../types";
import { CircularMallWorld } from "../world/CircularMallWorld";
import { ensureUV2, getContactShadowTexture, getPBRTextures } from "../world/proceduralTextures";
import { buildWeaponMesh } from "../weapons/comboWeapons";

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
    this.root.add(this.contactShadow);

    // Dynamic Elemental Weapon Glow Light (6th PointLight in scene)
    this.weaponLight = new THREE.PointLight(0xff8c2b, 4.5, 7.5, 1.8);
    this.weaponLight.position.set(0.3, 1.2, 0.7);
    this.root.add(this.weaponLight);

    this.equipWeapon(initialWeapon);

    // Load sculpted Blender 5.3.1 PBR GLB for Hank (1.82m, feet strictly at Y=0, wired AO)
    const loader = new GLTFLoader();
    this.readyPromise = new Promise<boolean>((resolve) => {
      loader.load(
        "/models/hank_hero.glb",
        (gltf) => {
          const model = gltf.scene;
          // Blender +Y nose exports to glTF -Z; rotate PI around Y so Hank faces +Z local forward
          model.rotation.y = Math.PI;
          model.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              ensureUV2(mesh.geometry);
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const sm = m as THREE.MeshStandardMaterial;
                if (sm && sm.isMeshStandardMaterial) {
                  sm.envMapIntensity = 1.45;
                  sm.needsUpdate = true;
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

          // Reparent weaponSocket to sculpted right hand WeaponMount!
          const mount = this.glbNodes.WeaponMount || this.glbNodes.ArmR;
          if (mount) {
            this.weaponSocket.position.set(0, 0, 0);
            this.weaponSocket.rotation.set(-Math.PI * 0.42, 0, 0);
            mount.add(this.weaponSocket);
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
      this.weaponSocket.remove(this.currentWeaponMesh);
    }
    this.currentWeaponMesh = buildWeaponMesh(weapon);
    this.weaponSocket.add(this.currentWeaponMesh);

    if (weapon.element !== "none") {
      this.weaponLight.color.setHex(weapon.accentColor);
      this.weaponLight.intensity = 5.5;
    } else {
      this.weaponLight.intensity = 0;
    }
  }

  public teleport(pos: THREE.Vector3, faceYaw?: number): void {
    this.position.copy(pos);
    this.vy = 0;
    this.grounded = true;
    if (faceYaw !== undefined) {
      this.yaw = faceYaw;
      this.cameraYaw = faceYaw;
    }
    // Mirror articulated animations onto sculpted Blender GLB limb nodes (rotated PI around Y, so invert X pitch cleanly)
    if (this.glbRoot) {
      const swing = Math.sin(this.walkCycle) * 0.58;
      if (this.glbNodes.LegL) this.glbNodes.LegL.rotation.x = -swing;
      if (this.glbNodes.LegR) this.glbNodes.LegR.rotation.x = swing;
      if (this.glbNodes.ArmL) this.glbNodes.ArmL.rotation.x = swing * 0.72;
      if (this.glbNodes.ArmR) {
        if (this.attackTimer > 0) {
          const t = 1 - this.attackTimer / Math.max(0.01, this.attackDuration);
          const slash = Math.sin(t * Math.PI);
          this.glbNodes.ArmR.rotation.x = 0.65 - slash * (this.attackIsHeavy ? 2.35 : 1.85);
          this.glbNodes.ArmR.rotation.z = -slash * 0.45;
        } else {
          this.glbNodes.ArmR.rotation.x = 0.25 - swing * 0.55;
          this.glbNodes.ArmR.rotation.z = 0;
        }
      }
      if (this.glbNodes.Torso) {
        this.glbNodes.Torso.rotation.y = this.attackTimer > 0 ? Math.sin((1 - this.attackTimer / Math.max(0.01, this.attackDuration)) * Math.PI) * 0.28 : 0;
      }
    }

    // Animate Flammenschwert ember particles if equipped
    if (this.currentWeaponMesh) {
      const embers = this.currentWeaponMesh.getObjectByName("FlameEmbers");
      if (embers) {
        const tNow = performance.now() * 0.008;
        embers.children.forEach((ch, idx) => {
          ch.scale.setScalar(0.75 + 0.45 * Math.sin(tNow + idx * 1.1));
          ch.rotation.y = tNow + idx;
        });
      }
    }

    this.root.position.copy(this.position);
    this.bodyGroup.rotation.y = this.yaw;
  }

  public update(
    dt: number,
    input: InputState,
    world: CircularMallWorld,
    camera: THREE.PerspectiveCamera,
    weapon: WeaponDef,
    speedBoost: boolean
  ): { attackTrigger: AttackTrigger | null; actionBlurBoost: number } {
    let attackTrigger: AttackTrigger | null = null;
    let actionBlurBoost = 0;

    // Camera orbit from right stick / mouse-free keyboard look
    const lookSpeed = 2.35;
    this.cameraYaw -= input.lookX * lookSpeed * dt;
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + input.lookY * 1.55 * dt, -0.18, 0.85);

    if (this.dodgeCooldown > 0) this.dodgeCooldown -= dt;
    if (this.hitFlashTimer > 0) this.hitFlashTimer -= dt;

    // Dodge Roll
    if (input.dodgePressed && this.dodgeTimer <= 0 && this.dodgeCooldown <= 0) {
      this.dodgeTimer = 0.36;
      this.dodgeCooldown = 0.65;
    }

    // Melee Attack Trigger (Light X / Heavy Y)
    if (this.attackTimer <= 0 && this.dodgeTimer <= 0) {
      if (input.lightAttackPressed || input.heavyAttackPressed) {
        this.attackIsHeavy = input.heavyAttackPressed;
        this.attackDuration = this.attackIsHeavy ? weapon.cooldown * 1.45 : weapon.cooldown;
        this.attackTimer = this.attackDuration;
        this.comboStep = (this.comboStep + 1) % 3;
        this.attackHitPending = true;
        this.attackHitDelay = this.attackDuration * 0.32;
        this.pendingHeavy = this.attackIsHeavy;
      }
    }

    if (this.attackTimer > 0) {
      this.attackTimer -= dt;
      actionBlurBoost = Math.max(actionBlurBoost, this.attackIsHeavy ? 0.9 : 0.45);
      if (this.attackHitPending) {
        this.attackHitDelay -= dt;
        if (this.attackHitDelay <= 0) {
          this.attackHitPending = false;
          const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).normalize();
          attackTrigger = {
            origin: this.position.clone().add(new THREE.Vector3(0, 1.15, 0)),
            forward,
            isHeavy: this.pendingHeavy,
            weapon
          };
        }
      }
    }

    // Movement vector relative to camera yaw
    const moveMag = Math.min(1, Math.hypot(input.moveX, input.moveY));
    const baseSpeed = (input.sprint ? 8.8 : 5.6) * (speedBoost ? 1.55 : 1.0);

    if (this.dodgeTimer > 0) {
      this.dodgeTimer -= dt;
      actionBlurBoost = 1.0;
      const dodgeSpeed = 12.2 * (speedBoost ? 1.35 : 1.0);
      this.position.x += Math.sin(this.yaw) * dodgeSpeed * dt;
      this.position.z += Math.cos(this.yaw) * dodgeSpeed * dt;
    } else if (moveMag > 0.05) {
      const forwardX = Math.sin(this.cameraYaw);
      const forwardZ = Math.cos(this.cameraYaw);
      const rightX = -Math.cos(this.cameraYaw);
      const rightZ = Math.sin(this.cameraYaw);

      const wx = forwardX * (-input.moveY) + rightX * input.moveX;
      const wz = forwardZ * (-input.moveY) + rightZ * input.moveX;
      const len = Math.hypot(wx, wz) || 1;
      const nx = wx / len;
      const nz = wz / len;

      this.position.x += nx * baseSpeed * moveMag * dt;
      this.position.z += nz * baseSpeed * moveMag * dt;

      const targetYaw = Math.atan2(nx, nz);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 13);

      this.walkCycle += dt * (input.sprint ? 13 : 8.5) * moveMag;
    }

    // Jump & Gravity + 2-story Floor Height
    if (input.jumpPressed && this.grounded) {
      this.vy = 6.6;
      this.grounded = false;
    }
    this.vy -= 18.0 * dt;
    this.position.y += this.vy * dt;

    world.resolveCollision(this.position, 0.45);
    const floorY = world.getFloorHeight(this.position.x, this.position.z, this.position.y);
    if (this.position.y <= floorY) {
      this.position.y = floorY;
      this.vy = 0;
      this.grounded = true;
    }

    // Articulated limb animations
    this.root.position.copy(this.position);
    this.bodyGroup.rotation.y = this.yaw;

    if (this.dodgeTimer > 0) {
      const p = 1.0 - this.dodgeTimer / 0.36;
      this.bodyGroup.rotation.x = p * Math.PI * 2;
      this.bodyGroup.position.y = Math.sin(p * Math.PI) * 0.35;
    } else {
      this.bodyGroup.rotation.x = 0;
      this.bodyGroup.position.y = moveMag > 0.05 ? Math.abs(Math.sin(this.walkCycle)) * 0.05 : 0;
    }

    const legSwing = moveMag > 0.05 ? Math.sin(this.walkCycle) * 0.65 * moveMag : 0;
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

    // Zero-Clipping Third-Person Camera (clamped inside mall walls & above floor)
    const camDist = input.aim ? 3.1 : 4.9;
    const targetLook = new THREE.Vector3(this.position.x, this.position.y + 1.55, this.position.z);
    const camOffsetX = -Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch) * camDist;
    const camOffsetY = Math.sin(this.cameraPitch) * camDist + 0.9;
    const camOffsetZ = -Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch) * camDist;

    const desiredCam = new THREE.Vector3(
      targetLook.x + camOffsetX,
      Math.max(floorY + 0.65, targetLook.y + camOffsetY),
      targetLook.z + camOffsetZ
    );

    // Clamp camera strictly inside mall walkable bounds to prevent wall clipping
    world.resolveCollision(desiredCam, 0.55);
    camera.position.copy(desiredCam);
    camera.lookAt(targetLook.x, targetLook.y + 0.15, targetLook.z);

    return { attackTrigger, actionBlurBoost };
  }
}
