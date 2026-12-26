import * as THREE from "three";
import { getIrregularBloodSplatterTexture } from "./proceduralTextures";
import { getWetBloodRoughnessMap, updateMallFlickers, type FlickerTarget } from "../render/nextGenMallShaders";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ensureUV2, getHazardChevronTexture, getCornerAOTexture, getPBRTextures, getWeatheredConcretePillarTexture, getUgParkingMarkingsTexture, getUgFloorTextDecalTexture, getUgNotausgangSignTexture,
  getContactShadowTexture, getFlareFloorBounceTexture } from "./proceduralTextures";

export const UG_FLOOR_Y = -5.5;
export const UG_CEILING_Y = -1.1;

export const UG_SECRET_STASH_POS = new THREE.Vector3(-51.5, UG_FLOOR_Y, -45.5);
export const ROULETTE_POS = new THREE.Vector3(10.5, 0, -6.5);
export const MINIGOLF_POS = new THREE.Vector3(11.0, 0, 10.5);
export const ARCADE_PINBALL_POS = new THREE.Vector3(32.5, 0, 3.8);

export interface Wave13UndergroundHandle {
  ugGroup: THREE.Group;
  ugUtilityGroup: THREE.Group;
  backhouseGroup: THREE.Group;
  loadingDockGroup: THREE.Group;
  rampEntryGroup: THREE.Group;
  atriumMinigamePropsGroup: THREE.Group;
  ready: Promise<number>;
  update: (
    elapsed: number,
    isUnderground: boolean,
    isOutdoors: boolean,
    activeZone: string,
    playerPos: THREE.Vector3
  ) => void;
}

/**
 * Deterministic Zero-GC red emergency light flicker (Luna Lookdev spec: max emissive <= 0.44).
 */
export function sampleEmergencyFlicker(elapsed: number, phase = 0): number {
  const t = elapsed + phase;
  const base = 0.36 + Math.sin(t * 2.4) * 0.05;
  const dip = Math.sin(t * 17.3) > 0.91 && Math.sin(t * 41.7) > 0.65 ? -0.18 : 0;
  return THREE.MathUtils.clamp(base + dip, 0.14, 0.44);
}

/**
 * Walkable height for UG floor (-5.5), Snowplow Ramp (ug_ramp), 2 Service Stairs, and Loading Dock.
 * Returns null if (x, z, currentY) is not on a Wave 13 walkable surface.
 */
export function getWave13FloorHeight(x: number, z: number, currentY: number): number | null {
  // 1. Snowplow-ready Parking Lot -> UG Garage Ramp (x in [4.2, 11.8], z in [24.0, 58.0])
  if (x >= 3.8 && x <= 12.2 && z >= 23.5 && z <= 58.5) {
    const t = THREE.MathUtils.clamp((58.0 - z) / 34.0, 0, 1);
    const rampY = UG_FLOOR_Y * t;
    if (Math.abs(currentY - rampY) < 2.6 || currentY < -1.0) {
      return rampY;
    }
  }

  // 2. NW Service Staircase (-44, 0..-5.5, -36): z from -43 (EG) to -31 (UG)
  if (x >= -46.8 && x <= -41.2 && z >= -43.5 && z <= -30.5) {
    const t = THREE.MathUtils.clamp((z - (-43.0)) / 12.0, 0, 1);
    const stairY = UG_FLOOR_Y * t;
    if (Math.abs(currentY - stairY) < 2.4) return stairY;
  }

  // 3. SW Service Staircase (-36, 0..-5.5, +42): z from +48 (EG) to +36 (UG)
  if (x >= -38.8 && x <= -33.2 && z >= 35.5 && z <= 48.5) {
    const t = THREE.MathUtils.clamp((48.0 - z) / 12.0, 0, 1);
    const stairY = UG_FLOOR_Y * t;
    if (Math.abs(currentY - stairY) < 2.4) return stairY;
  }

  // 4. UG Level (y < -2.2)
  if (currentY < -2.2) {
    return UG_FLOOR_Y;
  }

  // 5. Loading Dock elevated deck (x in [-74, -64], z in [18, 42]) with smooth ramp x in [-64, -58.5]
  if (x >= -74.0 && x <= -58.5 && z >= 18.0 && z <= 42.0 && currentY > -1.5) {
    if (x <= -64.0) return 1.1;
    const t = THREE.MathUtils.clamp((-58.5 - x) / 5.5, 0, 1);
    return 1.1 * t;
  }

  return null;
}

/**
 * Collision resolver for UG rooms, ug_ramp, backhouse_corridor, and loading_dock.
 * Returns true if it handled collision.
 */
export function resolveWave13Collision(pos: THREE.Vector3, radius: number): boolean {
  // On UG Ramp
  if (pos.x >= 3.8 && pos.x <= 12.2 && pos.z >= 24.0 && pos.z <= 58.0 && pos.y < -0.35) {
    pos.x = THREE.MathUtils.clamp(pos.x, 4.2 + radius, 11.8 - radius);
    return true;
  }

  // Underground level (y < -2.2)
  if (pos.y < -2.2) {
    // Allow staying within the 3 connected UG rooms:
    // ug_garage: x [-24..32], z [-16..32]
    // ug_utility: x [-54..-24], z [8..44]
    // ug_warehouse: x [-54..-14], z [-48..-16]
    // Connecting portals:
    // garage <-> utility: x ~ -24, z in [16..28]
    // garage <-> warehouse: z ~ -16, x in [-22..-10]
    // utility <-> warehouse: x in [-48..-30], z in [-16..8] (service link)
    pos.x = THREE.MathUtils.clamp(pos.x, -53.5 + radius, 31.5 - radius);
    pos.z = THREE.MathUtils.clamp(pos.z, -47.5 + radius, 43.5 - radius);

    // Keep out of unexcavated NE void (x > -14 && z < -16)
    if (pos.x > -14.0 && pos.z < -16.0) {
      const dx = pos.x - (-14.0);
      const dz = (-16.0) - pos.z;
      if (dx < dz) pos.x = -14.0 - radius;
      else pos.z = -16.0 + radius;
    }
    // Keep out of unexcavated SE void (x > -24 && z > 32) except ramp entry x in [4.2..11.8]
    if (pos.x > -24.0 && pos.z > 32.0 && !(pos.x >= 4.2 && pos.x <= 11.8)) {
      const dx = pos.x - (-24.0);
      const dz = pos.z - 32.0;
      if (dx < dz) pos.x = -24.0 - radius;
      else pos.z = 32.0 - radius;
    }

    // Concrete pillar grid inside ug_garage (12x12m spacing)
    if (pos.x >= -20 && pos.x <= 28 && pos.z >= -12 && pos.z <= 28) {
      const pxGrid = [-12, 0, 12, 24];
      const pzGrid = [-8, 4, 16, 28];
      for (let i = 0; i < pxGrid.length; i++) {
        for (let j = 0; j < pzGrid.length; j++) {
          const cx = pxGrid[i];
          const cz = pzGrid[j];
          // Leave ramp mouth clear at (12, 28) and (0, 28)
          if (cz === 28 && (cx === 0 || cx === 12)) continue;
          const dx = pos.x - cx;
          const dz = pos.z - cz;
          const d = Math.hypot(dx, dz);
          const minR = 0.65 + radius;
          if (d < minR) {
            const inv = d > 0.001 ? minR / d : 1;
            pos.x = cx + (d > 0.001 ? dx * inv : minR);
            pos.z = cz + (d > 0.001 ? dz * inv : 0);
          }
        }
      }
    }
    return true;
  }

  // Loading Dock (EG, x in [-74..-54], z in [16..48]) + driveway to Parking Lot (x in [-54..-36], z in [44..54])
  if (pos.x >= -74.5 && pos.x <= -53.5 && pos.z >= 15.5 && pos.z <= 48.5) {
    pos.x = THREE.MathUtils.clamp(pos.x, -73.5 + radius, -53.5);
    pos.z = THREE.MathUtils.clamp(pos.z, 16.5 + radius, 47.5 - radius);
    return true;
  }

  // Back-of-House Service Ring (EG, r in [54.6..59.8])
  const r = Math.hypot(pos.x, pos.z);
  if (r >= 54.4 && r <= 60.0) {
    const minR = 55.2 + radius;
    const maxR = 59.2 - radius;
    if (r < minR) {
      pos.x = (pos.x / r) * minR;
      pos.z = (pos.z / r) * minR;
    } else if (r > maxR) {
      pos.x = (pos.x / r) * maxR;
      pos.z = (pos.z / r) * maxR;
    }
    return true;
  }

  return false;
}

function makeSignTexture(lines: string[], bg: string, border: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = border;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 502, 118);
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (lines.length === 1) {
    ctx.font = "800 34px system-ui, -apple-system, sans-serif";
    ctx.fillText(lines[0], 256, 64);
  } else {
    ctx.font = "800 28px system-ui, -apple-system, sans-serif";
    ctx.fillText(lines[0], 256, 44);
    ctx.font = "600 20px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(lines[1], 256, 86);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function sanitizeGlb(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const phys = m as THREE.MeshPhysicalMaterial;
      if ("transmission" in phys && phys.transmission > 0) {
        phys.transmission = 0;
        phys.transparent = true;
        phys.opacity = Math.min(phys.opacity || 0.45, 0.48);
      }
      const std = m as THREE.MeshStandardMaterial;
      if (std.emissiveIntensity !== undefined && std.emissiveIntensity > 0.44) {
        std.emissiveIntensity = 0.44;
      }
    }
  });
}

export function createWave13UndergroundWorld(parentGroup: THREE.Group): Wave13UndergroundHandle {
  const ugGroup = new THREE.Group();
  ugGroup.name = "Wave13_UG_Level";
  ugGroup.visible = false;

  const ugGarageGroup = new THREE.Group();
  ugGarageGroup.name = "Wave13_UG_Garage";
  const ugUtilityGroup = new THREE.Group();
  ugUtilityGroup.name = "Wave13_UG_Utility";
  const ugWarehouseGroup = new THREE.Group();
  ugWarehouseGroup.name = "Wave13_UG_Warehouse";
  ugGroup.add(ugGarageGroup, ugUtilityGroup, ugWarehouseGroup);

  const backhouseGroup = new THREE.Group();
  backhouseGroup.name = "Wave13_Backhouse_Ring";
  backhouseGroup.visible = false;

  const loadingDockGroup = new THREE.Group();
  loadingDockGroup.name = "Wave13_Loading_Dock";
  loadingDockGroup.visible = false;

  const rampEntryGroup = new THREE.Group();
  rampEntryGroup.name = "Wave13_UG_Ramp_Entry";
  rampEntryGroup.visible = false;

  const atriumMinigamePropsGroup = new THREE.Group();
  atriumMinigamePropsGroup.name = "Wave13_Atrium_Minigames";

  parentGroup.add(ugGroup, backhouseGroup, loadingDockGroup, rampEntryGroup, atriumMinigamePropsGroup);

  const concretePbr = getPBRTextures("concreteShelter", 10, 10);
  const metalPbr = getPBRTextures("gunmetal", 4, 4);
  const snowPbr = getPBRTextures("snowyAsphalt", 6, 6);

  // Wave 35 Horror-Director: Dual-roughness wet puddle UG concrete (glossy wet patches 0.09 beside gritty concrete 0.82, 0 transmission!)
  const ugFloorMat = new THREE.MeshPhysicalMaterial({
    color: 0x5c6572,
    map: concretePbr.map,
    aoMap: concretePbr.aoMap,
    normalMap: concretePbr.normalMap,
    roughnessMap: concretePbr.roughnessMap,
    roughness: 0.95,
    metalness: 0.06,
    clearcoat: 0.55,
    clearcoatRoughness: 0.14,
    clearcoatRoughnessMap: concretePbr.roughnessMap,
    envMapIntensity: 1.25,
  });

  const ugCeilingMat = new THREE.MeshStandardMaterial({
    color: 0x3b434f,
    map: concretePbr.map,
    aoMap: concretePbr.aoMap,
    normalMap: concretePbr.normalMap,
    emissive: 0x161b22,
    emissiveIntensity: 0.22,
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 0.65,
  });

  const makeUgConcreteWallTexture = (): THREE.CanvasTexture => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d")!;
    // Base weathered light-warm concrete
    ctx.fillStyle = "#6c737c";
    ctx.fillRect(0, 0, 512, 512);
    // Concrete panel joints & subtle mottling
    for (let i = 0; i < 650; i++) {
      const gx = (i * 73) % 512;
      const gy = (i * 137) % 512;
      const v = 92 + ((i * 29) % 34);
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.22)`;
      ctx.fillRect(gx, gy, 18 + (i % 24), 10 + (i % 16));
    }
    ctx.strokeStyle = "rgba(32,36,42,0.52)";
    ctx.lineWidth = 3;
    for (let x = 0; x <= 512; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 256);
    ctx.lineTo(512, 256);
    ctx.stroke();
    // Wave 35 Horror-Director: Heavy bottom-up damp grime, vertical rust drip streaks, scuffed concrete & peeling paint flakes!
    const topDamp = ctx.createLinearGradient(0, 0, 0, 96);
    topDamp.addColorStop(0, "rgba(18,16,15,0.62)");
    topDamp.addColorStop(1, "rgba(18,16,15,0)");
    ctx.fillStyle = topDamp;
    ctx.fillRect(0, 0, 512, 96);
    for (let s = 0; s < 18; s++) {
      const rx = (s * 31 + 19) % 504;
      const rLen = 70 + ((s * 47) % 190);
      const rW = 3 + (s % 5);
      const rustG = ctx.createLinearGradient(0, 0, 0, rLen);
      rustG.addColorStop(0, "rgba(92,38,18,0.58)");
      rustG.addColorStop(0.5, "rgba(68,32,16,0.34)");
      rustG.addColorStop(1, "rgba(42,26,18,0)");
      ctx.fillStyle = rustG;
      ctx.fillRect(rx, 0, rW, rLen);
    }
    // Peeling paint patches & exposed dark concrete blisters
    for (let p = 0; p < 24; p++) {
      const px = (p * 67 + 23) % 470;
      const py = 110 + ((p * 43) % 210);
      const pw = 14 + (p % 26);
      const ph = 8 + ((p * 7) % 18);
      ctx.fillStyle = "rgba(38,42,48,0.56)";
      ctx.fillRect(px, py, pw, ph);
      ctx.fillStyle = "rgba(176,182,190,0.28)";
      ctx.fillRect(px, py, pw, 2);
    }
    const grime = ctx.createLinearGradient(0, 360, 0, 512);
    grime.addColorStop(0, "rgba(22,20,18,0)");
    grime.addColorStop(0.45, "rgba(24,20,16,0.48)");
    grime.addColorStop(1, "rgba(12,13,15,0.84)");
    ctx.fillStyle = grime;
    ctx.fillRect(0, 360, 512, 152);
    // Painted B1 industrial amber-ochre & dark charcoal safety stripe band
    ctx.fillStyle = "#2b3038";
    ctx.fillRect(0, 338, 512, 46);
    ctx.fillStyle = "#b88926";
    ctx.fillRect(0, 344, 512, 10);
    ctx.fillRect(0, 370, 512, 8);
    ctx.fillStyle = "#d8dce2";
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("SEKTOR B1 · UG", 128, 362);
    ctx.fillText("SEKTOR B1 · UG", 384, 362);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 1);
    return tex;
  };
  const ugWallTex = makeUgConcreteWallTexture();

  const ugWallMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    map: ugWallTex,
    aoMap: concretePbr.aoMap,
    normalMap: concretePbr.normalMap,
    roughness: 0.72,
    metalness: 0.05,
    envMapIntensity: 1.25,
  });

  const hazardTex = getHazardChevronTexture();
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: hazardTex,
    roughness: 0.38,
    metalness: 0.28,
    envMapIntensity: 1.25,
  });

  const concretePillarTex = getWeatheredConcretePillarTexture();
  const exteriorPillarMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8d0,
    map: concretePillarTex,
    aoMap: concretePbr.aoMap,
    normalMap: concretePbr.normalMap,
    roughness: 0.90,
    metalness: 0.02,
    envMapIntensity: 0.85,
  });

  const puddleCanvas = document.createElement("canvas");
  puddleCanvas.width = 128;
  puddleCanvas.height = 128;
  const pCtx = puddleCanvas.getContext("2d")!;
  pCtx.clearRect(0, 0, 128, 128);
  const lobes: [number, number, number][] = [
    [62, 64, 42], [44, 54, 28], [82, 70, 26], [56, 82, 24], [74, 48, 22],
  ];
  for (const [lx, ly, lr] of lobes) {
    const g = pCtx.createRadialGradient(lx, ly, lr * 0.15, lx, ly, lr);
    g.addColorStop(0.0, "rgba(18, 24, 30, 0.82)");
    g.addColorStop(0.65, "rgba(14, 19, 25, 0.45)");
    g.addColorStop(1.0, "rgba(14, 19, 25, 0.0)");
    pCtx.fillStyle = g;
    pCtx.beginPath();
    pCtx.arc(lx, ly, lr, 0, Math.PI * 2);
    pCtx.fill();
  }
  const puddleTex = new THREE.CanvasTexture(puddleCanvas);
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x080c12,
    map: puddleTex,
    transparent: true,
    opacity: 0.68,
    roughness: 0.28,
    metalness: 0.22,
    envMapIntensity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const emergencyLightMat = new THREE.MeshStandardMaterial({
    color: 0x8a1820,
    emissive: 0xc82630,
    emissiveIntensity: 0.42,
    roughness: 0.28,
    metalness: 0.05,
  });

  const emBounceCanvas = document.createElement("canvas");
  emBounceCanvas.width = 128;
  emBounceCanvas.height = 128;
  const emCtx = emBounceCanvas.getContext("2d")!;
  const emGrad = emCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  emGrad.addColorStop(0.0, "rgba(215, 42, 54, 1.0)");
  emGrad.addColorStop(0.45, "rgba(195, 32, 44, 0.42)");
  emGrad.addColorStop(1.0, "rgba(195, 32, 44, 0.0)");
  emCtx.fillStyle = emGrad;
  emCtx.fillRect(0, 0, 128, 128);
  const emBounceTex = new THREE.CanvasTexture(emBounceCanvas);
  const emergencyBounceMat = new THREE.MeshBasicMaterial({
    map: emBounceTex,
    color: 0xc82630,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const fluoroMat = new THREE.MeshStandardMaterial({
    color: 0xc8ded6,
    emissive: 0x8cc7b2,
    emissiveIntensity: 0.38,
    roughness: 0.25,
    metalness: 0.05,
  });

  const shutterMat = new THREE.MeshStandardMaterial({
    color: 0x525b66,
    map: metalPbr.map,
    aoMap: metalPbr.aoMap,
    normalMap: metalPbr.normalMap,
    roughness: 0.46,
    metalness: 0.78,
  });

  const pipeMat = new THREE.MeshStandardMaterial({
    color: 0x6f7882,
    roughness: 0.42,
    metalness: 0.74,
  });

  const dummy = new THREE.Object3D();

  // =========================================================================
  // A. UG TIEFGAARAGE (ug_garage: x -24..32, z -16..32, y = -5.5)
  // =========================================================================
  {
    const floorGeo = ensureUV2(new THREE.BoxGeometry(56, 0.3, 48));
    const floor = new THREE.Mesh(floorGeo, ugFloorMat);
    floor.position.set(4, UG_FLOOR_Y - 0.15, 8);
    floor.receiveShadow = true;
    ugGarageGroup.add(floor);

    const ceil = new THREE.Mesh(new THREE.BoxGeometry(56, 0.3, 48), ugCeilingMat);
    ceil.position.set(4, UG_CEILING_Y + 0.15, 8);
    ugGarageGroup.add(ceil);

    // Perimeter walls (East x=32, North z=-16 partial, South z=32 partial)
    const wallEast = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.6, 4.4, 48)), ugWallMat);
    wallEast.position.set(32, UG_FLOOR_Y + 2.2, 8);
    const wallNorth = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(42, 4.4, 0.6)), ugWallMat);
    wallNorth.position.set(11, UG_FLOOR_Y + 2.2, -16);
    const wallSouthL = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(28, 4.4, 0.6)), ugWallMat);
    wallSouthL.position.set(-10, UG_FLOOR_Y + 2.2, 32);
    const wallSouthR = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(20, 4.4, 0.6)), ugWallMat);
    wallSouthR.position.set(22, UG_FLOOR_Y + 2.2, 32);
    ugGarageGroup.add(wallEast, wallNorth, wallSouthL, wallSouthR);

    // Instanced concrete pillars + hazard bands (12x12m grid -> 14 pillars = 2 DrawCalls!)
    const pillarPositions: [number, number][] = [];
    for (const cx of [-12, 0, 12, 24]) {
      for (const cz of [-8, 4, 16, 28]) {
        if (cz === 28 && (cx === 0 || cx === 12)) continue;
        pillarPositions.push([cx, cz]);
      }
    }
    const pillarGeo = ensureUV2(new THREE.BoxGeometry(1.1, 4.4, 1.1));
    const pillarInst = new THREE.InstancedMesh(pillarGeo, ugWallMat, pillarPositions.length);
    const bandGeo = new THREE.BoxGeometry(1.16, 0.55, 1.16);
    const bandInst = new THREE.InstancedMesh(bandGeo, hazardMat, pillarPositions.length);
    pillarPositions.forEach(([cx, cz], i) => {
      dummy.position.set(cx, UG_FLOOR_Y + 2.2, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pillarInst.setMatrixAt(i, dummy.matrix);
      dummy.position.set(cx, UG_FLOOR_Y + 1.15, cz);
      dummy.updateMatrix();
      bandInst.setMatrixAt(i, dummy.matrix);
    });
    ugGarageGroup.add(pillarInst, bandInst);

    // Wave 28: UG Concrete Pillar & Perimeter Wall Corner AO Skirts (1 single InstancedMesh = +1 DC!)
    {
      const ugAoGeo = new THREE.PlaneGeometry(1, 0.55);
      const ugAoMat = new THREE.MeshBasicMaterial({
        map: getCornerAOTexture(),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const ugAoMats: THREE.Matrix4[] = [];
      const aoD = new THREE.Object3D();
      // 4 sides around every UG concrete pillar
      for (const [cx, cz] of pillarPositions) {
        const offsets: [number, number, number][] = [
          [0, 0.58, 0],
          [0, -0.58, Math.PI],
          [0.58, 0, Math.PI * 0.5],
          [-0.58, 0, -Math.PI * 0.5],
        ];
        for (const [ox, oz, ry] of offsets) {
          aoD.position.set(cx + ox, UG_FLOOR_Y + 0.275, cz + oz);
          aoD.rotation.set(0, ry, 0);
          aoD.scale.set(1.18, 1, 1);
          aoD.updateMatrix();
          ugAoMats.push(aoD.matrix.clone());
        }
      }
      // Garage perimeter wall base skirts (East, North, SouthL, SouthR)
      const wallSkirts: [number, number, number, number][] = [
        [31.65, 8, 48, -Math.PI * 0.5],
        [11, -15.65, 42, 0],
        [-10, 31.65, 28, Math.PI],
        [22, 31.65, 20, Math.PI],
      ];
      for (const [wx, wz, wLen, wRot] of wallSkirts) {
        aoD.position.set(wx, UG_FLOOR_Y + 0.275, wz);
        aoD.rotation.set(0, wRot, 0);
        aoD.scale.set(wLen, 1, 1);
        aoD.updateMatrix();
        ugAoMats.push(aoD.matrix.clone());
      }
      const ugCornerAOInst = new THREE.InstancedMesh(ugAoGeo, ugAoMat, ugAoMats.length);
      ugCornerAOInst.name = "wave28_ug_corner_ao_skirts";
      for (let i = 0; i < ugAoMats.length; i++) ugCornerAOInst.setMatrixAt(i, ugAoMats[i]);
      ugCornerAOInst.instanceMatrix.needsUpdate = true;
      ugGarageGroup.add(ugCornerAOInst);
    }

    // Wave 27: Organic irregular dark oil/meltwater puddles (feathered PlaneGeometry — ZERO giant flat red-beige ovals!)
    const puddleGeo = new THREE.PlaneGeometry(3.4, 2.7);
    puddleGeo.rotateX(-Math.PI / 2);
    const puddleCoords: [number, number, number][] = [
      [-5.5, 9.2, 1.05], [7.5, 16.5, 1.15], [16, 2, 1.0], [-14, -4, 1.1],
      [4, -6, 0.95], [20, 14, 1.1], [-2, 23, 1.0], [10, 6, 0.9],
    ];
    const puddleInst = new THREE.InstancedMesh(puddleGeo, puddleMat, puddleCoords.length);
    puddleCoords.forEach(([px, pz, sc], i) => {
      dummy.position.set(px, UG_FLOOR_Y + 0.018, pz);
      dummy.rotation.set(0, i * 0.85, 0);
      dummy.scale.set(sc, 1, sc * 0.82);
      dummy.updateMatrix();
      puddleInst.setMatrixAt(i, dummy.matrix);
    });
    ugGarageGroup.add(puddleInst);

    // Wave 27: Instanced red emergency ceiling light strips (removed giant flat red floor bounce ovals -> cleaner floor & -1 DC!)
    const emCoords: [number, number][] = [
      [-16, -8], [0, -8], [16, -8],
      [-16, 8], [4, 8], [22, 8],
      [-12, 24], [8, 24], [24, 24],
    ];
    const emStripGeo = new THREE.BoxGeometry(2.6, 0.12, 0.24);
    const emInst = new THREE.InstancedMesh(emStripGeo, emergencyLightMat, emCoords.length);
    emCoords.forEach(([ex, ez], i) => {
      dummy.position.set(ex, UG_CEILING_Y - 0.12, ez);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      emInst.setMatrixAt(i, dummy.matrix);
    });
    ugGarageGroup.add(emInst);

    // Wave 27: Industrial Concrete Ceiling Cross-Beams (+1 DC — breaks pitch-black UG ceiling void!)
    const ugBeamGeo = ensureUV2(new THREE.BoxGeometry(54, 0.44, 0.56));
    const ugBeamZ = [-8, 4, 16, 28];
    const ugBeamInst = new THREE.InstancedMesh(ugBeamGeo, ugWallMat, ugBeamZ.length);
    ugBeamZ.forEach((bz, i) => {
      dummy.position.set(4, UG_CEILING_Y - 0.22, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ugBeamInst.setMatrixAt(i, dummy.matrix);
    });
    ugGarageGroup.add(ugBeamInst);

    // Wave 35 Horror-Director: High-contrast sodium-amber pool + deep crimson emergency backlighting for dramatic UG silhouettes (0 extra DC!)
    const ugAmberLight = new THREE.PointLight(0xffad5c, 16, 20, 1.7);
    ugAmberLight.position.set(1.5, UG_CEILING_Y - 0.8, 7.5);
    const ugRedLight = new THREE.PointLight(0xff261e, 44, 26, 1.45);
    ugRedLight.position.set(-7.5, UG_CEILING_Y - 0.9, 6.5);
    const ugRedBacklight = new THREE.PointLight(0xe61a22, 42, 26, 1.45);
    ugRedBacklight.position.set(11.5, UG_CEILING_Y - 0.8, 16.5);
    ugGarageGroup.add(ugAmberLight, ugRedLight, ugRedBacklight);

    // Wave 26 Next-Gen UG Katakomben & Tiefgarage: Overhead industrial vent ducts, flickering fluorescents & wet arterial blood drag trails (+3 DC)
    const ugDuctGeo = ensureUV2(new THREE.BoxGeometry(0.95, 0.42, 42.0));
    const ugDuctInst = new THREE.InstancedMesh(ugDuctGeo, pipeMat, 3);
    [-10, 4, 18].forEach((dx, i) => {
      dummy.position.set(dx, UG_CEILING_Y - 0.34, 8);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ugDuctInst.setMatrixAt(i, dummy.matrix);
    });
    const ugFluoroGeo = new THREE.BoxGeometry(0.24, 0.08, 2.4);
    const ugFluoroInst = new THREE.InstancedMesh(ugFluoroGeo, fluoroMat, 6);
    [[-12, -2], [0, 10], [12, 2], [22, 14], [-6, 20], [14, 22]].forEach(([fx, fz], i) => {
      dummy.position.set(fx, UG_CEILING_Y - 0.10, fz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ugFluoroInst.setMatrixAt(i, dummy.matrix);
    });
    const ugBloodMat = new THREE.MeshStandardMaterial({
      map: getIrregularBloodSplatterTexture(),
      roughnessMap: getWetBloodRoughnessMap(),
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.75,
      transparent: true,
      alphaTest: 0.04,
      opacity: 0.90,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const ugBloodGeo = ensureUV2(new THREE.PlaneGeometry(1.75, 1.75));
    ugBloodGeo.rotateX(-Math.PI / 2);
    const ugBloodInst = new THREE.InstancedMesh(ugBloodGeo, ugBloodMat, 10);
    [[-4, 6], [-2.4, 7.6], [-0.8, 9.4], [6, 14], [8.2, 16.2], [12, 4], [-14, 2], [-18, 12], [-22, 18], [4, -4]].forEach(([bx, bz], i) => {
      dummy.position.set(bx, UG_FLOOR_Y + 0.025, bz);
      dummy.rotation.set(0, i * 1.15, 0);
      dummy.scale.set(0.8 + (i % 3) * 0.35, 1, 1.1 + (i % 2) * 0.45);
      dummy.updateMatrix();
      ugBloodInst.setMatrixAt(i, dummy.matrix);
    });
    ugGarageGroup.add(ugDuctInst, ugFluoroInst, ugBloodInst);

    // === WAVE 29: UG Katakomben & Tiefgarage 2016-AAA Industrial Realism (+6 DC total) ===
    {
      // 1. Worn Painted Parking Stall Lines, Bay Numbers & Directional Arrows (+1 DC InstancedMesh)
      const parkTex = getUgParkingMarkingsTexture();
      const parkMat = new THREE.MeshStandardMaterial({
        map: parkTex,
        color: 0xd8dde4,
        opacity: 0.72,
        roughness: 0.82,
        metalness: 0.02,
        transparent: true,
        alphaTest: 0.03,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const parkGeo = ensureUV2(new THREE.PlaneGeometry(7.2, 7.2));
      parkGeo.rotateX(-Math.PI / 2);
      const parkCoords: [number, number, number][] = [
        [1.2, 10.6, 0],
        [-7.2, 10.6, 0],
        [9.8, 10.6, 0],
        [1.2, 2.2, 0],
        [-7.2, 2.2, 0],
        [9.8, 2.2, 0],
        [1.2, 19.0, 0],
        [18.2, 10.6, Math.PI],
        [18.2, 2.2, Math.PI],
        [-15.6, 6.4, Math.PI * 0.5],
      ];
      const parkInst = new THREE.InstancedMesh(parkGeo, parkMat, parkCoords.length);
      parkInst.name = "wave29_ug_parking_markings";
      parkCoords.forEach(([px, pz, rot], i) => {
        dummy.position.set(px, UG_FLOOR_Y + 0.015, pz);
        dummy.rotation.set(0, rot, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        parkInst.setMatrixAt(i, dummy.matrix);
      });
      parkInst.instanceMatrix.needsUpdate = true;
      ugGarageGroup.add(parkInst);

      // Wave 32 (Nora Fix #4): Exact single world-space floor decals (ZERO 3x AUSFAHRT tiling!)
      const makeSingleFloorDecal = (kind: "ausfahrt" | "lager", x: number, z: number, size: number, rotY: number, name: string) => {
        const dGeo = ensureUV2(new THREE.PlaneGeometry(size, size));
        dGeo.rotateX(-Math.PI / 2);
        const dMat = new THREE.MeshStandardMaterial({
          map: getUgFloorTextDecalTexture(kind),
          roughness: 0.84,
          metalness: 0.02,
          transparent: true,
          alphaTest: 0.04,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        });
        const m = new THREE.Mesh(dGeo, dMat);
        m.name = name;
        m.position.set(x, UG_FLOOR_Y + 0.019, z);
        m.rotation.y = rotY;
        m.receiveShadow = true;
        return m;
      };
      // 1x AUSFAHRT ↑ centered cleanly on the main driving lane (facing north toward shutter door!)
      ugGarageGroup.add(makeSingleFloorDecal("ausfahrt", 2.2, 6.2, 4.4, 0, "wave32_ug_decal_ausfahrt_single"));
      // 1x LAGER → right in front of the warehouse passage
      ugGarageGroup.add(makeSingleFloorDecal("lager", -14.5, -6.0, 4.0, Math.PI, "wave32_ug_decal_lager_single"));

      // Instanced concrete wheel-stops along UG parking bays (+1 DC)
      const stopGeo = ensureUV2(new THREE.BoxGeometry(2.1, 0.16, 0.24));
      const stopMat = new THREE.MeshStandardMaterial({
        color: 0x7b8088,
        roughness: 0.88,
        metalness: 0.04,
      });
      const stopCoords: [number, number, number][] = [
        [-7.2, -7.8, 0],
        [-7.2, 7.8, 0],
        [9.8, 7.8, 0],
        [18.2, 14.5, Math.PI * 0.5],
        [18.2, 19.5, Math.PI * 0.5],
        [-14.2, 21.0, 0],
      ];
      const stopInst = new THREE.InstancedMesh(stopGeo, stopMat, stopCoords.length);
      stopInst.name = "wave32_ug_wheel_stops";
      stopInst.receiveShadow = true;
      stopCoords.forEach(([sx, sz, srot], i) => {
        dummy.position.set(sx, UG_FLOOR_Y + 0.08, sz);
        dummy.rotation.set(0, srot, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stopInst.setMatrixAt(i, dummy.matrix);
      });
      stopInst.instanceMatrix.needsUpdate = true;
      ugGarageGroup.add(stopInst);

      // 2. Overhead Red Fire-Sprinkler Pipes (+1 DC) & Galvanized Cable Trays (+1 DC) cleanly beneath concrete ceiling beams!
      const firePipeMat = new THREE.MeshStandardMaterial({
        color: 0xa62020,
        roughness: 0.34,
        metalness: 0.64,
        envMapIntensity: 1.35,
      });
      const firePipeGeo = new THREE.CylinderGeometry(0.068, 0.068, 44.0, 8);
      firePipeGeo.rotateX(Math.PI / 2);
      const pipeXs = [-14.5, -5.2, 3.2, 11.4, 19.8, 27.0];
      const firePipeInst = new THREE.InstancedMesh(firePipeGeo, firePipeMat, pipeXs.length);
      firePipeInst.name = "wave29_ug_fire_sprinkler_pipes";
      pipeXs.forEach((px, i) => {
        dummy.position.set(px, UG_CEILING_Y - 0.52, 8);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        firePipeInst.setMatrixAt(i, dummy.matrix);
      });
      firePipeInst.instanceMatrix.needsUpdate = true;

      const trayMat = new THREE.MeshStandardMaterial({
        color: 0x7c8692,
        map: metalPbr.map,
        roughness: 0.38,
        metalness: 0.80,
        envMapIntensity: 1.30,
      });
      const trayGeo = ensureUV2(new THREE.BoxGeometry(0.54, 0.09, 44.0));
      const trayXs = [-8.4, 1.4, 14.6, 23.2];
      const trayInst = new THREE.InstancedMesh(trayGeo, trayMat, trayXs.length);
      trayInst.name = "wave29_ug_cable_trays";
      trayXs.forEach((tx, i) => {
        dummy.position.set(tx, UG_CEILING_Y - 0.58, 8);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        trayInst.setMatrixAt(i, dummy.matrix);
      });
      trayInst.instanceMatrix.needsUpdate = true;
      ugGarageGroup.add(firePipeInst, trayInst);

      // 3. Glowing Red NOTAUSGANG Emergency Exit Signs (+1 DC InstancedMesh — blooms crisply through UnrealBloomPass!)
      const exitTex = getUgNotausgangSignTexture();
      const exitMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: exitTex,
        emissive: 0xff3b3b,
        emissiveMap: exitTex,
        emissiveIntensity: 1.55,
        roughness: 0.25,
        metalness: 0.10,
      });
      const exitGeo = new THREE.BoxGeometry(1.48, 0.48, 0.10);
      const exitCoords: [number, number, number][] = [
        [2.2, 1.2, 0],
        [-6.5, 4.2, 0],
        [8.0, 23.5, Math.PI],
        [22.5, 8.0, -Math.PI * 0.5],
        [-18.0, 14.0, Math.PI * 0.5],
        [12.0, -14.8, 0],
      ];
      const exitInst = new THREE.InstancedMesh(exitGeo, exitMat, exitCoords.length);
      exitInst.name = "wave29_ug_notausgang_signs";
      exitCoords.forEach(([ex, ez, rot], i) => {
        dummy.position.set(ex, UG_CEILING_Y - 0.72, ez);
        dummy.rotation.set(0, rot, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        exitInst.setMatrixAt(i, dummy.matrix);
      });
      exitInst.instanceMatrix.needsUpdate = true;
      ugGarageGroup.add(exitInst);

      // 4. UG Burning Crimson Emergency Road Flares (+2 DC InstancedMeshes, 0 extra PointLights!)
      const ugFlareCoords: [number, number][] = [
        [-0.4, 8.4],
        [6.2, 11.2],
        [-10.8, 3.6],
        [14.5, 16.2],
      ];
      const ugFlareGeo = new THREE.CylinderGeometry(0.035, 0.038, 0.36, 8);
      ugFlareGeo.rotateZ(Math.PI * 0.48);
      const ugFlareMat = new THREE.MeshStandardMaterial({
        color: 0x3a1210,
        emissive: 0xd82414,
        emissiveIntensity: 1.05,
        roughness: 0.42,
        metalness: 0.08,
      });
      const ugFlareInst = new THREE.InstancedMesh(ugFlareGeo, ugFlareMat, ugFlareCoords.length);
      ugFlareInst.name = "wave29_ug_emergency_flares";

      const ugFlareBounceGeo = new THREE.PlaneGeometry(2.4, 2.4);
      ugFlareBounceGeo.rotateX(-Math.PI / 2);
      const ugFlareBounceMat = new THREE.MeshBasicMaterial({
        map: getFlareFloorBounceTexture(),
        color: 0xb81a10,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ugFlareBounceInst = new THREE.InstancedMesh(ugFlareBounceGeo, ugFlareBounceMat, ugFlareCoords.length);
      ugFlareBounceInst.name = "wave29_ug_flare_bounces";

      ugFlareCoords.forEach(([fx, fz], i) => {
        dummy.position.set(fx, UG_FLOOR_Y + 0.045, fz);
        dummy.rotation.set(0, i * 1.3 + 0.5, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ugFlareInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(fx, UG_FLOOR_Y + 0.022, fz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ugFlareBounceInst.setMatrixAt(i, dummy.matrix);
      });
      ugFlareInst.instanceMatrix.needsUpdate = true;
      ugFlareBounceInst.instanceMatrix.needsUpdate = true;
      ugGarageGroup.add(ugFlareInst, ugFlareBounceInst);
    }

    // Diegetic UG Garage sign
    const signTex = makeSignTexture(
      ["TIEFGARAGE B1 · AUSFAHRT BLOCKIERT", "SCHEINWERFER AN — TUEREN ZU"],
      "#181216",
      "#C82630",
      "#f4efe6"
    );
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(5.4, 1.3),
      new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.34, roughness: 0.45 })
    );
    sign.position.set(8, UG_FLOOR_Y + 3.2, 31.5);
    sign.rotation.y = Math.PI;
    ugGarageGroup.add(sign);

    // Snowplow Ramp geometry inside UG (x = 8, z = 24..58, y = -5.5..0)
    const rampLen = Math.hypot(34, 5.5);
    const rampSlope = Math.atan2(5.5, 34.0);
    const rampDeck = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(7.6, 0.35, rampLen)), ugFloorMat);
    rampDeck.position.set(8.0, UG_FLOOR_Y * 0.5 - 0.17, 41.0);
    rampDeck.rotation.x = -rampSlope;
    rampDeck.receiveShadow = true;
    const rampWallL = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.45, 4.4, rampLen)), ugWallMat);
    rampWallL.position.set(4.0, UG_FLOOR_Y * 0.5 + 2.0, 41.0);
    rampWallL.rotation.x = -rampSlope;
    const rampWallR = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.45, 4.4, rampLen)), ugWallMat);
    rampWallR.position.set(12.0, UG_FLOOR_Y * 0.5 + 2.0, 41.0);
    rampWallR.rotation.x = -rampSlope;
    ugGarageGroup.add(rampDeck, rampWallL, rampWallR);

    // Wave 24 Anti-Plastic Rule #2 & #4: Weathered poured-concrete Parking Lot ramp pillars + chamfered base plinths + reflective hazard chevron bands
    const entryPortal = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(8.8, 0.72, 1.22)), hazardMat);
    entryPortal.position.set(8.0, 3.62, 58.0);
    const entryPillarGeo = ensureUV2(new THREE.BoxGeometry(0.76, 3.8, 1.2));
    const entryPillars = new THREE.InstancedMesh(entryPillarGeo, exteriorPillarMat, 2);
    const plinthGeo = ensureUV2(new THREE.CylinderGeometry(0.74, 0.92, 0.56, 4));
    plinthGeo.rotateY(Math.PI / 4);
    const plinthInst = new THREE.InstancedMesh(plinthGeo, exteriorPillarMat, 2);
    const chevronBandGeo = ensureUV2(new THREE.BoxGeometry(0.82, 0.54, 1.26));
    const chevronInst = new THREE.InstancedMesh(chevronBandGeo, hazardMat, 2);
    const pDummy = new THREE.Object3D();
    [3.9, 12.1].forEach((px, idx) => {
      pDummy.position.set(px, 1.9, 58.0);
      pDummy.scale.set(1, 1, 1);
      pDummy.updateMatrix();
      entryPillars.setMatrixAt(idx, pDummy.matrix);
      pDummy.position.set(px, 0.28, 58.0);
      pDummy.scale.set(1.0, 1.0, 1.32);
      pDummy.updateMatrix();
      plinthInst.setMatrixAt(idx, pDummy.matrix);
      pDummy.position.set(px, 1.18, 58.0);
      pDummy.scale.set(1, 1, 1);
      pDummy.updateMatrix();
      chevronInst.setMatrixAt(idx, pDummy.matrix);
    });
    entryPillars.instanceMatrix.needsUpdate = true;
    plinthInst.instanceMatrix.needsUpdate = true;
    chevronInst.instanceMatrix.needsUpdate = true;
    const entrySignTex = makeSignTexture(
      ["TIEFGARAGE B1 · EINFAHRT", "SCHNEEPFLUG-RAMPE (34m)"],
      "#141820",
      "#D4A024",
      "#f8fafc"
    );
    const entrySign = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 1.35),
      new THREE.MeshStandardMaterial({ map: entrySignTex, emissiveMap: entrySignTex, emissive: 0xffffff, emissiveIntensity: 0.36, roughness: 0.4 })
    );
    entrySign.position.set(8.0, 3.62, 58.66);
    const entryDeck = rampDeck.clone();
    rampEntryGroup.add(entryPortal, entryPillars, plinthInst, chevronInst, entrySign, entryDeck);
  }

  // =========================================================================
  // B. UG TECHNIK-KELLER (ug_utility: x -54..-24, z 8..44, y = -5.5)
  // =========================================================================
  {
    const floor = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(30, 0.3, 36)), ugFloorMat);
    floor.position.set(-39, UG_FLOOR_Y - 0.15, 26);
    floor.receiveShadow = true;
    const ceil = new THREE.Mesh(new THREE.BoxGeometry(30, 0.3, 36), ugCeilingMat);
    ceil.position.set(-39, UG_CEILING_Y + 0.15, 26);
    const wallW = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.6, 4.4, 37.2)), ugWallMat);
    wallW.position.set(-53.98, UG_FLOOR_Y + 2.2, 26);
    const wallS = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(30, 4.4, 0.6)), ugWallMat);
    wallS.position.set(-39, UG_FLOOR_Y + 2.2, 44);
    const wallAltarN = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(9.0, 4.4, 0.6)), ugWallMat);
    wallAltarN.position.set(-49.5, UG_FLOOR_Y + 2.2, 8.2);
    ugUtilityGroup.add(floor, ceil, wallW, wallS, wallAltarN);

    // Overhead pipes (1 InstancedMesh)
    const pipeGeo = new THREE.CylinderGeometry(0.16, 0.16, 28, 8);
    pipeGeo.rotateZ(Math.PI / 2);
    const pipeInst = new THREE.InstancedMesh(pipeGeo, pipeMat, 4);
    [14, 20, 28, 36].forEach((pz, i) => {
      dummy.position.set(-39, UG_CEILING_Y - 0.35, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pipeInst.setMatrixAt(i, dummy.matrix);
    });
    ugUtilityGroup.add(pipeInst);

    const utilSignTex = makeSignTexture(
      ["TECHNIK-KELLER · NOTSTROM", "HOCHSPANNUNG — FINGER WEG"],
      "#181414",
      "#D4A024",
      "#f8fafc"
    );
    const utilSign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 1.15),
      new THREE.MeshStandardMaterial({ map: utilSignTex, emissiveMap: utilSignTex, emissive: 0xffffff, emissiveIntensity: 0.34 })
    );
    utilSign.position.set(-53.4, UG_FLOOR_Y + 3.0, 26);
    utilSign.rotation.y = Math.PI / 2;
    ugUtilityGroup.add(utilSign);
  }

  // =========================================================================
  // C. UG HOCHREGAL-LAGER + GEHEIMVERSTECK (ug_warehouse: x -54..-14, z -48..-16)
  // =========================================================================
  {
    const floor = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(40, 0.3, 56)), ugFloorMat);
    floor.position.set(-34, UG_FLOOR_Y - 0.15, -20);
    floor.receiveShadow = true;
    const ceil = new THREE.Mesh(new THREE.BoxGeometry(40, 0.3, 56), ugCeilingMat);
    ceil.position.set(-34, UG_CEILING_Y + 0.15, -20);
    const wallW = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.6, 4.4, 56)), ugWallMat);
    wallW.position.set(-54, UG_FLOOR_Y + 2.2, -20);
    const wallN = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(40, 4.4, 0.6)), ugWallMat);
    wallN.position.set(-34, UG_FLOOR_Y + 2.2, -48);
    ugWarehouseGroup.add(floor, ceil, wallW, wallN);

    // Secret Stash Alcove floor highlight & diegetic sign at (-51.5, -5.5, -45.5)
    const stashPad = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 4.2),
      new THREE.MeshStandardMaterial({ color: 0x3b2e18, emissive: 0xc9a66b, emissiveIntensity: 0.28, roughness: 0.5 })
    );
    stashPad.rotation.x = -Math.PI / 2;
    stashPad.position.set(UG_SECRET_STASH_POS.x, UG_FLOOR_Y + 0.03, UG_SECRET_STASH_POS.z);
    const stashSignTex = makeSignTexture(
      ["GEHEIMVERSTECK · SEKTOR B1", "SONDER-BEUTE & CHAOS-MAEHWERK"],
      "#1c1610",
      "#C9A66B",
      "#ffe8b3"
    );
    const stashSign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 0.95),
      new THREE.MeshStandardMaterial({ map: stashSignTex, emissiveMap: stashSignTex, emissive: 0xffffff, emissiveIntensity: 0.38 })
    );
    stashSign.position.set(-51.5, UG_FLOOR_Y + 2.6, -47.4);
    ugWarehouseGroup.add(stashPad, stashSign);
  }

  // =========================================================================
  // D. PERSONAL- & LIEFERGANG (backhouse_corridor, y = 0, ring r = 55.2..59.2)
  // =========================================================================
  {
    const segs = 28;
    const floorGeo = ensureUV2(new THREE.BoxGeometry(4.2, 0.25, 13.5));
    const floorInst = new THREE.InstancedMesh(floorGeo, ugFloorMat, segs);
    const wallInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(0.45, 3.8, 13.5)), ugWallMat, segs);
    const lightInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.1, 2.8), fluoroMat, segs);

    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const rMid = 57.2;
      const cx = Math.cos(a) * rMid;
      const cz = Math.sin(a) * rMid;
      dummy.position.set(cx, -0.125, cz);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      floorInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(Math.cos(a) * 59.4, 1.9, Math.sin(a) * 59.4);
      dummy.updateMatrix();
      wallInst.setMatrixAt(i, dummy.matrix);

      // Every 4th fluorescent tube dead/dark (scaled to 0) for authentic DR4 horror look
      dummy.position.set(cx, 3.65, cz);
      dummy.scale.setScalar(i % 4 === 0 ? 0.001 : 1);
      dummy.updateMatrix();
      lightInst.setMatrixAt(i, dummy.matrix);
    }
    backhouseGroup.add(floorInst, wallInst, lightInst);
  }

  // =========================================================================
  // E. ANLIEFERUNG / LADERAMPE (loading_dock, y = 0, x -74..-54, z 16..44)
  // =========================================================================
  {
    const dockGround = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(22, 0.3, 30)), new THREE.MeshStandardMaterial({
      color: 0xbac8d6,
      map: snowPbr.map,
      aoMap: snowPbr.aoMap,
      normalMap: snowPbr.normalMap,
      roughness: 0.84,
      metalness: 0.04,
    }));
    dockGround.position.set(-64, -0.15, 30);
    dockGround.receiveShadow = true;

    const dockPlatform = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(10, 1.1, 24)), ugFloorMat);
    dockPlatform.position.set(-69, 0.55, 30);
    dockPlatform.receiveShadow = true;

    // Smooth loading ramp connecting y=0 to y=1.1
    const dockRamp = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(5.6, 0.25, 6.0)), ugFloorMat);
    dockRamp.position.set(-61.2, 0.5, 30);
    dockRamp.rotation.z = -Math.atan2(1.1, 5.5);

    // 3 industrial corrugated roll-up shutters along x = -74
    const shutterInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(0.4, 3.6, 5.6)), shutterMat, 3);
    [22, 30, 38].forEach((sz, i) => {
      dummy.position.set(-73.8, i === 0 ? 3.2 : i === 1 ? 2.4 : 1.9, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      shutterInst.setMatrixAt(i, dummy.matrix);
    });

    const dockSignTex = makeSignTexture(
      ["ANLIEFERUNG & LADERAMPE", "ROLLTOR DEFEKT · PALETTEN FREIHALTEN"],
      "#18212d",
      "#D4A024",
      "#f8fafc"
    );
    const dockSign = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 1.3),
      new THREE.MeshStandardMaterial({ map: dockSignTex, emissiveMap: dockSignTex, emissive: 0xffffff, emissiveIntensity: 0.34 })
    );
    dockSign.position.set(-73.3, 4.6, 30);
    dockSign.rotation.y = Math.PI / 2;

    loadingDockGroup.add(dockGround, dockPlatform, dockRamp, shutterInst, dockSign);
  }

  // =========================================================================
  // F. LOAD VERIFIED WAVE 13 COMPRESSED PBR GLBS (100% AO, 0 transmission)
  // =========================================================================
  const loader = new GLTFLoader();
  const loadGlb = (url: string): Promise<THREE.Group | null> =>
    new Promise((resolve) => {
      loader.load(
        url,
        (gltf) => {
          sanitizeGlb(gltf.scene);
          resolve(gltf.scene);
        },
        undefined,
        () => resolve(null)
      );
    });

  const placeClone = (
    tpl: THREE.Group | null,
    target: THREE.Group,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    scale = 1.0
  ): void => {
    if (!tpl) return;
    const c = tpl.clone(true);
    c.position.set(x, y, z);
    c.rotation.y = rotY;
    c.scale.setScalar(scale);
    target.add(c);
  };

  const ready = (async () => {
    const [
      rackGlb,
      swingDoorGlb,
      genGlb,
      minigolfGlb,
      rouletteGlb,
      palletJackGlb,
      simReadyDrumGlb,
      vanGlb,
      carGlb,
      barrierGlb,
      handtruckGlb,
      barrelGlb,
      crateGlb,
      workbenchGlb,
      cabinetGlb,
      suvGlb,
      lampGlb,
      dumpsterGlb,
      cartGlb,
      pillarB1Glb,
      shutterGateGlb,
      simReadyUtilityCartGlb,
      simReadyWoodCrateGlb,
      ugShutterDoorAaaGlb,
      ugSafetyCabinetAaaGlb,
    ] = await Promise.all([
      loadGlb("/models/props/prop_ug_industrial_rack_pallet.glb"),
      loadGlb("/models/props/backhouse_swing_door_frame.glb"),
      loadGlb("/models/props/prop_ug_generator_unit.glb"),
      loadGlb("/models/props/mall_minigolf_christmas_hole.glb"),
      loadGlb("/models/props/prop_roulette_wheel_mall.glb"),
      loadGlb("/models/props/simready_pallet_jack_lowprofile.glb"),
      loadGlb("/models/props/simready_steel_drum.glb"),
      loadGlb("/models/cc0/garage_delivery_van.glb"),
      loadGlb("/models/props/prop_ug_suv_aaa.glb"),
      loadGlb("/models/cc0/garage_concrete_barrier.glb"),
      loadGlb("/models/cc0/delivery_handtruck_or_forklift.glb"),
      loadGlb("/models/cc0/storage_oil_barrel.glb"),
      loadGlb("/models/cc0/storage_wood_crate_pallet.glb"),
      loadGlb("/models/cc0/basement_workbench.glb"),
      loadGlb("/models/cc0/basement_control_cabinet.glb"),
      loadGlb("/models/cc0/parking_winter_suv.glb"),
      loadGlb("/models/cc0/parking_streetlamp.glb"),
      loadGlb("/models/cc0/parking_dumpster.glb"),
      loadGlb("/models/props/prop_shopping_cart_aaa.glb"),
      loadGlb("/models/props/prop_ug_concrete_pillar_b1.glb"),
      loadGlb("/models/props/prop_mall_shutter_gate_half.glb"),
      loadGlb("/models/props/simready_utility_cart.glb"),
      loadGlb("/models/props/simready_warehouse_crate_wood.glb"),
      loadGlb("/models/props/prop_ug_shutter_door_aaa.glb"),
      loadGlb("/models/props/prop_ug_safety_cabinet_aaa.glb"),
    ]);

    let loaded = 0;
    const count = (g: THREE.Group | null) => {
      if (g) loaded++;
    };
    [
      rackGlb, swingDoorGlb, genGlb, minigolfGlb, rouletteGlb, palletJackGlb, simReadyDrumGlb,
      vanGlb, carGlb, barrierGlb, handtruckGlb, barrelGlb, crateGlb,
      workbenchGlb, cabinetGlb, suvGlb, lampGlb, dumpsterGlb, cartGlb,
      pillarB1Glb, shutterGateGlb, simReadyUtilityCartGlb, simReadyWoodCrateGlb,
    ].forEach(count);

    // 1. UG Garage parked vans, Wave-30 Lena AAA SUVs (prop_ug_suv_aaa.glb) & concrete barriers
    const enableShadowOn = (tpl: THREE.Group | null) => {
      if (!tpl) return;
      tpl.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    };
    enableShadowOn(carGlb);
    enableShadowOn(vanGlb);
    placeClone(vanGlb, ugGarageGroup, -16, UG_FLOOR_Y, 12, 0.15, 1.0);
    placeClone(vanGlb, ugGarageGroup, 20, UG_FLOOR_Y, -6, Math.PI - 0.1, 1.0);
    placeClone(carGlb, ugGarageGroup, -6.8, UG_FLOOR_Y, -5.2, 0.34, 1.0);
    placeClone(carGlb, ugGarageGroup, 18.2, UG_FLOOR_Y, 17.5, -Math.PI * 0.5, 1.0);
    placeClone(carGlb, ugGarageGroup, -14.2, UG_FLOOR_Y, 23.6, 1.42, 1.0);
    // Wave 32 (Nora Fix #4): Mount Mila's verified AAA UG Shutter Door & Safety Cabinet flush against UG North Back Wall (z=-15.7)!
    placeClone(ugShutterDoorAaaGlb, ugGarageGroup, 5.5, UG_FLOOR_Y, -15.48, 0, 1.0);
    placeClone(ugSafetyCabinetAaaGlb, ugGarageGroup, 9.6, UG_FLOOR_Y, -15.52, 0, 1.0);
    // Wave 30: Grounded dark chassis ContactShadows under all parked UG Garage SUVs & vans (+1 DC InstancedMesh)
    {
      const vehShadowMat = new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        color: 0x05070c,
        opacity: 0.86,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const vehShadowGeo = new THREE.PlaneGeometry(1.0, 1.0);
      vehShadowGeo.rotateX(-Math.PI / 2);
      const vehShadowSpecs: [number, number, number, number, number][] = [
        [-6.8, -5.2, 0.34, 2.55, 5.35],
        [18.2, 17.5, -Math.PI * 0.5, 2.55, 5.35],
        [-14.2, 23.6, 1.42, 2.55, 5.35],
        [-16, 12, 0.15, 2.65, 5.6],
        [20, -6, Math.PI - 0.1, 2.65, 5.6],
      ];
      const vehShadowInst = new THREE.InstancedMesh(vehShadowGeo, vehShadowMat, vehShadowSpecs.length);
      vehShadowInst.name = "wave30_ug_vehicle_contact_shadows";
      const sd = new THREE.Object3D();
      vehShadowSpecs.forEach(([sx, sz, srot, sw, sl], idx) => {
        sd.position.set(sx, UG_FLOOR_Y + 0.017, sz);
        sd.rotation.set(0, srot, 0);
        sd.scale.set(sw, 1, sl);
        sd.updateMatrix();
        vehShadowInst.setMatrixAt(idx, sd.matrix);
      });
      vehShadowInst.instanceMatrix.needsUpdate = true;
      ugGarageGroup.add(vehShadowInst);
    }
    placeClone(barrierGlb, ugGarageGroup, 2.2, UG_FLOOR_Y, 26.5, 0.1, 0.65);
    placeClone(barrierGlb, ugGarageGroup, 14.2, UG_FLOOR_Y, 26.5, -0.1, 0.65);
    placeClone(barrierGlb, ugGarageGroup, -21, UG_FLOOR_Y, 2.0, Math.PI / 2, 0.65);
    placeClone(barrelGlb, ugGarageGroup, 27, UG_FLOOR_Y, 10, 0, 1.0);
    placeClone(barrelGlb, ugGarageGroup, 28, UG_FLOOR_Y, 11.2, 0.8, 1.0);
    // Wave 27 (Nora Veto #1 + Mila UG Katakomben Pack): Diesel Generator & Industrial Pallet Racks in UG Garage!
    placeClone(genGlb, ugGarageGroup, -3.2, UG_FLOOR_Y, 5.2, 0.48, 1.0);
    placeClone(rackGlb, ugGarageGroup, 5.6, UG_FLOOR_Y, 5.8, -0.35, 1.0);
    placeClone(rackGlb, ugGarageGroup, 8.8, UG_FLOOR_Y, 10.6, -1.15, 1.0);
    // Wave 20: Mila B1 Concrete Structural Pillars in UG Garage (floor-to-ceiling 4.42m)
    placeClone(pillarB1Glb, ugGarageGroup, -10, UG_FLOOR_Y, 4, 0, 0.96);
    placeClone(pillarB1Glb, ugGarageGroup, 10, UG_FLOOR_Y, 4, Math.PI, 0.96);
    placeClone(pillarB1Glb, ugGarageGroup, -10, UG_FLOOR_Y, 20, Math.PI / 2, 0.96);
    placeClone(pillarB1Glb, ugGarageGroup, 10, UG_FLOOR_Y, 20, -Math.PI / 2, 0.96);

    // 2. UG Utility Room (Generator, Control Cabinets, Workbench, Oil Barrels, B1 Pillars & Half-Shutter)
    placeClone(genGlb, ugUtilityGroup, -44, UG_FLOOR_Y, 26, Math.PI / 2, 1.0);
    placeClone(cabinetGlb, ugUtilityGroup, -51, UG_FLOOR_Y, 16, Math.PI / 2, 1.0);
    placeClone(cabinetGlb, ugUtilityGroup, -51, UG_FLOOR_Y, 34, Math.PI / 2, 1.0);
    placeClone(workbenchGlb, ugUtilityGroup, -34, UG_FLOOR_Y, 38, Math.PI, 1.0);
    placeClone(barrelGlb, ugUtilityGroup, -30, UG_FLOOR_Y, 14, 0, 1.0);
    placeClone(barrelGlb, ugUtilityGroup, -31.2, UG_FLOOR_Y, 15, 0.5, 1.0);
    placeClone(barrelGlb, ugUtilityGroup, -48, UG_FLOOR_Y, 38, 0.2, 1.0);
    placeClone(pillarB1Glb, ugUtilityGroup, -46.5, UG_FLOOR_Y, 18.5, Math.PI / 2, 0.96);
    placeClone(pillarB1Glb, ugUtilityGroup, -36.0, UG_FLOOR_Y, 22.0, 0, 0.96);
    placeClone(shutterGateGlb, ugUtilityGroup, -53.4, UG_FLOOR_Y, 22.0, Math.PI / 2, 1.0);

    // 3. UG Warehouse (Loaded High-Bay Racks, Pallets, Handtruck)
    placeClone(rackGlb, ugWarehouseGroup, -44, UG_FLOOR_Y, -34, 0, 1.0);
    placeClone(rackGlb, ugWarehouseGroup, -25, UG_FLOOR_Y, -36, Math.PI, 1.0);
    placeClone(rackGlb, ugWarehouseGroup, -22, UG_FLOOR_Y, -26, Math.PI / 2, 1.0);
    placeClone(rackGlb, ugWarehouseGroup, -44, UG_FLOOR_Y, -22, 0, 1.0);
    placeClone(crateGlb, ugWarehouseGroup, -36, UG_FLOOR_Y, -22, 0.2, 1.0);
    placeClone(crateGlb, ugWarehouseGroup, -28, UG_FLOOR_Y, -40, -0.3, 1.0);
    placeClone(crateGlb, ugWarehouseGroup, -49, UG_FLOOR_Y, -42, 0.4, 1.0);
    placeClone(handtruckGlb, ugWarehouseGroup, -38, UG_FLOOR_Y, -29, 0.7, 1.0);
    // Wave 19 NVIDIA SimReady CC-BY-4.0 Props (strictly in UG Warehouse!)
    placeClone(palletJackGlb, ugWarehouseGroup, -34.5, UG_FLOOR_Y, -26.5, 0.45, 1.15);
    placeClone(simReadyDrumGlb, ugWarehouseGroup, -36.8, UG_FLOOR_Y, -25.8, 0.2, 1.15);
    placeClone(simReadyDrumGlb, ugWarehouseGroup, -37.7, UG_FLOOR_Y, -26.4, 1.4, 1.15);
    placeClone(simReadyDrumGlb, ugWarehouseGroup, -31.0, UG_FLOOR_Y, -38.5, 0.8, 1.15);
    // Wave 20: Mila B1 Concrete Pillars, Half-Closed Shutter Bay & Jana SimReady Utility Cart + Wood Crates
    placeClone(pillarB1Glb, ugWarehouseGroup, -39.5, UG_FLOOR_Y, -28.0, 0, 0.96);
    placeClone(pillarB1Glb, ugWarehouseGroup, -26.5, UG_FLOOR_Y, -28.0, Math.PI, 0.96);
    placeClone(pillarB1Glb, ugWarehouseGroup, -39.5, UG_FLOOR_Y, -40.0, Math.PI / 2, 0.96);
    placeClone(shutterGateGlb, ugWarehouseGroup, -35.0, UG_FLOOR_Y, -47.4, 0, 1.0);
    placeClone(simReadyUtilityCartGlb, ugWarehouseGroup, -33.2, UG_FLOOR_Y, -25.6, -0.55, 1.15);
    placeClone(simReadyWoodCrateGlb, ugWarehouseGroup, -35.6, UG_FLOOR_Y, -28.2, 0.25, 2.6);
    placeClone(simReadyWoodCrateGlb, ugWarehouseGroup, -36.9, UG_FLOOR_Y, -28.6, -0.15, 2.6);

    // 4. Back-of-House Service Corridor (5 Mila Swing Doors "NUR PERSONAL")
    const doorSpots: [number, number, number][] = [
      [-55.2, -3.5, Math.PI / 2],
      [3.5, -55.2, 0],
      [39.0, -39.0, -Math.PI / 4],
      [46.0, -11.0, 0],
      [-39.0, 39.0, (3 * Math.PI) / 4],
    ];
    for (const [dx, dz, rot] of doorSpots) {
      placeClone(swingDoorGlb, backhouseGroup, dx, 0, dz, rot, 1.0);
    }

    // 5. Loading Dock (Pallet Jack, Dumpsters, Crates, Handtruck, Streetlamp, SUV, Cart)
    placeClone(palletJackGlb, loadingDockGroup, -67.5, 1.1, 28.0, 0.35, 1.15);
    placeClone(simReadyDrumGlb, loadingDockGroup, -69.2, 1.1, 26.8, 0.3, 1.15);
    placeClone(simReadyDrumGlb, loadingDockGroup, -69.8, 1.1, 27.6, 1.2, 1.15);
    placeClone(handtruckGlb, loadingDockGroup, -65.5, 1.1, 33.5, -0.5, 1.0);
    placeClone(crateGlb, loadingDockGroup, -70.5, 1.1, 22.0, 0.1, 1.0);
    placeClone(crateGlb, loadingDockGroup, -70.5, 1.1, 37.5, -0.2, 1.0);
    placeClone(dumpsterGlb, loadingDockGroup, -58.0, 0, 19.5, Math.PI / 2, 1.0);
    placeClone(suvGlb, loadingDockGroup, -57.5, 0, 40.0, 0.15, 1.0);
    placeClone(lampGlb, loadingDockGroup, -55.5, 0, 26.0, 0, 1.0);
    placeClone(cartGlb, loadingDockGroup, -60.5, 0, 35.5, 1.1, 1.0);
    placeClone(simReadyWoodCrateGlb, loadingDockGroup, -68.2, 1.1, 29.8, 0.3, 2.6);
    placeClone(simReadyWoodCrateGlb, loadingDockGroup, -69.5, 1.1, 31.0, -0.2, 2.6);
    placeClone(shutterGateGlb, loadingDockGroup, -54.4, 0, 29.5, Math.PI / 2, 1.0);

    // 6. Atrium Minigame Hero Props (Roulette Wheel & Christmas Minigolf)
    placeClone(rouletteGlb, atriumMinigamePropsGroup, ROULETTE_POS.x, 0, ROULETTE_POS.z, -0.55, 1.0);
    placeClone(minigolfGlb, atriumMinigamePropsGroup, MINIGOLF_POS.x, 0, MINIGOLF_POS.z, -Math.PI * 0.65, 1.0);

    return loaded;
  })();

  const ugFlickerTargets: FlickerTarget[] = [
    { mat: emergencyLightMat, bounceMat: emergencyBounceMat, mode: "exit_pulse", seed: 0.4, baseEmissive: 0.44, baseBounceOpacity: 0.16 },
    { mat: fluoroMat, mode: "broken_neon", seed: 3.1, baseEmissive: 0.40, baseBounceOpacity: 0.0 },
  ];

  const update = (
    elapsed: number,
    isUnderground: boolean,
    isOutdoors: boolean,
    activeZone: string,
    playerPos: THREE.Vector3
  ): void => {
    // Update flickering red emergency lights & Wave-17 subtle fluorescent horror flicker (Zero-GC, 0 extra PointLights!)
    if (isUnderground || activeZone === "backhouse_corridor") {
      updateMallFlickers(ugFlickerTargets, elapsed);
    }

    // Strict 3-Level Floor/Portal Culling
    ugGroup.visible = isUnderground;
    if (isUnderground) {
      const px = playerPos.x;
      const pz = playerPos.z;
      ugGarageGroup.visible = px > -34 && pz > -24;
      ugUtilityGroup.visible = px < -14 && pz > -4;
      ugWarehouseGroup.visible = px < -4 && pz < 2;
      backhouseGroup.visible = false;
      loadingDockGroup.visible = false;
      rampEntryGroup.visible = false;
      atriumMinigamePropsGroup.visible = false;
      return;
    }

    // On EG / OG1:
    // Show Ramp Entry only outdoors near Parking Lot
    rampEntryGroup.visible = isOutdoors && playerPos.z > 36;
    // Strict portal culling: Backhouse & Loading Dock never bleed into interior Mall wings!
    backhouseGroup.visible = activeZone === "backhouse_corridor";
    loadingDockGroup.visible =
      activeZone === "loading_dock" ||
      (isOutdoors && playerPos.x < -44 && playerPos.z > 10 && playerPos.z < 64);
    // Show Atrium Minigame Props only inside Atrium (keeps medieval_wing comfortably < 265 DC!)
    atriumMinigamePropsGroup.visible = !isOutdoors && activeZone === "atrium";
  };

  return {
    ugGroup,
    ugUtilityGroup,
    backhouseGroup,
    loadingDockGroup,
    rampEntryGroup,
    atriumMinigamePropsGroup,
    ready,
    update,
  };
}
