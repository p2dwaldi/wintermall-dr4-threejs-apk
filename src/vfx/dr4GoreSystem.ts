import * as THREE from "three";
import { ElementType } from "../types";

function createArterialSplatterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;

    // Multi-lobe irregular arterial blood pool core (#8a0707 -> #3a0202)
    const lobes = [
      { x: 0, y: 0, rx: 52, ry: 44, rot: 0.2 },
      { x: 28, y: -16, rx: 38, ry: 22, rot: -0.4 },
      { x: -30, y: 18, rx: 36, ry: 24, rot: 0.5 },
      { x: 14, y: 32, rx: 28, ry: 18, rot: 1.1 },
      { x: -20, y: -28, rx: 24, ry: 16, rot: -0.9 },
      { x: 46, y: 12, rx: 22, ry: 11, rot: 0.3 },
      { x: -48, y: -8, rx: 20, ry: 10, rot: -0.25 },
    ];
    for (const l of lobes) {
      ctx.save();
      ctx.translate(cx + l.x, cy + l.y);
      ctx.rotate(l.rot);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, l.rx);
      grad.addColorStop(0.0, "rgba(72, 3, 5, 0.98)");
      grad.addColorStop(0.55, "rgba(128, 7, 10, 0.94)");
      grad.addColorStop(0.86, "rgba(96, 5, 8, 0.78)");
      grad.addColorStop(1.0, "rgba(60, 2, 4, 0.0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, l.rx, l.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Arterial spray streaks radiating outward
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.14;
      const dist = 50 + (i % 4) * 16;
      const len = 18 + (i % 3) * 12;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist);
      ctx.rotate(a);
      ctx.fillStyle = "rgba(138, 7, 7, 0.88)";
      ctx.beginPath();
      ctx.ellipse(0, 0, len * 0.5, 3.2 + (i % 3), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Crisp satellite droplets around outer perimeter
    for (let i = 0; i < 38; i++) {
      const a = i * 2.39996;
      const r = 64 + ((i * 19) % 54);
      const rad = 2.0 + (i % 5) * 1.4;
      ctx.fillStyle = i % 2 === 0 ? "rgba(138, 7, 7, 0.90)" : "rgba(68, 3, 5, 0.88)";
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}


interface DropParticle {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  radius: number;
  age: number;
  life: number;
}

interface MistParticle {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  radius: number;
  age: number;
  life: number;
}

interface GibParticle {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  vrx: number; vry: number;
  size: number;
  age: number;
  life: number;
  bounces: number;
}

interface SparkParticle {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  size: number;
  age: number;
  life: number;
}

/**
 * High-Gore 5-Mesh InstancedMesh VFX System (Zero-GC hot path + Camera Near-Fade).
 * Strictly calibrated to crisp DR4 proportions (zero oversized blobs):
 * - Droplets: 0.0032..0.0091 m radius, max stretch 2.6x, flight 1.6..3.2 m
 * - Crimson Mist: <= 0.11 m radius, opacity 0.22, life 0.22..0.38 s
 * - Wet Floor Decals: <= 0.84 m radius, dark glossy wet crimson
 * - Gibs: <= 0.13 m length, bouncing
 * - Elemental Sparks: <= 0.066 m
 * - Camera Near-Fade: shrinks < 1.8 m, invisible < 0.9 m
 */
export class DR4GoreSystem {
  private readonly maxDrops = 420;
  private readonly maxMist = 120;
  private readonly maxDecals = 150;
  private readonly maxGibs = 120;
  private readonly maxSparks = 200;

  private readonly dropMesh: THREE.InstancedMesh;
  private readonly mistMesh: THREE.InstancedMesh;
  private readonly decalMesh: THREE.InstancedMesh;
  private readonly gibMesh: THREE.InstancedMesh;
  private readonly sparkMesh: THREE.InstancedMesh;
  // Wave 4 Signature Elemental VFX (+3 DrawCalls total, 100% pooled Zero-Alloc!)
  private readonly fireWaveMesh: THREE.Mesh;
  private fireWaveActive = false;
  private fireWaveAge = 0;
  private readonly fireWaveOrigin = new THREE.Vector3();
  private readonly fireWaveDir = new THREE.Vector3(0, 0, 1);

  private readonly lightningMesh: THREE.InstancedMesh;
  private readonly maxBolts = 8;
  private readonly bolts: { active: boolean; age: number; life: number; x1: number; y1: number; z1: number; x2: number; y2: number; z2: number }[] = [];
  private boltCursor = 0;

  private readonly projMesh: THREE.InstancedMesh;
  private readonly maxProjs = 6;
  private readonly projs: { active: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; element: ElementType }[] = [];
  private projCursor = 0;
  private readonly _vA = new THREE.Vector3();
  private readonly _vB = new THREE.Vector3();

  private readonly drops: DropParticle[] = [];
  private readonly mists: MistParticle[] = [];
  private readonly gibs: GibParticle[] = [];
  private readonly sparks: SparkParticle[] = [];

  private dropCursor = 0;
  private mistCursor = 0;
  private decalCursor = 0;
  private gibCursor = 0;
  private sparkCursor = 0;

  // Pre-allocated scratch objects for Zero-GC updates
  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _dir = new THREE.Vector3();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _col = new THREE.Color();
  private readonly _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(scene: THREE.Scene) {
    // 1. Blood Droplets
    const dropGeo = new THREE.SphereGeometry(1, 6, 5);
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0x6b080e,
      roughness: 0.12,
      metalness: 0.08,
      envMapIntensity: 1.4
    });
    this.dropMesh = new THREE.InstancedMesh(dropGeo, dropMat, this.maxDrops);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.visible = false;
    scene.add(this.dropMesh);

    // 2. Restrained Crimson Mist
    const mistGeo = new THREE.SphereGeometry(1, 7, 6);
    const mistMat = new THREE.MeshStandardMaterial({
      color: 0x7c0b12,
      transparent: true,
      opacity: 0.22,
      roughness: 0.9,
      metalness: 0.0,
      depthWrite: false
    });
    this.mistMesh = new THREE.InstancedMesh(mistGeo, mistMat, this.maxMist);
    this.mistMesh.frustumCulled = false;
    this.mistMesh.visible = false;
    scene.add(this.mistMesh);

    // 3. Wet Glossy Multi-Lobe Arterial Floor Blood Splatter Decals
    const decalGeo = new THREE.PlaneGeometry(2.2, 2.2);
    decalGeo.rotateX(-Math.PI / 2);
    const splatterTex = createArterialSplatterTexture();
    const decalMat = new THREE.MeshStandardMaterial({
      map: splatterTex,
      color: 0xffffff,
      roughness: 0.08,
      metalness: 0.14,
      transparent: true,
      alphaTest: 0.05,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      envMapIntensity: 1.75
    });
    this.decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, this.maxDecals);
    this.decalMesh.frustumCulled = false;
    this.decalMesh.receiveShadow = true;
    this.decalMesh.visible = false;
    scene.add(this.decalMesh);

    // 4. Bouncing Gibs
    const gibGeo = new THREE.DodecahedronGeometry(0.5, 0);
    const gibMat = new THREE.MeshStandardMaterial({
      color: 0x5c0c10,
      roughness: 0.32,
      metalness: 0.05,
      envMapIntensity: 1.1
    });
    this.gibMesh = new THREE.InstancedMesh(gibGeo, gibMat, this.maxGibs);
    this.gibMesh.frustumCulled = false;
    this.gibMesh.visible = false;
    scene.add(this.gibMesh);

    // 5. Elemental Sparks (Fire/Ice/Electric/Explosive — triggers selective bloom!)
    const sparkGeo = new THREE.OctahedronGeometry(0.5, 0);
    const sparkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffaa33,
      emissiveIntensity: 2.8,
      roughness: 0.2,
      metalness: 0.1
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, this.maxSparks);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.visible = false;
    scene.add(this.sparkMesh);

    for (let i = 0; i < this.maxDrops; i++) {
      this.drops.push({ active: false, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, radius: 0.005, age: 0, life: 0.5 });
      this.dropMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this.maxMist; i++) {
      this.mists.push({ active: false, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, radius: 0.06, age: 0, life: 0.3 });
      this.mistMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this.maxDecals; i++) {
      this.decalMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this.maxGibs; i++) {
      this.gibs.push({ active: false, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, size: 0.08, age: 0, life: 2.5, bounces: 0 });
      this.gibMesh.setMatrixAt(i, this._zeroMat);
    }
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks.push({ active: false, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, size: 0.04, age: 0, life: 0.4 });
      this.sparkMesh.setMatrixAt(i, this._zeroMat);
      this.sparkMesh.setColorAt(i, this._col.setHex(0xffaa33));
    }
  
    // 6. Charged Flammenschwert Fire Wave (+1 DrawCall)
    const fwGeo = new THREE.RingGeometry(0.45, 1.35, 16, 1, -Math.PI * 0.45, Math.PI * 0.9);
    fwGeo.rotateX(-Math.PI / 2);
    const fwMat = new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.fireWaveMesh = new THREE.Mesh(fwGeo, fwMat);
    this.fireWaveMesh.visible = false;
    scene.add(this.fireWaveMesh);

    // 7. Pooled Chain Lightning Bolts (+1 DrawCall)
    const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.0, 5);
    const boltMat = new THREE.MeshBasicMaterial({
      color: 0x7ae7ff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lightningMesh = new THREE.InstancedMesh(boltGeo, boltMat, this.maxBolts);
    this.lightningMesh.frustumCulled = false;
    for (let i = 0; i < this.maxBolts; i++) {
      this.bolts.push({ active: false, age: 0, life: 0.22, x1: 0, y1: 0, z1: 0, x2: 0, y2: 0, z2: 0 });
      this.lightningMesh.setMatrixAt(i, this._zeroMat);
    }
    this.lightningMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.lightningMesh);

    // 8. Pooled Quick-Throw Elemental / Explosive Projectiles (+1 DrawCall)
    const projGeo = new THREE.OctahedronGeometry(0.18, 1);
    const projMat = new THREE.MeshBasicMaterial({ color: 0xff5a2a });
    this.projMesh = new THREE.InstancedMesh(projGeo, projMat, this.maxProjs);
    this.projMesh.frustumCulled = false;
    for (let i = 0; i < this.maxProjs; i++) {
      this.projs.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0.75, element: "explosive" });
      this.projMesh.setMatrixAt(i, this._zeroMat);
    }
    this.projMesh.instanceMatrix.needsUpdate = true;
    this.projMesh.visible = false;
    scene.add(this.projMesh);
  }

  public spawnFireWave(origin: THREE.Vector3, forward: THREE.Vector3): void {
    this.fireWaveActive = true;
    this.fireWaveAge = 0;
    this.fireWaveOrigin.copy(origin);
    this.fireWaveDir.copy(forward).normalize();
    this.fireWaveMesh.visible = true;
    this.fireWaveMesh.position.set(origin.x, origin.y + 0.14, origin.z);
    this.fireWaveMesh.rotation.y = Math.atan2(this.fireWaveDir.x, this.fireWaveDir.z);
    this.fireWaveMesh.scale.set(1, 1, 1);
  }

  public spawnLightningArc(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): void {
    const idx = this.boltCursor;
    this.boltCursor = (this.boltCursor + 1) % this.maxBolts;
    const b = this.bolts[idx];
    b.active = true;
    b.age = 0;
    b.life = 0.24;
    b.x1 = x1; b.y1 = y1; b.z1 = z1;
    b.x2 = x2; b.y2 = y2; b.z2 = z2;
  }

  public spawnQuickThrow(origin: THREE.Vector3, forward: THREE.Vector3, element: ElementType): void {
    const idx = this.projCursor;
    this.projCursor = (this.projCursor + 1) % this.maxProjs;
    const p = this.projs[idx];
    p.active = true;
    p.age = 0;
    p.life = 0.65;
    p.x = origin.x + forward.x * 0.6;
    p.y = origin.y + 1.35;
    p.z = origin.z + forward.z * 0.6;
    p.vx = forward.x * 13.5;
    p.vy = 3.8;
    p.vz = forward.z * 13.5;
    p.element = element === "none" ? "explosive" : element;
  }


  public spawnHitBurst(
    origin: THREE.Vector3,
    impactDir: THREE.Vector3,
    element: ElementType,
    isKill: boolean,
    maxGoreBoost = false
  ): void {
    const mult = maxGoreBoost ? 1.8 : 1.0;
    const dropCount = Math.round((isKill ? 24 : 13) * mult);
    const mistCount = Math.round((isKill ? 5 : 3) * mult);
    const gibCount = isKill ? Math.round(5 * mult) : 0;
    const sparkCount = element !== "none" ? Math.round((isKill ? 18 : 10) * mult) : 0;

    // 1. Crisp Blood Droplets (0.0032..0.0091 m, flight 1.6..3.2 m)
    for (let i = 0; i < dropCount; i++) {
      const p = this.drops[this.dropCursor];
      this.dropCursor = (this.dropCursor + 1) % this.maxDrops;
      const spread = 0.75;
      const speed = 2.6 + Math.random() * 2.8;
      p.active = true;
      p.x = origin.x + (Math.random() - 0.5) * 0.25;
      p.y = origin.y + (Math.random() - 0.5) * 0.25;
      p.z = origin.z + (Math.random() - 0.5) * 0.25;
      p.vx = (impactDir.x + (Math.random() - 0.5) * spread) * speed;
      p.vy = 1.4 + Math.random() * 2.4;
      p.vz = (impactDir.z + (Math.random() - 0.5) * spread) * speed;
      p.radius = 0.0032 + Math.random() * 0.0059;
      p.age = 0;
      p.life = 0.35 + Math.random() * 0.38;
    }

    // 2. Restrained Crimson Mist (<= 0.11 m, 0.22..0.38 s)
    for (let i = 0; i < mistCount; i++) {
      const m = this.mists[this.mistCursor];
      this.mistCursor = (this.mistCursor + 1) % this.maxMist;
      m.active = true;
      m.x = origin.x + (Math.random() - 0.5) * 0.22;
      m.y = origin.y + (Math.random() - 0.5) * 0.22;
      m.z = origin.z + (Math.random() - 0.5) * 0.22;
      m.vx = impactDir.x * (0.8 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.6;
      m.vy = 0.35 + Math.random() * 0.55;
      m.vz = impactDir.z * (0.8 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.6;
      m.radius = 0.055 + Math.random() * 0.052;
      m.age = 0;
      m.life = 0.22 + Math.random() * 0.16;
    }

    // 3. Wet Floor Decal (<= 0.84 m)
    const floorY = origin.y > 4.0 ? 5.525 : 0.025;
    this.spawnFloorDecal(
      origin.x + impactDir.x * (0.3 + Math.random() * 0.6),
      floorY,
      origin.z + impactDir.z * (0.3 + Math.random() * 0.6),
      isKill ? 0.45 + Math.random() * 0.36 : 0.24 + Math.random() * 0.24
    );

    // 4. Bouncing Gibs on Kill (<= 0.13 m)
    for (let i = 0; i < gibCount; i++) {
      const g = this.gibs[this.gibCursor];
      this.gibCursor = (this.gibCursor + 1) % this.maxGibs;
      g.active = true;
      g.x = origin.x;
      g.y = origin.y;
      g.z = origin.z;
      g.vx = impactDir.x * (2.2 + Math.random() * 2.2) + (Math.random() - 0.5) * 2.4;
      g.vy = 2.0 + Math.random() * 2.8;
      g.vz = impactDir.z * (2.2 + Math.random() * 2.2) + (Math.random() - 0.5) * 2.4;
      g.rx = Math.random() * 6;
      g.ry = Math.random() * 6;
      g.rz = Math.random() * 6;
      g.vrx = (Math.random() - 0.5) * 14;
      g.vry = (Math.random() - 0.5) * 14;
      g.size = 0.065 + Math.random() * 0.062; // <= 0.13 m
      g.age = 0;
      g.life = 2.6 + Math.random() * 1.4;
      g.bounces = 0;
    }

    // 5. Elemental Sparks (<= 0.066 m)
    const sparkHex =
      element === "fire"
        ? 0xff7722
        : element === "ice"
        ? 0x7ae7ff
        : element === "electric"
        ? 0xffe66d
        : 0xff4511;

    for (let i = 0; i < sparkCount; i++) {
      const s = this.sparks[this.sparkCursor];
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
      s.active = true;
      s.x = origin.x + (Math.random() - 0.5) * 0.35;
      s.y = origin.y + (Math.random() - 0.5) * 0.35;
      s.z = origin.z + (Math.random() - 0.5) * 0.35;
      s.vx = (Math.random() - 0.5) * 5.2 + impactDir.x * 1.6;
      s.vy = 1.2 + Math.random() * 3.2;
      s.vz = (Math.random() - 0.5) * 5.2 + impactDir.z * 1.6;
      s.size = 0.025 + Math.random() * 0.04; // <= 0.066 m
      s.age = 0;
      s.life = 0.24 + Math.random() * 0.28;
      this.sparkMesh.setColorAt(idx, this._col.setHex(sparkHex));
    }
    if (sparkCount > 0 && this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
  }

  public spawnFloorDecal(x: number, y: number, z: number, radius: number): void {
    const r = Math.min(0.84, Math.max(0.24, radius * 1.15));
    const idx = this.decalCursor;
    this.decalCursor = (this.decalCursor + 1) % this.maxDecals;
    this._pos.set(x, y + 0.018 + (idx % 7) * 0.0012, z);
    this._euler.set(0, Math.random() * Math.PI * 2, 0);
    this._quat.setFromEuler(this._euler);
    this._scale.set(r, 1, r * (0.78 + Math.random() * 0.34));
    this._mat.compose(this._pos, this._quat, this._scale);
    this.decalMesh.setMatrixAt(idx, this._mat);
    this.decalMesh.instanceMatrix.needsUpdate = true;
    this.decalMesh.visible = true;
  }

  private cameraNearFade(px: number, py: number, pz: number, camPos: THREE.Vector3): number {
    const dx = px - camPos.x;
    const dy = py - camPos.y;
    const dz = pz - camPos.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist <= 0.9) return 0;
    if (dist >= 1.8) return 1;
    return (dist - 0.9) / 0.9;
  }

  /**
   * Zero-GC per-frame update with camera near-fade.
   */
  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    onProjectileDetonate?: (pos: THREE.Vector3, element: ElementType) => void
  ): void {
    const gravity = 14.0;
    let dropsDirty = false;
    let mistDirty = false;
    let gibsDirty = false;
    let sparksDirty = false;

    for (let i = 0; i < this.maxDrops; i++) {
      const p = this.drops[i];
      if (!p.active) continue;
      dropsDirty = true;
      p.age += dt;
      if (p.age >= p.life || p.y < 0.02) {
        p.active = false;
        this.dropMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      p.vy -= gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const fade = this.cameraNearFade(p.x, p.y, p.z, cameraPos);
      if (fade <= 0.01) {
        this.dropMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz);
      const stretch = Math.min(2.6, 1.0 + speed * 0.28);
      this._pos.set(p.x, p.y, p.z);
      if (speed > 0.05) {
        this._dir.set(p.vx / speed, p.vy / speed, p.vz / speed);
        this._quat.setFromUnitVectors(this._up, this._dir);
      } else {
        this._quat.identity();
      }
      const r = p.radius * fade;
      this._scale.set(r, r * stretch, r);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.dropMesh.setMatrixAt(i, this._mat);
    }

    for (let i = 0; i < this.maxMist; i++) {
      const m = this.mists[i];
      if (!m.active) continue;
      mistDirty = true;
      m.age += dt;
      if (m.age >= m.life) {
        m.active = false;
        this.mistMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      m.vx *= 0.92;
      m.vy *= 0.92;
      m.vz *= 0.92;

      const fade = this.cameraNearFade(m.x, m.y, m.z, cameraPos);
      const t = m.age / m.life;
      const r = Math.min(0.11, m.radius * (0.65 + t * 0.55)) * (1.0 - t * 0.65) * fade;
      if (r <= 0.002) {
        this.mistMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      this._pos.set(m.x, m.y, m.z);
      this._quat.identity();
      this._scale.set(r, r, r);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.mistMesh.setMatrixAt(i, this._mat);
    }

    for (let i = 0; i < this.maxGibs; i++) {
      const g = this.gibs[i];
      if (!g.active) continue;
      gibsDirty = true;
      g.age += dt;
      if (g.age >= g.life) {
        g.active = false;
        this.gibMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      g.vy -= gravity * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z += g.vz * dt;
      g.rx += g.vrx * dt;
      g.ry += g.vry * dt;

      const floorY = g.y > 4.5 ? 5.54 : 0.04;
      if (g.y < floorY) {
        g.y = floorY;
        if (g.bounces < 2 && Math.abs(g.vy) > 1.2) {
          g.vy = -g.vy * 0.42;
          g.vx *= 0.65;
          g.vz *= 0.65;
          g.bounces++;
        } else {
          g.vy = 0;
          g.vx *= 0.8;
          g.vz *= 0.8;
          g.vrx *= 0.7;
          g.vry *= 0.7;
        }
      }
      const shrink = g.age > g.life - 0.5 ? Math.max(0, (g.life - g.age) / 0.5) : 1;
      this._pos.set(g.x, g.y, g.z);
      this._euler.set(g.rx, g.ry, g.rz);
      this._quat.setFromEuler(this._euler);
      const s = g.size * shrink;
      this._scale.set(s * 1.15, s * 0.85, s);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.gibMesh.setMatrixAt(i, this._mat);
    }

    for (let i = 0; i < this.maxSparks; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      sparksDirty = true;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.sparkMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      s.vy -= 5.0 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const fade = this.cameraNearFade(s.x, s.y, s.z, cameraPos);
      const sc = s.size * (1.0 - s.age / s.life) * fade;
      if (sc <= 0.002) {
        this.sparkMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      this._pos.set(s.x, s.y, s.z);
      this._quat.identity();
      this._scale.set(sc, sc * 1.4, sc);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.sparkMesh.setMatrixAt(i, this._mat);
    }

    if (dropsDirty) this.dropMesh.instanceMatrix.needsUpdate = true;
    if (mistDirty) this.mistMesh.instanceMatrix.needsUpdate = true;
    if (gibsDirty) this.gibMesh.instanceMatrix.needsUpdate = true;
    if (sparksDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;
    let anyDrops = false; for (let i = 0; i < this.maxDrops; i++) { if (this.drops[i].active) { anyDrops = true; break; } }
    let anyMist = false; for (let i = 0; i < this.maxMist; i++) { if (this.mists[i].active) { anyMist = true; break; } }
    let anyGibs = false; for (let i = 0; i < this.maxGibs; i++) { if (this.gibs[i].active) { anyGibs = true; break; } }
    let anySparks = false; for (let i = 0; i < this.maxSparks; i++) { if (this.sparks[i].active) { anySparks = true; break; } }
    this.dropMesh.visible = anyDrops;
    this.mistMesh.visible = anyMist;
    this.gibMesh.visible = anyGibs;
    this.sparkMesh.visible = anySparks;

    // Update Fire Wave
    if (this.fireWaveActive) {
      this.fireWaveAge += dt;
      const t = this.fireWaveAge / 0.55;
      if (t >= 1) {
        this.fireWaveActive = false;
        this.fireWaveMesh.visible = false;
      } else {
        const dist = t * 7.0;
        this.fireWaveMesh.position.set(
          this.fireWaveOrigin.x + this.fireWaveDir.x * dist,
          this.fireWaveOrigin.y + 0.14,
          this.fireWaveOrigin.z + this.fireWaveDir.z * dist
        );
        const sc = 1.0 + t * 2.1;
        this.fireWaveMesh.scale.set(sc, 1, sc);
        (this.fireWaveMesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
      }
    }

    // Update Chain Lightning Bolts
    let boltsDirty = false;
    for (let i = 0; i < this.maxBolts; i++) {
      const b = this.bolts[i];
      if (!b.active) continue;
      boltsDirty = true;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        this.lightningMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      this._vA.set(b.x1, b.y1, b.z1);
      this._vB.set(b.x2, b.y2, b.z2);
      this._dir.subVectors(this._vB, this._vA);
      const len = Math.max(0.05, this._dir.length());
      this._pos.addVectors(this._vA, this._vB).multiplyScalar(0.5);
      this._dir.normalize();
      this._quat.setFromUnitVectors(this._up, this._dir);
      const pulse = (1 - b.age / b.life) * (1.0 + Math.sin(b.age * 90) * 0.35);
      this._scale.set(pulse, len, pulse);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.lightningMesh.setMatrixAt(i, this._mat);
    }
    if (boltsDirty) this.lightningMesh.instanceMatrix.needsUpdate = true;

    // Update Quick-Throw Projectiles
    let projsDirty = false;
    for (let i = 0; i < this.maxProjs; i++) {
      const p = this.projs[i];
      if (!p.active) continue;
      projsDirty = true;
      p.age += dt;
      p.vy -= 14.0 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.age >= p.life || p.y <= 0.15) {
        p.active = false;
        this.projMesh.setMatrixAt(i, this._zeroMat);
        this._pos.set(p.x, Math.max(0.15, p.y), p.z);
        if (onProjectileDetonate) onProjectileDetonate(this._pos, p.element);
        continue;
      }
      this._pos.set(p.x, p.y, p.z);
      this._euler.set(p.age * 8, p.age * 11, 0);
      this._quat.setFromEuler(this._euler);
      this._scale.set(1, 1, 1);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.projMesh.setMatrixAt(i, this._mat);
    }
    if (projsDirty) this.projMesh.instanceMatrix.needsUpdate = true;
    let anyProjs = false; for (let i = 0; i < this.maxProjs; i++) { if (this.projs[i].active) { anyProjs = true; break; } }
    this.projMesh.visible = anyProjs;
  }
}
