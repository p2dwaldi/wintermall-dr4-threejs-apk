import * as THREE from "three";

const POOL = 24;
const LIFE = 0.85;
const GRAVITY = -18;
const RESTITUTION = 0.35;

/** 24 pooled wood splinters in 1 InstancedMesh (+1 Draw Call), ring buffer, 0 allocations per frame. */
export class BreakableCrateSystem {
  public readonly mesh: THREE.InstancedMesh;
  private readonly px = new Float32Array(POOL);
  private readonly py = new Float32Array(POOL);
  private readonly pz = new Float32Array(POOL);
  private readonly vx = new Float32Array(POOL);
  private readonly vy = new Float32Array(POOL);
  private readonly vz = new Float32Array(POOL);
  private readonly rx = new Float32Array(POOL);
  private readonly ry = new Float32Array(POOL);
  private readonly rz = new Float32Array(POOL);
  private readonly wx = new Float32Array(POOL);
  private readonly wy = new Float32Array(POOL);
  private readonly wz = new Float32Array(POOL);
  private readonly life = new Float32Array(POOL);
  private readonly floor = new Float32Array(POOL);
  private readonly scale = new Float32Array(POOL);
  private cursor = 0;
  private activeCount = 0;

  private readonly _m = new THREE.Matrix4();
  private readonly _p = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();
  private readonly _e = new THREE.Euler();
  private readonly _s = new THREE.Vector3();
  private readonly _zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(0.34, 0.05, 0.11);
    const mat = new THREE.MeshStandardMaterial({ color: 0xb08a55, roughness: 0.84, metalness: 0.04 });
    this.mesh = new THREE.InstancedMesh(geo, mat, POOL);
    this.mesh.name = "BreakableCrateSplinters";
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.visible = false;
    for (let i = 0; i < POOL; i++) this.mesh.setMatrixAt(i, this._zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  public getActiveSplinterCount(): number {
    return this.activeCount;
  }

  /** floorY = crate origin pos.y (EG 0, OG1 5.5, UG -5.5). Spawns 6-8 splinters per break. */
  public burst(origin: THREE.Vector3, floorY = origin.y): void {
    this.mesh.visible = true;
    const count = 6 + ((Math.random() * 3) | 0);
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % POOL;
      if (this.life[i] <= 0) this.activeCount++;
      const a = Math.random() * Math.PI * 2;
      const sp = 2.4 + Math.random() * 2.8;
      this.px[i] = origin.x + (Math.random() - 0.5) * 0.5;
      this.py[i] = floorY + 0.35 + Math.random() * 0.45;
      this.pz[i] = origin.z + (Math.random() - 0.5) * 0.5;
      this.vx[i] = Math.cos(a) * sp;
      this.vy[i] = 3.0 + Math.random() * 2.4;
      this.vz[i] = Math.sin(a) * sp;
      this.rx[i] = Math.random() * 6;
      this.ry[i] = Math.random() * 6;
      this.rz[i] = Math.random() * 6;
      this.wx[i] = (Math.random() - 0.5) * 14;
      this.wy[i] = (Math.random() - 0.5) * 14;
      this.wz[i] = (Math.random() - 0.5) * 14;
      this.life[i] = LIFE;
      this.floor[i] = floorY + 0.03;
      this.scale[i] = 0.8 + Math.random() * 0.5;
    }
  }

  public update(dt: number): void {
    if (this.activeCount === 0) return;
    for (let i = 0; i < POOL; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.life[i] = 0;
        this.activeCount--;
        this.mesh.setMatrixAt(i, this._zero);
        continue;
      }
      this.vy[i] += GRAVITY * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      if (this.py[i] < this.floor[i]) {
        this.py[i] = this.floor[i];
        this.vy[i] = -this.vy[i] * RESTITUTION;
        this.vx[i] *= 0.72;
        this.vz[i] *= 0.72;
        this.wx[i] *= 0.6;
        this.wz[i] *= 0.6;
      }
      this.rx[i] += this.wx[i] * dt;
      this.ry[i] += this.wy[i] * dt;
      this.rz[i] += this.wz[i] * dt;
      const t = this.life[i] / LIFE;
      const s = this.scale[i] * Math.min(1, t / 0.35);
      this._p.set(this.px[i], this.py[i], this.pz[i]);
      this._e.set(this.rx[i], this.ry[i], this.rz[i]);
      this._q.setFromEuler(this._e);
      this._s.set(s, s, s);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.activeCount === 0) this.mesh.visible = false;
  }
}

export type CrateDrop = "snack" | "adrenalin" | "pp";

/** Damira Wave-17 balanced crate economy: 50 HP (1 heavy / 2 light), pity heal <35% HP, max 12 PP drops/raid (+150 PP), zero respawn faucet. */
export class CrateLootRules {
  public readonly hp = new Float32Array(18).fill(50);
  public ppDropsThisRaid = 0;
  public brokenSinceReset = 0;

  public resetForRaid(): void {
    this.hp.fill(50);
    this.ppDropsThisRaid = 0;
    this.brokenSinceReset = 0;
  }

  /** Returns true when the crate breaks (50 HP: 1 heavy hit or 2 light hits). */
  public hit(i: number, heavy: boolean): boolean {
    if (i < 0 || i >= this.hp.length || this.hp[i] <= 0) return false;
    this.hp[i] -= heavy ? 50 : 25;
    if (this.hp[i] <= 0) {
      this.hp[i] = 0;
      this.brokenSinceReset++;
      return true;
    }
    return false;
  }

  public roll(hpRatio: number, adrenalinStack: number): CrateDrop {
    const r = Math.random();
    if (hpRatio < 0.35) {
      if (r < 0.7) return "snack";
      return adrenalinStack < 3 ? "adrenalin" : "snack";
    }
    if (r < 0.45) return "snack";
    if (r < 0.63) return adrenalinStack < 3 ? "adrenalin" : "snack";
    if (this.ppDropsThisRaid >= 12) return "snack";
    this.ppDropsThisRaid++;
    return "pp";
  }
}
