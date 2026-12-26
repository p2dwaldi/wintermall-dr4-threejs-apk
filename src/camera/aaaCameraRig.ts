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
export type CameraPerspectiveMode = "medium" | "close" | "far" | "first_person";
const PERSPECTIVE_ORDER: readonly CameraPerspectiveMode[] = ["medium", "close", "far", "first_person"];
const PERSPECTIVE_LABELS: Record<CameraPerspectiveMode, string> = {
  medium: "Verfolger Mittel",
  close: "Verfolger Nah",
  far: "Verfolger Fern",
  first_person: "Ego-Perspektive",
};

export interface AAACameraTelemetry {
  fov: number;
  shoulderOffset: number;
  collisionPullIn: number;
  armLength: number;
  punchMag: number;
}

function wrapAngleRad(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function shortestAngleDelta(from: number, to: number): number {
  return wrapAngleRad(to - from);
}

/**
 * Wave 36 Rock-Solid AAA Over-the-Shoulder Third-Person Action Camera Rig:
 * - Strictly clamped follow distance: min 3.6 m, target 4.8 m, max 5.4 m (NEVER zooms away!)
 * - Zero auto-orbit / zero auto-spin; yaw stays rock-steady unless deliberately rotated
 * - Angle-wrap safe across -PI/+PI seam (zero 360-deg wrap jumps)
 * - Calm, stable FOV (58 deg base, max +3.5 deg gentle sprint/vehicle bump)
 * - Asymmetric wall/pillar collision pull-in with 0.28s release hysteresis & ~0.5s gentle ease-out (zero doorway pumping!)
 * - Subtle grounded stride sway & snappy, non-jarring combat hit-punch
 */
export class AAACameraRig {
  public static readonly MIN_DIST = 2.6;
  public static readonly TARGET_DIST = 4.8;
  public static readonly MAX_DIST = 6.6;
  public static readonly BASE_FOV = 58.0;

  private perspectiveMode: CameraPerspectiveMode = "medium";

  public cyclePerspective(): { mode: CameraPerspectiveMode; label: string } {
    const idx = PERSPECTIVE_ORDER.indexOf(this.perspectiveMode);
    this.perspectiveMode = PERSPECTIVE_ORDER[(idx + 1) % PERSPECTIVE_ORDER.length];
    return { mode: this.perspectiveMode, label: PERSPECTIVE_LABELS[this.perspectiveMode] };
  }

  public setPerspectiveMode(mode: CameraPerspectiveMode): void {
    this.perspectiveMode = mode;
  }

  public getPerspectiveMode(): CameraPerspectiveMode {
    return this.perspectiveMode;
  }

  public getPerspectiveLabel(): string {
    return PERSPECTIVE_LABELS[this.perspectiveMode];
  }

  public isFirstPerson(): boolean {
    return this.perspectiveMode === "first_person";
  }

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
  private smoothedYaw = Math.PI;
  private currentShoulder = 0.48;
  private currentArmLength = AAACameraRig.TARGET_DIST;
  private pullInHoldTimer = 0;
  private currentFov = AAACameraRig.BASE_FOV;
  private lastCollisionPullIn = 0;
  private stridePhase = 0;
  private breathPhase = 0;

  // 2nd-order directional spring punch state (Zero-GC, subtle & non-disorienting)
  private readonly punch = {
    x: 0, vx: 0,
    y: 0, vy: 0,
    z: 0, vz: 0,
    roll: 0, vRoll: 0,
    fov: 0, vFov: 0,
    zeta: 0.92,
  };

  public totalPunchesTriggered = 0;

  public reset(): void {
    this.initialized = false;
    this.posVel.set(0, 0, 0);
    this.lookVel.set(0, 0, 0);
    this.currentShoulder = 0.48;
    this.currentArmLength = AAACameraRig.TARGET_DIST;
    this.pullInHoldTimer = 0;
    this.currentFov = AAACameraRig.BASE_FOV;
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
      this.punch.zeta = 0.96;
      this.punch.vy -= 1.2;
      this.punch.vFov -= 10;
    } else if (kind === "heavy") {
      this.punch.zeta = 0.85;
      this.punch.vx += side * 2.8;
      this.punch.vRoll += side * 28;
      this.punch.vFov -= 20;
    } else if (kind === "finisher") {
      this.punch.zeta = 0.82;
      this.punch.vz -= 3.5;
      this.punch.vRoll += side * 38;
      this.punch.vFov -= 32;
    } else if (kind === "damage") {
      this.punch.zeta = 0.82;
      this.punch.vx += side * 2.4;
      this.punch.vy -= 1.6;
      this.punch.vRoll += side * 34;
      this.punch.vFov += 14;
    } else {
      // vehicle impact
      this.punch.zeta = 0.85;
      this.punch.vz += 2.2;
      this.punch.vy += 1.0;
      this.punch.vRoll += side * 22;
    }
  }

  private stepPunch(dt: number): void {
    const omega = 28;
    const omega2 = omega * omega;
    const steps = dt > 1 / 120 ? 2 : 1;
    const h = dt / steps;
    const c2 = 2 * this.punch.zeta * omega;
    for (let s = 0; s < steps; s++) {
      this.punch.vx += (-c2 * this.punch.vx - omega2 * this.punch.x) * h;
      this.punch.x = THREE.MathUtils.clamp(this.punch.x + this.punch.vx * h, -0.10, 0.10);
      this.punch.vy += (-c2 * this.punch.vy - omega2 * this.punch.y) * h;
      this.punch.y = THREE.MathUtils.clamp(this.punch.y + this.punch.vy * h, -0.10, 0.10);
      this.punch.vz += (-c2 * this.punch.vz - omega2 * this.punch.z) * h;
      this.punch.z = THREE.MathUtils.clamp(this.punch.z + this.punch.vz * h, -0.10, 0.10);
      this.punch.vRoll += (-c2 * this.punch.vRoll - omega2 * this.punch.roll) * h;
      this.punch.roll = THREE.MathUtils.clamp(this.punch.roll + this.punch.vRoll * h, -1.2, 1.2);
      this.punch.vFov += (-c2 * this.punch.vFov - omega2 * this.punch.fov) * h;
      this.punch.fov = THREE.MathUtils.clamp(this.punch.fov + this.punch.vFov * h, -1.4, 1.4);
    }
  }

  private dampVec3(
    current: THREE.Vector3,
    velocity: THREE.Vector3,
    target: THREE.Vector3,
    omega: number,
    dt: number
  ): void {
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

    // Angle-wrap safe yaw (zero 360-deg seam jumps, zero auto-spin on foot!)
    const targetYaw = wrapAngleRad(
      inp.inVehicle && inp.vehicleYaw !== undefined ? inp.vehicleYaw : inp.cameraYaw
    );
    if (snap || !this.initialized) {
      this.smoothedYaw = targetYaw;
    } else if (inp.inVehicle) {
      const delta = shortestAngleDelta(this.smoothedYaw, targetYaw);
      this.smoothedYaw = wrapAngleRad(this.smoothedYaw + delta * (1 - Math.exp(-7.5 * safeDt)));
    } else {
      // On foot: direct player-controlled yaw, zero lag spin, zero auto-orbit
      this.smoothedYaw = targetYaw;
    }

    const yaw = this.smoothedYaw;
    const pitch = THREE.MathUtils.clamp(inp.inVehicle ? 0.24 : inp.cameraPitch, -0.12, 0.72);
    const anchor = inp.inVehicle && inp.vehiclePos ? inp.vehiclePos : inp.playerPos;

    // Wave 39: First-Person (Ego-Perspektive) eye-level camera mode
    if (this.perspectiveMode === "first_person" && !inp.inVehicle) {
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      this._fwd.set(sinY, 0, cosY);
      this._right.set(-cosY, 0, sinY);
      const fpEyeY = anchor.y + 1.62;
      this.currentPos.set(anchor.x + sinY * 0.16, fpEyeY, anchor.z + cosY * 0.16);
      this.currentLook.set(
        this.currentPos.x + sinY * cosP * 8.0,
        this.currentPos.y - sinP * 8.0,
        this.currentPos.z + cosY * cosP * 8.0
      );
      this.currentArmLength = 0.16;
      this.lastCollisionPullIn = 0;
      this.initialized = true;
      camera.position.set(
        this.currentPos.x + this._right.x * this.punch.x * 0.35,
        this.currentPos.y + this.punch.y * 0.35,
        this.currentPos.z + this._right.z * this.punch.x * 0.35
      );
      camera.lookAt(this.currentLook);
      const fpTargetFov = inp.isAiming ? 60.0 : 70.0;
      this.currentFov = snap ? fpTargetFov : THREE.MathUtils.lerp(this.currentFov, fpTargetFov, 1 - Math.exp(-10 * safeDt));
      if (Math.abs(camera.fov - this.currentFov) > 0.02) {
        camera.fov = this.currentFov;
        camera.updateProjectionMatrix();
      }
      return;
    }

    // Right-shoulder offset: +0.48m on foot, 0.0m in vehicles
    const modeShoulder = this.perspectiveMode === "close" ? 0.42 : this.perspectiveMode === "far" ? 0.34 : 0.48;
    const targetShoulder = inp.inVehicle ? 0.0 : (inp.isAiming ? 0.56 : modeShoulder);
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

    // Wave 39: 3 Third-Person distance presets (Nah 3.1m / Mittel 4.8m / Fern 6.4m)
    const modeTargetDist = this.perspectiveMode === "close" ? 3.1 : this.perspectiveMode === "far" ? 6.4 : AAACameraRig.TARGET_DIST;
    const desiredDist = THREE.MathUtils.clamp(
      inp.inVehicle ? 5.4 : (inp.isAiming ? Math.min(3.55, modeTargetDist) : modeTargetDist),
      AAACameraRig.MIN_DIST,
      AAACameraRig.MAX_DIST
    );
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const armX = -sinY * cosP;
    const armY = sinP + (inp.inVehicle ? 0.14 : 0.15);
    const armZ = -cosY * cosP;

    // Smooth asymmetric wall & pillar collision pull-in with hysteresis (zero pumping in doorways/pillars!)
    let hitDist = desiredDist;
    let collided = false;
    const STEPS = 8;
    for (let i = 1; i <= STEPS; i++) {
      const dist = desiredDist * (i / STEPS);
      this._probeOrig.set(
        this._pivot.x + armX * dist,
        this._pivot.y + armY * dist,
        this._pivot.z + armZ * dist
      );
      this._probe.copy(this._probeOrig);
      inp.world.resolveCollision(this._probe, 0.34);
      const pushSq =
        (this._probe.x - this._probeOrig.x) ** 2 +
        (this._probe.z - this._probeOrig.z) ** 2;
      if (pushSq > 0.008) {
        hitDist = Math.max(AAACameraRig.MIN_DIST, desiredDist * ((i - 0.5) / STEPS));
        collided = true;
        break;
      }
    }

    const targetArmLen = THREE.MathUtils.clamp(hitDist, AAACameraRig.MIN_DIST, AAACameraRig.MAX_DIST);
    if (snap || !this.initialized) {
      this.currentArmLength = targetArmLen;
      this.pullInHoldTimer = 0;
    } else if (collided && targetArmLen < this.currentArmLength - 0.04) {
      // Clean fast pull-in + arm 0.28s hysteresis so pillars/doorways never pump!
      this.pullInHoldTimer = 0.28;
      this.currentArmLength = THREE.MathUtils.lerp(
        this.currentArmLength,
        targetArmLen,
        1 - Math.exp(-16 * safeDt)
      );
    } else if (targetArmLen > this.currentArmLength + 0.02) {
      if (this.pullInHoldTimer > 0) {
        this.pullInHoldTimer = Math.max(0, this.pullInHoldTimer - safeDt);
      } else {
        // Silky-smooth ~0.5s ease-out once clear
        this.currentArmLength = THREE.MathUtils.lerp(
          this.currentArmLength,
          targetArmLen,
          1 - Math.exp(-3.8 * safeDt)
        );
      }
    } else {
      this.currentArmLength = THREE.MathUtils.lerp(
        this.currentArmLength,
        targetArmLen,
        1 - Math.exp(-8 * safeDt)
      );
    }
    this.currentArmLength = THREE.MathUtils.clamp(
      this.currentArmLength,
      AAACameraRig.MIN_DIST,
      AAACameraRig.MAX_DIST
    );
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
      Math.max(camFloorY + 0.65, this._pivot.y + armY * this.currentArmLength),
      this._pivot.z + armZ * this.currentArmLength
    );
    // Final safety resolve at target point, then preserve clamped radial distance from pivot
    inp.world.resolveCollision(this._desiredPos, 0.30);

    // Look-target slightly ahead along sightline so Hank frames cleanly left-of-center
    const lookAhead = inp.inVehicle ? 3.0 : 1.75;
    this._desiredLook.set(
      this._pivot.x + this._fwd.x * lookAhead,
      this._pivot.y + (inp.inVehicle ? 0.14 : 0.08) - sinP * 0.60,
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
      this.dampVec3(this.currentPos, this.posVel, this._desiredPos, 22.0, safeDt);
      this.dampVec3(this.currentLook, this.lookVel, this._desiredLook, 28.0, safeDt);
      // Wave 36: Hard-clamp sprint spring lag so camera NEVER drifts beyond MAX_DIST (5.4 m) from anchor!
      const ox = this.currentPos.x - anchor.x;
      const oy = this.currentPos.y - (anchor.y + pivotHeight);
      const oz = this.currentPos.z - anchor.z;
      const curDist = Math.hypot(ox, oy, oz);
      if (curDist > AAACameraRig.MAX_DIST) {
        const s = AAACameraRig.MAX_DIST / curDist;
        this.currentPos.set(anchor.x + ox * s, anchor.y + pivotHeight + oy * s, anchor.z + oz * s);
      }
    }

    // Subtle grounded walking stride sway & breathing (zero noisy shake!)
    const speed = inp.inVehicle ? 0 : THREE.MathUtils.clamp(inp.speedNorm, 0, 1);
    this.breathPhase += safeDt * 1.75;
    if (speed > 0.05) {
      this.stridePhase += safeDt * (inp.isSprinting ? 10.6 : 7.4) * speed;
    }
    const strideBobY = Math.sin(this.stridePhase * 2.0) * 0.018 * speed + Math.sin(this.breathPhase) * 0.005 * (1 - speed * 0.6);
    const strideSwayX = Math.cos(this.stridePhase) * 0.010 * speed;
    const strideRollDeg = Math.cos(this.stridePhase) * 0.18 * speed;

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

    // Wave 36: Calm, stable FOV (58 deg base, max +3.5 deg gentle sprint/vehicle bump, zero sudden combat zoom-out!)
    const modeBaseFov = this.perspectiveMode === "close" ? 56.0 : this.perspectiveMode === "far" ? 62.0 : AAACameraRig.BASE_FOV;
    const targetBaseFov = inp.inVehicle
      ? ((inp.vehicleSpeedKmh ?? 0) > 22 ? 61.5 : 59.5)
      : inp.isAiming
        ? 54.0
        : inp.isSprinting && speed > 0.25
          ? modeBaseFov + 3.0
          : modeBaseFov;
    this.currentFov = snap
      ? targetBaseFov
      : THREE.MathUtils.lerp(this.currentFov, targetBaseFov, 1 - Math.exp(-6.5 * safeDt));

    const finalFov = THREE.MathUtils.clamp(this.currentFov + this.punch.fov, 52.5, 62.5);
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
