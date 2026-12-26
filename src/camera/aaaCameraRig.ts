import * as THREE from "three";

export interface CameraWorldCollider {
  resolveCollision(pos: THREE.Vector3, radius: number): void;
  getFloorHeight(x: number, z: number, currentY?: number): number;
}

export interface AAACameraInput {
  playerPos: THREE.Vector3;
  cameraYaw: number;
  cameraPitch: number;
  speedNorm: number; // 0..1 grounded movement speed ratio
  isSprinting: boolean;
  isAiming: boolean;
  inVehicle: boolean;
  vehicleSpeedKmh?: number;
  vehicleYaw?: number;
  vehiclePos?: THREE.Vector3;
  world: CameraWorldCollider;
}

export type CameraPunchKind = "light" | "heavy" | "finisher" | "vehicle" | "damage";

export interface AAACameraTelemetry {
  fov: number;
  shoulderOffset: number;
  collisionPullIn: number;
  armLength: number;
  punchMag: number;
}

/**
 * Wave 28 AAA Over-the-Shoulder Third-Person Action Camera Rig:
 * - Right-shoulder offset (+0.52m on foot, 0.0m in vehicles)
 * - Critically damped spring-arm smoothing on position & look-target
 * - 8-step sweep wall & pillar collision pull-in (fast pull-in, gentle ease-out)
 * - Dynamic Sprint FOV Kick (58 deg walk -> 65 deg sprint -> 68 deg vehicle boost)
 * - Grounded walking stride sway & organic breathing (zero noisy drone shake)
 * - 2nd-order directional combat hit-shake & heavy-swing micro-zoom
 */
export class AAACameraRig {
  private readonly currentPos = new THREE.Vector3();
  private readonly posVel = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private readonly lookVel = new THREE.Vector3();

  private readonly _pivot = new THREE.Vector3();
  private readonly _desiredPos = new THREE.Vector3();
  private readonly _desiredLook = new THREE.Vector3();
  private readonly _probe = new THREE.Vector3();
  private readonly _probeOrig = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();

  private initialized = false;
  private currentShoulder = 0.52;
  private currentArmLength = 4.4;
  private currentFov = 58;
  private lastCollisionPullIn = 0;
  private stridePhase = 0;
  private breathPhase = 0;

  // 2nd-order directional spring punch state (Zero-GC)
  private readonly punch = {
    x: 0, vx: 0,
    y: 0, vy: 0,
    z: 0, vz: 0,
    roll: 0, vRoll: 0,
    fov: 0, vFov: 0,
    zeta: 0.9,
  };

  public totalPunchesTriggered = 0;

  public reset(): void {
    this.initialized = false;
    this.posVel.set(0, 0, 0);
    this.lookVel.set(0, 0, 0);
    this.currentShoulder = 0.52;
    this.currentArmLength = 4.4;
    this.currentFov = 58;
    this.lastCollisionPullIn = 0;
    this.resetPunch();
  }

  public resetPunch(): void {
    this.punch.x = this.punch.vx = 0;
    this.punch.y = this.punch.vy = 0;
    this.punch.z = this.punch.vz = 0;
    this.punch.roll = this.punch.vRoll = 0;
    this.punch.fov = this.punch.vFov = 0;
  }

  public triggerPunch(kind: CameraPunchKind, swingSide = 1): void {
    this.totalPunchesTriggered++;
    const side = swingSide === 0 ? 1 : Math.sign(swingSide);
    if (kind === "light") {
      this.punch.zeta = 0.95;
      this.punch.vy -= 2.3;
      this.punch.vFov -= 32;
    } else if (kind === "heavy") {
      this.punch.zeta = 0.72;
      this.punch.vx += side * 6.8;
      this.punch.vRoll += side * 86;
      this.punch.vFov -= 72; // heavy-swing micro-zoom
    } else if (kind === "finisher") {
      this.punch.zeta = 0.66;
      this.punch.vz -= 10.5;
      this.punch.vRoll += side * 118;
      this.punch.vFov -= 155;
    } else if (kind === "damage") {
      this.punch.zeta = 0.68;
      this.punch.vx += side * 5.8;
      this.punch.vy -= 3.4;
      this.punch.vRoll += side * 105;
      this.punch.vFov += 45;
    } else {
      // vehicle impact
      this.punch.zeta = 0.72;
      this.punch.vz += 5.5;
      this.punch.vy += 2.0;
      this.punch.vRoll += side * 64;
    }
  }

  private stepPunch(dt: number): void {
    const omega = 26;
    const omega2 = omega * omega;
    const steps = dt > 1 / 120 ? 2 : 1;
    const h = dt / steps;
    const c2 = 2 * this.punch.zeta * omega;
    for (let s = 0; s < steps; s++) {
      this.punch.vx += (-c2 * this.punch.vx - omega2 * this.punch.x) * h;
      this.punch.x = THREE.MathUtils.clamp(this.punch.x + this.punch.vx * h, -0.22, 0.22);
      this.punch.vy += (-c2 * this.punch.vy - omega2 * this.punch.y) * h;
      this.punch.y = THREE.MathUtils.clamp(this.punch.y + this.punch.vy * h, -0.22, 0.22);
      this.punch.vz += (-c2 * this.punch.vz - omega2 * this.punch.z) * h;
      this.punch.z = THREE.MathUtils.clamp(this.punch.z + this.punch.vz * h, -0.22, 0.22);
      this.punch.vRoll += (-c2 * this.punch.vRoll - omega2 * this.punch.roll) * h;
      this.punch.roll = THREE.MathUtils.clamp(this.punch.roll + this.punch.vRoll * h, -3.0, 3.0);
      this.punch.vFov += (-c2 * this.punch.vFov - omega2 * this.punch.fov) * h;
      this.punch.fov = THREE.MathUtils.clamp(this.punch.fov + this.punch.vFov * h, -4.5, 4.5);
    }
  }

  private dampVec3(
    current: THREE.Vector3,
    velocity: THREE.Vector3,
    target: THREE.Vector3,
    omega: number,
    dt: number
  ): void {
    // Exact critically damped spring (unconditionally stable, zero overshoot)
    const exp = Math.exp(-omega * dt);
    const dx = current.x - target.x;
    const dy = current.y - target.y;
    const dz = current.z - target.z;
    const tx = (velocity.x + omega * dx) * dt;
    const ty = (velocity.y + omega * dy) * dt;
    const tz = (velocity.z + omega * dz) * dt;
    velocity.set(
      (velocity.x - omega * tx) * exp,
      (velocity.y - omega * ty) * exp,
      (velocity.z - omega * tz) * exp
    );
    current.set(
      target.x + (dx + tx) * exp,
      target.y + (dy + ty) * exp,
      target.z + (dz + tz) * exp
    );
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    inp: AAACameraInput,
    snap = false
  ): void {
    const safeDt = Math.min(Math.max(dt, 0.0005), 0.05);
    this.stepPunch(safeDt);

    const yaw = inp.inVehicle && inp.vehicleYaw !== undefined ? inp.vehicleYaw : inp.cameraYaw;
    const pitch = inp.inVehicle ? 0.24 : inp.cameraPitch;
    const anchor = inp.inVehicle && inp.vehiclePos ? inp.vehiclePos : inp.playerPos;

    // Right-shoulder offset: +0.52m on foot, 0.0m in vehicles
    const targetShoulder = inp.inVehicle ? 0.0 : (inp.isAiming ? 0.62 : 0.52);
    this.currentShoulder = snap
      ? targetShoulder
      : THREE.MathUtils.lerp(this.currentShoulder, targetShoulder, 1 - Math.exp(-10 * safeDt));

    // Camera horizontal forward & right basis
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    this._fwd.set(sinY, 0, cosY);
    this._right.set(-cosY, 0, sinY);

    // Shoulder pivot at upper-torso height
    const pivotHeight = inp.inVehicle ? 1.85 : 1.56;
    this._pivot.set(
      anchor.x + this._right.x * this.currentShoulder,
      anchor.y + pivotHeight,
      anchor.z + this._right.z * this.currentShoulder
    );

    // Desired arm length
    const desiredDist = inp.inVehicle ? 6.2 : (inp.isAiming ? 2.9 : 4.4);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const armX = -sinY * cosP;
    const armY = sinP + (inp.inVehicle ? 0.12 : 0.14);
    const armZ = -cosY * cosP;

    // Automatic Wall & Pillar Collision Pull-In (8-step sweep from pivot -> desired camera pos)
    let safeFrac = 1.0;
    const STEPS = 8;
    for (let i = 1; i <= STEPS; i++) {
      const frac = i / STEPS;
      const dist = desiredDist * frac;
      this._probeOrig.set(
        this._pivot.x + armX * dist,
        this._pivot.y + armY * dist,
        this._pivot.z + armZ * dist
      );
      this._probe.copy(this._probeOrig);
      inp.world.resolveCollision(this._probe, 0.38);
      const pushSq =
        (this._probe.x - this._probeOrig.x) ** 2 +
        (this._probe.z - this._probeOrig.z) ** 2;
      if (pushSq > 0.0025) {
        // Pull forward slightly before the hit point
        safeFrac = Math.max(0.28, (i - 0.65) / STEPS);
        break;
      }
    }

    const targetArmLen = desiredDist * safeFrac;
    if (snap || !this.initialized) {
      this.currentArmLength = targetArmLen;
    } else if (targetArmLen < this.currentArmLength) {
      // Fast pull-in so walls/pillars NEVER clip
      this.currentArmLength = THREE.MathUtils.lerp(
        this.currentArmLength,
        targetArmLen,
        1 - Math.exp(-22 * safeDt)
      );
    } else {
      // Gentle ease-out once clear
      this.currentArmLength = THREE.MathUtils.lerp(
        this.currentArmLength,
        targetArmLen,
        1 - Math.exp(-6.0 * safeDt)
      );
    }
    this.lastCollisionPullIn = THREE.MathUtils.clamp(
      1.0 - this.currentArmLength / Math.max(0.1, desiredDist),
      0,
      1
    );

    const camFloorY = inp.world.getFloorHeight(
      this._pivot.x + armX * this.currentArmLength,
      this._pivot.z + armZ * this.currentArmLength,
      anchor.y
    );

    this._desiredPos.set(
      this._pivot.x + armX * this.currentArmLength,
      Math.max(camFloorY + 0.55, this._pivot.y + armY * this.currentArmLength),
      this._pivot.z + armZ * this.currentArmLength
    );
    // Final safety resolve at target point
    inp.world.resolveCollision(this._desiredPos, 0.34);

    // Look-target slightly ahead along sightline + right-shoulder offset so Hank frames cleanly left-of-center
    const lookAhead = inp.inVehicle ? 3.2 : 1.65;
    this._desiredLook.set(
      this._pivot.x + this._fwd.x * lookAhead,
      this._pivot.y + (inp.inVehicle ? 0.15 : 0.08) - sinP * 0.65,
      this._pivot.z + this._fwd.z * lookAhead
    );

    // Snap if teleported (> 8m jump) or first frame
    if (snap || !this.initialized || this.currentPos.distanceToSquared(this._desiredPos) > 64) {
      this.currentPos.copy(this._desiredPos);
      this.currentLook.copy(this._desiredLook);
      this.posVel.set(0, 0, 0);
      this.lookVel.set(0, 0, 0);
      this.initialized = true;
    } else {
      // Critically damped spring-arm inertia on both position & look target
      this.dampVec3(this.currentPos, this.posVel, this._desiredPos, 17.5, safeDt);
      this.dampVec3(this.currentLook, this.lookVel, this._desiredLook, 24.0, safeDt);
    }

    // Grounded Walking Stride Sway & Breathing (coupled to real movement speed, zero drone shake!)
    const speed = inp.inVehicle ? 0 : THREE.MathUtils.clamp(inp.speedNorm, 0, 1);
    this.breathPhase += safeDt * 1.85;
    if (speed > 0.05) {
      this.stridePhase += safeDt * (inp.isSprinting ? 11.4 : 7.8) * speed;
    }
    const strideBobY = Math.sin(this.stridePhase * 2.0) * 0.026 * speed + Math.sin(this.breathPhase) * 0.007 * (1 - speed * 0.6);
    const strideSwayX = Math.cos(this.stridePhase) * 0.016 * speed;
    const strideRollDeg = Math.cos(this.stridePhase) * 0.34 * speed;

    // Apply position + stride sway + directional combat punch
    camera.position.set(
      this.currentPos.x + this._right.x * (strideSwayX + this.punch.x) - this._fwd.x * this.punch.z,
      this.currentPos.y + strideBobY + this.punch.y,
      this.currentPos.z + this._right.z * (strideSwayX + this.punch.x) - this._fwd.z * this.punch.z
    );
    camera.lookAt(this.currentLook);

    const totalRollDeg = strideRollDeg + this.punch.roll;
    if (Math.abs(totalRollDeg) > 0.004) {
      camera.rotateZ(totalRollDeg * (Math.PI / 180));
    }

    // Dynamic Sprint / Vehicle / Aim FOV Kick + Heavy-Swing Micro-Zoom
    const targetBaseFov = inp.inVehicle
      ? ((inp.vehicleSpeedKmh ?? 0) > 22 ? 68 : 62)
      : inp.isAiming
        ? 52
        : inp.isSprinting && speed > 0.25
          ? 65
          : 58;
    this.currentFov = snap
      ? targetBaseFov
      : THREE.MathUtils.lerp(this.currentFov, targetBaseFov, 1 - Math.exp(-8.5 * safeDt));

    const finalFov = THREE.MathUtils.clamp(this.currentFov + this.punch.fov, 46, 76);
    if (Math.abs(camera.fov - finalFov) > 0.02) {
      camera.fov = finalFov;
      camera.updateProjectionMatrix();
    }
  }

  public getTelemetry(): AAACameraTelemetry {
    return {
      fov: Number(this.currentFov.toFixed(2)),
      shoulderOffset: Number(this.currentShoulder.toFixed(3)),
      collisionPullIn: Number(this.lastCollisionPullIn.toFixed(3)),
      armLength: Number(this.currentArmLength.toFixed(3)),
      punchMag: Number(Math.hypot(this.punch.x, this.punch.y, this.punch.z).toFixed(4)),
    };
  }
}
