/**
 * Wave 23 (Livia): Smooth Controller Melee Target Magnetism (<= 3.2 m, +-42 deg cone).
 * Zero-GC, 100% Controller-Only, disabled outside "on_foot" (vehicles, minigames, menus).
 */
export type MagnetismContext = "on_foot" | "vehicle" | "minigame" | "menu";

export interface MagnetTargetLike {
  alive: boolean;
  hp: number;
  position: { x: number; z: number };
}

const MAX_RANGE = 3.2;
const MAX_RANGE_SQ = MAX_RANGE * MAX_RANGE;
const MAX_CONE_RAD = (42 * Math.PI) / 180; // +-42 Grad
const MIN_STOP_DIST = 0.9;                // nie in den Gegner clippen
const MAX_PULL_DIST = 0.45;               // sanftes Heranziehen <= 0.45 m
const TURN_DURATION = 0.12;               // butterweiche Drehung in 0.12 s

function wrapAngle(a: number): number {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

export class MeleeMagnetism {
  private active = false;
  private elapsed = 0;
  private startYaw = 0;
  private yawDelta = 0;
  private pullDirX = 0;
  private pullDirZ = 0;
  private pullTotal = 0;
  private pulledSoFar = 0;

  public get isActive(): boolean {
    return this.active;
  }

  public cancel(): void {
    this.active = false;
    this.elapsed = 0;
    this.pullTotal = 0;
    this.pulledSoFar = 0;
  }

  public tryAcquire(
    context: MagnetismContext,
    playerX: number,
    playerZ: number,
    facingYaw: number,
    targets: readonly MagnetTargetLike[]
  ): boolean {
    if (context !== "on_foot") {
      this.cancel();
      return false;
    }

    let bestScore = Infinity;
    let bestDx = 0;
    let bestDz = 0;
    let bestDist = 0;
    let bestYawDiff = 0;
    let found = false;

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t.alive || t.hp <= 0) continue;
      const dx = t.position.x - playerX;
      const dz = t.position.z - playerZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < 0.0001 || distSq > MAX_RANGE_SQ) continue;

      const targetYaw = Math.atan2(dx, dz);
      const yawDiff = wrapAngle(targetYaw - facingYaw);
      const absDiff = Math.abs(yawDiff);
      if (absDiff > MAX_CONE_RAD) continue;

      const dist = Math.sqrt(distSq);
      const score = dist * (1 + 0.35 * (absDiff / MAX_CONE_RAD));
      if (score < bestScore) {
        bestScore = score;
        bestDx = dx;
        bestDz = dz;
        bestDist = dist;
        bestYawDiff = yawDiff;
        found = true;
      }
    }

    if (!found) {
      this.cancel();
      return false;
    }

    this.active = true;
    this.elapsed = 0;
    this.startYaw = facingYaw;
    this.yawDelta = bestYawDiff;
    this.pullDirX = bestDx / bestDist;
    this.pullDirZ = bestDz / bestDist;
    this.pullTotal = Math.max(0, Math.min(MAX_PULL_DIST, bestDist - MIN_STOP_DIST));
    this.pulledSoFar = 0;
    return true;
  }

  public step(
    dt: number,
    context: MagnetismContext,
    playerPos: { x: number; z: number },
    getYaw: () => number,
    setYaw: (yaw: number) => void
  ): void {
    if (!this.active) return;
    if (context !== "on_foot") {
      this.cancel();
      return;
    }

    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / TURN_DURATION);
    const ease = t * t * (3 - 2 * t); // Smoothstep

    setYaw(wrapAngle(this.startYaw + this.yawDelta * ease));

    const targetPull = this.pullTotal * ease;
    const stepPull = targetPull - this.pulledSoFar;
    if (stepPull > 0) {
      playerPos.x += this.pullDirX * stepPull;
      playerPos.z += this.pullDirZ * stepPull;
      this.pulledSoFar = targetPull;
    }

    if (t >= 1) {
      setYaw(wrapAngle(getYaw()));
      this.active = false;
    }
  }
}
