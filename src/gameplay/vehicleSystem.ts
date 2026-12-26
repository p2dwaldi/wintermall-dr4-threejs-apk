import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { InputState, VehicleKind, ZoneId } from "../types";
import type { CircularMallWorld } from "../world/CircularMallWorld";
import type { ZombieSystem } from "../entities/zombieSystem";
import type { DR4GoreSystem } from "../vfx/dr4GoreSystem";
import { UG_FLOOR_Y } from "../world/Wave13UndergroundWorld";

export interface VehicleInstance {
  id: string;
  kind: VehicleKind;
  name: string;
  group: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  maxSpeed: number;
  reverseSpeed: number;
  turnRate: number;
  hitRadius: number;
  baseDamage: number;
  overdriveTimer: number;
  turboTimer: number;
  turboCooldown: number;
}

export interface VehicleUpdateResult {
  active: boolean;
  kind: VehicleKind | null;
  exited: boolean;
  kills: number;
  hits: number;
  ppBonus: number;
  speedKmh: number;
  turboReady: boolean;
  overdriveActive: boolean;
}

function sanitizeVehicleGlb(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = false;
    m.receiveShadow = true;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!mat) continue;
      const p = mat as THREE.MeshPhysicalMaterial;
      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        (mat as THREE.MeshStandardMaterial).envMapIntensity = 1.32;
      }
      if ("transmission" in p && p.transmission > 0) {
        p.transmission = 0;
        p.transparent = true;
        p.opacity = 0.45;
      }
    }
  });
}

/**
 * Wave 13 Drivable Snowplow & Pushable Chaos-Lawnmower System.
 * Zero-GC hot path, 100% Controller-Only (Livia's conflict-free vehicle InputContext),
 * Zero-Touch, Zero-Vibration, Brand-Free.
 */
export class VehicleSystem {
  public readonly rootGroup = new THREE.Group();
  public readonly vehicles: VehicleInstance[] = [];
  public activeVehicle: VehicleInstance | null = null;

  private readonly templates: Record<VehicleKind, THREE.Group | null> = {
    snowplow: null,
    lawnmower: null,
    security_cart: null,
  };
  private readonly _fwd = new THREE.Vector3();
  private readonly _camTarget = new THREE.Vector3();
  private readonly _camPos = new THREE.Vector3();
  private readonly _hitPos = new THREE.Vector3();
  private chassisJolt = 0;
  public snowplowTurboChaos = false;
  private readonly sparkCount = 32;
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkPos: Float32Array = new Float32Array(32 * 3);
  private readonly sparkVel: Float32Array = new Float32Array(32 * 3);
  private readonly sparkAge: Float32Array = new Float32Array(32);
  private readonly _sparkDummy = new THREE.Object3D();
  private hitCooldownMap = new Map<number, number>();
  private mountedElapsed = 0;

  constructor(scene: THREE.Scene) {
    this.rootGroup.name = "Wave13_Vehicles";
    scene.add(this.rootGroup);
    const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.24);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffb84d,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, this.sparkCount);
    this.sparkMesh.visible = false;
    this.sparkMesh.frustumCulled = false;
    this.rootGroup.add(this.sparkMesh);
    for (let i = 0; i < this.sparkCount; i++) this.sparkAge[i] = 99;
    this.initDefaultVehicles();
    this.loadGlbs();
  }

  private buildFallbackMesh(kind: VehicleKind): THREE.Group {
    const g = new THREE.Group();
    if (kind === "security_cart") {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.36, 1.05, 2.86),
        new THREE.MeshStandardMaterial({ color: 0xe6eaf0, roughness: 0.36, metalness: 0.45 })
      );
      body.position.y = 0.72;
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.16, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xffb338, emissive: 0xff9a1a, emissiveIntensity: 0.4, roughness: 0.25 })
      );
      bar.position.set(0, 1.9, 0.1);
      g.add(body, bar);
    } else if (kind === "snowplow") {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 1.5, 4.6),
        new THREE.MeshStandardMaterial({ color: 0xb84020, roughness: 0.55, metalness: 0.4 })
      );
      body.position.y = 0.95;
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(3.1, 0.95, 0.35),
        new THREE.MeshStandardMaterial({ color: 0xd4a024, roughness: 0.45, metalness: 0.65 })
      );
      blade.position.set(0, 0.55, 2.55);
      g.add(body, blade);
    } else {
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.32, 1.15),
        new THREE.MeshStandardMaterial({ color: 0xa81c24, roughness: 0.42, metalness: 0.55 })
      );
      deck.position.y = 0.24;
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.95, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.45, metalness: 0.7 })
      );
      handle.position.set(0, 0.75, -0.55);
      handle.rotation.x = -0.35;
      g.add(deck, handle);
    }
    return g;
  }

  private createVehicle(id: string, kind: VehicleKind, pos: THREE.Vector3, yaw: number): VehicleInstance {
    const group = new THREE.Group();
    group.name = "Vehicle_" + id;
    group.position.copy(pos);
    group.rotation.y = yaw;
    const mesh = this.templates[kind] ? this.templates[kind]!.clone(true) : this.buildFallbackMesh(kind);
    mesh.name = "VehicleVisual";
    group.add(mesh);
    this.rootGroup.add(group);

    const inst: VehicleInstance = {
      id,
      kind,
      name: kind === "snowplow" ? "Winter-Schneepflug" : kind === "security_cart" ? "Mall-Security-Elektrowagen" : "Chaos-Rasenmaeher",
      group,
      pos: pos.clone(),
      yaw,
      speed: 0,
      maxSpeed: kind === "snowplow" ? 13.5 : kind === "security_cart" ? 11.8 : 8.6,
      reverseSpeed: kind === "snowplow" ? 5.2 : kind === "security_cart" ? 4.6 : 3.4,
      turnRate: kind === "snowplow" ? 1.85 : kind === "security_cart" ? 2.35 : 2.65,
      hitRadius: kind === "snowplow" ? 2.15 : kind === "security_cart" ? 1.48 : 1.15,
      baseDamage: kind === "snowplow" ? 72 : kind === "security_cart" ? 58 : 52,
      overdriveTimer: 0,
      turboTimer: 0,
      turboCooldown: 0,
    };
    this.vehicles.push(inst);
    return inst;
  }

  private initDefaultVehicles(): void {
    // 1. Snowplow parked on Parking Lot near UG Ramp mouth (+6, 0, +62)
    this.createVehicle("snowplow_parking", "snowplow", new THREE.Vector3(6.0, 0, 62.0), Math.PI);
    // 2. Chaos-Lawnmower in UG Secret Stash (-50.5, -5.5, -44.5)
    this.createVehicle("lawnmower_ug_stash", "lawnmower", new THREE.Vector3(-50.5, UG_FLOOR_Y, -44.5), 0.7);
    // 3. Chaos-Lawnmower demo unit in Atrium South-East (4.5, 0, 14.5)
    this.createVehicle("lawnmower_atrium", "lawnmower", new THREE.Vector3(4.5, 0, 14.5), -0.6);
    // 4. Wave 23 (Lena): Drivable Mall Security Cart at Parking<->Atrium Entrance Arch transition!
    this.createVehicle("security_cart_entrance", "security_cart", new THREE.Vector3(2.8, 0, 56.2), Math.PI - 0.18);
  }

  private loadGlbs(): void {
    const loader = new GLTFLoader();
    const bind = (kind: VehicleKind, url: string) => {
      loader.load(
        url,
        (gltf) => {
          sanitizeVehicleGlb(gltf.scene);
          this.templates[kind] = gltf.scene;
          for (const v of this.vehicles) {
            if (v.kind !== kind) continue;
            const old = v.group.getObjectByName("VehicleVisual");
            if (old) v.group.remove(old);
            const clone = gltf.scene.clone(true);
            clone.name = "VehicleVisual";
            v.group.add(clone);
          }
        },
        undefined,
        () => {}
      );
    };
    bind("snowplow", "./models/props/prop_snowplow_truck.glb");
    bind("lawnmower", "./models/props/prop_lawnmower_chaos.glb");
    bind("security_cart", "./models/props/prop_mall_security_cart.glb");
  }

  public spawnVehicleNear(kind: VehicleKind, playerPos: THREE.Vector3, playerYaw: number): VehicleInstance {
    const offsetDist = kind === "snowplow" ? 4.4 : kind === "security_cart" ? 3.2 : 2.3;
    const spawnPos = new THREE.Vector3(
      playerPos.x + Math.sin(playerYaw) * offsetDist,
      playerPos.y,
      playerPos.z + Math.cos(playerYaw) * offsetDist
    );
    // Reuse existing GM vehicle of same kind if already spawned to cap DrawCalls
    const gmId = "gm_" + kind;
    const existing = this.vehicles.find((v) => v.id === gmId);
    if (existing) {
      existing.pos.copy(spawnPos);
      existing.yaw = playerYaw;
      existing.speed = 0;
      existing.group.position.copy(spawnPos);
      existing.group.rotation.y = playerYaw;
      existing.group.visible = true;
      return existing;
    }
    return this.createVehicle(gmId, kind, spawnPos, playerYaw);
  }

  public findNearestInteractable(playerPos: THREE.Vector3, maxDist = 2.8): VehicleInstance | null {
    let best: VehicleInstance | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      if (!v.group.visible) continue;
      if (Math.abs(v.pos.y - playerPos.y) > 2.2) continue;
      const d = Math.hypot(v.pos.x - playerPos.x, v.pos.z - playerPos.z);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  public enterVehicle(v: VehicleInstance): void {
    this.activeVehicle = v;
    this.mountedElapsed = 0;
    this.hitCooldownMap.clear();
  }

  public exitVehicle(playerPos: THREE.Vector3): void {
    if (!this.activeVehicle) return;
    const v = this.activeVehicle;
    v.speed = 0;
    // Place player cleanly beside the vehicle
    playerPos.set(
      v.pos.x + Math.cos(v.yaw) * 1.9,
      v.pos.y,
      v.pos.z - Math.sin(v.yaw) * 1.9
    );
    this.activeVehicle = null;
  }

  public updateVisibility(isUnderground: boolean, isOutdoors: boolean): void {
    for (const v of this.vehicles) {
      const vUnder = v.pos.y < -2.2;
      if (isUnderground) {
        v.group.visible = vUnder || v === this.activeVehicle;
      } else {
        const vOut = v.pos.z > 50 || v.pos.x < -52 || v.pos.x > 50;
        v.group.visible = !vUnder && (v === this.activeVehicle || vOut === isOutdoors);
      }
    }
  }

  public update(
    dt: number,
    input: InputState,
    world: CircularMallWorld,
    camera: THREE.PerspectiveCamera,
    playerPos: THREE.Vector3,
    zombies: ZombieSystem,
    gore: DR4GoreSystem,
    oneHitKill: boolean
  ): VehicleUpdateResult {
    const res: VehicleUpdateResult = {
      active: this.activeVehicle !== null,
      kind: this.activeVehicle ? this.activeVehicle.kind : null,
      exited: false,
      kills: 0,
      hits: 0,
      ppBonus: 0,
      speedKmh: 0,
      turboReady: true,
      overdriveActive: false,
    };

    if (!this.activeVehicle) return res;

    const v = this.activeVehicle;
    this.mountedElapsed += dt;

    // Exit on [Schwer] (after 0.25s debounce so enter press doesn't immediately exit)
    if (this.mountedElapsed > 0.25 && input.heavyAttackPressed) {
      this.exitVehicle(playerPos);
      res.active = false;
      res.kind = null;
      res.exited = true;
      return res;
    }

    // Cooldowns
    v.turboTimer = Math.max(0, v.turboTimer - dt);
    v.turboCooldown = Math.max(0, v.turboCooldown - dt);
    v.overdriveTimer = Math.max(0, v.overdriveTimer - dt);

    // [Bestätigen] = Turbo-Ram
    if (input.jumpPressed && v.turboCooldown <= 0) {
      v.turboTimer = 1.15;
      v.turboCooldown = 4.5;
    }
    // [Leicht] = Blade Overdrive / Plow Shove
    if (input.lightAttackPressed) {
      v.overdriveTimer = 1.4;
    }

    // Throttle / Reverse: [Trigger R] (quickThrowPressed / sprint) or [L-Stick] Y forward/back
    const throttleInput =
      (input.sprint ? 1 : 0) +
      (input.aim ? -0.75 : 0) +
      (-input.moveY);
    const clampedThrottle = THREE.MathUtils.clamp(throttleInput, -1, 1);

    const chaosMult = (this.snowplowTurboChaos && v.kind === "snowplow") ? 3.0 : 1.0;
    const turboMult = (v.turboTimer > 0 ? 1.45 : 1.0) * chaosMult;
    const targetSpeed =
      clampedThrottle >= 0
        ? clampedThrottle * v.maxSpeed * turboMult
        : clampedThrottle * v.reverseSpeed;

    const accelRate = Math.abs(targetSpeed) > Math.abs(v.speed) ? 5.8 : 7.5;
    v.speed += (targetSpeed - v.speed) * (1 - Math.exp(-accelRate * dt));
    if (Math.abs(v.speed) < 0.05 && Math.abs(clampedThrottle) < 0.05) v.speed = 0;

    // Steer via [L-Stick] X
    const steerFactor = v.kind === "lawnmower" ? 1.0 : Math.min(1, Math.abs(v.speed) / 2.5 + 0.35);
    const dirSign = v.speed >= -0.2 ? 1 : -1;
    v.yaw -= input.moveX * v.turnRate * steerFactor * dirSign * dt;

    this._fwd.set(Math.sin(v.yaw), 0, Math.cos(v.yaw));
    v.pos.x += this._fwd.x * v.speed * dt;
    v.pos.z += this._fwd.z * v.speed * dt;

    world.resolveCollision(v.pos, v.kind === "snowplow" ? 1.45 : 0.65);
    const floorY = world.getFloorHeight(v.pos.x, v.pos.z, v.pos.y);
    v.pos.y += (floorY - v.pos.y) * (1 - Math.exp(-18 * dt));

    v.group.position.copy(v.pos);
    v.group.rotation.y = v.yaw;
    // Wave 14 (Damira): Visual-only chassis dip / plow shield pitch jolt / mower ±1.5 deg jitter (0 controller vibration!)
    this.chassisJolt = Math.max(0, this.chassisJolt - dt * 4.5);
    v.group.rotation.x = -this.chassisJolt * (v.kind === "snowplow" ? 0.065 : 0.04);
    if (v.overdriveTimer > 0 || Math.abs(v.speed) > 2 || this.chassisJolt > 0.01) {
      const amp = v.kind === "lawnmower" ? 0.026 : (v.overdriveTimer > 0 ? 0.022 : 0.008);
      v.group.rotation.z = Math.sin(this.mountedElapsed * 42) * amp * (1 + this.chassisJolt * 0.8);
    } else {
      v.group.rotation.z = 0;
    }

    // Keep player synced to driver/pusher seat
    playerPos.copy(v.pos);

    // Smooth vehicle chase camera
    const camBack = v.kind === "snowplow" ? 7.8 : 4.8;
    const camHeight = v.kind === "snowplow" ? 3.2 : 2.3;
    this._camTarget.set(v.pos.x, v.pos.y + 1.4, v.pos.z);
    this._camPos.set(
      v.pos.x - this._fwd.x * camBack,
      v.pos.y + camHeight,
      v.pos.z - this._fwd.z * camBack
    );
    camera.position.lerp(this._camPos, 1 - Math.exp(-8 * dt));
    camera.lookAt(this._camTarget);

    // Decay per-zombie hit cooldowns
    for (const [zid, t] of this.hitCooldownMap.entries()) {
      if (t - dt <= 0) this.hitCooldownMap.delete(zid);
      else this.hitCooldownMap.set(zid, t - dt);
    }

    // Ram / Mow zombies when moving or overdrive active
    const impactSpeed = Math.abs(v.speed);
    if (impactSpeed > 1.6 || v.overdriveTimer > 0) {
      const dmg =
        (oneHitKill ? 9999 : v.baseDamage) *
        (v.turboTimer > 0 ? 1.6 : 1.0) *
        (v.overdriveTimer > 0 ? 1.4 : 1.0);
      // Wave 25 Hitbox Calibration: Exact Oriented Bounding Box (OBB) matching Snowplow, Security Cart & Lawnmower chassis!
      const fwdOff = v.kind === "snowplow" ? 2.15 : v.kind === "security_cart" ? 1.05 : 0.72;
      const halfW = v.kind === "snowplow" ? 1.42 : v.kind === "security_cart" ? 0.78 : 0.52;
      const halfD = v.kind === "snowplow" ? 1.25 : v.kind === "security_cart" ? 0.95 : 0.62;
      const cx = v.pos.x + this._fwd.x * fwdOff;
      const cz = v.pos.z + this._fwd.z * fwdOff;
      const rightX = -this._fwd.z;
      const rightZ = this._fwd.x;
      let idx = 0;
      for (const z of zombies.entities) {
        idx++;
        if (!z.alive || !z.mesh.visible) continue;
        if (Math.abs(z.position.y - v.pos.y) > 2.0) continue;
        if (this.hitCooldownMap.has(idx)) continue;
        const rx = z.position.x - cx;
        const rz = z.position.z - cz;
        const localFwd = Math.abs(rx * this._fwd.x + rz * this._fwd.z);
        const localSide = Math.abs(rx * rightX + rz * rightZ);
        if (localFwd <= halfD + z.radius && localSide <= halfW + z.radius) {
          this.hitCooldownMap.set(idx, 0.35);
          z.hp -= dmg;
          z.hitFlashTimer = 0.22;
          // Wave 14 (Damira): 2-Phase vehicle knockback + Horde-Bowling + Chassis Jolt
          zombies.applyTwoPhaseKnockback(z, this._fwd.x, this._fwd.z, v.kind, true);
          this.chassisJolt = 1.0;
          gore.spawnHitBurst(z.position, this._fwd, v.kind === "snowplow" ? "explosive" : "none", true, true);
          res.hits++;
          if (z.hp <= 0) {
            z.alive = false;
            z.mesh.visible = false;
            res.kills++;
            res.ppBonus += v.kind === "snowplow" ? 160 : 140;
          }
        }
      }
    }

    res.speedKmh = Math.round(Math.abs(v.speed) * 3.6);
    res.turboReady = v.turboCooldown <= 0;
    res.overdriveActive = v.overdriveTimer > 0;
    const showSparks = this.snowplowTurboChaos && v.kind === "snowplow" && Math.abs(v.speed) > 0.6;
    if (showSparks || this.sparkMesh.visible) {
      let anyAlive = false;
      const sinY = Math.sin(v.yaw);
      const cosY = Math.cos(v.yaw);
      for (let i = 0; i < this.sparkCount; i++) {
        this.sparkAge[i] += dt;
        if (this.sparkAge[i] > 0.42 && showSparks) {
          this.sparkAge[i] = (i % 7) * 0.03;
          const side = (i % 2 === 0 ? -1.35 : 1.35);
          this.sparkPos[i * 3] = v.pos.x + sinY * 2.85 + cosY * side;
          this.sparkPos[i * 3 + 1] = v.pos.y + 0.25 + (i % 3) * 0.14;
          this.sparkPos[i * 3 + 2] = v.pos.z + cosY * 2.85 - sinY * side;
          this.sparkVel[i * 3] = (cosY * side * 2.4) - sinY * Math.abs(v.speed) * 0.35;
          this.sparkVel[i * 3 + 1] = 2.6 + (i % 5) * 0.55;
          this.sparkVel[i * 3 + 2] = (-sinY * side * 2.4) - cosY * Math.abs(v.speed) * 0.35;
        }
        if (this.sparkAge[i] <= 0.42) {
          anyAlive = true;
          this.sparkPos[i * 3] += this.sparkVel[i * 3] * dt;
          this.sparkPos[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
          this.sparkPos[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
          this.sparkVel[i * 3 + 1] -= 9.5 * dt;
          const s = Math.max(0.01, 1.0 - this.sparkAge[i] / 0.42);
          this._sparkDummy.position.set(this.sparkPos[i * 3], Math.max(0.06, this.sparkPos[i * 3 + 1]), this.sparkPos[i * 3 + 2]);
          this._sparkDummy.rotation.set(this.sparkAge[i] * 8, v.yaw, i);
          this._sparkDummy.scale.set(s, s, s * 1.4);
          this._sparkDummy.updateMatrix();
          this.sparkMesh.setMatrixAt(i, this._sparkDummy.matrix);
        } else {
          this._sparkDummy.scale.setScalar(0.0001);
          this._sparkDummy.updateMatrix();
          this.sparkMesh.setMatrixAt(i, this._sparkDummy.matrix);
        }
      }
      this.sparkMesh.visible = anyAlive;
      if (anyAlive) this.sparkMesh.instanceMatrix.needsUpdate = true;
    }

    return res;
  }

  public getVehicleZone(v: VehicleInstance, world: CircularMallWorld): ZoneId {
    return world.getZoneAt(v.pos.x, v.pos.z, v.pos.y);
  }
}
