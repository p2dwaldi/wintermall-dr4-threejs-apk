import { applySPOMRelief } from "../render/spomShader";
import { getSoftEmberTexture } from "../vfx/volumetricFireVFX";
import * as THREE from "three";
import { createSkylightGodRayMaterial, updateMallFlickers, type FlickerTarget } from "../render/nextGenMallShaders";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { WingInfo, ZoneId, FloorId } from "../types";
import { ensureUV2, getContactShadowTexture, getCornerAOTexture, getPBRTextures, getStorefrontGlowTexture,
  getStorefrontInteriorAtlasTexture, getShoppingBagTexture, getGiftParcelTexture, createPaperShoppingBagGeometry, getOutbreakFloorDebrisTexture, getFlareFloorBounceTexture, getMallWayfindingSignTexture } from "./proceduralTextures";
import { buildWave5WorldExpansion, CulledChunk } from "./Wave5WorldExpansion";
import { buildWave12Expansion, Wave12ExpansionHandle } from "./Wave12Expansion";
import { createWave13UndergroundWorld, getWave13FloorHeight, resolveWave13Collision, Wave13UndergroundHandle } from "./Wave13UndergroundWorld";
import { WALKABLE_SHOPS, WalkableShopDef, buildWalkableMallShops, buildBalustradeGarlandsAndMoldings, getWalkableShopAt, resolveWalkableShopCollision, SHOP_FRONT_R } from "./walkableShops";
export { WALKABLE_SHOPS, type WalkableShopDef, getWalkableShopAt } from "./walkableShops";

export const ATRIUM_RADIUS = 26;
export const BALCONY_INNER_RADIUS = 16.5;
export const OG1_HEIGHT = 5.5;
export const WING_START_R = 24.5;
export const WING_END_R = 54;
export const WING_HALF_WIDTH = 8.2;

export const WINGS: WingInfo[] = [
  { id: "atrium", name: "Rotunda Atrium", shortName: "Atrium", angleRad: 0, centerX: 0, centerZ: 0, colorHex: "#f5c542" },
  { id: "santa_plaza", name: "Santa's Winter Plaza", shortName: "Winter Plaza", angleRad: -Math.PI / 2, centerX: 0, centerZ: -39, colorHex: "#e84a5f" },
  { id: "food_court", name: "Festive Food Court", shortName: "Food Court", angleRad: Math.PI, centerX: -39, centerZ: 0, colorHex: "#f39c12" },
  { id: "medieval_wing", name: "Medieval Christmas Wing", shortName: "Mittelalter", angleRad: -Math.PI / 4, centerX: 27.6, centerZ: -27.6, colorHex: "#9b59b6" },
  { id: "security_shelter", name: "Security & Shelter Hub", shortName: "Schutzraum", angleRad: (3 * Math.PI) / 4, centerX: -27.6, centerZ: 27.6, colorHex: "#2ecc71" },
  { id: "shopping_gallery", name: "Shopping & Arcade Gallery", shortName: "Galerie", angleRad: 0, centerX: 39, centerZ: 0, colorHex: "#3498db" },
  { id: "parking_lot", name: "Snowy Black-Friday Parking Lot", shortName: "Parkplatz", angleRad: Math.PI * 0.58, centerX: -16, centerZ: 74, colorHex: "#6bb6e8" },
  { id: "film_backlot", name: "Winter Film-Set Backlot", shortName: "Film-Backlot", angleRad: 0, centerX: 76, centerZ: 0, colorHex: "#ff9f43" },
  { id: "holiday_market", name: "Outdoor Holiday Market", shortName: "Wintermarkt", angleRad: -Math.PI / 2, centerX: 0, centerZ: -75, colorHex: "#e74c3c" },
  { id: "biohazard_checkpoint", name: "Biohazard-Checkpoint", shortName: "Checkpoint", angleRad: Math.PI * 0.56, centerX: -16, centerZ: 98, colorHex: "#5fa88a" },
  { id: "doomsday_bunker", name: "Doomsday-Bunker", shortName: "Bunker", angleRad: Math.PI * 0.72, centerX: -56, centerZ: 84, colorHex: "#ff7a1a" },
  { id: "radar_armored_convoy", name: "Geldtransporter & Radar", shortName: "Radar-Konvoi", angleRad: Math.PI * 0.38, centerX: 28, centerZ: 84, colorHex: "#6eaed9" },
  { id: "ferris_wheel_ruin", name: "Riesenrad-Ruine", shortName: "Riesenrad", angleRad: Math.PI * 0.47, centerX: 10, centerZ: 124, colorHex: "#8ac4f2" },
  { id: "backhouse_corridor", name: "Personal- & Liefergang", shortName: "Personalgang", angleRad: Math.PI * 0.85, centerX: -57, centerZ: -4, colorHex: "#8cc7b2" },
  { id: "loading_dock", name: "Anlieferung & Laderampe", shortName: "Anlieferung", angleRad: Math.PI * 0.82, centerX: -64, centerZ: 30, colorHex: "#7ca7cc" },
  { id: "ug_garage", name: "UG Tiefgarage B1", shortName: "UG Garage", angleRad: 0.4, centerX: 4, centerZ: 8, colorHex: "#c82630" },
  { id: "ug_utility", name: "UG Technik-Keller", shortName: "UG Technik", angleRad: 2.5, centerX: -39, centerZ: 26, colorHex: "#d4a024" },
  { id: "ug_warehouse", name: "UG Hochregal-Lager", shortName: "UG Lager", angleRad: -2.4, centerX: -34, centerZ: -32, colorHex: "#b85a24" },
  { id: "ug_secret_stash", name: "UG Geheimversteck", shortName: "Geheimversteck", angleRad: -2.35, centerX: -51.5, centerZ: -45.5, colorHex: "#c9a66b" }
];

interface RampDef {
  angle: number; // angle around atrium where staircase sits
  rMin: number;
  rMax: number;
  arcHalf: number;
  dirSign: 1 | -1; // direction along tangent from EG to OG1
}

export interface ShopDef {
  id: string;
  title: string;
  bg: string;
  fg: string;
  accent: string;
  angle: number;
  zone: ZoneId;
}

export const MALL_SHOPS: ShopDef[] = [
  { id: "sports",   title: "ALPEN SPORT", bg: "#102845", fg: "#ffd27d", accent: "#a81c24", angle: Math.PI / 8 + (0 * Math.PI) / 4, zone: "shopping_gallery" },
  { id: "toys",     title: "TOY EMPORIUM",      bg: "#3b1218", fg: "#ffd27d", accent: "#a81c24", angle: Math.PI / 8 + (1 * Math.PI) / 4, zone: "santa_plaza" },
  { id: "food",     title: "FOOD COURT",        bg: "#3d220c", fg: "#ffd27d", accent: "#1d5e3a", angle: Math.PI / 8 + (2 * Math.PI) / 4, zone: "food_court" },
  { id: "fashion",  title: "NORDIC FASHION",    bg: "#162033", fg: "#f4efe6", accent: "#ffd27d", angle: Math.PI / 8 + (3 * Math.PI) / 4, zone: "shopping_gallery" },
  { id: "tech",     title: "TECHZONE",          bg: "#10261e", fg: "#ffd27d", accent: "#1d5e3a", angle: Math.PI / 8 + (4 * Math.PI) / 4, zone: "security_shelter" },
  { id: "pharmacy", title: "HOLIDAY PHARMACY",  bg: "#0e3020", fg: "#f4efe6", accent: "#1d5e3a", angle: Math.PI / 8 + (5 * Math.PI) / 4, zone: "security_shelter" },
  { id: "deli",     title: "BUTCHER & DELI",    bg: "#3a0e12", fg: "#ffd27d", accent: "#a81c24", angle: Math.PI / 8 + (6 * Math.PI) / 4, zone: "food_court" },
  { id: "hardware", title: "WINTER HARDWARE",   bg: "#2b2012", fg: "#ffd27d", accent: "#a81c24", angle: Math.PI / 8 + (7 * Math.PI) / 4, zone: "medieval_wing" },
];

export const STAIR_RAMPS: RampDef[] = [
  { angle: (3 * Math.PI) / 4 - Math.PI / 2, rMin: 18.2, rMax: 23.8, arcHalf: 0.34, dirSign: 1 }, // South-East (+45 deg)
  { angle: -(3 * Math.PI) / 4, rMin: 18.2, rMax: 23.8, arcHalf: 0.34, dirSign: 1 } // North-West (-135 deg)
];

export interface EscalatorRampDef {
  angle: number; // radial angle from Atrium center outward to OG1
  rStart: number; // bottom on EG (y = 0)
  rEnd: number; // top on OG1 (y = OG1_HEIGHT)
  halfWidth: number; // half lateral width in meters
}

// Wave 39: 2 Walkable Twin Atrium Escalators (NE -45 deg & SW +135 deg) connecting EG <-> OG1 landings seamlessly
export const ESCALATOR_RAMPS: EscalatorRampDef[] = [
  { angle: -Math.PI / 4, rStart: 7.8, rEnd: 17.5, halfWidth: 2.1 },
  { angle: (3 * Math.PI) / 4, rStart: 7.8, rEnd: 17.5, halfWidth: 2.1 },
];

export class CircularMallWorld {
  public readonly group = new THREE.Group();
  public readonly dirLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  private readonly pointLightBaseIntensity: number[] = [];
  private readonly wave12: Wave12ExpansionHandle;
  private indoorCoreObjects: THREE.Object3D[] = [];
  public isOutdoors = false;
  public wave13Group = new THREE.Group();
  public wave13!: Wave13UndergroundHandle;
  public isUnderground = false;
  private readonly _indoorSky = new THREE.Color(0x1b2638);
  private readonly _indoorGround = new THREE.Color(0x121620);
  private readonly _outdoorSky = new THREE.Color(0x638bc2);
  private readonly _outdoorGround = new THREE.Color(0x222c3f);
  public readonly pointLights: THREE.PointLight[] = [];
  private lightShafts: THREE.Mesh[] = [];
  private godRayMat?: THREE.ShaderMaterial;
  private treeStar?: THREE.Mesh;
  private fairyMesh!: THREE.InstancedMesh;
  private treeLightMats: THREE.MeshStandardMaterial[] = [];
  private readonly isMobile: boolean;
  private snowMotes?: THREE.Points;
  private flareEmbers?: THREE.Points;
  private flareEmberBase: { x: number; y: number; z: number; phase: number; speed: number }[] = [];
  private snowMoteBase: { x: number; y: number; z: number; speed: number; phase: number }[] = [];
  private readonly _snowMat = new THREE.Matrix4();
  private readonly _snowPos = new THREE.Vector3();
  private readonly _snowQuat = new THREE.Quaternion();
  private readonly _snowScale = new THREE.Vector3(1, 1, 1);
  private contactShadowInstances: { x: number; y: number; z: number; sx: number; sz: number }[] = [];
  private exteriorChunks: CulledChunk[] = [];
  private flickerMats: THREE.MeshStandardMaterial[] = [];
  private beaconMats: THREE.MeshStandardMaterial[] = [];
  private mallFlickerTargets: FlickerTarget[] = [];
  public readonly propsReady: Promise<number>;

  constructor(scene: THREE.Scene, isMobile: boolean) {
    this.isMobile = isMobile;
    this.group.name = "CircularMallWorld";
    scene.add(this.group);

    // Wave 4 DR4 Christmas-Horror Atmosphere: deep midnight slate fog (#161D2B, density 0.012)
    scene.fog = new THREE.FogExp2(0x161d2b, 0.012);
    scene.background = new THREE.Color(0x121620);

    // Lower Hemisphere ambient fill by ~38% (0.34 -> 0.21) so OG1 balcony shadows drop into rich midnight #121620 / #1B2638
    this.hemiLight = new THREE.HemisphereLight(0xffd89b, 0x1a2233, 0.24);
    this.group.add(this.hemiLight);

    // Main skylight DirectionalLight with 2048x2048 PCFSoftShadowMap frustum (attached to scene so UG also casts crisp directional shadows!)
    this.dirLight = new THREE.DirectionalLight(0xffcf94, 1.38);
    this.dirLight.position.set(16, 32, 12);
    this.dirLight.castShadow = true;
    const shadowRes = 2048;
    this.dirLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 85;
    const d = 24;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.00035;
    this.dirLight.shadow.normalBias = 0.025;
    scene.add(this.dirLight);
    scene.add(this.dirLight.target);

    // 5 static festive PointLights (leaves 1 slot for dynamic combat/weapon light = 6 max)
    const lightConfigs: { pos: [number, number, number]; color: number; intensity: number; dist: number }[] = [
      { pos: [0, 8.5, 0], color: 0xffc66d, intensity: 42, dist: 34 },         // Central Christmas tree warmth
      { pos: [0, 6.2, -38], color: 0xff8095, intensity: 28, dist: 28 },      // North Santa Plaza
      { pos: [-38, 6.2, 0], color: 0xffb347, intensity: 28, dist: 28 },      // West Food Court
      { pos: [27, 6.2, -27], color: 0xff914d, intensity: 26, dist: 28 },     // NE Medieval Torches
      { pos: [38, 6.2, 0], color: 0x99ccff, intensity: 26, dist: 28 }        // East Shopping Gallery
    ];
    for (const cfg of lightConfigs) {
      const pl = new THREE.PointLight(cfg.color, cfg.intensity, cfg.dist, 1.55);
      pl.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      pl.castShadow = false;
      this.group.add(pl);
      this.pointLights.push(pl);
      this.pointLightBaseIntensity.push(cfg.intensity);
    }

    this.buildAtriumAndBalcony();
    this.buildChristmasTreeCenterpiece();
    buildWalkableMallShops(this.group, this.indoorCoreObjects);
    buildBalustradeGarlandsAndMoldings(this.group, this.indoorCoreObjects, BALCONY_INNER_RADIUS, OG1_HEIGHT);
    this.buildVolumetricLightShafts();
    this.buildRadialWings();
    this.buildBlackFridayChaosProps();
    this.buildWarmFakeBouncePools();
    const w5 = buildWave5WorldExpansion(this.group, this.contactShadowInstances);
    this.exteriorChunks.push(...w5.chunks);
    this.flickerMats = w5.flickerMats;
    this.beaconMats = w5.beaconMats;
    for (let i = 0; i < this.flickerMats.length; i++) {
      this.mallFlickerTargets.push({
        mat: this.flickerMats[i],
        mode: i % 3 === 0 ? "broken_neon" : "fluorescent_hum",
        seed: 1.7 + i * 2.3,
        baseEmissive: 0.44,
        baseBounceOpacity: 0.12,
      });
    }
    for (let i = 0; i < this.beaconMats.length; i++) {
      this.mallFlickerTargets.push({
        mat: this.beaconMats[i],
        mode: "exit_pulse",
        seed: 0.9 + i * 1.4,
        baseEmissive: 0.42,
        baseBounceOpacity: 0.14,
      });
    }
    this.wave12 = buildWave12Expansion(this.group);
    this.wave13Group.name = "Wave13Root";
    scene.add(this.wave13Group);
    this.wave13 = createWave13UndergroundWorld(this.wave13Group);
    this.propsReady = Promise.all([w5.propsReady, this.wave12.ready, this.wave13.ready]).then(([a, b, c]) => a + b + c);
    this.buildStaticContactShadows();
    // Collect direct indoor-core children of this.group (excluding exteriorChunks, lights, and Wave12 groups)
    const chunkGroups = new Set<THREE.Object3D>(this.exteriorChunks.map((c) => c.group));
    chunkGroups.add(this.wave12.interiorGroup);
    chunkGroups.add(this.wave12.exteriorGroup);
    for (const child of this.group.children) {
      if (chunkGroups.has(child)) continue;
      if ((child as THREE.Light).isLight) continue;
      this.indoorCoreObjects.push(child);
    }
  }

  private makePBRMat(
    preset: Parameters<typeof getPBRTextures>[0],
    rx: number,
    ry: number,
    opts: {
      color?: number;
      metalness?: number;
      roughness?: number;
      envMapIntensity?: number;
      clearcoat?: number;
      clearcoatRoughness?: number;
      side?: THREE.Side;
    } = {}
  ): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
    const tex = getPBRTextures(preset, rx, ry);
    const base = {
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.roughnessMap,
      aoMap: tex.aoMap,
      aoMapIntensity: 0.9,
      color: opts.color ?? 0xffffff,
      metalness: opts.metalness ?? 0.08,
      roughness: opts.roughness ?? 1.0,
      envMapIntensity: opts.envMapIntensity ?? 1.15,
      side: opts.side ?? THREE.FrontSide
    };
    const mat = (opts.clearcoat !== undefined)
      ? new THREE.MeshPhysicalMaterial({
          ...base,
          clearcoat: opts.clearcoat,
          clearcoatRoughness: opts.clearcoatRoughness ?? 0.14,
          clearcoatRoughnessMap: tex.roughnessMap,
        })
      : new THREE.MeshStandardMaterial(base);
    if (preset === "terrazzo" || preset === "medievalStone" || preset === "concreteShelter" || preset === "snowPlaster") {
      applySPOMRelief(mat, preset === "terrazzo" ? 0.026 : 0.038, this.isMobile ? 3 : 6, this.isMobile, preset === "terrazzo");
    }
    return mat;
  }

  private makeAlphaGlassMat(tint = 0xcfe8ff, opacity = 0.28): THREE.MeshStandardMaterial {
    // STRICTLY NO transmission — alpha-blended reflective glass for 60 FPS mobile!
    const tex = getPBRTextures("snowPlaster", 2, 2);
    return new THREE.MeshStandardMaterial({
      color: tint,
      transparent: true,
      opacity,
      roughness: 0.12,
      metalness: 0.18,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.08, 0.08),
      roughnessMap: tex.roughnessMap,
      aoMap: tex.aoMap,
      aoMapIntensity: 0.3,
      envMapIntensity: 1.7,
      depthWrite: false,
      side: THREE.DoubleSide
    });
  }

  private buildAtriumAndBalcony(): void {
    const terrazzoMat = this.makePBRMat("terrazzo", 10, 10, {
      metalness: 0.10,
      roughness: 0.92,
      clearcoat: 0.58,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.12
    });
    const plasterMat = this.makePBRMat("snowPlaster", 8, 2, {
      color: 0x767d88,
      roughness: 0.93,
      envMapIntensity: 0.66
    });
    const woodMat = this.makePBRMat("darkWood", 4, 2, {
      roughness: 0.85,
      envMapIntensity: 1.0
    });
    const chromeMat = this.makePBRMat("gunmetal", 2, 2, {
      color: 0x9aa4b2,
      metalness: 0.92,
      roughness: 0.28,
      envMapIntensity: 1.65
    });
    const darkMetalMat = this.makePBRMat("gunmetal", 3, 2, {
      color: 0x3a404c,
      metalness: 0.78,
      roughness: 0.55,
      envMapIntensity: 1.2
    });
    const glassMat = this.makeAlphaGlassMat(0xd6ecff, 0.26);

    // EG Circular Rotunda Floor
    const floorGeo = ensureUV2(new THREE.CylinderGeometry(ATRIUM_RADIUS + 1.5, ATRIUM_RADIUS + 1.5, 0.4, 48));
    const floor = new THREE.Mesh(floorGeo, terrazzoMat);
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // Decorative compass/holiday inlay ring on terrazzo floor
    const inlayGeo = ensureUV2(new THREE.RingGeometry(6.8, 7.6, 32));
    inlayGeo.rotateX(-Math.PI / 2);
    const goldMat = this.makePBRMat("gunmetal", 2, 2, {
      color: 0xe5b95c,
      metalness: 0.88,
      roughness: 0.3,
      envMapIntensity: 1.5
    });
    const inlay = new THREE.Mesh(inlayGeo, goldMat);
    inlay.position.y = 0.015;
    inlay.receiveShadow = true;
    this.group.add(inlay);

    // OG1 Curved Gallery Balcony (Ring from r=16.5 to r=26.5 at y=5.5) with Wave-39 REAL OPEN STAIRWELL WELLS above STAIR_RAMPS!
    // Normalize ExtrudeGeometry world-meter UVs to match EG terrazzo texel density (1 UV = 55m with repeat 10x10)
    const balconyShape = new THREE.Shape();
    balconyShape.absarc(0, 0, ATRIUM_RADIUS + 0.6, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, BALCONY_INNER_RADIUS, 0, Math.PI * 2, true);
    balconyShape.holes.push(hole);
    for (const ramp of STAIR_RAMPS) {
      // Cut open stairwell well right over the ascending wooden stairs so top opens cleanly onto OG1 terrazzo!
      const a0 = ramp.angle - ramp.arcHalf - 0.04;
      const a1 = ramp.angle + ramp.arcHalf - 0.05;
      const rIn = ramp.rMin - 0.25;
      const rOut = ramp.rMax + 0.25;
      const well = new THREE.Path();
      const segs = 12;
      well.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      for (let k = 1; k <= segs; k++) {
        const a = a0 + (a1 - a0) * (k / segs);
        well.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
      }
      for (let k = segs; k >= 0; k--) {
        const a = a0 + (a1 - a0) * (k / segs);
        well.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
      }
      well.closePath();
      balconyShape.holes.push(well);
    }
    const balconyGeo = new THREE.ExtrudeGeometry(balconyShape, { depth: 0.45, bevelEnabled: false, curveSegments: 40 });
    balconyGeo.rotateX(Math.PI / 2);
    balconyGeo.computeVertexNormals();
    {
      const posAttr = balconyGeo.getAttribute("position");
      const normAttr = balconyGeo.getAttribute("normal");
      const uvArr = new Float32Array(posAttr.count * 2);
      const span = (ATRIUM_RADIUS + 1.5) * 2; // 55m — exact match to EG rotunda floorGeo
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);
        const ny = Math.abs(normAttr.getY(i));
        if (ny > 0.5) {
          uvArr[i * 2] = vx / span + 0.5;
          uvArr[i * 2 + 1] = vz / span + 0.5;
        } else {
          uvArr[i * 2] = (Math.atan2(vz, vx) / (Math.PI * 2) + 0.5) * 2.5;
          uvArr[i * 2 + 1] = vy / 5.5;
        }
      }
      balconyGeo.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
      ensureUV2(balconyGeo);
    }
    const balcony = new THREE.Mesh(balconyGeo, terrazzoMat);
    balcony.position.y = OG1_HEIGHT;
    balcony.receiveShadow = true;
    this.group.add(balcony);

    // Wave 9 Lookdev: Darkened under-balcony soffit (~30% darker toward #1A1E28 for architectural depth)
    const soffitMat = this.makePBRMat("snowPlaster", 8, 2, {
      color: 0x353b48,
      roughness: 0.94,
      envMapIntensity: 0.42
    });
    // Wave 39: Soffit uses the exact same balconyShape so stairwell wells are 100% open underneath too!
    const soffitGeo = ensureUV2(new THREE.ShapeGeometry(balconyShape, 40));
    soffitGeo.rotateX(Math.PI / 2);
    soffitMat.side = THREE.DoubleSide;
    const soffit = new THREE.Mesh(soffitGeo, soffitMat);
    soffit.position.y = OG1_HEIGHT - 0.46;
    this.group.add(soffit);

    // Wave 9 Lookdev: Architectural dark contact-AO trim along OG1 balcony border & outer wall-floor seam
    const contactAoTrimMat = new THREE.MeshStandardMaterial({
      color: 0x121620,
      roughness: 0.85,
      metalness: 0.08,
      envMapIntensity: 0.35
    });
    const og1InnerBorderTop = new THREE.Mesh(
      new THREE.TorusGeometry(BALCONY_INNER_RADIUS + 0.08, 0.075, 4, 24),
      contactAoTrimMat
    );
    og1InnerBorderTop.rotation.x = Math.PI / 2;
    og1InnerBorderTop.position.y = OG1_HEIGHT + 0.03;
    this.group.add(og1InnerBorderTop);

    const og1OuterSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(ATRIUM_RADIUS - 0.06, ATRIUM_RADIUS - 0.06, 0.22, 48, 1, true),
      contactAoTrimMat
    );
    og1OuterSkirt.position.y = OG1_HEIGHT + 0.11;
    this.group.add(og1OuterSkirt);

    // Wave 39: Segmented OG1 glass balustrade & chrome handrail leaving wide open doorways at both Escalator Landings (NE -45° & SW +135°)!
    const gapHalf = 0.15; // ~5m clear doorway opening per escalator pair
    const arcSpans: [number, number][] = [
      [-Math.PI / 4 + gapHalf, (3 * Math.PI) / 4 - gapHalf],
      [(3 * Math.PI) / 4 + gapHalf, (7 * Math.PI) / 4 - gapHalf],
    ];
    for (const [startA, endA] of arcSpans) {
      const len = endA - startA;
      // Note: CylinderGeometry theta=0 is +Z, theta increases toward +X -> world angle atan2(z, x) = PI/2 - theta
      const cylStart = Math.PI / 2 - endA;
      const railGlassGeo = ensureUV2(
        new THREE.CylinderGeometry(BALCONY_INNER_RADIUS + 0.15, BALCONY_INNER_RADIUS + 0.15, 1.1, 20, 1, true, cylStart, len)
      );
      const railGlass = new THREE.Mesh(railGlassGeo, glassMat);
      railGlass.position.y = OG1_HEIGHT + 0.55;
      this.group.add(railGlass);

      const railTopGeo = ensureUV2(new THREE.TorusGeometry(BALCONY_INNER_RADIUS + 0.15, 0.075, 4, 20, len));
      railTopGeo.rotateX(Math.PI / 2);
      const railTop = new THREE.Mesh(railTopGeo, chromeMat);
      railTop.rotation.y = -startA;
      railTop.position.y = OG1_HEIGHT + 1.12;
      this.group.add(railTop);
    }

    // Wave 39: Well-lit OG1 Escalator Landing Bridges seamlessly merging top of both Twin Escalators into OG1 gallery
    const landingTrimMat = new THREE.MeshStandardMaterial({
      color: 0xe8b864,
      emissive: 0xe8a84a,
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.72,
    });
    for (const esc of ESCALATOR_RAMPS) {
      const landingGroup = new THREE.Group();
      const lr = BALCONY_INNER_RADIUS + 0.35;
      landingGroup.position.set(Math.cos(esc.angle) * lr, OG1_HEIGHT - 0.14, Math.sin(esc.angle) * lr);
      landingGroup.rotation.y = -esc.angle + Math.PI / 2;
      const bridgeSlab = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(4.4, 0.32, 3.6)), terrazzoMat);
      bridgeSlab.receiveShadow = true;
      landingGroup.add(bridgeSlab);
      const goldThreshold = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.05, 0.22), landingTrimMat);
      goldThreshold.position.set(0, 0.17, 1.55);
      landingGroup.add(goldThreshold);
      // Warm portal side posts framing the open OG1 escalator arrival
      for (const side of [-2.05, 2.05]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.18, 8), chromeMat);
        post.position.set(side, 0.74, 1.45);
        landingGroup.add(post);
      }
      this.group.add(landingGroup);
    }

    // Outer circular wall segments (leaving wide open arches for the 5 radial wings)
    const wingAngles = WINGS.filter(w => w.id !== "atrium").map(w => w.angleRad);
    const wallSegments = 24;
    const segArc = (Math.PI * 2) / wallSegments;
    const colMatrices: THREE.Matrix4[] = [];
    const shortWallMats: THREE.Matrix4[] = [];
    const shortWallSegs: number[] = [];
    const tallWallMats: THREE.Matrix4[] = [];
    const og1WalkableSegs = new Set(WALKABLE_SHOPS.filter(s => s.floor === "OG1").map(s => s.wallSegIndex));
    const egWalkableSegs = new Set(WALKABLE_SHOPS.filter(s => s.floor === "EG").map(s => s.wallSegIndex));
    const dummy = new THREE.Object3D();

    for (let i = 0; i < wallSegments; i++) {
      const midAngle = i * segArc;
      // Check if this segment overlaps a wing doorway
      const nearWing = wingAngles.some(wa => {
        let diff = Math.abs(Math.atan2(Math.sin(midAngle - wa), Math.cos(midAngle - wa)));
        return diff < 0.32;
      });

      // Column at every segment edge (instanced!)
      const colAngle = i * segArc - segArc * 0.5;
      dummy.position.set(Math.cos(colAngle) * (ATRIUM_RADIUS - 0.5), 6.2, Math.sin(colAngle) * (ATRIUM_RADIUS - 0.5));
      dummy.rotation.set(0, -colAngle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      colMatrices.push(dummy.matrix.clone());

      // Upper fascia wall (Wave 31: lift fascia to y=11.8 on OG1 walkable shop bays so 3.2m open sliding-glass doorway + backlit sign are 100% unobstructed!)
      const wallY = nearWing ? (og1WalkableSegs.has(i) ? 11.8 : 10.2) : 6.1;
      dummy.position.set(Math.cos(midAngle) * ATRIUM_RADIUS, wallY, Math.sin(midAngle) * ATRIUM_RADIUS);
      dummy.rotation.set(0, -midAngle + Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      if (nearWing) { shortWallMats.push(dummy.matrix.clone()); shortWallSegs.push(i); }
      else tallWallMats.push(dummy.matrix.clone());
    }
    const wallSegW = 2 * ATRIUM_RADIUS * Math.sin(segArc * 0.5) + 0.3;
    if (shortWallMats.length > 0) {
      const shortInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(wallSegW, 4.2, 0.9)), plasterMat, shortWallMats.length);
      shortWallMats.forEach((m, idx) => shortInst.setMatrixAt(idx, m));
      shortInst.instanceMatrix.needsUpdate = true;
      shortInst.receiveShadow = true;
      this.group.add(shortInst);
    }
    if (tallWallMats.length > 0) {
      const tallInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(wallSegW, 12.2, 0.9)), plasterMat, tallWallMats.length);
      tallWallMats.forEach((m, idx) => tallInst.setMatrixAt(idx, m));
      tallInst.instanceMatrix.needsUpdate = true;
      tallInst.receiveShadow = true;
      this.group.add(tallInst);

      // Wave 24 Anti-Plastic Rule #1: Recessed dark brushed-aluminum storefront mullions + stocked Christmas shop display windows on Atrium EG & OG1 bays (+2 DC total!)
      const mullionMat = new THREE.MeshStandardMaterial({
        color: 0x1a202a,
        roughness: 0.36,
        metalness: 0.78,
        envMapIntensity: 1.25,
      });
      const frameParts: THREE.BufferGeometry[] = [];
      const fw = Math.min(wallSegW - 1.2, 7.6);
      const fh = 3.45;
      const fd = 0.28;
      const topBar = new THREE.BoxGeometry(fw, 0.16, fd); topBar.translate(0, fh * 0.5 - 0.08, 0);
      const botBar = new THREE.BoxGeometry(fw, 0.20, fd); botBar.translate(0, -fh * 0.5 + 0.10, 0);
      const leftPost = new THREE.BoxGeometry(0.16, fh, fd); leftPost.translate(-fw * 0.5 + 0.08, 0, 0);
      const rightPost = new THREE.BoxGeometry(0.16, fh, fd); rightPost.translate(fw * 0.5 - 0.08, 0, 0);
      const mulL = new THREE.BoxGeometry(0.10, fh - 0.32, fd * 0.85); mulL.translate(-fw * 0.17, 0, 0.02);
      const mulR = new THREE.BoxGeometry(0.10, fh - 0.32, fd * 0.85); mulR.translate(fw * 0.17, 0, 0.02);
      frameParts.push(topBar, botBar, leftPost, rightPost, mulL, mulR);
      const fPos: number[] = [], fNorm: number[] = [], fUv: number[] = [];
      for (const fp of frameParts) {
        const ng = fp.index ? fp.toNonIndexed() : fp;
        const pa = ng.attributes.position, na = ng.attributes.normal, ua = ng.attributes.uv;
        for (let k = 0; k < pa.count; k++) {
          fPos.push(pa.getX(k), pa.getY(k), pa.getZ(k));
          fNorm.push(na.getX(k), na.getY(k), na.getZ(k));
          fUv.push(ua ? ua.getX(k) : 0, ua ? ua.getY(k) : 0);
        }
        if (ng !== fp) ng.dispose();
        fp.dispose();
      }
      const frameGeo = new THREE.BufferGeometry();
      frameGeo.setAttribute("position", new THREE.Float32BufferAttribute(fPos, 3));
      frameGeo.setAttribute("normal", new THREE.Float32BufferAttribute(fNorm, 3));
      frameGeo.setAttribute("uv", new THREE.Float32BufferAttribute(fUv, 2));
      ensureUV2(frameGeo);

      // Wave 30 (Nora Veto #3): 6-Shop Distinct Lit Storefront Interior Atlas (2x3, 1024x1024) merged into 1 single DrawCall!
      // Tile 0: WINTER HARDWARE | 1: ALPEN SPORT | 2: TOY EMPORIUM | 3: HOLIDAY PHARMACY | 4: BUTCHER & DELI | 5: NORDIC FASHION
      const shopTileForAngle = (ang: number): number => {
        const twoPi = Math.PI * 2;
        const normA = ((ang % twoPi) + twoPi) % twoPi;
        let bestId = "hardware";
        let bestDist = Infinity;
        for (const s of MALL_SHOPS) {
          const sNorm = ((s.angle % twoPi) + twoPi) % twoPi;
          const d = Math.abs(Math.atan2(Math.sin(normA - sNorm), Math.cos(normA - sNorm)));
          if (d < bestDist) {
            bestDist = d;
            bestId = s.id;
          }
        }
        switch (bestId) {
          case "hardware": return 0;
          case "sports": return 1;
          case "toys": return 2;
          case "pharmacy": return 3;
          case "deli":
          case "food": return 4;
          case "fashion": return 5;
          case "tech": return 1;
          default: return 0;
        }
      };

      const atlasTex = getStorefrontInteriorAtlasTexture();
      const bayGlassMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: atlasTex,
        emissive: 0xffffff,
        emissiveMap: atlasTex,
        emissiveIntensity: 1.18,
        roughness: 0.20,
        metalness: 0.08,
        envMapIntensity: 1.25,
        side: THREE.DoubleSide,
      });

      const bayCount = tallWallMats.length * 2 + shortWallMats.length;
      const frameInst = new THREE.InstancedMesh(frameGeo, mullionMat, bayCount);
      const gPos: number[] = [];
      const gNorm: number[] = [];
      const gUv: number[] = [];
      const gIdx: number[] = [];
      let gVertCount = 0;

      const pushBayQuad = (
        cx: number,
        cy: number,
        cz: number,
        quat: THREE.Quaternion,
        qw: number,
        qh: number,
        tileIdx: number
      ) => {
        const col = tileIdx % 2;
        const row = Math.floor(tileIdx / 2); // 0 = top row, 2 = bottom row
        const padU = 0.006;
        const padV = 0.006;
        const u0 = col * 0.5 + padU;
        const u1 = (col + 1) * 0.5 - padU;
        // Canvas row 0 is top -> WebGL V = 1.0 - row/3
        const vTop = 1.0 - row / 3 - padV;
        const vBot = 1.0 - (row + 1) / 3 + padV;

        const hw = qw * 0.5;
        const hh = qh * 0.5;
        // Local quad facing inward (-Z after wall rotation, matching bayGlassGeo.rotateY(Math.PI))
        const localCorners = [
          new THREE.Vector3(hw, -hh, 0),
          new THREE.Vector3(-hw, -hh, 0),
          new THREE.Vector3(-hw, hh, 0),
          new THREE.Vector3(hw, hh, 0),
        ];
        const nVec = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
        const baseV = gVertCount;
        for (const lc of localCorners) {
          lc.applyQuaternion(quat);
          gPos.push(cx + lc.x, cy + lc.y, cz + lc.z);
          gNorm.push(nVec.x, nVec.y, nVec.z);
        }
        gUv.push(u0, vBot, u1, vBot, u1, vTop, u0, vTop);
        gIdx.push(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
        gVertCount += 4;
      };

      const gw = fw - 0.28;
      const gh = fh - 0.30;
      let bi = 0;
      const tmpPos = new THREE.Vector3();
      const tmpQuat = new THREE.Quaternion();
      const tmpScale = new THREE.Vector3();
      const inward = new THREE.Vector3();
      const egLitCenters: { x: number; z: number; angle: number }[] = [];

      for (let idx = 0; idx < tallWallMats.length; idx++) {
        tallWallMats[idx].decompose(tmpPos, tmpQuat, tmpScale);
        inward.set(-tmpPos.x, 0, -tmpPos.z).normalize();
        const ang = Math.atan2(tmpPos.z, tmpPos.x);
        const tile = shopTileForAngle(ang);
        egLitCenters.push({ x: tmpPos.x + inward.x * 2.4, z: tmpPos.z + inward.z * 2.4, angle: ang });
        for (const levelY of [2.15, OG1_HEIGHT + 2.15]) {
          dummy.position.set(tmpPos.x + inward.x * 0.50, levelY, tmpPos.z + inward.z * 0.50);
          dummy.quaternion.copy(tmpQuat);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          frameInst.setMatrixAt(bi, dummy.matrix);

          pushBayQuad(
            tmpPos.x + inward.x * 0.46,
            levelY,
            tmpPos.z + inward.z * 0.46,
            tmpQuat,
            gw,
            gh,
            tile
          );
          bi++;
        }
      }
      for (let idx = 0; idx < shortWallMats.length; idx++) {
        const segIdx = shortWallSegs[idx];
        shortWallMats[idx].decompose(tmpPos, tmpQuat, tmpScale);
        inward.set(-tmpPos.x, 0, -tmpPos.z).normalize();
        const ang = Math.atan2(tmpPos.z, tmpPos.x);
        const tile = shopTileForAngle(ang);
        egLitCenters.push({ x: tmpPos.x + inward.x * 2.6, z: tmpPos.z + inward.z * 2.6, angle: ang });
        if (!og1WalkableSegs.has(segIdx)) {
          const levelY = OG1_HEIGHT + 2.15;
          dummy.position.set(tmpPos.x + inward.x * 0.50, levelY, tmpPos.z + inward.z * 0.50);
          dummy.quaternion.copy(tmpQuat);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          frameInst.setMatrixAt(bi, dummy.matrix);

          pushBayQuad(
            tmpPos.x + inward.x * 0.46,
            levelY,
            tmpPos.z + inward.z * 0.46,
            tmpQuat,
            gw,
            gh,
            tile
          );
          bi++;
        } else {
          dummy.position.set(0, -100, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          frameInst.setMatrixAt(bi++, dummy.matrix);
        }

        // Wave 30 (Kill Pitch-Black EG Under-Balcony Void): Warm backlit EG side-showcase vitrine flanking wing portal edges (skip on EG walkable shop doorways!)
        if (!egWalkableSegs.has(segIdx)) {
          const tang = new THREE.Vector3(-inward.z, 0, inward.x);
          pushBayQuad(
            tmpPos.x + inward.x * 0.52 + tang.x * (gw * 0.42),
            2.15,
            tmpPos.z + inward.z * 0.52 + tang.z * (gw * 0.42),
            tmpQuat,
            1.45,
            3.15,
            (tile + 1) % 6
          );
          pushBayQuad(
            tmpPos.x + inward.x * 0.52 - tang.x * (gw * 0.42),
            2.15,
            tmpPos.z + inward.z * 0.52 - tang.z * (gw * 0.42),
            tmpQuat,
            1.45,
            3.15,
            tile
          );
        }
      }

      const mergedGlassGeo = new THREE.BufferGeometry();
      mergedGlassGeo.setAttribute("position", new THREE.Float32BufferAttribute(gPos, 3));
      mergedGlassGeo.setAttribute("normal", new THREE.Float32BufferAttribute(gNorm, 3));
      mergedGlassGeo.setAttribute("uv", new THREE.Float32BufferAttribute(gUv, 2));
      mergedGlassGeo.setIndex(gIdx);
      ensureUV2(mergedGlassGeo);
      const glassMesh = new THREE.Mesh(mergedGlassGeo, bayGlassMat);
      glassMesh.name = "wave30_6shop_storefront_interiors";

      // Wave 30 (Kill Pitch-Black EG Under-Balcony Void): Warm recessed under-balcony soffit cove light strips (+1 DC) & EG floor warm bounce spill (+1 DC)
      const coveMat = new THREE.MeshStandardMaterial({
        color: 0xffe4b8,
        emissive: 0xffc97a,
        emissiveIntensity: 1.45,
        roughness: 0.25,
        metalness: 0.05,
      });
      const coveGeo = new THREE.BoxGeometry(5.6, 0.14, 0.34);
      const coveInst = new THREE.InstancedMesh(coveGeo, coveMat, egLitCenters.length);
      coveInst.name = "wave30_eg_under_balcony_cove_lights";

      const spillMat = new THREE.MeshBasicMaterial({
        map: getFlareFloorBounceTexture(),
        color: 0xffcc7e,
        opacity: 0.26,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const spillGeo = new THREE.PlaneGeometry(7.2, 7.2);
      spillGeo.rotateX(-Math.PI / 2);
      const spillInst = new THREE.InstancedMesh(spillGeo, spillMat, egLitCenters.length);
      spillInst.name = "wave30_eg_perimeter_bounce_spill";

      egLitCenters.forEach((c, idx) => {
        const rx = Math.cos(c.angle) * (ATRIUM_RADIUS - 3.2);
        const rz = Math.sin(c.angle) * (ATRIUM_RADIUS - 3.2);
        dummy.position.set(rx, OG1_HEIGHT - 0.16, rz);
        dummy.rotation.set(0, -c.angle + Math.PI / 2, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        coveInst.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(c.x, 0.024, c.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        spillInst.setMatrixAt(idx, dummy.matrix);
      });
      coveInst.instanceMatrix.needsUpdate = true;
      spillInst.instanceMatrix.needsUpdate = true;

      frameInst.instanceMatrix.needsUpdate = true;
      this.group.add(frameInst, glassMesh, coveInst, spillInst);
    }

    // Instanced rotunda pillars (1 DrawCall!)
    const pillarGeo = ensureUV2(new THREE.CylinderGeometry(0.45, 0.52, 12.4, 10));
    const pillarInst = new THREE.InstancedMesh(pillarGeo, plasterMat, colMatrices.length);
    colMatrices.forEach((m, idx) => pillarInst.setMatrixAt(idx, m));
    pillarInst.castShadow = true;
    pillarInst.receiveShadow = true;
    this.group.add(pillarInst);

    // Wave 32 (Nora Fix #3): Architectural Cornice Molding + Recessed Warm Downlight Ring along OG1 Upper Concrete Band (+2 DC instanced!)
    {
      const corniceMat = new THREE.MeshStandardMaterial({
        color: 0x252c38,
        roughness: 0.42,
        metalness: 0.68,
        envMapIntensity: 1.15,
      });
      const corniceGeo = ensureUV2(new THREE.BoxGeometry(wallSegW - 0.15, 0.34, 0.52));
      const corniceInst = new THREE.InstancedMesh(corniceGeo, corniceMat, wallSegments * 2);
      corniceInst.name = "wave32_og1_upper_cornice_molding";
      const downlightMat = new THREE.MeshStandardMaterial({
        color: 0xfff3dc,
        emissive: 0xffd28c,
        emissiveIntensity: 0.85,
        roughness: 0.25,
      });
      const downlightGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.06, 6);
      const downlightInst = new THREE.InstancedMesh(downlightGeo, downlightMat, wallSegments * 2);
      downlightInst.name = "wave32_og1_upper_downlight_ring";
      let ci = 0;
      let di = 0;
      for (let i = 0; i < wallSegments; i++) {
        const midA = i * segArc;
        for (const cy of [10.45, 11.75]) {
          dummy.position.set(Math.cos(midA) * (ATRIUM_RADIUS - 0.48), cy, Math.sin(midA) * (ATRIUM_RADIUS - 0.48));
          dummy.rotation.set(0, -midA + Math.PI / 2, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          corniceInst.setMatrixAt(ci++, dummy.matrix);
        }
        for (const off of [-0.28, 0.28]) {
          const da = midA + off * segArc;
          dummy.position.set(Math.cos(da) * (ATRIUM_RADIUS - 0.82), 10.30, Math.sin(da) * (ATRIUM_RADIUS - 0.82));
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          downlightInst.setMatrixAt(di++, dummy.matrix);
        }
      }
      corniceInst.instanceMatrix.needsUpdate = true;
      downlightInst.instanceMatrix.needsUpdate = true;
      this.group.add(corniceInst, downlightInst);
    }

    // === WAVE 29: Architectural Micro-Detail & DR4 Blackest-Friday Outbreak Storytelling ===
    {
      // 1. Chamfered Dark-Steel Column Capitals & Base Plinth Rings (+1 DC InstancedMesh — zero flat 90° column seams!)
      const capMat = new THREE.MeshStandardMaterial({
        color: 0x1c222d,
        roughness: 0.34,
        metalness: 0.82,
        envMapIntensity: 1.35,
      });
      const collarA = new THREE.CylinderGeometry(0.62, 0.70, 0.22, 6);
      collarA.translate(0, 0.11, 0);
      const collarB = new THREE.CylinderGeometry(0.75, 0.79, 0.10, 6);
      collarB.translate(0, -0.05, 0);
      const cPos: number[] = [], cNorm: number[] = [], cUv: number[] = [];
      for (const part of [collarA, collarB]) {
        const ng = part.index ? part.toNonIndexed() : part;
        const pa = ng.attributes.position, na = ng.attributes.normal, ua = ng.attributes.uv;
        for (let k = 0; k < pa.count; k++) {
          cPos.push(pa.getX(k), pa.getY(k), pa.getZ(k));
          cNorm.push(na.getX(k), na.getY(k), na.getZ(k));
          cUv.push(ua ? ua.getX(k) : 0, ua ? ua.getY(k) : 0);
        }
        if (ng !== part) ng.dispose();
        part.dispose();
      }
      const capGeo = new THREE.BufferGeometry();
      capGeo.setAttribute("position", new THREE.Float32BufferAttribute(cPos, 3));
      capGeo.setAttribute("normal", new THREE.Float32BufferAttribute(cNorm, 3));
      capGeo.setAttribute("uv", new THREE.Float32BufferAttribute(cUv, 2));
      ensureUV2(capGeo);

      const capInst = new THREE.InstancedMesh(capGeo, capMat, colMatrices.length * 4);
      capInst.name = "wave29_column_capitals_plinths";
      const cP = new THREE.Vector3(), cQ = new THREE.Quaternion(), cS = new THREE.Vector3();
      const cDum = new THREE.Object3D();
      let ci = 0;
      for (let idx = 0; idx < colMatrices.length; idx++) {
        colMatrices[idx].decompose(cP, cQ, cS);
        // EG base plinth, EG under-soffit capital, OG1 base plinth, OG1 top capital
        const rings: [number, number][] = [
          [0.10, 1],
          [OG1_HEIGHT - 0.56, -1],
          [OG1_HEIGHT + 0.10, 1],
          [11.78, -1],
        ];
        for (const [ry, flipY] of rings) {
          cDum.position.set(cP.x, ry, cP.z);
          cDum.rotation.set(0, 0, 0);
          cDum.scale.set(1, flipY, 1);
          cDum.updateMatrix();
          capInst.setMatrixAt(ci++, cDum.matrix);
        }
      }
      capInst.instanceMatrix.needsUpdate = true;
      this.group.add(capInst);

      // 2. Suspended Illuminated Mall Zone Wayfinding Signs (+1 DC InstancedMesh — hung on twin steel rods from soffit!)
      const wfTex = getMallWayfindingSignTexture();
      const wfMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: wfTex,
        emissive: 0xffe4b2,
        emissiveMap: wfTex,
        emissiveIntensity: 0.92,
        roughness: 0.30,
        metalness: 0.45,
        envMapIntensity: 1.25,
      });
      const wfParts: { geo: THREE.BufferGeometry; mapFace: boolean }[] = [];
      const housing = new THREE.BoxGeometry(3.45, 0.86, 0.14);
      const rodL = new THREE.CylinderGeometry(0.022, 0.022, 0.95, 6);
      rodL.translate(-1.35, 0.90, 0);
      const rodR = new THREE.CylinderGeometry(0.022, 0.022, 0.95, 6);
      rodR.translate(1.35, 0.90, 0);
      const frontFace = new THREE.PlaneGeometry(3.36, 0.78);
      frontFace.translate(0, 0, 0.074);
      const backFace = new THREE.PlaneGeometry(3.36, 0.78);
      backFace.rotateY(Math.PI);
      backFace.translate(0, 0, -0.074);
      wfParts.push(
        { geo: housing, mapFace: false },
        { geo: rodL, mapFace: false },
        { geo: rodR, mapFace: false },
        { geo: frontFace, mapFace: true },
        { geo: backFace, mapFace: true }
      );
      const wPos: number[] = [], wNorm: number[] = [], wUv: number[] = [];
      for (const wp of wfParts) {
        const ng = wp.geo.index ? wp.geo.toNonIndexed() : wp.geo;
        const pa = ng.attributes.position, na = ng.attributes.normal, ua = ng.attributes.uv;
        for (let k = 0; k < pa.count; k++) {
          wPos.push(pa.getX(k), pa.getY(k), pa.getZ(k));
          wNorm.push(na.getX(k), na.getY(k), na.getZ(k));
          if (wp.mapFace && ua) wUv.push(ua.getX(k), ua.getY(k));
          else wUv.push(0.01, 0.01); // dark brushed-steel corner pixel
        }
        if (ng !== wp.geo) ng.dispose();
        wp.geo.dispose();
      }
      const wfGeo = new THREE.BufferGeometry();
      wfGeo.setAttribute("position", new THREE.Float32BufferAttribute(wPos, 3));
      wfGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wNorm, 3));
      wfGeo.setAttribute("uv", new THREE.Float32BufferAttribute(wUv, 2));
      ensureUV2(wfGeo);

      const wfSpecs: [number, number, number][] = [];
      // 6 suspended under OG1 soffit around EG perimeter walkway
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI * 2) / 6 + 0.26;
        wfSpecs.push([ang, 18.8, OG1_HEIGHT - 1.05]);
      }
      // Wave 30 (Nora Veto #3): Raise 4 OG1 wayfinding signs cleanly ABOVE shop fascia signs (y=11.05 vs signs y=9.45) on column axes so ALPEN SPORT & every shop sign is 100% unobstructed!
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI * 2) / 4;
        wfSpecs.push([ang, 20.4, OG1_HEIGHT + 5.05]);
      }
      const wfInst = new THREE.InstancedMesh(wfGeo, wfMat, wfSpecs.length);
      wfInst.name = "wave29_mall_wayfinding_signs";
      wfSpecs.forEach(([ang, rad, sy], idx) => {
        cDum.position.set(Math.cos(ang) * rad, sy, Math.sin(ang) * rad);
        cDum.rotation.set(0, -ang + Math.PI * 0.5, 0);
        cDum.scale.set(1, 1, 1);
        cDum.updateMatrix();
        wfInst.setMatrixAt(idx, cDum.matrix);
      });
      wfInst.instanceMatrix.needsUpdate = true;
      this.group.add(wfInst);

      // 3. Scattered Blackest-Friday Outbreak Floor Debris (+1 DC InstancedMesh — flyers, broken glass, pine needles, scuffs!)
      const debrisTex = getOutbreakFloorDebrisTexture();
      const debrisMat = new THREE.MeshStandardMaterial({
        map: debrisTex,
        color: 0xffffff,
        roughness: 0.34,
        metalness: 0.14,
        envMapIntensity: 1.45,
        transparent: true,
        alphaTest: 0.03,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const debrisGeo = ensureUV2(new THREE.PlaneGeometry(2.5, 2.5));
      debrisGeo.rotateX(-Math.PI / 2);
      const debrisCount = 64;
      const debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, debrisCount);
      debrisInst.name = "wave29_outbreak_floor_debris";
      for (let i = 0; i < debrisCount; i++) {
        const h1 = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
        const r1 = h1 - Math.floor(h1);
        const h2 = Math.sin(i * 78.233 + 4.56) * 43758.5453;
        const r2 = h2 - Math.floor(h2);
        const h3 = Math.sin(i * 39.425 + 7.89) * 43758.5453;
        const r3 = h3 - Math.floor(h3);
        const isOg1 = i >= 44;
        const ang = (i * 2.399963) + r1 * 0.42; // golden-angle organic scatter (ZERO repeating grid!)
        const rad = isOg1
          ? 17.8 + r2 * 5.6
          : (i < 14 ? 5.6 + r2 * 3.8 : 9.8 + r2 * 13.8);
        const dy = isOg1 ? OG1_HEIGHT + 0.016 : 0.016;
        const sc = 0.85 + r3 * 0.65;
        cDum.position.set(Math.cos(ang) * rad, dy, Math.sin(ang) * rad);
        cDum.rotation.set(0, r1 * Math.PI * 2, 0);
        cDum.scale.set(sc, 1, sc * (0.85 + r2 * 0.3));
        cDum.updateMatrix();
        debrisInst.setMatrixAt(i, cDum.matrix);
      }
      debrisInst.instanceMatrix.needsUpdate = true;
      this.group.add(debrisInst);

      // 4. Overturned Mall Stanchions & Velvet Crowd-Control Ropes (+1 DC InstancedMesh, vertex-colored!)
      const stParts: { geo: THREE.BufferGeometry; col: [number, number, number] }[] = [];
      const stBase = new THREE.CylinderGeometry(0.18, 0.20, 0.06, 6);
      stBase.translate(0, 0.03, 0);
      const stPole = new THREE.CylinderGeometry(0.032, 0.036, 0.94, 5);
      stPole.translate(0, 0.50, 0);
      const stFinial = new THREE.SphereGeometry(0.056, 5, 4);
      stFinial.translate(0, 1.00, 0);
      const ropeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.04, 0.88, 0),
        new THREE.Vector3(0.45, 0.52, 0.14),
        new THREE.Vector3(0.95, 0.22, -0.06),
        new THREE.Vector3(1.38, 0.04, 0.18),
      ]);
      const stRope = new THREE.TubeGeometry(ropeCurve, 8, 0.024, 5, false);
      stParts.push(
        { geo: stBase, col: [0.16, 0.18, 0.22] },
        { geo: stPole, col: [0.76, 0.60, 0.28] },
        { geo: stFinial, col: [0.85, 0.68, 0.32] },
        { geo: stRope, col: [0.58, 0.08, 0.12] }
      );
      const sPos: number[] = [], sNorm: number[] = [], sCol: number[] = [];
      for (const sp of stParts) {
        const ng = sp.geo.index ? sp.geo.toNonIndexed() : sp.geo;
        const pa = ng.attributes.position, na = ng.attributes.normal;
        for (let k = 0; k < pa.count; k++) {
          sPos.push(pa.getX(k), pa.getY(k), pa.getZ(k));
          sNorm.push(na.getX(k), na.getY(k), na.getZ(k));
          sCol.push(sp.col[0], sp.col[1], sp.col[2]);
        }
        if (ng !== sp.geo) ng.dispose();
        sp.geo.dispose();
      }
      const stGeo = new THREE.BufferGeometry();
      stGeo.setAttribute("position", new THREE.Float32BufferAttribute(sPos, 3));
      stGeo.setAttribute("normal", new THREE.Float32BufferAttribute(sNorm, 3));
      stGeo.setAttribute("color", new THREE.Float32BufferAttribute(sCol, 3));
      ensureUV2(stGeo);
      const stMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.36,
        metalness: 0.62,
        envMapIntensity: 1.25,
      });
      const stanchionSpecs: [number, number, number, number, number][] = [
        // [x, z, rotY, tiltX, tiltZ] — 7 toppled on floor + 3 tilted standing near entrance & escalators
        [8.2, 13.4, 0.55, Math.PI * 0.48, 0.12],
        [2.4, 14.5, 1.92, 0.24, -0.18],
        [-5.4, 12.8, -0.82, Math.PI * 0.49, -0.08],
        [-10.2, 9.6, 2.35, Math.PI * 0.48, 0.15],
        [10.8, 8.2, -1.45, Math.PI * 0.49, -0.10],
        [12.4, -7.8, 0.35, 0.18, 0.16],
        [10.9, -9.2, 2.75, Math.PI * 0.48, 0.05],
        [-11.6, -8.4, -2.15, Math.PI * 0.48, -0.12],
        [-13.4, -6.8, 0.85, 0.22, -0.14],
        [2.6, -15.4, 1.48, Math.PI * 0.49, 0.08],
      ];
      const stInst = new THREE.InstancedMesh(stGeo, stMat, stanchionSpecs.length);
      stInst.name = "wave29_overturned_stanchions";
      stanchionSpecs.forEach(([sx, sz, ry, tx, tz], idx) => {
        const isToppled = Math.abs(tx) > 1.0;
        cDum.position.set(sx, isToppled ? 0.19 : 0.0, sz);
        cDum.rotation.set(tx, ry, tz);
        cDum.scale.set(1, 1, 1);
        cDum.updateMatrix();
        stInst.setMatrixAt(idx, cDum.matrix);
      });
      stInst.instanceMatrix.needsUpdate = true;
      this.group.add(stInst);

      // 5. Glowing Crimson Emergency Road Flares (+3 DC: bodies+tips, floor bounce, ember sparks — 0 extra PointLights!)
      const atriumFlarePos: [number, number, number][] = [
        [6.8, 0, 12.2],
        [-7.5, 0, 11.4],
        [11.8, 0, -5.6],
        [-11.2, 0, -7.2],
        [3.2, 0, -14.8],
        [-14.6, 0, 4.4],
      ];
      const flareBodyGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.34, 8);
      flareBodyGeo.rotateZ(Math.PI * 0.48);
      const flareTipGeo = new THREE.SphereGeometry(0.048, 8, 6);
      flareTipGeo.translate(0.18, 0.018, 0);
      const flPos: number[] = [], flNorm: number[] = [];
      for (const fg of [flareBodyGeo, flareTipGeo]) {
        const ng = fg.index ? fg.toNonIndexed() : fg;
        const pa = ng.attributes.position, na = ng.attributes.normal;
        for (let k = 0; k < pa.count; k++) {
          flPos.push(pa.getX(k), pa.getY(k), pa.getZ(k));
          flNorm.push(na.getX(k), na.getY(k), na.getZ(k));
        }
        if (ng !== fg) ng.dispose();
        fg.dispose();
      }
      const flareGeo = new THREE.BufferGeometry();
      flareGeo.setAttribute("position", new THREE.Float32BufferAttribute(flPos, 3));
      flareGeo.setAttribute("normal", new THREE.Float32BufferAttribute(flNorm, 3));
      const flareMat = new THREE.MeshStandardMaterial({
        color: 0x3a1210,
        emissive: 0xd82414,
        emissiveIntensity: 1.05,
        roughness: 0.42,
        metalness: 0.08,
      });
      const flareInst = new THREE.InstancedMesh(flareGeo, flareMat, atriumFlarePos.length);
      flareInst.name = "wave29_atrium_emergency_flares";

      const flareBounceGeo = new THREE.PlaneGeometry(2.2, 2.2);
      flareBounceGeo.rotateX(-Math.PI / 2);
      const flareBounceMat = new THREE.MeshBasicMaterial({
        map: getFlareFloorBounceTexture(),
        color: 0xb81a10,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flareBounceInst = new THREE.InstancedMesh(flareBounceGeo, flareBounceMat, atriumFlarePos.length);
      flareBounceInst.name = "wave29_atrium_flare_bounces";

      atriumFlarePos.forEach(([fx, fy, fz], idx) => {
        cDum.position.set(fx, fy + 0.045, fz);
        cDum.rotation.set(0, idx * 1.15 + 0.4, 0);
        cDum.scale.set(1, 1, 1);
        cDum.updateMatrix();
        flareInst.setMatrixAt(idx, cDum.matrix);

        cDum.position.set(fx, fy + 0.022, fz);
        cDum.rotation.set(0, 0, 0);
        cDum.scale.set(1, 1, 1);
        cDum.updateMatrix();
        flareBounceInst.setMatrixAt(idx, cDum.matrix);

        // 6 drifting tiny ember sparks per flare
        for (let e = 0; e < 6; e++) {
          this.flareEmberBase.push({
            x: fx + ((e % 3) - 1) * 0.16,
            y: fy + 0.12 + e * 0.16,
            z: fz + (Math.floor(e / 3) - 0.5) * 0.16,
            phase: idx * 1.7 + e * 0.9,
            speed: 0.55 + (e % 3) * 0.25,
          });
        }
      });
      flareInst.instanceMatrix.needsUpdate = true;
      flareBounceInst.instanceMatrix.needsUpdate = true;
      this.group.add(flareInst, flareBounceInst);

      const emberPositions = new Float32Array(this.flareEmberBase.length * 3);
      for (let i = 0; i < this.flareEmberBase.length; i++) {
        emberPositions[i * 3] = this.flareEmberBase[i].x;
        emberPositions[i * 3 + 1] = this.flareEmberBase[i].y;
        emberPositions[i * 3 + 2] = this.flareEmberBase[i].z;
      }
      const emberGeo = new THREE.BufferGeometry();
      emberGeo.setAttribute("position", new THREE.BufferAttribute(emberPositions, 3));
      const emberMat = new THREE.PointsMaterial({
        color: 0xff7b36,
        map: getSoftEmberTexture(),
        size: 0.072,
        transparent: true,
        opacity: 0.88,
        alphaTest: 0.02,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.flareEmbers = new THREE.Points(emberGeo, emberMat);
      this.flareEmbers.name = "wave29_flare_embers";
      this.group.add(this.flareEmbers);
    }

    // Wave 28: Baked Architectural Corner AO Skirts (1 single InstancedMesh = +1 DC, 0 runtime AO cost!)
    {
      const aoSkirtGeo = new THREE.PlaneGeometry(1, 0.55);
      const aoSkirtMat = new THREE.MeshBasicMaterial({
        map: getCornerAOTexture(),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const aoMats: THREE.Matrix4[] = [];
      const tmpP = new THREE.Vector3();
      const tmpQ = new THREE.Quaternion();
      const tmpS = new THREE.Vector3();
      const aoDummy = new THREE.Object3D();

      // 1) Atrium perimeter walls (EG + OG1)
      const perimSegs = 24;
      const perimR = ATRIUM_RADIUS - 0.16;
      const segW = (2 * Math.PI * perimR) / perimSegs + 0.12;
      for (const floorY of [0, OG1_HEIGHT]) {
        for (let i = 0; i < perimSegs; i++) {
          const ang = (i / perimSegs) * Math.PI * 2;
          aoDummy.position.set(Math.cos(ang) * perimR, floorY + 0.275, Math.sin(ang) * perimR);
          aoDummy.rotation.set(0, -ang + Math.PI * 0.5, 0);
          aoDummy.scale.set(segW, 1, 1);
          aoDummy.updateMatrix();
          aoMats.push(aoDummy.matrix.clone());
        }
      }
      // 2) Central Tree Planter base skirt (r = 4.74)
      const planterSegs = 16;
      const planterR = 4.74;
      const pSegW = (2 * Math.PI * planterR) / planterSegs + 0.06;
      for (let i = 0; i < planterSegs; i++) {
        const ang = (i / planterSegs) * Math.PI * 2;
        aoDummy.position.set(Math.cos(ang) * planterR, 0.275, Math.sin(ang) * planterR);
        aoDummy.rotation.set(0, -ang + Math.PI * 0.5, 0);
        aoDummy.scale.set(pSegW, 1, 1);
        aoDummy.updateMatrix();
        aoMats.push(aoDummy.matrix.clone());
      }
      // 3) Atrium column bases (4-sided skirt hugging each column on EG & OG1)
      for (let idx = 0; idx < colMatrices.length; idx++) {
        colMatrices[idx].decompose(tmpP, tmpQ, tmpS);
        for (const floorY of [0, OG1_HEIGHT]) {
          for (let side = 0; side < 4; side++) {
            const sa = side * Math.PI * 0.5;
            aoDummy.position.set(tmpP.x + Math.cos(sa) * 0.54, floorY + 0.275, tmpP.z + Math.sin(sa) * 0.54);
            aoDummy.rotation.set(0, -sa + Math.PI * 0.5, 0);
            aoDummy.scale.set(1.12, 1, 1);
            aoDummy.updateMatrix();
            aoMats.push(aoDummy.matrix.clone());
          }
        }
      }
      const cornerAOInst = new THREE.InstancedMesh(aoSkirtGeo, aoSkirtMat, aoMats.length);
      cornerAOInst.name = "wave28_mall_corner_ao_skirts";
      for (let i = 0; i < aoMats.length; i++) cornerAOInst.setMatrixAt(i, aoMats[i]);
      cornerAOInst.instanceMatrix.needsUpdate = true;
      this.group.add(cornerAOInst);
    }

    // Wave 25 (Nora Veto #3): Iconic Real Megaplex Shopping-Center Steel Truss Glass Skylight Dome Overhead!
    // Springing cleanly from upper cornice y=11.8 up to apex y=19.8 so steel truss grid is clearly visible in Atrium!
    const domeGlassGeo = ensureUV2(
      new THREE.SphereGeometry(ATRIUM_RADIUS + 0.2, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.42)
    );
    const domeGlass = new THREE.Mesh(domeGlassGeo, this.makeAlphaGlassMat(0x6c96c8, 0.20));
    domeGlass.position.y = 11.4;
    domeGlass.scale.set(1, 0.32, 1);
    this.group.add(domeGlass);

    // 10 dark-steel radial arched skylight truss ribs (1 InstancedMesh = 1 DC)
    const steelTrussMat = new THREE.MeshStandardMaterial({
      color: 0x1b222e,
      roughness: 0.42,
      metalness: 0.84,
      envMapIntensity: 1.2,
    });
    const ribGeo = ensureUV2(new THREE.TorusGeometry(ATRIUM_RADIUS - 0.2, 0.30, 4, 14, Math.PI));
    const ribInst = new THREE.InstancedMesh(ribGeo, steelTrussMat, 8);
    for (let i = 0; i < 8; i++) {
      dummy.position.set(0, 11.5, 0);
      dummy.rotation.set(0, (i * Math.PI) / 8, 0);
      dummy.scale.set(1, 0.32, 1);
      dummy.updateMatrix();
      ribInst.setMatrixAt(i, dummy.matrix);
    }
    ribInst.instanceMatrix.needsUpdate = true;
    this.group.add(ribInst);

    // 3 concentric horizontal steel purlin rings locking the skylight dome truss grid together (1 DC)
    const purlinGeo = ensureUV2(new THREE.TorusGeometry(1.0, 0.022, 4, 24));
    purlinGeo.rotateX(Math.PI / 2);
    const purlinInst = new THREE.InstancedMesh(purlinGeo, steelTrussMat, 3);
    const purlinSpecs: [number, number][] = [[24.2, 12.6], [17.8, 16.2], [9.6, 18.8]];
    purlinSpecs.forEach(([pr, py], idx) => {
      dummy.position.set(0, py, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(pr, 12.0, pr);
      dummy.updateMatrix();
      purlinInst.setMatrixAt(idx, dummy.matrix);
    });
    purlinInst.instanceMatrix.needsUpdate = true;
    this.group.add(purlinInst);

    // 2 Grand Staircases / Escalators connecting EG (y=0) to OG1 (y=5.5) with glowing gold step edges & EG<->OG1 portals
    const goldEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xe8b864,
      emissive: 0xe8a84a,
      emissiveIntensity: 0.72,
      roughness: 0.28,
      metalness: 0.72,
    });
    const stepEdgeGeo = new THREE.BoxGeometry(5.1, 0.06, 0.12);
    const stepEdgeInst = new THREE.InstancedMesh(stepEdgeGeo, goldEdgeMat, STAIR_RAMPS.length * 18);
    let edgeIdx = 0;

    for (const ramp of STAIR_RAMPS) {
      const steps = 18;
      const midR = (ramp.rMin + ramp.rMax) * 0.5;
      const width = ramp.rMax - ramp.rMin - 0.4;
      const stepGeo = ensureUV2(new THREE.BoxGeometry(width, 0.36, 0.95));
      const stepInst = new THREE.InstancedMesh(stepGeo, woodMat, steps);
      for (let s = 0; s < steps; s++) {
        const t = s / (steps - 1);
        const a = ramp.angle - ramp.arcHalf + t * (ramp.arcHalf * 2);
        const y = t * OG1_HEIGHT;
        dummy.position.set(Math.cos(a) * midR, y - 0.12, Math.sin(a) * midR);
        dummy.rotation.set(0, -a, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stepInst.setMatrixAt(s, dummy.matrix);

        dummy.position.set(Math.cos(a) * midR, y + 0.07, Math.sin(a) * midR);
        dummy.updateMatrix();
        stepEdgeInst.setMatrixAt(edgeIdx++, dummy.matrix);
      }
      stepInst.receiveShadow = true;
      this.group.add(stepInst);

      // Wave 25: Removed redundant gold torus stair arches (Mila's real escalators now frame EG<->OG1, saving 4 DC!)
    }
    this.group.add(stepEdgeInst);

    // Wave 39: Removed blocking grey backWallInst behind wooden staircases!
    // Add glowing OG1 arrival threshold & open chrome side posts at the top of each wooden staircase
    for (const ramp of STAIR_RAMPS) {
      const topA = ramp.angle + ramp.arcHalf;
      const midR = (ramp.rMin + ramp.rMax) * 0.5;
      const topThreshold = new THREE.Mesh(new THREE.BoxGeometry(ramp.rMax - ramp.rMin, 0.07, 0.24), goldEdgeMat);
      topThreshold.position.set(Math.cos(topA) * midR, OG1_HEIGHT + 0.04, Math.sin(topA) * midR);
      topThreshold.rotation.set(0, -topA, 0);
      this.group.add(topThreshold);
    }

    // Raise & slim the 8 Hanging Black Friday Sale Banners (y=9.4, 2.2x2.8m) so OG1 balcony sightline is 100% unobstructed
    const bannerMat = this.makePBRMat("festiveBanner", 1, 1, {
      roughness: 0.78,
      side: THREE.FrontSide,
      envMapIntensity: 0.95
    });
    // Wave 30 (Nora Veto #3): Raise & slim -70% SALE banners to y=11.45 (h=1.65m) cleanly ABOVE all OG1 shop fascia signs (y=9.45) so ALPEN SPORT & every shop sign is 100% unobstructed!
    const bannerGeo = ensureUV2(new THREE.PlaneGeometry(1.55, 1.65));
    const bannerInst = new THREE.InstancedMesh(bannerGeo, bannerMat, 16);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const bx = Math.cos(a) * (BALCONY_INNER_RADIUS - 0.35);
      const bz = Math.sin(a) * (BALCONY_INNER_RADIUS - 0.35);
      const by = 11.45;
      // Front face (readable from atrium center)
      dummy.position.set(bx - Math.cos(a) * 0.015, by, bz - Math.sin(a) * 0.015);
      dummy.rotation.set(0, -a - Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bannerInst.setMatrixAt(i * 2, dummy.matrix);
      // Back face (readable from 2F balcony, rotated PI so text is never mirrored!)
      dummy.position.set(bx + Math.cos(a) * 0.015, by, bz + Math.sin(a) * 0.015);
      dummy.rotation.set(0, -a + Math.PI / 2, 0);
      dummy.updateMatrix();
      bannerInst.setMatrixAt(i * 2 + 1, dummy.matrix);
    }
    this.group.add(bannerInst);
  }

  private buildChristmasTreeCenterpiece(): void {
    const planterMat = this.makePBRMat("medievalStone", 4, 1, {
      color: 0xd8d0c4,
      roughness: 0.8,
      envMapIntensity: 1.0
    });

    // Circular snow-dusted planter base
    const planterGeo = ensureUV2(new THREE.CylinderGeometry(4.4, 4.7, 0.9, 24));
    const planter = new THREE.Mesh(planterGeo, planterMat);
    planter.position.y = 0.45;
    planter.receiveShadow = true;
    this.group.add(planter);

    // Snow rim cap
    const snowMat = this.makePBRMat("snowPlaster", 3, 3, {
      color: 0xf4f8ff,
      roughness: 0.65,
      envMapIntensity: 1.1
    });
    const snowRimGeo = ensureUV2(new THREE.CylinderGeometry(4.15, 4.2, 0.16, 24));
    const snowRim = new THREE.Mesh(snowRimGeo, snowMat);
    snowRim.position.y = 0.92;
    this.group.add(snowRim);

    // Wave 31: Subtle warm blooming micro-fairy halo fitted closely to Lena's sculpted 4.74m x 9.02m AAA Hero Tree (+1 DC, saves 1 DC!)
    {
      const fairyCount = 32;
      const fairyGeo = new THREE.OctahedronGeometry(0.056, 0);
      const fairyMat = new THREE.MeshStandardMaterial({
        color: 0xfff0cc,
        emissive: 0xffc65c,
        emissiveIntensity: 1.55,
        roughness: 0.22,
        metalness: 0.05,
      });
      const fairyInst = new THREE.InstancedMesh(fairyGeo, fairyMat, fairyCount);
      fairyInst.name = "wave31_tree_fairy_lights";
      const tDum = new THREE.Object3D();
      for (let i = 0; i < fairyCount; i++) {
        const t = i / (fairyCount - 1);
        const y = 1.65 + t * 7.65;
        const coneR = THREE.MathUtils.lerp(2.26, 0.24, Math.pow(t, 0.95));
        const ang = t * Math.PI * 16.0 + (i % 3) * 0.22;
        tDum.position.set(Math.cos(ang) * coneR, y, Math.sin(ang) * coneR);
        tDum.rotation.set(0, 0, 0);
        tDum.scale.setScalar(0.85 + (i % 4) * 0.12);
        tDum.updateMatrix();
        fairyInst.setMatrixAt(i, tDum.matrix);
      }
      fairyInst.instanceMatrix.needsUpdate = true;
      this.group.add(fairyInst);
      this.indoorCoreObjects.push(fairyInst);
    }

    // Wave 31 AAA Hero Christmas Tree (Lena's sculpted 9.02m GLB, 3373 Tris, 100% AO, 0 transmission, exact min_y=0.0)
    const treeLoader = new GLTFLoader();
    treeLoader.load(
      "/models/props/prop_mall_christmas_tree_aaa.glb",
      (gltf) => {
        const treeRoot = gltf.scene;
        treeRoot.name = "AtriumChristmasTreeAAA_Wave31";
        treeRoot.position.set(0, 0.96, 0);
        treeRoot.scale.setScalar(1.04);
        treeRoot.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh) return;
          ensureUV2(m.geometry);
          m.castShadow = false;
          m.receiveShadow = true;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            const std = mat as THREE.MeshStandardMaterial;
            if (!std || !std.isMeshStandardMaterial) continue;
            const phys = std as THREE.MeshPhysicalMaterial;
            if ("transmission" in phys && phys.transmission > 0) phys.transmission = 0;
            std.envMapIntensity = 1.15;
            if (std.emissive && (std.emissive.r > 0.05 || std.emissive.g > 0.05 || std.emissive.b > 0.05)) {
              std.emissiveIntensity = Math.min(0.40, std.emissiveIntensity || 0.36);
              this.treeLightMats.push(std);
            }
          }
        });
        // Lean 1-DC 48-tri conical shadow caster inside Hero Tree so it casts a crisp directional shadow on Atrium terrazzo within tri budget!
        const shadowProxy = new THREE.Mesh(
          new THREE.ConeGeometry(2.35, 8.6, 8),
          new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
        );
        shadowProxy.position.set(0, 4.4, 0);
        shadowProxy.castShadow = true;
        shadowProxy.receiveShadow = false;
        treeRoot.add(shadowProxy);
        this.group.add(treeRoot);
        this.indoorCoreObjects.push(treeRoot);
      },
      undefined,
      () => {}
    );

    // Wave 19 NVIDIA SimReady CC-BY-4.0 Props in Logical EG Mall Shops (Holiday Pharmacy & Winter Hardware)
    const simReadyShops: { url: string; angle: number; radius: number; y: number; rotOffset: number; scale: number; name: string; wingZone: ZoneId }[] = [
      // Holiday Pharmacy (security_shelter wing): wall-mounted First Aid Cabinet facing inward
      { url: "/models/props/simready_first_aid_cabinet_wall.glb", angle: Math.PI / 8 + (5 * Math.PI) / 4, radius: 22.8, y: 1.38, rotOffset: Math.PI, scale: 1.45, name: "SimReady_FirstAidCabinet_Pharmacy", wingZone: "security_shelter" as ZoneId },
      // Winter Hardware (medieval_wing): hardcase toolbox on workbench/counter beside shop
      { url: "/models/props/simready_toolbox_hardcase.glb", angle: Math.PI / 8 + (7 * Math.PI) / 4, radius: 21.8, y: 0.0, rotOffset: 0.45, scale: 1.35, name: "SimReady_Toolbox_Hardware_A", wingZone: "medieval_wing" as ZoneId },
    ];
    for (const sp of simReadyShops) {
      treeLoader.load(
        sp.url,
        (gltf) => {
          const propRoot = gltf.scene;
          propRoot.name = sp.name;
          propRoot.position.set(Math.cos(sp.angle) * sp.radius, sp.y, Math.sin(sp.angle) * sp.radius);
          propRoot.rotation.y = -sp.angle + sp.rotOffset;
          propRoot.scale.setScalar(sp.scale);
          propRoot.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (!m.isMesh) return;
            ensureUV2(m.geometry);
            m.castShadow = false;
            m.receiveShadow = true;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              const std = mat as THREE.MeshStandardMaterial;
              if (std && std.isMeshStandardMaterial) {
                const phys = std as THREE.MeshPhysicalMaterial;
                if ("transmission" in phys && phys.transmission > 0) phys.transmission = 0;
                std.envMapIntensity = 1.15;
              }
            }
          });
          const targetChunk = this.exteriorChunks.find((c) => c.zone === sp.wingZone);
          if (targetChunk) {
            targetChunk.group.add(propRoot);
          } else {
            this.group.add(propRoot);
            this.indoorCoreObjects.push(propRoot);
          }
        },
        undefined,
        () => {}
      );
    }

    // Instanced Warm Fairy Light Bulbs along OG1 Balcony Garland (1 DrawCall, em <= 0.40!)
    const bulbGeo = new THREE.OctahedronGeometry(0.085, 0);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff3cc,
      emissive: 0xffc65c,
      emissiveIntensity: 0.38,
      roughness: 0.22,
      metalness: 0.1
    });
    const ringBulbs = 28;
    const dummy = new THREE.Object3D();
    this.fairyMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, ringBulbs);
    const warmGold = new THREE.Color(0xffd275);
    const warmRed = new THREE.Color(0xff4f5e);
    for (let i = 0; i < ringBulbs; i++) {
      const a = (i / ringBulbs) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * (BALCONY_INNER_RADIUS - 0.1), OG1_HEIGHT - 0.15, Math.sin(a) * (BALCONY_INNER_RADIUS - 0.1));
      dummy.scale.set(1.2, 1.2, 1.2);
      dummy.updateMatrix();
      this.fairyMesh.setMatrixAt(i, dummy.matrix);
      this.fairyMesh.setColorAt(i, i % 2 === 0 ? warmGold : warmRed);
    }
    this.group.add(this.fairyMesh);

    // Wave 23: Plain procedural gift cubes replaced by Mila's AAA prop_holiday_gift_display_pyramid.glb
  }

  private buildVolumetricLightShafts(): void {
    // Wave 26 (Luna Spec + Mira H6): 1 InstancedMesh of 5 Fresnel-softened volumetric Skylight God-Rays (120 Tris, 1 DC!)
    const shaftMat = createSkylightGodRayMaterial();
    this.godRayMat = shaftMat;
    const configs = [
      { x: 0.0, z: 0.0, rotX: 0.10, rotZ: -0.07, scX: 1.35, scZ: 1.35 },
      { x: -6.2, z: -4.8, rotX: 0.16, rotZ: 0.12, scX: 0.92, scZ: 0.92 },
      { x: 6.4, z: -3.6, rotX: 0.14, rotZ: -0.15, scX: 0.90, scZ: 0.90 },
      { x: -5.4, z: 5.2, rotX: -0.13, rotZ: 0.14, scX: 0.88, scZ: 0.88 },
      { x: 5.6, z: 5.8, rotX: -0.12, rotZ: -0.14, scX: 0.92, scZ: 0.92 },
    ];
    const geo = new THREE.CylinderGeometry(2.0, 4.4, 17.5, 8, 1, true);
    const phases = new Float32Array(configs.length);
    for (let i = 0; i < configs.length; i++) phases[i] = i * 0.21;
    geo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phases, 1));
    const inst = new THREE.InstancedMesh(geo, shaftMat, configs.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < configs.length; i++) {
      const c = configs[i];
      dummy.position.set(c.x, 8.2, c.z);
      dummy.rotation.set(c.rotX, 0, c.rotZ);
      dummy.scale.set(c.scX, 1.0, c.scZ);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.frustumCulled = false;
    this.group.add(inst);
    this.lightShafts.push(inst);
  }

  private makeWingBoardTexture(title: string, subtitle: string, items: string[], bgHex: string, accentHex: string): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext("2d")!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, bgHex);
    grad.addColorStop(1, "#0e121c");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 492, 236);
    ctx.strokeStyle = "rgba(255,210,125,0.45)";
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, 472, 216);

    ctx.fillStyle = accentHex;
    ctx.font = "900 32px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(title, 256, 62);

    ctx.fillStyle = "#ffd27d";
    ctx.font = "700 18px sans-serif";
    ctx.fillText(subtitle, 256, 92);

    ctx.fillStyle = "rgba(255,210,125,0.35)";
    ctx.fillRect(48, 106, 416, 2);

    ctx.fillStyle = "#f2efe8";
    ctx.font = "700 22px sans-serif";
    items.forEach((line, idx) => {
      ctx.fillText(line, 256, 144 + idx * 34);
    });

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private buildRadialWings(): void {
    const terrazzoMat = this.makePBRMat("terrazzo", 4, 8, {
      clearcoat: 0.58,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.25
    });
    const stoneMat = this.makePBRMat("medievalStone", 6, 3, { roughness: 0.9, envMapIntensity: 0.85 });
    const shelterMat = this.makePBRMat("concreteShelter", 5, 5, { roughness: 0.85, envMapIntensity: 0.9 });
    const plasterMat = this.makePBRMat("snowPlaster", 6, 2, { color: 0x7a808c, roughness: 0.92 });
    // Wave 9 Lookdev: Darkened Food Court & interior ceilings (~30% toward #1A1E28 for dramatic DR4 interior depth)
    const darkFoodCeilingMat = this.makePBRMat("snowPlaster", 6, 2, { color: 0x353b48, roughness: 0.94, envMapIntensity: 0.42 });
    const darkWingCeilingMat = this.makePBRMat("snowPlaster", 6, 2, { color: 0x5c616c, roughness: 0.92, envMapIntensity: 0.55 });
    const woodMat = this.makePBRMat("darkWood", 2, 2, { roughness: 0.78, envMapIntensity: 1.0 });
    const velvetMat = this.makePBRMat("redVelvet", 2, 2, { roughness: 0.85, envMapIntensity: 0.95 });
    const metalMat = this.makePBRMat("gunmetal", 2, 2, { metalness: 0.8, roughness: 0.42, envMapIntensity: 1.35 });
    const glassMat = this.makeAlphaGlassMat(0xd4ebff, 0.28);

    const wingLen = WING_END_R - WING_START_R;
    const wingW = WING_HALF_WIDTH * 2;
    const wingH = 8.4;

    // Collect shared prop matrices across wings for single-DrawCall InstancedMeshes
    const tableMatrices: THREE.Matrix4[] = [];
    const crateMatrices: THREE.Matrix4[] = [];
    const vitrineMatrices: THREE.Matrix4[] = [];
    const wainscotMatrices: THREE.Matrix4[] = [];
    const skirtingMatrices: THREE.Matrix4[] = [];
    const moldingMatrices: THREE.Matrix4[] = [];
    const pendantRodMatrices: THREE.Matrix4[] = [];
    const pendantGlobeMatrices: THREE.Matrix4[] = [];
    const wreathMatrices: THREE.Matrix4[] = [];
    const wreathBowMatrices: THREE.Matrix4[] = [];
    const drapeMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (const wing of WINGS) {
      if (wing.id === "atrium" || wing.id === "parking_lot" || wing.id === "film_backlot" || wing.id === "holiday_market" || wing.id === "biohazard_checkpoint" || wing.id === "doomsday_bunker" || wing.id === "radar_armored_convoy" || wing.id === "ferris_wheel_ruin" || wing.id === "backhouse_corridor" || wing.id === "loading_dock" || wing.id === "ug_garage" || wing.id === "ug_utility" || wing.id === "ug_warehouse" || wing.id === "ug_secret_stash") continue;

      const wg = new THREE.Group();
      wg.name = `wing_${wing.id}`;
      const midR = (WING_START_R + WING_END_R) * 0.5;
      const cosA = Math.cos(wing.angleRad);
      const sinA = Math.sin(wing.angleRad);
      wg.position.set(cosA * midR, 0, sinA * midR);
      // Local +Z points outward along wing direction, local +X is perpendicular width
      wg.rotation.y = Math.atan2(cosA, sinA);
      this.group.add(wg);
      this.exteriorChunks.push({ zone: wing.id, group: wg, center: new THREE.Vector3(cosA * midR, 0, sinA * midR), cullRadius: 25 });

      const floorMat =
        wing.id === "medieval_wing"
          ? stoneMat
          : wing.id === "security_shelter"
          ? shelterMat
          : terrazzoMat;
      const wallMat = wing.id === "medieval_wing" ? stoneMat : wing.id === "security_shelter" ? shelterMat : plasterMat;

      // Floor
      const fGeo = ensureUV2(new THREE.BoxGeometry(wingW, 0.4, wingLen + 2.0));
      const fMesh = new THREE.Mesh(fGeo, floorMat);
      fMesh.position.y = -0.2;
      fMesh.receiveShadow = true;
      wg.add(fMesh);

      // Ceiling (Wave 9: Food Court ceiling darkened ~30% toward #1A1E28)
      const cGeo = ensureUV2(new THREE.BoxGeometry(wingW, 0.4, wingLen + 1.0));
      const ceilingMat =
        wing.id === "food_court"
          ? darkFoodCeilingMat
          : wing.id === "medieval_wing" || wing.id === "security_shelter"
          ? wallMat
          : darkWingCeilingMat;
      const cMesh = new THREE.Mesh(cGeo, ceilingMat);
      cMesh.position.y = wingH;
      wg.add(cMesh);

      // Left, Right & Back Walls
      const sideGeo = ensureUV2(new THREE.BoxGeometry(0.7, wingH, wingLen + 1.0));
      const lWall = new THREE.Mesh(sideGeo, wallMat);
      lWall.position.set(-WING_HALF_WIDTH, wingH * 0.5, 0);
      lWall.receiveShadow = true;
      wg.add(lWall);

      const rWall = new THREE.Mesh(sideGeo, wallMat);
      rWall.position.set(WING_HALF_WIDTH, wingH * 0.5, 0);
      rWall.receiveShadow = true;
      wg.add(rWall);

      const backGeo = ensureUV2(new THREE.BoxGeometry(wingW, wingH, 0.8));
      const bWall = new THREE.Mesh(backGeo, wallMat);
      bWall.position.set(0, wingH * 0.5, wingLen * 0.5);
      bWall.receiveShadow = true;
      wg.add(bWall);

      // Glowing Wing Header Sign (capped emissive to prevent white-clipping)
      const signMat = new THREE.MeshStandardMaterial({
        color: wing.colorHex,
        emissive: wing.colorHex,
        emissiveIntensity: 0.75,
        roughness: 0.32,
        metalness: 0.2
      });
      const signGeo = ensureUV2(new THREE.BoxGeometry(6.8, 0.9, 0.25));
      const signMesh = new THREE.Mesh(signGeo, signMat);
      signMesh.position.set(0, 6.9, -wingLen * 0.46);
      wg.add(signMesh);

      // Helper to convert wing-local coordinates to world matrix
      const toWorld = (lx: number, ly: number, lz: number, ry = 0, sx = 1, sy = 1, sz = 1) => {
        wg.updateMatrixWorld(true);
        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, ry, 0);
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        const m = new THREE.Matrix4().multiplyMatrices(wg.matrixWorld, dummy.matrix);
        const wp = new THREE.Vector3().setFromMatrixPosition(m);
        this.contactShadowInstances.push({ x: wp.x, y: 0.02, z: wp.z, sx: sx * 2.1, sz: sz * 2.1 });
        return m;
      };

      // Wave 7 AAA Architectural Wall Dressing (Wainscoting, Brass Molding, Pendant Lamps, Wreaths & Holiday Drapes)
      // Left, Right & Back wainscoting (2.2m tall) + brass trim strips (y=2.22m & y=6.35m)
      wainscotMatrices.push(toWorld(-WING_HALF_WIDTH + 0.42, 1.1, 0, 0, 0.16, 2.2, wingLen + 0.2));
      wainscotMatrices.push(toWorld(WING_HALF_WIDTH - 0.42, 1.1, 0, 0, 0.16, 2.2, wingLen + 0.2));
      wainscotMatrices.push(toWorld(0, 1.1, wingLen * 0.5 - 0.46, 0, wingW - 0.8, 2.2, 0.16));
      // Wave 9 Lookdev: Dark contact-AO wall-floor skirting strips (#121620, 1 shared InstancedMesh across all wings)
      skirtingMatrices.push(toWorld(-WING_HALF_WIDTH + 0.50, 0.10, 0, 0, 0.12, 0.20, wingLen + 0.2));
      skirtingMatrices.push(toWorld(WING_HALF_WIDTH - 0.50, 0.10, 0, 0, 0.12, 0.20, wingLen + 0.2));
      skirtingMatrices.push(toWorld(0, 0.10, wingLen * 0.5 - 0.52, 0, wingW - 0.8, 0.20, 0.12));

      for (const trimY of [2.24, 6.35]) {
        moldingMatrices.push(toWorld(-WING_HALF_WIDTH + 0.48, trimY, 0, 0, 0.18, 0.14, wingLen + 0.2));
        moldingMatrices.push(toWorld(WING_HALF_WIDTH - 0.48, trimY, 0, 0, 0.18, 0.14, wingLen + 0.2));
        moldingMatrices.push(toWorld(0, trimY, wingLen * 0.5 - 0.50, 0, wingW - 0.8, 0.14, 0.18));
      }

      // Warm hanging pendant ceiling lamps (2 rows of 3 per wing = 6 lamps, 0 PointLights!)
      for (const pz of [-9.0, 0.0, 9.0]) {
        for (const px of [-3.6, 3.6]) {
          pendantRodMatrices.push(toWorld(px, 7.2, pz, 0, 0.06, 2.2, 0.06));
          pendantGlobeMatrices.push(toWorld(px, 6.02, pz, 0, 0.42, 0.34, 0.42));
        }
      }

      // Festive evergreen wreaths + red velvet holiday drapes on side & back walls
      for (const wz of [-6.5, 6.5]) {
        wreathMatrices.push(toWorld(-WING_HALF_WIDTH + 0.54, 4.45, wz, Math.PI / 2, 1.0, 1.0, 1.0));
        wreathBowMatrices.push(toWorld(-WING_HALF_WIDTH + 0.58, 3.72, wz, Math.PI / 2, 0.38, 0.45, 0.12));
        wreathMatrices.push(toWorld(WING_HALF_WIDTH - 0.54, 4.45, wz, -Math.PI / 2, 1.0, 1.0, 1.0));
        wreathBowMatrices.push(toWorld(WING_HALF_WIDTH - 0.58, 3.72, wz, -Math.PI / 2, 0.38, 0.45, 0.12));
      }
      drapeMatrices.push(toWorld(-WING_HALF_WIDTH + 1.5, 4.35, wingLen * 0.5 - 0.52, 0, 1.45, 4.0, 0.14));
      drapeMatrices.push(toWorld(WING_HALF_WIDTH - 1.5, 4.35, wingLen * 0.5 - 0.52, 0, 1.45, 4.0, 0.14));
      wreathMatrices.push(toWorld(0, 6.95, wingLen * 0.5 - 0.54, 0, 1.15, 1.15, 1.15));
      wreathBowMatrices.push(toWorld(0, 6.1, wingLen * 0.5 - 0.58, 0, 0.44, 0.52, 0.14));

      // Themed Wing Dressing
      if (wing.id === "santa_plaza") {
        // North Pole Photo Booth & Red Sled Display
        const sledGeo = ensureUV2(new THREE.BoxGeometry(3.2, 1.15, 2.0));
        const sled = new THREE.Mesh(sledGeo, velvetMat);
        sled.position.set(0, 0.58, 7.5);
        sled.receiveShadow = true;
        wg.add(sled);
        toWorld(0, 0.58, 7.5, 0, 1.8, 1, 1.3);

        // Holiday Gift Kiosks
        crateMatrices.push(toWorld(-5.2, 0.65, -2, 0.1, 1.6, 1.3, 1.2));
        crateMatrices.push(toWorld(5.2, 0.65, -2, -0.1, 1.6, 1.3, 1.2));
        crateMatrices.push(toWorld(-4.8, 0.65, 6, 0.25, 1.4, 1.2, 1.2));
        crateMatrices.push(toWorld(4.8, 0.65, 6, -0.25, 1.4, 1.2, 1.2));
      } else if (wing.id === "food_court") {
        // Burger/Pizza/Coffee Counters along sides + Seating Tables
        const counterGeo = ensureUV2(new THREE.BoxGeometry(2.2, 1.15, 14.0));
        const lCounter = new THREE.Mesh(counterGeo, woodMat);
        lCounter.position.set(-6.5, 0.58, 2);
        wg.add(lCounter);
        const rCounter = new THREE.Mesh(counterGeo, woodMat);
        rCounter.position.set(6.5, 0.58, 2);
        wg.add(rCounter);

        // Wave 7 Illuminated Food Court Menu Boards (Back Wall + Side Counters, 0 extra PointLights!)
        const fcBoards: { pos: [number, number, number]; ry: number; w: number; h: number; title: string; sub: string; items: string[]; bg: string; accent: string }[] = [
          {
            pos: [-4.1, 4.45, wingLen * 0.5 - 0.58], ry: Math.PI, w: 4.1, h: 2.1,
            title: "WINTER BURGERS", sub: "BLACK FRIDAY SPECIALS",
            items: ["DOUBLE ALPINE MELT   $8.50", "CRISPY CHILI FRIES   $4.20", "HOT GLÜHWEIN MUG     $5.00"],
            bg: "#2d1414", accent: "#ff7a1a"
          },
          {
            pos: [0.0, 4.45, wingLen * 0.5 - 0.58], ry: Math.PI, w: 4.1, h: 2.1,
            title: "ALPINE PIZZA", sub: "WOOD-FIRED HOLIDAY OVEN",
            items: ["SMOKED HAM & BRIE    $9.90", "ROASTED GARLIC SLICE $4.50", "SPICED CIDER PITCHER $6.80"],
            bg: "#1d2230", accent: "#ffd27d"
          },
          {
            pos: [4.1, 4.45, wingLen * 0.5 - 0.58], ry: Math.PI, w: 4.1, h: 2.1,
            title: "ESPRESSO BAR", sub: "24H WINTER CAFE & BAKERY",
            items: ["GINGERBREAD LATTE    $4.80", "DARK MOCHA ESPRESSO  $3.90", "CINNAMON PRETZEL     $3.50"],
            bg: "#261910", accent: "#f0b44c"
          },
          {
            pos: [-WING_HALF_WIDTH + 0.58, 4.45, 2.0], ry: Math.PI / 2, w: 5.8, h: 2.1,
            title: "FESTIVE GRILL & DELI", sub: "HOT ROASTS · SOUPS · CHESTNUTS",
            items: ["WINTER BRATWURST · HOT GLÜHWEIN", "ROASTED CHESTNUTS · PRETZELS", "OPEN ALL BLACK FRIDAY NIGHT"],
            bg: "#2a1612", accent: "#ff9b42"
          },
          {
            pos: [WING_HALF_WIDTH - 0.58, 4.45, 2.0], ry: -Math.PI / 2, w: 5.8, h: 2.1,
            title: "SWEET HOLIDAY BAKERY", sub: "PASTRIES · HOT COCOA · WAFFLES",
            items: ["BELGIAN SNOW WAFFLE  $5.50", "MARSHMALLOW COCOA    $4.20", "ALPINE APPLE STRUDEL $5.00"],
            bg: "#1a2030", accent: "#ffd27d"
          },
        ];
        for (const b of fcBoards) {
          const bTex = this.makeWingBoardTexture(b.title, b.sub, b.items, b.bg, b.accent);
          const bMat = new THREE.MeshStandardMaterial({
            map: bTex,
            emissiveMap: bTex,
            emissive: 0xffffff,
            emissiveIntensity: 0.72,
            roughness: 0.38,
            metalness: 0.12,
          });
          const board = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(b.w, b.h, 0.14)), bMat);
          board.position.set(b.pos[0], b.pos[1], b.pos[2]);
          board.rotation.y = b.ry;
          wg.add(board);
        }

        // Food Court seating clusters furnished by upgraded CC0 PBR+AO foodcourt_table.glb & foodcourt_chair.glb
      } else if (wing.id === "medieval_wing") {
        // Stone Gothic Arch Pillars + Banquet Tables + Armor Display Pedestals
        for (let i = 0; i < 3; i++) {
          const z = -7 + i * 7.2;
          const archGeo = ensureUV2(new THREE.BoxGeometry(1.1, 7.6, 1.1));
          const la = new THREE.Mesh(archGeo, stoneMat);
          la.position.set(-6.8, 3.8, z);
          wg.add(la);
          const ra = new THREE.Mesh(archGeo, stoneMat);
          ra.position.set(6.8, 3.8, z);
          wg.add(ra);
          // Warm torch sconce
          const torchGeo = new THREE.SphereGeometry(0.24, 8, 6);
          const torchMat = new THREE.MeshStandardMaterial({
            color: 0xffaa44,
            emissive: 0xff6a1a,
            emissiveIntensity: 3.0
          });
          const lt = new THREE.Mesh(torchGeo, torchMat);
          lt.position.set(-6.1, 3.2, z);
          wg.add(lt);
          const rt = new THREE.Mesh(torchGeo, torchMat);
          rt.position.set(6.1, 3.2, z);
          wg.add(rt);
        }
        tableMatrices.push(toWorld(0, 0.45, -1, 0, 2.2, 1.0, 4.0));
        crateMatrices.push(toWorld(-4.2, 0.7, 8, 0, 1.3, 1.4, 1.3));
        crateMatrices.push(toWorld(4.2, 0.7, 8, 0, 1.3, 1.4, 1.3));
      } else if (wing.id === "security_shelter") {
        // CCTV Desk, Steel Barricades, Supply Station
        const deskGeo = ensureUV2(new THREE.BoxGeometry(4.8, 1.1, 1.8));
        const desk = new THREE.Mesh(deskGeo, metalMat);
        desk.position.set(0, 0.55, 8.5);
        wg.add(desk);
        toWorld(0, 0.55, 8.5, 0, 2.4, 1, 1.2);

        // Structured 4-Feed CCTV Surveillance Wall (PBR bezel + crisp monitor grid, em <= 0.42)
        const cctvCanvas = document.createElement("canvas");
        cctvCanvas.width = 512;
        cctvCanvas.height = 128;
        const cctx = cctvCanvas.getContext("2d")!;
        cctx.fillStyle = "#0b1117";
        cctx.fillRect(0, 0, 512, 128);
        const cams = ["CAM-01 ATRIUM", "CAM-02 PARKPLATZ", "CAM-03 UG-KELLER", "CAM-04 SCHUTZRAUM"];
        for (let ci = 0; ci < 4; ci++) {
          const rx = 8 + ci * 126;
          cctx.fillStyle = "#102126";
          cctx.fillRect(rx, 10, 118, 108);
          cctx.strokeStyle = "#3b8ea5";
          cctx.lineWidth = 2;
          cctx.strokeRect(rx, 10, 118, 108);
          cctx.fillStyle = "rgba(88,196,170,0.16)";
          for (let sy = 16; sy < 114; sy += 6) cctx.fillRect(rx + 2, sy, 114, 1);
          cctx.fillStyle = "#7be3c8";
          cctx.font = "bold 10px monospace";
          cctx.fillText(cams[ci], rx + 6, 26);
          cctx.fillStyle = ci === 3 ? "#4be89a" : "#f59e0b";
          cctx.beginPath();
          cctx.arc(rx + 106, 22, 3.5, 0, Math.PI * 2);
          cctx.fill();
        }
        const cctvTex = new THREE.CanvasTexture(cctvCanvas);
        cctvTex.colorSpace = THREE.SRGBColorSpace;
        const screenMat = new THREE.MeshStandardMaterial({
          map: cctvTex,
          emissiveMap: cctvTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.42,
          roughness: 0.28,
          metalness: 0.22,
        });
        const screenGeo = ensureUV2(new THREE.BoxGeometry(3.6, 0.82, 0.14));
        const screen = new THREE.Mesh(screenGeo, screenMat);
        screen.position.set(0, 1.62, 9.1);
        wg.add(screen);

        // Steel barricades & supply crates
        crateMatrices.push(toWorld(-4.5, 0.55, -5, 0.2, 2.2, 1.1, 0.8));
        crateMatrices.push(toWorld(4.5, 0.55, -5, -0.2, 2.2, 1.1, 0.8));
        crateMatrices.push(toWorld(-5.2, 0.65, 3, 0, 1.4, 1.3, 1.4));
        crateMatrices.push(toWorld(5.2, 0.65, 3, 0, 1.4, 1.3, 1.4));
      } else if (wing.id === "shopping_gallery") {
        // Boutique Shopfronts, Alpha-Glass Vitrines, Velvet Stanchions
        for (let i = 0; i < 4; i++) {
          const z = -8 + i * 5.8;
          vitrineMatrices.push(toWorld(-5.2, 1.1, z, 0, 1.5, 2.2, 2.6));
          vitrineMatrices.push(toWorld(5.2, 1.1, z, 0, 1.5, 2.2, 2.6));
        }
        // Center velvet display island
        const islandGeo = ensureUV2(new THREE.BoxGeometry(2.6, 0.85, 7.5));
        const island = new THREE.Mesh(islandGeo, velvetMat);
        island.position.set(0, 0.425, 1.5);
        wg.add(island);
        toWorld(0, 0.425, 1.5, 0, 1.6, 1, 3.8);
      }
      if (wing.id !== "food_court") {
        const posterSpecs: Record<string, { title: string; sub: string; items: string[]; bg: string; accent: string }> = {
          santa_plaza: {
            title: "NORTH POLE PHOTO STUDIO", sub: "WINTERMALL HOLIDAY PLAZA",
            items: ["MEET SANTA AT THE SLEIGH", "FREE GIFT WRAPPING · EG", "DOORBUSTER TOYS -70%"],
            bg: "#341016", accent: "#ffd27d"
          },
          medieval_wing: {
            title: "ROYAL ARMORY EXHIBIT", sub: "WINTER TOURNAMENT GALLERY",
            items: ["AUTHENTIC BROADSWORDS & PLATE", "BLACK KNIGHT SHOWCASE", "DO NOT CROSS VELVET ROPES"],
            bg: "#1e1a2a", accent: "#c9a66b"
          },
          security_shelter: {
            title: "EMERGENCY SHELTER HUB", sub: "MALL SECURITY · SECTOR 04",
            items: ["BARRICADE ALL ROLL SHUTTERS", "CCTV SURVEILLANCE ACTIVE", "MEDICAL & SUPPLY RATIONS"],
            bg: "#102420", accent: "#4be89a"
          },
          shopping_gallery: {
            title: "BLACK FRIDAY GALLERY", sub: "LUXURY WATCHES · WINTER GEAR",
            items: ["MIDNIGHT BLOWOUT -70% OFF", "JEWELRY & TECH VITRINES", "LIMITED HOLIDAY EDITION"],
            bg: "#181d2c", accent: "#8ac4f2"
          },
        };
        const ps = posterSpecs[wing.id];
        if (ps) {
          const pTex = this.makeWingBoardTexture(ps.title, ps.sub, ps.items, ps.bg, ps.accent);
          const pMat = new THREE.MeshStandardMaterial({
            map: pTex,
            emissiveMap: pTex,
            emissive: 0xffffff,
            emissiveIntensity: 0.42,
            roughness: 0.42,
            metalness: 0.12,
          });
          const backPoster = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(7.6, 2.5, 0.14)), pMat);
          backPoster.position.set(0, 4.45, wingLen * 0.5 - 0.58);
          backPoster.rotation.y = Math.PI;
          wg.add(backPoster);
        }
      }
    }

    // Build shared InstancedMeshes across all 5 wings (3 DrawCalls total!)
    if (tableMatrices.length > 0) {
      const tGeo = ensureUV2(new THREE.BoxGeometry(1.5, 0.9, 1.5));
      const tInst = new THREE.InstancedMesh(tGeo, woodMat, tableMatrices.length);
      tableMatrices.forEach((m, i) => tInst.setMatrixAt(i, m));
      tInst.receiveShadow = true;
      this.group.add(tInst);
    }
    if (crateMatrices.length > 0) {
      // Textured PBR Tactical/Wooden Supply Crates (no flat untextured orange/black boxes!)
      const crateCanvas = document.createElement("canvas");
      crateCanvas.width = 256;
      crateCanvas.height = 256;
      const crCtx = crateCanvas.getContext("2d")!;
      crCtx.fillStyle = "#5c4a38";
      crCtx.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 32) {
        crCtx.fillStyle = (y / 32) % 2 === 0 ? "#65513d" : "#544332";
        crCtx.fillRect(0, y, 256, 30);
        crCtx.fillStyle = "#2e241b";
        crCtx.fillRect(0, y + 30, 256, 2);
      }
      crCtx.strokeStyle = "#323842";
      crCtx.lineWidth = 18;
      crCtx.strokeRect(9, 9, 238, 238);
      crCtx.strokeStyle = "#48505c";
      crCtx.lineWidth = 6;
      crCtx.beginPath();
      crCtx.moveTo(22, 22);
      crCtx.lineTo(234, 234);
      crCtx.stroke();
      crCtx.fillStyle = "#d9c8a9";
      crCtx.font = "bold 20px monospace";
      crCtx.fillText("SUPPLY · SEC-04", 36, 134);
      const crateTex = new THREE.CanvasTexture(crateCanvas);
      crateTex.colorSpace = THREE.SRGBColorSpace;
      const woodPbr = getPBRTextures("darkWood");
      const cratePbrMat = new THREE.MeshStandardMaterial({
        map: crateTex,
        normalMap: woodPbr.normalMap,
        roughnessMap: woodPbr.roughnessMap,
        aoMap: woodPbr.aoMap,
        roughness: 0.78,
        metalness: 0.14,
      });
      const cGeo = ensureUV2(new THREE.BoxGeometry(1.0, 1.0, 1.0));
      const cInst = new THREE.InstancedMesh(cGeo, cratePbrMat, crateMatrices.length);
      crateMatrices.forEach((m, i) => cInst.setMatrixAt(i, m));
      cInst.receiveShadow = true;
      this.group.add(cInst);
    }
    if (vitrineMatrices.length > 0) {
      const vGeo = ensureUV2(new THREE.BoxGeometry(1.0, 1.0, 1.0));
      const vInst = new THREE.InstancedMesh(vGeo, glassMat, vitrineMatrices.length);
      vitrineMatrices.forEach((m, i) => vInst.setMatrixAt(i, m));
      this.group.add(vInst);
    }
    // Wave 7 Shared Interior Wall Dressing InstancedMeshes (7 DrawCalls across ALL 5 wings!)
    const brassTrimMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, metalness: 0.78, roughness: 0.28, envMapIntensity: 1.4 });
    const pendantGlowMat = new THREE.MeshStandardMaterial({ color: 0xffdc9a, emissive: 0xe8a84a, emissiveIntensity: 0.75, roughness: 0.24 });
    const wreathPineMat = this.makePBRMat("pineFoliage", 1, 1, { color: 0x1e5630, roughness: 0.78 });

    if (wainscotMatrices.length > 0) {
      const wInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(1, 1, 1)), woodMat, wainscotMatrices.length);
      wainscotMatrices.forEach((m, i) => wInst.setMatrixAt(i, m));
      wInst.receiveShadow = true;
      this.group.add(wInst);
    }
    // Wave 9 Lookdev: Wall-floor & Food Court counter-base dark contact-AO skirting (1 DrawCall!)
    {
      const counterBaseCoords: [number, number, number, number][] = [
        [-34.0, -5.8, 4.4, 1.55],
        [-42.5, -5.8, 4.4, 1.55],
        [-38.0, 5.8, 4.4, 1.55],
      ];
      for (const [cx, cz, sx, sz] of counterBaseCoords) {
        dummy.position.set(cx, 0.08, cz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(sx, 0.16, sz);
        dummy.updateMatrix();
        skirtingMatrices.push(dummy.matrix.clone());
      }
      if (skirtingMatrices.length > 0) {
        const skirtMat = new THREE.MeshStandardMaterial({
          color: 0x121620,
          roughness: 0.85,
          metalness: 0.08,
          envMapIntensity: 0.35
        });
        const sInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), skirtMat, skirtingMatrices.length);
        skirtingMatrices.forEach((m, i) => sInst.setMatrixAt(i, m));
        sInst.receiveShadow = true;
        this.group.add(sInst);
      }
    }
    if (moldingMatrices.length > 0) {
      const mInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(1, 1, 1)), brassTrimMat, moldingMatrices.length);
      moldingMatrices.forEach((m, i) => mInst.setMatrixAt(i, m));
      this.group.add(mInst);
    }
    if (pendantRodMatrices.length > 0) {
      const prInst = new THREE.InstancedMesh(ensureUV2(new THREE.CylinderGeometry(0.5, 0.5, 1, 5)), metalMat, pendantRodMatrices.length);
      pendantRodMatrices.forEach((m, i) => prInst.setMatrixAt(i, m));
      this.group.add(prInst);
    }
    if (pendantGlobeMatrices.length > 0) {
      const pgInst = new THREE.InstancedMesh(ensureUV2(new THREE.SphereGeometry(0.5, 6, 5)), pendantGlowMat, pendantGlobeMatrices.length);
      pendantGlobeMatrices.forEach((m, i) => pgInst.setMatrixAt(i, m));
      this.group.add(pgInst);
    }
    if (wreathMatrices.length > 0) {
      const wrInst = new THREE.InstancedMesh(ensureUV2(new THREE.TorusGeometry(0.52, 0.16, 4, 8)), wreathPineMat, wreathMatrices.length);
      wreathMatrices.forEach((m, i) => wrInst.setMatrixAt(i, m));
      this.group.add(wrInst);
    }
    if (wreathBowMatrices.length > 0) {
      const wbInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(1, 1, 1)), velvetMat, wreathBowMatrices.length);
      wreathBowMatrices.forEach((m, i) => wbInst.setMatrixAt(i, m));
      this.group.add(wbInst);
    }
    if (drapeMatrices.length > 0) {
      const drInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(1, 1, 1)), velvetMat, drapeMatrices.length);
      drapeMatrices.forEach((m, i) => drInst.setMatrixAt(i, m));
      this.group.add(drInst);
    }
  }

  private buildBlackFridayChaosProps(): void {
    const _m = new THREE.Matrix4();
    const _p = new THREE.Vector3();
    const _q = new THREE.Quaternion();
    const _e = new THREE.Euler();
    const _s = new THREE.Vector3();

    const metalMat = this.makePBRMat("gunmetal", 1, 1, { metalness: 0.85, roughness: 0.32, envMapIntensity: 1.4 });
    const woodMat = this.makePBRMat("darkWood", 1, 1, { roughness: 0.64, metalness: 0.08 });
    const pineMat = this.makePBRMat("pineFoliage", 1, 1, { roughness: 0.82, color: 0x1c4a2b });
    const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xe6eef8, roughness: 0.72, metalness: 0.02 });
    const giftRedMat = this.makePBRMat("giftWrap", 1, 1, { roughness: 0.45, color: 0xc82333 });
    const giftGoldMat = this.makePBRMat("giftWrap", 1, 1, { roughness: 0.38, metalness: 0.25, color: 0xd9a438 });
    const bagGreenMat = this.makePBRMat("fabricDark", 1, 1, { roughness: 0.78, color: 0x1e6b43 });

    // A. Deep winter night-blue skylight dome backdrop & falling snow streaks above skylight
    const nightDomeGeo = new THREE.SphereGeometry(28.5, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.48);
    const nightDomeMat = new THREE.MeshBasicMaterial({
      color: 0x071024,
      side: THREE.BackSide,
      fog: false,
    });
    const nightDome = new THREE.Mesh(nightDomeGeo, nightDomeMat);
    nightDome.position.y = 14.5;
    this.group.add(nightDome);

    // Wave 9 Lookdev: 1 lightweight THREE.Points batch (~110 drifting snow/dust motes in central skylight shaft)
    const moteCount = 110;
    const motePosArr = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const rad = 1.2 + ((i * 5.3) % 12.6);
      const sp = {
        x: Math.cos(ang) * rad,
        y: 0.8 + ((i * 1.67) % 14.0),
        z: Math.sin(ang) * rad,
        speed: 0.68 + (i % 5) * 0.22,
        phase: i * 0.73,
      };
      this.snowMoteBase.push(sp);
      motePosArr[i * 3] = sp.x;
      motePosArr[i * 3 + 1] = sp.y;
      motePosArr[i * 3 + 2] = sp.z;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePosArr, 3));
    const moteCanvas = document.createElement("canvas");
    moteCanvas.width = 32;
    moteCanvas.height = 32;
    const mCtx = moteCanvas.getContext("2d")!;
    const mGrad = mCtx.createRadialGradient(16, 16, 1, 16, 16, 15);
    mGrad.addColorStop(0, "rgba(255,255,255,1)");
    mGrad.addColorStop(0.45, "rgba(220,238,255,0.75)");
    mGrad.addColorStop(1, "rgba(220,238,255,0)");
    mCtx.fillStyle = mGrad;
    mCtx.fillRect(0, 0, 32, 32);
    const moteTex = new THREE.CanvasTexture(moteCanvas);
    const moteMat = new THREE.PointsMaterial({
      color: 0xe6f2ff,
      map: moteTex,
      size: 0.22,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.snowMotes = new THREE.Points(moteGeo, moteMat);
    this.snowMotes.frustumCulled = false;
    this.group.add(this.snowMotes);

    // B. Wave 32: Removed redundant octahedron garlandMesh (OG1 balustrade already has Wave-31 swags + fairyMesh, -1 DC & -1,152 tris!)

    // C. Instanced Mall Benches (ring around Atrium + wings)
    const benchCoords: { x: number; z: number; rot: number }[] = [
      { x: 12.4, z: 8.6, rot: -0.65 },
      { x: -9.4, z: 7.2, rot: 0.65 },
      { x: 10.5, z: -6.8, rot: -2.4 },
      { x: -10.2, z: -7.1, rot: 2.4 },
      { x: 17.5, z: 12.0, rot: 0.5 },
      { x: -17.5, z: 11.8, rot: -0.5 },
    ];
    for (const w of WINGS) {
      if (w.id === "atrium") continue;
      const c = Math.cos(w.angleRad);
      const s = Math.sin(w.angleRad);
      benchCoords.push({ x: c * 33 - s * 4.8, z: s * 33 + c * 4.8, rot: w.angleRad });
      benchCoords.push({ x: c * 43 + s * 4.8, z: s * 43 - c * 4.8, rot: w.angleRad + Math.PI });
    }
    const benchSeatGeo = ensureUV2(new THREE.BoxGeometry(2.1, 0.14, 0.62));
    const benchLegGeo = ensureUV2(new THREE.BoxGeometry(1.9, 0.38, 0.52));
    const benchSeats = new THREE.InstancedMesh(benchSeatGeo, woodMat, benchCoords.length);
    const benchLegs = new THREE.InstancedMesh(benchLegGeo, metalMat, benchCoords.length);
    benchSeats.castShadow = false;
    benchSeats.receiveShadow = true;
    benchCoords.forEach((b, i) => {
      _e.set(0, b.rot, 0);
      _q.setFromEuler(_e);
      _s.set(1, 1, 1);
      _p.set(b.x, 0.44, b.z);
      _m.compose(_p, _q, _s);
      benchSeats.setMatrixAt(i, _m);
      _p.set(b.x, 0.19, b.z);
      _m.compose(_p, _q, _s);
      benchLegs.setMatrixAt(i, _m);
      this.contactShadowInstances.push({ x: b.x, y: 0.015, z: b.z, sx: 2.4, sz: 1.0 });
    });
    this.group.add(benchSeats, benchLegs);

    // D. Wave 24 Anti-Plastic Rule #3: Removed archaic solid-box procedural carts (replaced by Mila's sculpted wireframe prop_shopping_cart.glb, -2 DC!)

    // E. Wave 32: Replaced archaic primitive cone mini-trees with 2x Lena sculpted alpha-needle prop_potted_mini_tree_aaa.glb (Instanced = 3 DC!)
    const miniTreeSpots: [number, number, number][] = [
      [Math.cos(0.48) * 16.4, Math.sin(0.48) * 16.4, 0.4],
      [Math.cos(2.62) * 16.4, Math.sin(2.62) * 16.4, 2.3],
    ];
    miniTreeSpots.forEach(([px, pz]) => {
      this.contactShadowInstances.push({ x: px, y: 0.015, z: pz, sx: 1.45, sz: 1.45 });
    });
    new GLTFLoader().load("/models/props/prop_potted_mini_tree_aaa.glb", (gltf) => {
      const root = gltf.scene;
      root.updateMatrixWorld(true);
      const meshes: THREE.Mesh[] = [];
      root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
      const dObj = new THREE.Object3D();
      const locM = new THREE.Matrix4();
      const finM = new THREE.Matrix4();
      meshes.forEach((src, mIdx) => {
        ensureUV2(src.geometry);
        const mats = Array.isArray(src.material) ? src.material : [src.material];
        for (const mt of mats) {
          const std = mt as THREE.MeshStandardMaterial;
          if (std && std.isMeshStandardMaterial) {
            const phys = std as THREE.MeshPhysicalMaterial;
            if ("transmission" in phys && phys.transmission > 0) phys.transmission = 0;
            std.envMapIntensity = 1.05;
            if (std.emissive && (std.emissive.r > 0.05 || std.emissive.g > 0.05 || std.emissive.b > 0.05)) {
              std.emissiveIntensity = Math.min(0.42, std.emissiveIntensity || 0.38);
            }
          }
        }
        locM.copy(src.matrixWorld);
        const inst = new THREE.InstancedMesh(src.geometry, src.material, miniTreeSpots.length);
        inst.name = `wave32_potted_mini_tree_aaa_${mIdx}`;
        inst.castShadow = false;
        inst.receiveShadow = true;
        miniTreeSpots.forEach(([px, pz, ry], i) => {
          dObj.position.set(px, 0, pz);
          dObj.rotation.set(0, ry, 0);
          dObj.scale.set(1.08, 1.08, 1.08);
          dObj.updateMatrix();
          finM.multiplyMatrices(dObj.matrix, locM);
          inst.setMatrixAt(i, finM);
        });
        inst.instanceMatrix.needsUpdate = true;
        this.group.add(inst);
        this.indoorCoreObjects.push(inst);
      });
    }, undefined, () => {});

    // F. Wave 32: Removed archaic box+cone procedural holiday kiosks (-2 DC, cleaner sightlines to walkable shops!)

    // G. Wave 24 Anti-Plastic Rule #3: Crisp Wrapped Gift Parcels & Tapered Paper Shopping Bags (0 giant cubes!)
    const clutterCount = 10;
    const boxGeo = ensureUV2(new THREE.BoxGeometry(0.34, 0.24, 0.30));
    const parcelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: getGiftParcelTexture(),
      roughness: 0.74,
      metalness: 0.08,
      envMapIntensity: 0.82,
    });
    const bagGeo = createPaperShoppingBagGeometry();
    const paperBagMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: getShoppingBagTexture(),
      roughness: 0.84,
      metalness: 0.02,
      envMapIntensity: 0.70,
    });
    const boxes = new THREE.InstancedMesh(boxGeo, parcelMat, clutterCount);
    const bags = new THREE.InstancedMesh(bagGeo, paperBagMat, clutterCount);
    const parcelColors = [0x822026, 0x204832, 0x9a7834, 0xb2a694, 0x621c22];
    const bagColors = [0x802026, 0x224634, 0xa89c88, 0x947432, 0x561e24];
    const cTmp = new THREE.Color();
    for (let i = 0; i < clutterCount; i++) {
      const a = (i * 2.17) % (Math.PI * 2);
      const rad = 7.2 + ((i * 3.7) % 14.5);
      const cx = Math.cos(a) * rad;
      const cz = Math.sin(a) * rad;
      const bs = 0.74 + (i % 4) * 0.09;
      _e.set(0, a * 1.7, 0);
      _q.setFromEuler(_e);
      _s.set(bs, bs, bs);
      _p.set(cx, 0.12 * bs, cz);
      _m.compose(_p, _q, _s);
      boxes.setMatrixAt(i, _m);
      boxes.setColorAt(i, cTmp.setHex(parcelColors[i % parcelColors.length]));

      const tipped = i % 2 === 0;
      const bScale = 0.86 + (i % 3) * 0.08;
      _e.set(tipped ? 1.48 : 0, a + 0.8, tipped ? 0.12 : (i % 3 === 0 ? 0.06 : -0.05));
      _q.setFromEuler(_e);
      _s.set(bScale, bScale, bScale);
      _p.set(cx + 0.58, tipped ? 0.082 : 0.005, cz - 0.46);
      _m.compose(_p, _q, _s);
      bags.setMatrixAt(i, _m);
      bags.setColorAt(i, cTmp.setHex(bagColors[i % bagColors.length]));
    }
    if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true;
    if (bags.instanceColor) bags.instanceColor.needsUpdate = true;
    this.group.add(boxes, bags);

    // H. Wave 22 (Luna Lookdev): Glowing Recessed Shopfront Display Windows (256x256 emissive interior spots + shelf silhouettes, em <= 0.38, 0 extra DC, 0 transmission!)
    const wingList = WINGS.filter(w => w.id !== "atrium");
    const winGeo = new THREE.PlaneGeometry(4.8, 3.2);
    const storefrontGlowTex = getStorefrontGlowTexture("#FFFFFF", false);
    const winMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: storefrontGlowTex,
      emissive: 0xffffff,
      emissiveMap: storefrontGlowTex,
      emissiveIntensity: 0.78,
      roughness: 0.18,
      metalness: 0.16,
      envMapIntensity: 1.35,
    });
    const neonGeo = new THREE.BoxGeometry(5.0, 0.22, 0.16);
    const neonCrimson = new THREE.MeshBasicMaterial({ color: 0xa81c24 });
    const neonEmerald = new THREE.MeshBasicMaterial({ color: 0x1d5e3a });

    const winMesh = new THREE.InstancedMesh(winGeo, winMat, wingList.length * 4);
    const neonMeshA = new THREE.InstancedMesh(neonGeo, neonCrimson, wingList.length * 2);
    const neonMeshB = new THREE.InstancedMesh(neonGeo, neonEmerald, wingList.length * 2);
    let wi = 0, na = 0, nb = 0;

    const egShopCenters = WALKABLE_SHOPS.filter(s => s.floor === "EG").map(s => ({
      x: Math.cos(s.angle) * (SHOP_FRONT_R + s.roomDepth * 0.5),
      z: Math.sin(s.angle) * (SHOP_FRONT_R + s.roomDepth * 0.5),
    }));
    for (const w of wingList) {
      const ca = Math.cos(w.angleRad);
      const sa = Math.sin(w.angleRad);
      for (const dist of [32, 44]) {
        for (const side of [-1, 1]) {
          const wx = ca * dist - sa * (side * (WING_HALF_WIDTH - 0.18));
          const wz = sa * dist + ca * (side * (WING_HALF_WIDTH - 0.18));
          // Wave 33 (Nora Fix #3): Skip any wing SALE storefront bay overlapping an EG walkable shop (kills SALE bleed inside Butcher & Deli!)
          const hitsWalkableShop = egShopCenters.some(sc => Math.hypot(wx - sc.x, wz - sc.z) < 9.5);
          const faceRot = -w.angleRad + (side > 0 ? Math.PI : 0);
          _e.set(0, faceRot, 0);
          _q.setFromEuler(_e);
          _s.set(hitsWalkableShop ? 0 : 1, hitsWalkableShop ? 0 : 1, hitsWalkableShop ? 0 : 1);
          _p.set(wx, hitsWalkableShop ? -50 : 2.05, wz);
          _m.compose(_p, _q, _s);
          const isDimOutbreak = (wi % 5) === 4; // ~20% barricaded emergency-dimmed shops (#592024)
          const tintHex = isDimOutbreak
            ? 0x592024
            : w.id === "food_court"
              ? 0xffc272
              : w.id === "shopping_gallery"
                ? 0xffd48a
                : w.id === "santa_plaza"
                  ? 0xffb85c
                  : w.id === "security_shelter"
                    ? 0x88d1b5
                    : 0xe0984e;
          winMesh.setMatrixAt(wi, _m);
          winMesh.setColorAt(wi, new THREE.Color(tintHex));
          wi++;

          _p.set(wx, hitsWalkableShop ? -50 : 3.95, wz);
          _m.compose(_p, _q, _s);
          if (side > 0) neonMeshA.setMatrixAt(na++, _m);
          else neonMeshB.setMatrixAt(nb++, _m);
        }
      }
    }
    if (winMesh.instanceColor) winMesh.instanceColor.needsUpdate = true;
    this.group.add(winMesh, neonMeshA, neonMeshB);

    // I. Wave 19 Coherent Mall Outbreak: Clean Atrium walkways (zero floating planks!), torn gift wrapping tucked around tree planter
    const paperCount = 36;
    const paperGeo = new THREE.PlaneGeometry(0.58, 0.42);
    paperGeo.rotateX(-Math.PI / 2);
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.05 });
    const tornPapers = new THREE.InstancedMesh(paperGeo, paperMat, paperCount);
    const pColA = new THREE.Color(0xc92a35);
    const pColB = new THREE.Color(0x1f6b40);
    const pColC = new THREE.Color(0xe3b84f);
    for (let i = 0; i < paperCount; i++) {
      const a = i * 2.39996;
      const r = 5.0 + ((i * 1.7) % 2.9);
      _e.set(0, a * 2.1, 0);
      _q.setFromEuler(_e);
      _s.set(0.75 + (i % 4) * 0.22, 1, 0.7 + (i % 3) * 0.25);
      _p.set(Math.cos(a) * r, 0.024 + (i % 3) * 0.003, Math.sin(a) * r);
      _m.compose(_p, _q, _s);
      tornPapers.setMatrixAt(i, _m);
      tornPapers.setColorAt(i, i % 3 === 0 ? pColA : i % 3 === 1 ? pColB : pColC);
    }
    this.group.add(tornPapers);

    // J. Wave 32: Removed redundant Wave-9 sphere garlands & baubles (OG1 already has Wave-31 swags & bows, -2 DC & -8,192 tris!)

    // K. Vivid Illuminated Shop Fascia Signs for all 8 Named Shops (1 Shared Atlas = 1 DrawCall!)
    this.buildIlluminatedShopFasciaSigns();
    this.buildEGWingPortalSigns();
  }

  private buildIlluminatedShopFasciaSigns(): void {
    const shops = MALL_SHOPS;

    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const rowH = 128;
      shops.forEach((s, i) => {
        const y0 = i * rowH;
        ctx.fillStyle = s.bg;
        ctx.fillRect(0, y0, 1024, rowH);
        ctx.strokeStyle = s.accent;
        ctx.lineWidth = 8;
        ctx.strokeRect(10, y0 + 10, 1004, rowH - 20);
        ctx.fillStyle = s.fg;
        ctx.font = "900 58px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(s.title, 512, y0 + rowH * 0.52);
      });
    }
    const atlasTex = new THREE.CanvasTexture(canvas);
    atlasTex.colorSpace = THREE.SRGBColorSpace;
    atlasTex.needsUpdate = true;

    // Build all 8 curved-perimeter fascia signs into ONE merged BufferGeometry (1 single DrawCall!)
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const signW = 7.2;
    const signH = 1.18;
    // Wave 25 (Nora Veto #3): Place shop fascia signs cleanly IN FRONT of Atrium columns (r=25.15 vs columns r=26.0) so ZERO shop names are ever sliced!
    const radius = ATRIUM_RADIUS - 1.78;
    const signY = OG1_HEIGHT + 3.45;

    const og1WalkableAngles = WALKABLE_SHOPS.filter(s => s.floor === "OG1").map(s => s.angle);
    shops.forEach((_, i) => {
      const a = (i / shops.length) * Math.PI * 2 + Math.PI / 8;
      if (og1WalkableAngles.some(wa => Math.abs(Math.atan2(Math.sin(a - wa), Math.cos(a - wa))) < 0.30)) return;
      const cx = Math.cos(a) * radius;
      const cz = Math.sin(a) * radius;
      // Tangent pointing clockwise around atrium, facing inward (-cosA, 0, -sinA)
      const nx = -Math.cos(a);
      const nz = -Math.sin(a);
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      const hw = signW * 0.5;
      const hh = signH * 0.5;

      const base = i * 4;
      const v0 = [cx - tx * hw, signY - hh, cz - tz * hw];
      const v1 = [cx + tx * hw, signY - hh, cz + tz * hw];
      const v2 = [cx + tx * hw, signY + hh, cz + tz * hw];
      const v3 = [cx - tx * hw, signY + hh, cz - tz * hw];
      positions.push(...v0, ...v1, ...v2, ...v3);
      for (let k = 0; k < 4; k++) normals.push(nx, 0, nz);

      // Canvas Y=0 is top, WebGL V=1 is top
      const vTop = 1.0 - i / shops.length;
      const vBot = 1.0 - (i + 1) / shops.length;
      uvs.push(0, vBot, 1, vBot, 1, vTop, 0, vTop);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mat = new THREE.MeshStandardMaterial({
      map: atlasTex,
      emissiveMap: atlasTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.92,
      roughness: 0.35,
      metalness: 0.10,
      side: THREE.DoubleSide
    });
    const signsMesh = new THREE.Mesh(geo, mat);
    signsMesh.name = "IlluminatedShopFasciaSigns";
    this.group.add(signsMesh);
  }

  private buildStaticContactShadows(): void {
    if (this.contactShadowInstances.length === 0) return;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.75
    });
    const inst = new THREE.InstancedMesh(geo, mat, this.contactShadowInstances.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.contactShadowInstances.length; i++) {
      const s = this.contactShadowInstances[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s.sx, 1, s.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    this.group.add(inst);
  }


  private buildEGWingPortalSigns(): void {
    const wings = WINGS.filter(w => w.id !== "atrium");
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    const rowH = Math.floor(512 / wings.length);
    if (ctx) {
      wings.forEach((w, i) => {
        const y0 = i * rowH;
        ctx.fillStyle = "#18141c";
        ctx.fillRect(0, y0, 1024, rowH);
        ctx.strokeStyle = "#ffd27d";
        ctx.lineWidth = 6;
        ctx.strokeRect(8, y0 + 8, 1008, rowH - 16);
        ctx.fillStyle = "#ffd27d";
        ctx.font = "900 44px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(w.name.toUpperCase() + "  ▸", 512, y0 + rowH * 0.52);
      });
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const signW = 6.2;
    const signH = 0.92;
    const radius = 25.2;
    const signY = 4.1;

    wings.forEach((w, i) => {
      const a = w.angleRad;
      const cx = Math.cos(a) * radius;
      const cz = Math.sin(a) * radius;
      const nx = -Math.cos(a);
      const nz = -Math.sin(a);
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      const hw = signW * 0.5;
      const hh = signH * 0.5;
      const base = i * 4;
      positions.push(
        cx - tx * hw, signY - hh, cz - tz * hw,
        cx + tx * hw, signY - hh, cz + tz * hw,
        cx + tx * hw, signY + hh, cz + tz * hw,
        cx - tx * hw, signY + hh, cz - tz * hw
      );
      for (let k = 0; k < 4; k++) normals.push(nx, 0, nz);
      const vTop = 1.0 - (i * rowH) / 512;
      const vBot = 1.0 - ((i + 1) * rowH) / 512;
      uvs.push(0, vBot, 1, vBot, 1, vTop, 0, vTop);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 1.05,
      roughness: 0.35,
      metalness: 0.15,
    });
    this.group.add(new THREE.Mesh(geo, mat));
  }

  private buildWarmFakeBouncePools(): void {
    // Wave 9 Lookdev: Soft radial AdditiveBlending warm amber fake-bounce light pools (#FFAE42, 0 PointLights, 1 DrawCall!)
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d")!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0.0, "rgba(255, 174, 66, 1.0)");
    grad.addColorStop(0.42, "rgba(255, 174, 66, 0.45)");
    grad.addColorStop(1.0, "rgba(255, 174, 66, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: 0xffae42,
      transparent: true,
      opacity: 0.075,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const pools: { x: number; y: number; z: number; s: number }[] = [
      // Wave 25 (Nora Veto #2): Removed artificial giant orange floor circles on Atrium walkways! Keep subtle tree base glow only.
      { x: 0, y: 0.028, z: 0, s: 9.5 },
      // Food Court under-hood counter & aisle warm amber pools
      { x: -34.0, y: 0.028, z: -4.4, s: 6.4 },
      { x: -42.5, y: 0.028, z: -4.4, s: 6.4 },
      { x: -38.0, y: 0.028, z: 4.4, s: 6.4 },
      { x: -34.0, y: 1.06, z: -5.4, s: 3.4 },
      { x: -42.5, y: 1.06, z: -5.4, s: 3.4 },
      { x: -38.0, y: 1.06, z: 5.4, s: 3.4 },
      { x: -32.0, y: 0.028, z: 0, s: 5.6 },
      { x: -38.5, y: 0.028, z: 0, s: 5.8 },
      { x: -45.0, y: 0.028, z: 0, s: 5.6 },
    ];

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const inst = new THREE.InstancedMesh(geo, mat, pools.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < pools.length; i++) {
      const p = pools[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(p.s, 1, p.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
  }

  public attachSafehouse(shelterGroup: THREE.Group, easterEggGroup: THREE.Group): void {
    this.group.add(shelterGroup);
    this.exteriorChunks.push({
      zone: "security_shelter",
      group: shelterGroup,
      center: new THREE.Vector3(-28.0, 0, 27.6),
      cullRadius: 24.0,
    });
    this.wave13.ugUtilityGroup.add(easterEggGroup);
  }

  public update(elapsed: number, playerPos: THREE.Vector3): void {
    // Wave 23 (Luna): Texel-snapped Hero-Following Shadow Frustum (+-24m, zero shadow swimming!)
    const texelSize = 48 / this.dirLight.shadow.mapSize.x;
    const sx = Math.round(playerPos.x / texelSize) * texelSize;
    const sz = Math.round(playerPos.z / texelSize) * texelSize;
    if (this.isUnderground) {
      this.dirLight.target.position.set(sx, -5.5, sz);
      this.dirLight.position.set(sx + 9, 10.5, sz + 7);
    } else {
      this.dirLight.target.position.set(sx, 0, sz);
      this.dirLight.position.set(sx + 18, 34, sz + 14);
    }
    this.dirLight.target.updateMatrixWorld();

    // Soft cold winter moonlight fill outdoors (Parking Lot / Film Backlot / Holiday Market) without extra lights
    const distFromCenter = Math.hypot(playerPos.x, playerPos.z);
    const outBlend = THREE.MathUtils.clamp((distFromCenter - 49) / 8, 0, 1);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.21, 0.64, outBlend);
    this.hemiLight.color.lerpColors(this._indoorSky, this._outdoorSky, outBlend);
    this.hemiLight.groundColor.lerpColors(this._indoorGround, this._outdoorGround, outBlend);

    // Wave 29: Gently drift crimson road-flare ember sparks upward
    if (this.flareEmbers && this.flareEmberBase.length > 0) {
      const posAttr = this.flareEmbers.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < this.flareEmberBase.length; i++) {
        const eb = this.flareEmberBase[i];
        const rise = ((elapsed * eb.speed + eb.phase) % 1.15);
        posAttr.setXYZ(
          i,
          eb.x + Math.sin(elapsed * 2.4 + eb.phase) * 0.08,
          0.10 + rise,
          eb.z + Math.cos(elapsed * 2.1 + eb.phase) * 0.08
        );
      }
      posAttr.needsUpdate = true;
    }

    if (this.snowMotes && this.snowMoteBase.length > 0) {
      const posAttr = this.snowMotes.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < this.snowMoteBase.length; i++) {
        const p = this.snowMoteBase[i];
        const y = 0.7 + (((p.y - elapsed * p.speed) % 14.1) + 14.1) % 14.1;
        arr[i * 3] = p.x + Math.sin(elapsed * 0.55 + p.phase) * 0.42;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = p.z + Math.cos(elapsed * 0.48 + p.phase) * 0.36;
      }
      posAttr.needsUpdate = true;
    }

    // Gentle star rotation & Fresnel volumetric light breathing
    if (this.treeStar) {
      this.treeStar.rotation.y = elapsed * 0.7;
    }
    // Wave 17 Living Mall: subtle holiday fairy-light twinkle + DR4 barricade red beacon pulse (em <= 0.42, 0 extra PointLights!)
    const twinkle = 0.28 + 0.12 * Math.sin(elapsed * 2.6);
    if (this.fairyMesh) {
      const fMat = this.fairyMesh.material as THREE.MeshStandardMaterial;
      if (fMat && "emissiveIntensity" in fMat) {
        fMat.emissiveIntensity = twinkle;
      }
    }
    for (let i = 0; i < this.treeLightMats.length; i++) {
      this.treeLightMats[i].emissiveIntensity = twinkle;
    }
    if (this.beaconMats.length > 0) {
      const bEm = 0.15 + 0.27 * (0.5 + 0.5 * Math.sin(elapsed * 3.4));
      for (let i = 0; i < this.beaconMats.length; i++) {
        this.beaconMats[i].emissiveIntensity = bEm;
      }
    }
    if (this.godRayMat) {
      this.godRayMat.uniforms.uTime.value = elapsed;
      this.godRayMat.uniforms.uOpacity.value = 0.14 + Math.sin(elapsed * 0.65) * 0.018;
    }
    if (this.mallFlickerTargets.length > 0) {
      updateMallFlickers(this.mallFlickerTargets, elapsed);
    }

    // Strict 3-Level Floor/Portal Culling (UG y < -2.2 hides ALL EG/OG1/Exterior Mall!)
    const px = playerPos.x;
    const pz = playerPos.z;
    const py = playerPos.y;
    this.isUnderground = py < -2.2;
    this.group.visible = !this.isUnderground;

    if (this.isUnderground) {
      this.isOutdoors = false;
      for (let i = 0; i < this.pointLights.length; i++) {
        this.pointLights[i].intensity = 0;
      }
      const ugZone = this.getZoneAt(px, pz, py);
      this.wave13.update(elapsed, true, false, ugZone, playerPos);
      return;
    }

    // Hard Indoor <-> Outdoor Portal Separation with 3.5m hysteresis (Mira 60-FPS budget fix!)
    if (!this.isOutdoors) {
      if (pz > 52.0 || px > 52.0 || pz < -52.0 || (px < -53.5 && pz >= 15.5 && pz <= 48.5)) this.isOutdoors = true;
    } else {
      if (pz < 48.5 && px < 48.5 && pz > -48.5 && !(px < -52.5 && pz >= 15.5 && pz <= 48.5)) this.isOutdoors = false;
    }

    const activeZone = this.getZoneAt(px, pz, py);
    const isExtZone = (z: ZoneId) =>
      z === "parking_lot" || z === "film_backlot" || z === "holiday_market" ||
      z === "biohazard_checkpoint" || z === "doomsday_bunker" || z === "radar_armored_convoy" || z === "ferris_wheel_ruin";

    for (let i = 0; i < this.exteriorChunks.length; i++) {
      const ch = this.exteriorChunks[i];
      const chunkIsExt = isExtZone(ch.zone);
      if (!this.isOutdoors && chunkIsExt) {
        // Strictly hide ALL exterior chunks while indoors (fixes security_shelter 293 DC / 193k Tris!)
        ch.group.visible = false;
        continue;
      }
      if (this.isOutdoors && !chunkIsExt) {
        // Strictly hide ALL interior wing clutter while outdoors!
        ch.group.visible = false;
        continue;
      }
      if (activeZone === "security_shelter" && ch.zone !== "security_shelter") {
        // Tight indoor Safehouse culling: hide distant wings while inside Player Quarters!
        ch.group.visible = false;
        continue;
      }
      const dist = playerPos.distanceTo(ch.center);
      ch.group.visible = ch.cullRadius < 0 ? (dist > -ch.cullRadius) : (dist < ch.cullRadius || activeZone === ch.zone);
    }

    // Zero indoor PointLight intensities when outdoors (never remove lights -> zero shader recompile!)
    for (let i = 0; i < this.pointLights.length; i++) {
      this.pointLights[i].intensity = this.isOutdoors ? 0 : this.pointLightBaseIntensity[i];
    }

    // Cull indoor Atrium core when player is deep outdoors (cuts exterior Tris by ~55k!)
    const hideIndoorCore = (this.isOutdoors && Math.hypot(px, pz) > 54.0) || (activeZone === "security_shelter" && Math.hypot(px, pz) > 28.0);
    for (let i = 0; i < this.indoorCoreObjects.length; i++) {
      this.indoorCoreObjects[i].visible = !hideIndoorCore;
    }

    // Wave 12 interior hero props vs. Sued-Faecher exterior landmarks
    this.wave12.update(elapsed, this.isOutdoors, playerPos);
    // Wave 13 Backhouse / Loading Dock / Ramp / Atrium Minigames
    this.wave13.update(elapsed, false, this.isOutdoors, activeZone, playerPos);
    // Wave 26: flickerMats are now driven smoothly by updateMallFlickers() (<= 0.45 em, Zero-GC!)
  }

  public getZoneAt(x: number, z: number, y = 0): ZoneId {
    // 1. UG Level zones (y < -2.2)
    if (y < -2.2) {
      if (x <= -49.0 && z <= -43.0) return "ug_secret_stash";
      if (z < -16.0) return "ug_warehouse";
      if (x < -24.0 && z >= 8.0) return "ug_utility";
      return "ug_garage";
    }
    // 2. Loading Dock (EG West-South)
    if (x >= -75.0 && x <= -53.5 && z >= 15.5 && z <= 48.5) {
      return "loading_dock";
    }
    // 3. Back-of-House Service Corridor Ring (EG r = 54.4..60.2, excluding exterior exits)
    const rRing = Math.hypot(x, z);
    if (rRing >= 54.4 && rRing <= 60.2 && !(z > 52.0 && x > -36 && x < 24) && !(x > 52.0 && Math.abs(z) < 22) && !(z < -52.0 && Math.abs(x) < 22)) {
      return "backhouse_corridor";
    }
    // Sued-Faecher exterior zones (strictly checked before parking_lot fallback, never falls back to atrium!)
    if (z > 52.0) {
      if (Math.hypot(x - (-56), z - 84) <= 22) return "doomsday_bunker";
      if (Math.hypot(x - 10, z - 124) <= 24) return "ferris_wheel_ruin";
      if (Math.hypot(x - 28, z - 84) <= 22) return "radar_armored_convoy";
      if (Math.hypot(x - (-16), z - 98) <= 18) return "biohazard_checkpoint";
      return "parking_lot";
    }
    if (x > 52.0 && z >= -32 && z <= 32) return "film_backlot";
    if (z < -52.0 && x >= -32 && x <= 32) return "holiday_market";

    const r = Math.hypot(x, z);
    if (r <= ATRIUM_RADIUS - 0.5) return "atrium";

    let best: ZoneId = "atrium";
    let bestScore = Infinity;
    for (const w of WINGS) {
      if (
        w.id === "atrium" || w.id === "parking_lot" || w.id === "film_backlot" || w.id === "holiday_market" ||
        w.id === "biohazard_checkpoint" || w.id === "doomsday_bunker" || w.id === "radar_armored_convoy" || w.id === "ferris_wheel_ruin" || w.id === "backhouse_corridor" || w.id === "loading_dock" || w.id === "ug_garage" || w.id === "ug_utility" || w.id === "ug_warehouse" || w.id === "ug_secret_stash"
      ) continue;
      const cosA = Math.cos(w.angleRad);
      const sinA = Math.sin(w.angleRad);
      const along = x * cosA + z * sinA;
      const perp = Math.abs(-x * sinA + z * cosA);
      if (along >= WING_START_R - 2 && perp <= WING_HALF_WIDTH + 1.5) {
        if (perp < bestScore) {
          bestScore = perp;
          best = w.id;
        }
      }
    }
    return best;
  }

  public getFloorAt(y: number): FloorId {
    if (y < -2.2) return "UG";
    return y >= OG1_HEIGHT * 0.55 ? "OG1" : "EG";
  }

  /**
   * Computes walkable floor elevation (handles EG y=0, curved OG1 balcony y=5.5, and 2 ramps).
   */
  public getFloorHeight(x: number, z: number, currentY: number): number {
    const w13Y = getWave13FloorHeight(x, z, currentY);
    if (w13Y !== null) return w13Y;
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);

    // Wave 39: Check Atrium Twin Escalators (radial EG r=7.8 -> OG1 r=17.5)
    for (const esc of ESCALATOR_RAMPS) {
      const cosA = Math.cos(esc.angle);
      const sinA = Math.sin(esc.angle);
      const along = x * cosA + z * sinA;
      const perp = -x * sinA + z * cosA;
      if (along >= esc.rStart - 0.7 && along <= esc.rEnd + 0.9 && Math.abs(perp) <= esc.halfWidth) {
        const t = THREE.MathUtils.clamp((along - esc.rStart) / (esc.rEnd - esc.rStart), 0, 1);
        const escY = t * OG1_HEIGHT;
        if (Math.abs(currentY - escY) < 2.6) {
          return escY;
        }
      }
    }

    // Check grand wooden staircases (SE +45° & NW -135°)
    for (const ramp of STAIR_RAMPS) {
      if (r >= ramp.rMin - 0.7 && r <= ramp.rMax + 0.7) {
        const diff = Math.atan2(Math.sin(angle - ramp.angle), Math.cos(angle - ramp.angle));
        if (Math.abs(diff) <= ramp.arcHalf + 0.09) {
          const t = THREE.MathUtils.clamp((diff + ramp.arcHalf) / (ramp.arcHalf * 2), 0, 1);
          const rampY = t * OG1_HEIGHT;
          if (Math.abs(currentY - rampY) < 2.6) {
            return rampY;
          }
        }
      }
    }

    // Wave 31: Truly Walkable 3D DR4 Shops (OG1 & EG floors)
    for (const shop of WALKABLE_SHOPS) {
      if (Math.abs(currentY - shop.floorY) < 1.8) {
        const cosA = Math.cos(shop.angle);
        const sinA = Math.sin(shop.angle);
        const along = x * cosA + z * sinA;
        const perp = -x * sinA + z * cosA;
        if (along >= SHOP_FRONT_R - 1.2 && along <= SHOP_FRONT_R + shop.roomDepth + 0.2 && Math.abs(perp) <= shop.roomWidth * 0.5 + 0.3) {
          return shop.floorY;
        }
      }
    }

    // OG1 Curved Gallery Balcony
    if (currentY > OG1_HEIGHT - 1.6 && r >= BALCONY_INNER_RADIUS + 0.3 && r <= ATRIUM_RADIUS - 0.4) {
      return OG1_HEIGHT;
    }

    return 0;
  }

  /**
   * Resolves player/NPC horizontal movement against central Christmas Tree planter,
   * circular atrium perimeter, wing corridors, and OG1 balcony railing.
   */
  public resolveCollision(pos: THREE.Vector3, radius: number): void {
    if (resolveWave13Collision(pos, radius)) return;
    const r = Math.hypot(pos.x, pos.z);

    // Central Christmas Tree planter obstacle on EG
    if (pos.y < 3.0 && r < 4.95 + radius) {
      const safeR = 4.95 + radius;
      if (r < 0.001) {
        pos.x = safeR;
      } else {
        pos.x = (pos.x / r) * safeR;
        pos.z = (pos.z / r) * safeR;
      }
      return;
    }

    // Wave 31: Open doorway & interior wall collision for the 6 Walkable DR4 Shops
    if (resolveWalkableShopCollision(pos, radius)) return;

    // On OG1 balcony, clamp between inner railing and outer atrium wall — EXCEPT through open Escalator Landing Doorways!
    if (pos.y >= OG1_HEIGHT - 1.2) {
      for (const esc of ESCALATOR_RAMPS) {
        const cosA = Math.cos(esc.angle);
        const sinA = Math.sin(esc.angle);
        const along = pos.x * cosA + pos.z * sinA;
        const perp = -pos.x * sinA + pos.z * cosA;
        if (along >= esc.rStart - 0.6 && along <= esc.rEnd + 1.4 && Math.abs(perp) <= esc.halfWidth) {
          const clampedPerp = THREE.MathUtils.clamp(perp, -(esc.halfWidth - radius), esc.halfWidth - radius);
          pos.x = cosA * along - sinA * clampedPerp;
          pos.z = sinA * along + cosA * clampedPerp;
          return;
        }
      }
      const minR = BALCONY_INNER_RADIUS + 0.45 + radius;
      const maxR = ATRIUM_RADIUS - 0.8 - radius;
      if (r < minR) {
        pos.x = (pos.x / Math.max(r, 0.001)) * minR;
        pos.z = (pos.z / Math.max(r, 0.001)) * minR;
      } else if (r > maxR) {
        pos.x = (pos.x / Math.max(r, 0.001)) * maxR;
        pos.z = (pos.z / Math.max(r, 0.001)) * maxR;
      }
      return;
    }

    // EG Atrium
    if (r <= ATRIUM_RADIUS - 0.8 - radius) return;

    // Seamless Exterior Districts including Klara's Sued-Faecher (Parking Lot -> Bunker / Checkpoint / Radar / Ferris Wheel)
    if (pos.z > 51.0 && pos.x >= -76 && pos.x <= 50) {
      pos.x = THREE.MathUtils.clamp(pos.x, -74 + radius, 48 - radius);
      pos.z = THREE.MathUtils.clamp(pos.z, 51.0, 140 - radius);
      // Lightweight radial collision pads around the 3 heavy exterior landmarks so player & snowplow glide around them
      const pads: [number, number, number][] = [
        [-56, 84, 5.2], // Doomsday Bunker core
        [10, 124, 6.2], // Ferris Wheel base
        [28, 79, 4.8],  // Radar Dome 1
        [37.2, 86.5, 3.8], // Radar Dome 2
      ];
      for (let i = 0; i < pads.length; i++) {
        const [cx, cz, cr] = pads[i];
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const d = Math.hypot(dx, dz);
        const minR = cr + radius;
        if (d < minR) {
          const inv = d > 0.001 ? minR / d : 1;
          pos.x = cx + (d > 0.001 ? dx * inv : minR);
          pos.z = cz + (d > 0.001 ? dz * inv : 0);
        }
      }
      return;
    }
    if (pos.x > 51.0 && pos.z >= -25 && pos.z <= 25) {
      pos.x = THREE.MathUtils.clamp(pos.x, 51.0, 96 - radius);
      pos.z = THREE.MathUtils.clamp(pos.z, -24 + radius, 24 - radius);
      return;
    }
    if (pos.z < -51.0 && pos.x >= -25 && pos.x <= 25) {
      pos.x = THREE.MathUtils.clamp(pos.x, -24 + radius, 24 - radius);
      pos.z = THREE.MathUtils.clamp(pos.z, -92 + radius, -51.0);
      return;
    }

    // Seamless Outer Mall Promenade Ring (R = 44..52)
    if (r >= 43.8 + radius && r <= 52.0 - radius) return;

    // Check if inside one of the 5 radial wings
    for (const w of WINGS) {
      if (
        w.id === "atrium" || w.id === "parking_lot" || w.id === "film_backlot" || w.id === "holiday_market" ||
        w.id === "biohazard_checkpoint" || w.id === "doomsday_bunker" || w.id === "radar_armored_convoy" || w.id === "ferris_wheel_ruin"
      ) continue;
      const cosA = Math.cos(w.angleRad);
      const sinA = Math.sin(w.angleRad);
      const along = pos.x * cosA + pos.z * sinA;
      const perp = -pos.x * sinA + pos.z * cosA;
      const maxPerp = WING_HALF_WIDTH - 0.7 - radius;
      const maxAlong = WING_END_R - 0.9 - radius;

      if (along >= WING_START_R - 3.5 && Math.abs(perp) <= maxPerp + 1.8) {
        const clampedPerp = THREE.MathUtils.clamp(perp, -maxPerp, maxPerp);
        const clampedAlong = Math.min(along, maxAlong);
        pos.x = cosA * clampedAlong - sinA * clampedPerp;
        pos.z = sinA * clampedAlong + cosA * clampedPerp;
        return;
      }
    }

    // Otherwise clamp to outer circular atrium wall
    const maxAtrium = ATRIUM_RADIUS - 0.8 - radius;
    pos.x = (pos.x / Math.max(r, 0.001)) * maxAtrium;
    pos.z = (pos.z / Math.max(r, 0.001)) * maxAtrium;
  }

  public getWingSpawnPoint(zone: ZoneId): THREE.Vector3 {
    if (zone === "atrium") return new THREE.Vector3(0, 0, 12.5);
    if (zone === "parking_lot") return new THREE.Vector3(-16, 0, 66);
    if (zone === "biohazard_checkpoint") return new THREE.Vector3(-16, 0, 88);
    if (zone === "doomsday_bunker") return new THREE.Vector3(-48, 0, 84);
    if (zone === "radar_armored_convoy") return new THREE.Vector3(20, 0, 84);
    if (zone === "ferris_wheel_ruin") return new THREE.Vector3(10, 0, 114);
    if (zone === "film_backlot") return new THREE.Vector3(70, 0, 0);
    if (zone === "holiday_market") return new THREE.Vector3(0, 0, -68);
    if (zone === "backhouse_corridor") return new THREE.Vector3(-57, 0, -4);
    if (zone === "loading_dock") return new THREE.Vector3(-62, 0, 30);
    if (zone === "ug_garage") return new THREE.Vector3(4, -5.5, 8);
    if (zone === "ug_utility") return new THREE.Vector3(-39, -5.5, 26);
    if (zone === "ug_warehouse") return new THREE.Vector3(-34, -5.5, -32);
    if (zone === "ug_secret_stash") return new THREE.Vector3(-51.5, -5.5, -45.5);
    const w = WINGS.find(x => x.id === zone) ?? WINGS[0];
    const cosA = Math.cos(w.angleRad);
    const sinA = Math.sin(w.angleRad);
    return new THREE.Vector3(cosA * 34, 0, sinA * 34);
  }
}
