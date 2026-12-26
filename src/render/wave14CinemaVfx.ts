import * as THREE from "three";
import { getIrregularBloodSplatterTexture } from "../world/proceduralTextures";
import { getWetBloodRoughnessMap } from "./nextGenMallShaders";

export type VfxElement = "fire" | "ice" | "electric" | "explosive" | "physical";

const SNOW_MAX = 320;
const ATRIUM_SNOW_COUNT = 45;
const RIBBON_SEGS = 12;
const IMPACT_MAX = 120;
const FLASH_MAX = 8;
const BLOOD_DROP_MAX = 48;
const BLOOD_DECAL_MAX = 64;

const EXTERIOR_ZONES = new Set<string>([
  "snow_parking",
  "parking_lot",
  "holiday_market",
  "film_backlot",
  "ferris_wheel_ruin",
  "biohazard_checkpoint",
  "doomsday_bunker",
  "radar_armored_convoy",
  "loading_dock",
]);

interface ImpactParticle {
  active: boolean;
  age: number;
  life: number;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  scale: number;
  gravity: number;
  bounced: boolean;
  spin: number;
  rotY: number;
}

interface FlashQuad {
  active: boolean;
  age: number;
  life: number;
  px: number; py: number; pz: number;
  startScale: number;
  endScale: number;
  isRing: boolean;
}

interface BloodDrop {
  active: boolean;
  age: number;
  life: number;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  scale: number;
  floorY: number;
}

interface BloodDecal {
  active: boolean;
  age: number;
  px: number; py: number; pz: number;
  rotY: number;
  targetScale: number;
}

/**
 * Wave 14 Cinema-Visuals & Elemental VFX (Luna):
 * - +1 DC: Camera-Wrap Snow Flurry (280 outside / 45 Atrium skylight shaft / 0 indoors)
 * - +1 DC: 12-Segment Elemental Weapon Swing Ribbon Trail (AdditiveBlending, 0.18s fade)
 * - +1 DC: Instanced Elemental Impact Particle Pool (120 max, fire/ice/electric/explosive)
 * - +1 DC: Additive Shockwave & Impact Flash Quads (8 max, replaces PointLights)
 * - +1 DC: Instanced DR4 Impact Blood Burst (48 max crimson drops)
 * - +1 DC: FIFO 64-Cap Glossy Floor Blood Decals (roughness 0.10, 0.12s pop-in)
 * Total: +5 to +6 Draw Calls, 0 transmission, 0 extra PointLights, 100% Zero-GC!
 */
export class Wave14CinemaVfx {
  public readonly group = new THREE.Group();

  // 1. Snow Flurry
  private snowPoints: THREE.Points;
  private snowPosAttr: THREE.BufferAttribute;
  private snowOffsets: Float32Array;
  private snowUniforms: { uOpacity: { value: number }; uCamPos: { value: THREE.Vector3 } };
  private snowMode: "exterior" | "atrium" | "off" = "atrium";
  private snowTime = 0;
  private weatherExtSnow = 180;
  private weatherAtrSnow = 35;
  private weatherWindVx = -2.0;
  private weatherWindVy = -3.0;

  // 2. 12-Segment Elemental Weapon Ribbon Trail
  private ribbonMesh: THREE.Mesh;
  private ribbonGeo: THREE.BufferGeometry;
  private ribbonPosAttr: THREE.BufferAttribute;
  private ribbonColAttr: THREE.BufferAttribute;
  private ribbonBase = new Float32Array((RIBBON_SEGS + 1) * 3);
  private ribbonTip = new Float32Array((RIBBON_SEGS + 1) * 3);
  private ribbonAge = 0;
  private ribbonFade = 0;
  private ribbonSamples = 0;
  private ribbonElem: VfxElement = "fire";

  // 3. Instanced Impact Particles
  private impactMesh: THREE.InstancedMesh;
  private impacts: ImpactParticle[] = [];
  private impactCursor = 0;

  // 4. Additive Impact Flash / Shockwave Quads
  private flashMesh: THREE.InstancedMesh;
  private flashes: FlashQuad[] = [];
  private flashCursor = 0;

  // 5. Instanced Blood Drops
  private bloodDropMesh: THREE.InstancedMesh;
  private bloodDrops: BloodDrop[] = [];
  private bloodDropCursor = 0;

  // 6. FIFO 64-Cap Glossy Floor Blood Decals
  private bloodDecalMesh: THREE.InstancedMesh;
  private bloodDecals: BloodDecal[] = [];
  private bloodDecalCursor = 0;

  // Pre-allocated scratch objects (Zero-GC)
  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _col = new THREE.Color();
  private readonly _colCore = new THREE.Color();
  private readonly _colEdge = new THREE.Color();
  private readonly _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  // Public stats for QA verification
  public totalImpactsSpawned = 0;
  public totalDecalsSpawned = 0;
  public activeSnowCount = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = "Wave14_CinemaVfx";
    scene.add(this.group);

    // --- 1. Snow Flurry ---
    const snowGeo = new THREE.BufferGeometry();
    const snowPositions = new Float32Array(SNOW_MAX * 3);
    const snowSizes = new Float32Array(SNOW_MAX);
    this.snowOffsets = new Float32Array(SNOW_MAX * 3);
    for (let i = 0; i < SNOW_MAX; i++) {
      this.snowOffsets[i * 3] = (Math.random() - 0.5) * 28;
      this.snowOffsets[i * 3 + 1] = Math.random() * 12;
      this.snowOffsets[i * 3 + 2] = (Math.random() - 0.5) * 28;
      snowPositions[i * 3] = this.snowOffsets[i * 3];
      snowPositions[i * 3 + 1] = this.snowOffsets[i * 3 + 1];
      snowPositions[i * 3 + 2] = this.snowOffsets[i * 3 + 2];
      snowSizes[i] = 3.5 + Math.random() * 3.0;
    }
    this.snowPosAttr = new THREE.BufferAttribute(snowPositions, 3);
    this.snowPosAttr.setUsage(THREE.DynamicDrawUsage);
    snowGeo.setAttribute("position", this.snowPosAttr);
    snowGeo.setAttribute("aSize", new THREE.BufferAttribute(snowSizes, 1));

    this.snowUniforms = {
      uOpacity: { value: 0.62 },
      uCamPos: { value: new THREE.Vector3() },
    };
    const snowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.snowUniforms,
      vertexShader: `
        attribute float aSize;
        uniform vec3 uCamPos;
        varying float vAlpha;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float camDist = distance(wp.xyz, uCamPos);
          vAlpha = smoothstep(1.2, 2.2, camDist);
          vec4 mv = viewMatrix * wp;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * (16.0 / max(1.5, -mv.z)), 2.0, 9.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float r2 = dot(c, c);
          if (r2 > 0.25) discard;
          float soft = smoothstep(0.25, 0.04, r2);
          gl_FragColor = vec4(0.847, 0.918, 1.0, soft * uOpacity * vAlpha);
        }
      `,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.group.add(this.snowPoints);

    // --- 2. 12-Segment Elemental Weapon Ribbon Trail ---
    const vertCount = (RIBBON_SEGS + 1) * 2;
    const rPos = new Float32Array(vertCount * 3);
    const rCol = new Float32Array(vertCount * 3);
    const rIdx: number[] = [];
    for (let i = 0; i < RIBBON_SEGS; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      rIdx.push(a, b, c, b, d, c);
    }
    this.ribbonGeo = new THREE.BufferGeometry();
    this.ribbonPosAttr = new THREE.BufferAttribute(rPos, 3);
    this.ribbonPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.ribbonColAttr = new THREE.BufferAttribute(rCol, 3);
    this.ribbonColAttr.setUsage(THREE.DynamicDrawUsage);
    this.ribbonGeo.setAttribute("position", this.ribbonPosAttr);
    this.ribbonGeo.setAttribute("color", this.ribbonColAttr);
    this.ribbonGeo.setIndex(rIdx);
    const ribbonMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.66,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ribbonMesh = new THREE.Mesh(this.ribbonGeo, ribbonMat);
    this.ribbonMesh.frustumCulled = false;
    this.ribbonMesh.visible = false;
    this.group.add(this.ribbonMesh);

    // --- 3. Instanced Impact Particles (120 max) — Wave 35: crisp micro-sparks (0.026m) with camera near-fade (ZERO giant square/diamond quads!) ---
    const impGeo = new THREE.OctahedronGeometry(0.026, 0);
    const impMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.impactMesh = new THREE.InstancedMesh(impGeo, impMat, IMPACT_MAX);
    this.impactMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.impactMesh.frustumCulled = false;
    for (let i = 0; i < IMPACT_MAX; i++) {
      this.impacts.push({
        active: false, age: 0, life: 0.3,
        px: 0, py: -99, pz: 0, vx: 0, vy: 0, vz: 0,
        scale: 1, gravity: 14, bounced: false, spin: 8, rotY: 0,
      });
      this.impactMesh.setMatrixAt(i, this._zeroMat);
      this.impactMesh.setColorAt(i, this._col.setHex(0xff9c2e));
    }
    this.impactMesh.instanceMatrix.needsUpdate = true;
    if (this.impactMesh.instanceColor) this.impactMesh.instanceColor.needsUpdate = true;
    this.impactMesh.visible = false;
    this.group.add(this.impactMesh);

    // --- 4. Additive Shockwave / Impact Flash Quads (8 max) ---
    const flashGeo = new THREE.RingGeometry(0.55, 1.0, 20);
    flashGeo.rotateX(-Math.PI / 2);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.flashMesh = new THREE.InstancedMesh(flashGeo, flashMat, FLASH_MAX);
    this.flashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flashMesh.frustumCulled = false;
    for (let i = 0; i < FLASH_MAX; i++) {
      this.flashes.push({
        active: false, age: 0, life: 0.2,
        px: 0, py: -99, pz: 0, startScale: 0.3, endScale: 2.0, isRing: true,
      });
      this.flashMesh.setMatrixAt(i, this._zeroMat);
      this.flashMesh.setColorAt(i, this._col.setHex(0xffb347));
    }
    this.flashMesh.instanceMatrix.needsUpdate = true;
    if (this.flashMesh.instanceColor) this.flashMesh.instanceColor.needsUpdate = true;
    this.flashMesh.visible = false;
    this.group.add(this.flashMesh);

    // --- 5. Instanced Blood Drops (48 max) ---
    const dropGeo = new THREE.SphereGeometry(0.065, 5, 4);
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0x8e111a,
      roughness: 0.12,
      metalness: 0.05,
      envMapIntensity: 1.2,
    });
    this.bloodDropMesh = new THREE.InstancedMesh(dropGeo, dropMat, BLOOD_DROP_MAX);
    this.bloodDropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bloodDropMesh.frustumCulled = false;
    for (let i = 0; i < BLOOD_DROP_MAX; i++) {
      this.bloodDrops.push({
        active: false, age: 0, life: 0.35,
        px: 0, py: -99, pz: 0, vx: 0, vy: 0, vz: 0, scale: 1, floorY: 0,
      });
      this.bloodDropMesh.setMatrixAt(i, this._zeroMat);
      this.bloodDropMesh.setColorAt(i, this._col.setHex(i % 2 === 0 ? 0x7a0e16 : 0xa81c24));
    }
    this.bloodDropMesh.instanceMatrix.needsUpdate = true;
    if (this.bloodDropMesh.instanceColor) this.bloodDropMesh.instanceColor.needsUpdate = true;
    this.bloodDropMesh.visible = false;
    this.group.add(this.bloodDropMesh);

    // --- 6. FIFO 64-Cap Irregular DR4 Floor Blood Splatter Decals (Zero Geometric Circles!) ---
    const decalGeo = new THREE.PlaneGeometry(1.42, 1.42);
    decalGeo.rotateX(-Math.PI / 2);
    const decalMat = new THREE.MeshStandardMaterial({
      map: getIrregularBloodSplatterTexture(),
      roughnessMap: getWetBloodRoughnessMap(),
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.75,
      transparent: true,
      alphaTest: 0.04,
      opacity: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      depthWrite: false,
    });
    this.bloodDecalMesh = new THREE.InstancedMesh(decalGeo, decalMat, BLOOD_DECAL_MAX);
    this.bloodDecalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bloodDecalMesh.frustumCulled = false;
    for (let i = 0; i < BLOOD_DECAL_MAX; i++) {
      this.bloodDecals.push({
        active: false, age: 0, px: 0, py: -99, pz: 0, rotY: 0, targetScale: 1,
      });
      this.bloodDecalMesh.setMatrixAt(i, this._zeroMat);
    }
    this.bloodDecalMesh.instanceMatrix.needsUpdate = true;
    this.bloodDecalMesh.visible = false;
    this.group.add(this.bloodDecalMesh);
  }

  public setWeather(extCount: number, atrCount: number, windVx: number, windVy: number): void {
    this.weatherExtSnow = Math.max(0, Math.min(SNOW_MAX, Math.round(extCount)));
    this.weatherAtrSnow = Math.max(0, Math.min(SNOW_MAX, Math.round(atrCount)));
    this.weatherWindVx = windVx;
    this.weatherWindVy = windVy;
    if (this.snowMode === "exterior") {
      this.snowPoints.geometry.setDrawRange(0, this.weatherExtSnow);
      this.activeSnowCount = this.weatherExtSnow;
    } else if (this.snowMode === "atrium") {
      this.snowPoints.geometry.setDrawRange(0, this.weatherAtrSnow);
      this.activeSnowCount = this.weatherAtrSnow;
    }
  }

  public setZone(zoneId: string): void {
    if (EXTERIOR_ZONES.has(zoneId)) {
      this.snowMode = "exterior";
      this.snowPoints.visible = true;
      this.snowPoints.geometry.setDrawRange(0, this.weatherExtSnow);
      this.activeSnowCount = this.weatherExtSnow;
    } else if (zoneId === "atrium") {
      this.snowMode = "atrium";
      this.snowPoints.visible = true;
      this.snowPoints.geometry.setDrawRange(0, this.weatherAtrSnow);
      this.activeSnowCount = this.weatherAtrSnow;
    } else {
      this.snowMode = "off";
      this.snowPoints.visible = false;
      this.activeSnowCount = 0;
    }
  }

  private getElementColors(elem: VfxElement): void {
    switch (elem) {
      case "fire":
        this._colCore.setHex(0xfff1cc);
        this._colEdge.setHex(0xff7a1a);
        break;
      case "ice":
        this._colCore.setHex(0xe8f7ff);
        this._colEdge.setHex(0x7ccbff);
        break;
      case "electric":
        this._colCore.setHex(0xe6fbff);
        this._colEdge.setHex(0x5ce1ff);
        break;
      case "explosive":
        this._colCore.setHex(0xffe399);
        this._colEdge.setHex(0xff7a1a);
        break;
      default:
        this._colCore.setHex(0xf4efe6);
        this._colEdge.setHex(0x8fa6bd);
        break;
    }
  }

  public updateSwingRibbon(
    active: boolean,
    basePos: THREE.Vector3,
    tipPos: THREE.Vector3,
    elem: VfxElement,
    dt: number
  ): void {
    if (active) {
      this.ribbonElem = elem;
      this.ribbonFade = 0.18;
      this.ribbonAge += dt;
      // Shift samples down
      for (let i = RIBBON_SEGS; i > 0; i--) {
        const dst = i * 3;
        const src = (i - 1) * 3;
        this.ribbonBase[dst] = this.ribbonBase[src];
        this.ribbonBase[dst + 1] = this.ribbonBase[src + 1];
        this.ribbonBase[dst + 2] = this.ribbonBase[src + 2];
        this.ribbonTip[dst] = this.ribbonTip[src];
        this.ribbonTip[dst + 1] = this.ribbonTip[src + 1];
        this.ribbonTip[dst + 2] = this.ribbonTip[src + 2];
      }
      this.ribbonBase[0] = basePos.x;
      this.ribbonBase[1] = basePos.y;
      this.ribbonBase[2] = basePos.z;
      this.ribbonTip[0] = tipPos.x;
      this.ribbonTip[1] = tipPos.y;
      this.ribbonTip[2] = tipPos.z;
      if (this.ribbonSamples === 0) {
        for (let i = 1; i <= RIBBON_SEGS; i++) {
          const dst = i * 3;
          this.ribbonBase[dst] = basePos.x;
          this.ribbonBase[dst + 1] = basePos.y;
          this.ribbonBase[dst + 2] = basePos.z;
          this.ribbonTip[dst] = tipPos.x;
          this.ribbonTip[dst + 1] = tipPos.y;
          this.ribbonTip[dst + 2] = tipPos.z;
        }
      }
      this.ribbonSamples = Math.min(RIBBON_SEGS + 1, this.ribbonSamples + 1);
    } else if (this.ribbonFade > 0) {
      this.ribbonFade = Math.max(0, this.ribbonFade - dt);
      if (this.ribbonFade <= 0) {
        this.ribbonSamples = 0;
        this.ribbonMesh.visible = false;
        return;
      }
    } else {
      this.ribbonMesh.visible = false;
      return;
    }

    this.ribbonMesh.visible = this.ribbonSamples >= 2;
    if (!this.ribbonMesh.visible) return;

    this.getElementColors(this.ribbonElem);
    const fadeAlpha = Math.min(1, this.ribbonFade / 0.18);
    const posArr = this.ribbonPosAttr.array as Float32Array;
    const colArr = this.ribbonColAttr.array as Float32Array;
    const isElec = this.ribbonElem === "electric";

    // Wave 22 SlashFX: Sharper elemental core/edge contrast & turbulence shimmer (depthWrite: false, pooled 0 GC)
    for (let i = 0; i <= RIBBON_SEGS; i++) {
      const t = i / RIBBON_SEGS;
      const falloff = Math.pow(1 - t, 1.35) * fadeAlpha;
      const shimmer = 0.86 + 0.14 * Math.sin(this.ribbonAge * 48.0 - i * 1.45);
      const turb = (isElec ? 0.055 : 0.022) * Math.sin(this.ribbonAge * 72.0 + i * 2.4) * falloff;
      const leadHot = i <= 2 ? (1.0 - i * 0.32) * 0.28 * fadeAlpha : 0.0;
      const bOff = i * 3;
      const v0 = i * 6;
      // Wave 22B: leaner SlashFX ribbon - inner edge pulled 23% toward the blade tip (razor-sharp trail)
      posArr[v0] = this.ribbonBase[bOff] + (this.ribbonTip[bOff] - this.ribbonBase[bOff]) * 0.23;
      posArr[v0 + 1] = this.ribbonBase[bOff + 1] + (this.ribbonTip[bOff + 1] - this.ribbonBase[bOff + 1]) * 0.23 + turb * 0.6;
      posArr[v0 + 2] = this.ribbonBase[bOff + 2] + (this.ribbonTip[bOff + 2] - this.ribbonBase[bOff + 2]) * 0.23;
      posArr[v0 + 3] = this.ribbonTip[bOff] + turb;
      posArr[v0 + 4] = this.ribbonTip[bOff + 1] - turb * 0.8;
      posArr[v0 + 5] = this.ribbonTip[bOff + 2];

      // Inner edge: deep saturated elemental rim
      colArr[v0] = this._colEdge.r * falloff * 0.52 * shimmer;
      colArr[v0 + 1] = this._colEdge.g * falloff * 0.52 * shimmer;
      colArr[v0 + 2] = this._colEdge.b * falloff * 0.52 * shimmer;
      // Outer blade tip: crisp high-contrast core + leading-edge flash
      colArr[v0 + 3] = Math.min(1.0, (this._colCore.r * 1.0 * shimmer + leadHot) * falloff);
      colArr[v0 + 4] = Math.min(1.0, (this._colCore.g * 1.0 * shimmer + leadHot) * falloff);
      colArr[v0 + 5] = Math.min(1.0, (this._colCore.b * 1.0 * shimmer + leadHot) * falloff);
    }
    this.ribbonPosAttr.needsUpdate = true;
    this.ribbonColAttr.needsUpdate = true;
  }

  public spawnHitImpact(
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    elem: VfxElement,
    isHeavy: boolean,
    floorY = 0
  ): void {
    this.totalImpactsSpawned++;
    this.getElementColors(elem);

    // 1. Elemental Impact Burst (sparks / ice shards / electro arcs / explosive debris)
    const count = elem === "explosive" ? 20 : elem === "fire" ? 16 : elem === "ice" ? 14 : elem === "electric" ? 12 : 8;
    const speedBase = isHeavy ? 6.2 : 4.2;
    for (let i = 0; i < count; i++) {
      const idx = this.impactCursor;
      this.impactCursor = (this.impactCursor + 1) % IMPACT_MAX;
      const p = this.impacts[idx];
      p.active = true;
      p.age = 0;
      p.life = elem === "electric" ? 0.14 : elem === "explosive" ? 0.36 : 0.28 + Math.random() * 0.12;
      p.px = pos.x + (Math.random() - 0.5) * 0.25;
      p.py = pos.y + (Math.random() - 0.5) * 0.25;
      p.pz = pos.z + (Math.random() - 0.5) * 0.25;
      const spread = elem === "explosive" ? 1.8 : 0.9;
      p.vx = dir.x * speedBase * (0.4 + Math.random() * 0.8) + (Math.random() - 0.5) * 4.5 * spread;
      p.vy = 1.8 + Math.random() * 3.8;
      p.vz = dir.z * speedBase * (0.4 + Math.random() * 0.8) + (Math.random() - 0.5) * 4.5 * spread;
      p.scale = (elem === "ice" ? 1.25 : elem === "electric" ? 1.1 : 0.85) * (isHeavy ? 1.2 : 0.95);
      p.gravity = elem === "electric" ? 2.0 : 14.5;
      p.bounced = false;
      p.spin = (Math.random() - 0.5) * 14;
      p.rotY = Math.random() * Math.PI * 2;
      this._col.copy(i % 3 === 0 ? this._colCore : this._colEdge);
      this.impactMesh.setColorAt(idx, this._col);
    }
    if (this.impactMesh.instanceColor) this.impactMesh.instanceColor.needsUpdate = true;

    // 2. Additive Flash / Shockwave Ring
    const fIdx = this.flashCursor;
    this.flashCursor = (this.flashCursor + 1) % FLASH_MAX;
    const f = this.flashes[fIdx];
    f.active = true;
    f.age = 0;
    f.px = pos.x;
    f.py = floorY + 0.08;
    f.pz = pos.z;
    if (elem === "explosive" || isHeavy) {
      f.life = 0.24;
      f.startScale = 0.4;
      f.endScale = elem === "explosive" ? 3.6 : 2.1;
      f.isRing = true;
    } else {
      f.life = 0.14;
      f.startScale = 0.35;
      f.endScale = 1.25;
      f.isRing = false;
    }
    this.flashMesh.setColorAt(fIdx, this._colEdge);
    if (this.flashMesh.instanceColor) this.flashMesh.instanceColor.needsUpdate = true;

    // 3. DR4 Crimson Impact Blood Burst (6-10 drops)
    const dropCount = isHeavy ? 10 : 6;
    for (let i = 0; i < dropCount; i++) {
      const idx = this.bloodDropCursor;
      this.bloodDropCursor = (this.bloodDropCursor + 1) % BLOOD_DROP_MAX;
      const d = this.bloodDrops[idx];
      d.active = true;
      d.age = 0;
      d.life = 0.35;
      d.px = pos.x;
      d.py = pos.y;
      d.pz = pos.z;
      d.vx = dir.x * (3.2 + Math.random() * 3.0) + (Math.random() - 0.5) * 2.8;
      d.vy = 1.2 + Math.random() * 2.6;
      d.vz = dir.z * (3.2 + Math.random() * 3.0) + (Math.random() - 0.5) * 2.8;
      d.scale = 0.8 + Math.random() * 0.7;
      d.floorY = floorY;
    }

    // 4. FIFO 64-Cap Glossy Floor Blood Decal (0.12s pop-in)
    const dIdx = this.bloodDecalCursor;
    this.bloodDecalCursor = (this.bloodDecalCursor + 1) % BLOOD_DECAL_MAX;
    const dec = this.bloodDecals[dIdx];
    dec.active = true;
    dec.age = 0;
    dec.px = pos.x + (Math.random() - 0.5) * 0.45;
    dec.py = floorY + 0.025;
    dec.pz = pos.z + (Math.random() - 0.5) * 0.45;
    dec.rotY = Math.random() * Math.PI * 2;
    dec.targetScale = isHeavy ? 1.15 + Math.random() * 0.45 : 0.72 + Math.random() * 0.35;
    this.totalDecalsSpawned++;
  }

  public update(dt: number, playerPos: THREE.Vector3, cameraPos: THREE.Vector3): void {
    // --- 1. Snow Flurry Camera-Wrap ---
    if (this.snowMode !== "off") {
      this.snowTime += dt;
      this.snowUniforms.uCamPos.value.copy(cameraPos);
      const arr = this.snowPosAttr.array as Float32Array;
      const vx = -2.4 + Math.sin(this.snowTime * 0.7) * 0.9;
      const vy = -3.2;
      const vz = 1.1;
      const count = this.snowMode === "exterior" ? SNOW_MAX : ATRIUM_SNOW_COUNT;
      const cx = this.snowMode === "exterior" ? playerPos.x : 0;
      const cy = this.snowMode === "exterior" ? playerPos.y : 1.0;
      const cz = this.snowMode === "exterior" ? playerPos.z : 0;
      const halfSpan = this.snowMode === "exterior" ? 14.0 : 8.5;
      const span = halfSpan * 2.0;

      for (let i = 0; i < count; i++) {
        const o = i * 3;
        let ox = this.snowOffsets[o] + vx * dt;
        let oy = this.snowOffsets[o + 1] + vy * dt;
        let oz = this.snowOffsets[o + 2] + vz * dt;
        if (ox < -halfSpan) ox += span; else if (ox > halfSpan) ox -= span;
        if (oz < -halfSpan) oz += span; else if (oz > halfSpan) oz -= span;
        if (oy < 0) oy += 12.0;
        this.snowOffsets[o] = ox;
        this.snowOffsets[o + 1] = oy;
        this.snowOffsets[o + 2] = oz;
        arr[o] = cx + ox;
        arr[o + 1] = cy + oy;
        arr[o + 2] = cz + oz;
      }
      this.snowPosAttr.needsUpdate = true;
    }

    // --- 2. Impact Particles ---
    let anyImp = false;
    for (let i = 0; i < IMPACT_MAX; i++) {
      const p = this.impacts[i];
      if (!p.active) continue;
      anyImp = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.impactMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.px += p.vx * dt;
      p.py += p.vy * dt;
      p.pz += p.vz * dt;
      if (!p.bounced && p.py < 0.05) {
        p.py = 0.05;
        p.vy = Math.abs(p.vy) * 0.42;
        p.vx *= 0.65;
        p.vz *= 0.65;
        p.bounced = true;
      }
      p.rotY += p.spin * dt;
      const cdx = p.px - cameraPos.x, cdy = p.py - cameraPos.y, cdz = p.pz - cameraPos.z;
      const cDist = Math.hypot(cdx, cdy, cdz);
      const nearFade = cDist < 1.35 ? 0 : Math.min(1, (cDist - 1.35) / 0.85);
      const sc = p.scale * (1 - p.age / p.life) * nearFade;
      this._pos.set(p.px, p.py, p.pz);
      this._euler.set(p.rotY * 0.7, p.rotY, 0);
      this._quat.setFromEuler(this._euler);
      this._scale.set(sc, sc, sc);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.impactMesh.setMatrixAt(i, this._mat);
    }
    this.impactMesh.visible = anyImp;
    if (anyImp) this.impactMesh.instanceMatrix.needsUpdate = true;

    // --- 3. Flash / Shockwave Quads ---
    let anyFlash = false;
    for (let i = 0; i < FLASH_MAX; i++) {
      const f = this.flashes[i];
      if (!f.active) continue;
      anyFlash = true;
      f.age += dt;
      if (f.age >= f.life) {
        f.active = false;
        this.flashMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      const t = f.age / f.life;
      const sc = f.startScale + (f.endScale - f.startScale) * (1 - (1 - t) * (1 - t));
      this._pos.set(f.px, f.py, f.pz);
      this._quat.identity();
      this._scale.set(sc, 1, sc);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.flashMesh.setMatrixAt(i, this._mat);
    }
    this.flashMesh.visible = anyFlash;
    if (anyFlash) this.flashMesh.instanceMatrix.needsUpdate = true;

    // --- 4. Blood Drops ---
    let anyDrop = false;
    for (let i = 0; i < BLOOD_DROP_MAX; i++) {
      const d = this.bloodDrops[i];
      if (!d.active) continue;
      anyDrop = true;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        this.bloodDropMesh.setMatrixAt(i, this._zeroMat);
        continue;
      }
      d.vy -= 16.0 * dt;
      d.px += d.vx * dt;
      d.py += d.vy * dt;
      d.pz += d.vz * dt;
      if (d.py < d.floorY + 0.03) {
        d.py = d.floorY + 0.03;
        d.vx *= 0.25;
        d.vz *= 0.25;
        d.vy = 0;
      }
      const dcdx = d.px - cameraPos.x, dcdy = d.py - cameraPos.y, dcdz = d.pz - cameraPos.z;
      const dDist = Math.hypot(dcdx, dcdy, dcdz);
      const dFade = dDist < 1.45 ? 0 : Math.min(1, (dDist - 1.45) / 0.85);
      const sc = d.scale * 0.62 * (1 - (d.age / d.life) * 0.45) * dFade;
      this._pos.set(d.px, d.py, d.pz);
      this._quat.identity();
      this._scale.set(sc, sc * 0.75, sc);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.bloodDropMesh.setMatrixAt(i, this._mat);
    }
    this.bloodDropMesh.visible = anyDrop;
    if (anyDrop) this.bloodDropMesh.instanceMatrix.needsUpdate = true;

    // --- 5. FIFO 64-Cap Glossy Floor Blood Decals (0.12s Pop-In) ---
    let anyDecal = false;
    let hasActiveDecal = false;
    for (let i = 0; i < BLOOD_DECAL_MAX; i++) {
      const dec = this.bloodDecals[i];
      if (!dec.active) continue;
      hasActiveDecal = true;
      if (dec.age < 0.14) {
        anyDecal = true;
        dec.age += dt;
        const p = Math.min(1, dec.age / 0.12);
        const eased = 0.2 + 0.8 * (1 - (1 - p) * (1 - p));
        const sc = dec.targetScale * eased;
        this._pos.set(dec.px, dec.py, dec.pz);
        this._euler.set(0, dec.rotY, 0);
        this._quat.setFromEuler(this._euler);
        this._scale.set(sc, 1, sc * 0.82);
        this._mat.compose(this._pos, this._quat, this._scale);
        this.bloodDecalMesh.setMatrixAt(i, this._mat);
      }
    }
    this.bloodDecalMesh.visible = hasActiveDecal;
    if (anyDecal) this.bloodDecalMesh.instanceMatrix.needsUpdate = true;
  }
}
