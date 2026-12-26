import * as THREE from "three";
import { ZoneId } from "../types";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ensureUV2, getPBRTextures, getWalkableShopWallAtlasTexture, getContactShadowTexture } from "./proceduralTextures";

export interface WalkableShopDef {
  id: string;
  title: string;
  subtitle: string;
  floor: "EG" | "OG1";
  floorY: number;
  wallSegIndex: number;
  angle: number;
  zone: ZoneId;
  accentHex: string;
  signBgHex: string;
  wallHex: number;
  floorTintHex: number;
  doorWidth: number;
  roomWidth: number;
  roomDepth: number;
  roomHeight: number;
  merchPalette: number[];
}

const SEG_ARC = (Math.PI * 2) / 24;

/**
 * 6 Truly Walkable 3D DR4 Mall Shops (4 on OG1 + 2 on EG), aligned to exact Atrium wall segments
 * in wing-free arcs so every open automatic sliding-glass doorway enters a deep 3D interior room.
 */
export const WALKABLE_SHOPS: WalkableShopDef[] = [
  {
    id: "hardware",
    title: "WINTER HARDWARE",
    subtitle: "Werkzeug, Generatoren & Nahkampfwaffen.",
    floor: "OG1",
    floorY: 5.5,
    wallSegIndex: 2,
    angle: 2 * SEG_ARC, // 30 deg
    zone: "medieval_wing",
    accentHex: "#f59e0b",
    signBgHex: "#2a1f14",
    wallHex: 0x574c42,
    floorTintHex: 0xb8b2a8,
    doorWidth: 4.6,
    roomWidth: 9.2,
    roomDepth: 8.6,
    roomHeight: 4.35,
    merchPalette: [0xd97706, 0x991b1b, 0x3b4858, 0xeab308, 0x52525b],
  },
  {
    id: "toys",
    title: "TOY EMPORIUM",
    subtitle: "Weihnachtsgeschenke, Arcade & Plüsch.",
    floor: "OG1",
    floorY: 5.5,
    wallSegIndex: 4,
    angle: 4 * SEG_ARC, // 60 deg
    zone: "santa_plaza",
    accentHex: "#ffd27d",
    signBgHex: "#4a121b",
    wallHex: 0x5f4147,
    floorTintHex: 0xd8c3a5,
    doorWidth: 4.6,
    roomWidth: 9.2,
    roomDepth: 8.6,
    roomHeight: 4.35,
    merchPalette: [0xe11d48, 0xf59e0b, 0x2563eb, 0x10b981, 0xa855f7],
  },
  {
    id: "sports",
    title: "ALPEN SPORT",
    subtitle: "Ski, Bergsport & Winterausrüstung.",
    floor: "OG1",
    floorY: 5.5,
    wallSegIndex: 6,
    angle: 6 * SEG_ARC, // 90 deg
    zone: "shopping_gallery",
    accentHex: "#7dd3fc",
    signBgHex: "#102845",
    wallHex: 0x3b4e63,
    floorTintHex: 0xcab89d,
    doorWidth: 4.6,
    roomWidth: 9.2,
    roomDepth: 8.6,
    roomHeight: 4.35,
    merchPalette: [0x0284c7, 0xdc2626, 0xfacc15, 0xe2e8f0, 0x16a34a],
  },
  {
    id: "fashion",
    title: "NORDIC FASHION",
    subtitle: "Wintermäntel, Boutique & Schaufenster.",
    floor: "OG1",
    floorY: 5.5,
    wallSegIndex: 14,
    angle: 14 * SEG_ARC, // 210 deg
    zone: "shopping_gallery",
    accentHex: "#f3d59b",
    signBgHex: "#1b2234",
    wallHex: 0x4b4e5c,
    floorTintHex: 0xdccbb2,
    doorWidth: 4.6,
    roomWidth: 9.2,
    roomDepth: 8.6,
    roomHeight: 4.35,
    merchPalette: [0x9f1239, 0x1e3a5f, 0xd6d3d1, 0xb45309, 0x4c1d95],
  },
  {
    id: "deli",
    title: "BUTCHER & DELI",
    subtitle: "Kühltheke, Fleischermesser & Vorräte.",
    floor: "EG",
    floorY: 0.0,
    wallSegIndex: 4,
    angle: 4 * SEG_ARC, // 60 deg
    zone: "food_court",
    accentHex: "#fca5a5",
    signBgHex: "#3e1015",
    wallHex: 0x5c4746,
    floorTintHex: 0xc8c0b6,
    doorWidth: 4.6,
    roomWidth: 9.2,
    roomDepth: 8.6,
    roomHeight: 4.35,
    merchPalette: [0xb91c1c, 0xfef3c7, 0xd97706, 0x15803d, 0x7f1d1d],
  },
  {
    id: "pharmacy",
    title: "HOLIDAY PHARMACY",
    subtitle: "FIRST AID • MEDKITS • TONICS",
    floor: "EG",
    floorY: 0.0,
    wallSegIndex: 16,
    angle: 16 * SEG_ARC, // 240 deg
    zone: "security_shelter",
    accentHex: "#6ee7b7",
    signBgHex: "#0f3324",
    wallHex: 0x3e574e,
    floorTintHex: 0xcfdad5,
    doorWidth: 4.6,
    roomWidth: 9.2,
    roomDepth: 8.6,
    roomHeight: 4.35,
    merchPalette: [0x10b981, 0xef4444, 0xf8fafc, 0x0ea5e9, 0xf59e0b],
  },
];

export const SHOP_FRONT_R = 25.85;

/**
 * Helper to transform a shop-local offset (along >= 0 goes deeper into the shop from SHOP_FRONT_R,
 * perp is left/right tangent, yOff is height above shop.floorY) to world coordinates.
 */
export function shopLocalToWorld(
  shop: WalkableShopDef,
  alongFromDoor: number,
  perp: number,
  yOff = 0
): THREE.Vector3 {
  const cosA = Math.cos(shop.angle);
  const sinA = Math.sin(shop.angle);
  const r = SHOP_FRONT_R + alongFromDoor;
  return new THREE.Vector3(
    cosA * r - sinA * perp,
    shop.floorY + yOff,
    sinA * r + cosA * perp
  );
}

/**
 * Returns the walkable shop containing (x, y, z), or null if outside all shop interiors.
 */
export function getWalkableShopAt(x: number, y: number, z: number): WalkableShopDef | null {
  for (const s of WALKABLE_SHOPS) {
    if (Math.abs(y - s.floorY) > 1.7) continue;
    const cosA = Math.cos(s.angle);
    const sinA = Math.sin(s.angle);
    const along = x * cosA + z * sinA;
    const perp = -x * sinA + z * cosA;
    if (along >= SHOP_FRONT_R + 0.15 && along <= SHOP_FRONT_R + s.roomDepth - 0.1 && Math.abs(perp) <= s.roomWidth * 0.5) {
      return s;
    }
  }
  return null;
}

/**
 * Resolves horizontal collision for the 6 walkable shops (open 4.6m automatic sliding-glass doorway
 * + solid side/back room walls). Returns true if handled inside a shop doorway or interior.
 */
export function resolveWalkableShopCollision(pos: THREE.Vector3, radius: number): boolean {
  for (const s of WALKABLE_SHOPS) {
    if (Math.abs(pos.y - s.floorY) > 1.7) continue;
    const cosA = Math.cos(s.angle);
    const sinA = Math.sin(s.angle);
    const along = pos.x * cosA + pos.z * sinA;
    const perp = -pos.x * sinA + pos.z * cosA;

    const halfRoom = s.roomWidth * 0.5 - 0.35 - radius;
    const halfDoor = s.doorWidth * 0.5 - radius;
    const maxAlong = SHOP_FRONT_R + s.roomDepth - 0.35 - radius;

    // Inside doorway threshold or inside the shop room
    if (along >= SHOP_FRONT_R - 1.2 && along <= SHOP_FRONT_R + s.roomDepth + 1.5 && Math.abs(perp) <= s.roomWidth * 0.5 + 0.4) {
      // Doorway threshold zone: allow completely unobstructed walk-through inside |perp| <= halfDoor
      if (along < SHOP_FRONT_R + 0.55) {
        if (Math.abs(perp) <= halfDoor) {
          return true; // Open doorway! Zero pushback!
        }
        // Outside doorway width -> let Atrium wall clamp handle it cleanly if on corridor side
        if (along < SHOP_FRONT_R - 0.15) {
          return false;
        }
        // Inside shop trying to walk back through display glass -> clamp to doorway or interior
        const clampedPerp = THREE.MathUtils.clamp(perp, -halfRoom, halfRoom);
        const clampedAlong = Math.max(along, SHOP_FRONT_R + 0.55);
        pos.x = cosA * clampedAlong - sinA * clampedPerp;
        pos.z = sinA * clampedAlong + cosA * clampedPerp;
        return true;
      }

      // Deep inside the shop room: clamp strictly to side walls and back wall!
      const clampedPerp = THREE.MathUtils.clamp(perp, -halfRoom, halfRoom);
      const clampedAlong = Math.min(along, maxAlong);
      pos.x = cosA * clampedAlong - sinA * clampedPerp;
      pos.z = sinA * clampedAlong + cosA * clampedPerp;
      return true;
    }
  }
  return false;
}

/**
 * Generates a crisp 1024x512 2x3 backlit fascia sign atlas for all 6 walkable DR4 shops (1 DrawCall!).
 */
function createWalkableShopSignAtlas(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#11151d";
  ctx.fillRect(0, 0, w, h);

  const cellW = w / 2;
  const cellH = h / 3;

  WALKABLE_SHOPS.forEach((s, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x0 = col * cellW;
    const y0 = row * cellH;

    // Rich dark metallic sign box background
    const grad = ctx.createLinearGradient(x0, y0, x0, y0 + cellH);
    grad.addColorStop(0, s.signBgHex);
    grad.addColorStop(1, "#0d1118");
    ctx.fillStyle = grad;
    ctx.fillRect(x0 + 6, y0 + 6, cellW - 12, cellH - 12);

    // Accent trim frame
    ctx.strokeStyle = s.accentHex;
    ctx.lineWidth = 5;
    ctx.strokeRect(x0 + 12, y0 + 12, cellW - 24, cellH - 24);

    // Main title
    ctx.fillStyle = "#fff8e8";
    ctx.font = "900 42px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(s.title, x0 + cellW * 0.5, y0 + cellH * 0.44);

    // Subtitle
    ctx.fillStyle = s.accentHex;
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    ctx.fillText(s.subtitle, x0 + cellW * 0.5, y0 + cellH * 0.75);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds all 6 genuinely walkable 3D DR4 shop rooms, open automatic sliding-glass doorways,
 * backlit fascia signs, ceiling light troughs, beveled checkout counters, POS terminals,
 * stocked retail gondola shelves, and merchandise — all tightly batched into ~11 DrawCalls total!
 */

function mergeUnitBoxes(parts: [number, number, number, number, number, number][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  for (const [cx, cy, cz, sx, sy, sz] of parts) {
    const b = new THREE.BoxGeometry(sx, sy, sz);
    b.translate(cx, cy, cz);
    const ng = b.index ? b.toNonIndexed() : b;
    const pa = ng.attributes.position, na = ng.attributes.normal, ua = ng.attributes.uv;
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      norm.push(na.getX(i), na.getY(i), na.getZ(i));
      uv.push(ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0);
    }
    if (ng !== b) ng.dispose();
    b.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return ensureUV2(g);
}

export function buildWalkableMallShops(
  parentGroup: THREE.Group,
  indoorCoreObjects: THREE.Object3D[]
): void {
  const shopRoot = new THREE.Group();
  shopRoot.name = "Wave31_WalkableDR4Shops";
  parentGroup.add(shopRoot);
  indoorCoreObjects.push(shopRoot);

  const woodPbr = getPBRTextures("shopWood", 3, 3);
  const floorMat = new THREE.MeshStandardMaterial({
    map: woodPbr.map,
    normalMap: woodPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: woodPbr.roughnessMap,
    aoMap: woodPbr.aoMap,
    aoMapIntensity: 0.75,
    roughness: 0.80,
    metalness: 0.03,
    emissive: 0x16120e,
    emissiveIntensity: 0.22,
    envMapIntensity: 0.44,
  });

  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.04,
    emissive: 0x1f1a15,
    emissiveIntensity: 0.28,
    envMapIntensity: 0.65,
  });

  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0xcbd2dc,
    roughness: 0.90,
    metalness: 0.02,
    emissive: 0x26282e,
    emissiveIntensity: 0.30,
  });

  const lightTroughMat = new THREE.MeshStandardMaterial({
    color: 0xfff8ea,
    emissive: 0xffe4b8,
    emissiveIntensity: 1.55,
    roughness: 0.2,
    metalness: 0.0,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x1b212b,
    roughness: 0.38,
    metalness: 0.76,
    envMapIntensity: 1.25,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbad9f2,
    roughness: 0.14,
    metalness: 0.15,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Wave 32 (Nora Fix #3): Shop-themed textured interior wall panels (1 DC for all 6 shops!)
  const themedWallMat = new THREE.MeshStandardMaterial({
    map: getWalkableShopWallAtlasTexture(),
    color: 0xffffff,
    roughness: 0.80,
    metalness: 0.06,
    emissive: 0x1a1714,
    emissiveIntensity: 0.22,
    envMapIntensity: 0.72,
  });
  const twPos: number[] = [];
  const twNorm: number[] = [];
  const twUv: number[] = [];
  const twIdx: number[] = [];
  let twVert = 0;

  const pushThemedWallQuad = (
    s: WalkableShopDef,
    sIdx: number,
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    p3: THREE.Vector3,
    normal: THREE.Vector3,
    uStartFrac = 0,
    uEndFrac = 1
  ) => {
    const col = sIdx % 3;
    const row = Math.floor(sIdx / 3);
    const cellU0 = col / 3 + 0.004;
    const cellU1 = (col + 1) / 3 - 0.004;
    const spanU = cellU1 - cellU0;
    const u0 = cellU0 + spanU * uStartFrac;
    const u1 = cellU0 + spanU * uEndFrac;
    const vTop = 1.0 - row * 0.5 - 0.004;
    const vBot = 1.0 - (row + 1) * 0.5 + 0.004;
    const base = twVert;
    for (const pt of [p0, p1, p2, p3]) {
      twPos.push(pt.x, pt.y, pt.z);
      twNorm.push(normal.x, normal.y, normal.z);
    }
    twUv.push(u0, vBot, u1, vBot, u1, vTop, u0, vTop);
    twIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    twVert += 4;
  };

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  // Helper to place a box in shop-local space (alongFromDoor, perp, yCenter)
  const makeShopMatrix = (
    s: WalkableShopDef,
    alongFromDoor: number,
    perp: number,
    yCenter: number,
    sx: number,
    sy: number,
    sz: number,
    extraRotY = 0
  ): THREE.Matrix4 => {
    const pos = shopLocalToWorld(s, alongFromDoor, perp, yCenter);
    dummy.position.copy(pos);
    // Local +Z points outward along shop.angle, local +X points along tangent
    dummy.rotation.set(0, Math.atan2(Math.cos(s.angle), Math.sin(s.angle)) + extraRotY, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  const floorMats: { mat: THREE.Matrix4; col: number }[] = [];
  const wallMats: { mat: THREE.Matrix4; col: number }[] = [];
  const ceilMats: THREE.Matrix4[] = [];
  const lightMats: THREE.Matrix4[] = [];
  const steelMats: THREE.Matrix4[] = [];
  const glassMats: THREE.Matrix4[] = [];


  for (let sIdx = 0; sIdx < WALKABLE_SHOPS.length; sIdx++) {
    const s = WALKABLE_SHOPS[sIdx];
    const W = s.roomWidth;
    const D = s.roomDepth;
    const H = s.roomHeight;
    const dHalf = s.doorWidth * 0.5;
    const sideWinW = (W - s.doorWidth) * 0.5;

    // 1) Floor slab (slightly overlapping atrium threshold so zero gap!)
    floorMats.push({
      mat: makeShopMatrix(s, D * 0.5 - 0.15, 0, -0.06, W + 0.3, 0.14, D + 0.6),
      col: s.floorTintHex,
    });

    // 2) Left, Right, Back solid walls + Front upper spandrel
    wallMats.push({
      mat: makeShopMatrix(s, D * 0.5, -W * 0.5, H * 0.5, 0.24, H, D + 0.2),
      col: s.wallHex,
    });
    wallMats.push({
      mat: makeShopMatrix(s, D * 0.5, W * 0.5, H * 0.5, 0.24, H, D + 0.2),
      col: s.wallHex,
    });
    wallMats.push({
      mat: makeShopMatrix(s, D, 0, H * 0.5, W + 0.24, H, 0.26),
      col: s.wallHex,
    });
    // Front upper fascia spandrel above 3.2m doorway
    wallMats.push({
      mat: makeShopMatrix(s, 0.08, 0, 3.82, W + 0.3, 1.15, 0.28),
      col: 0x222834,
    });

    // 3) Suspended acoustic ceiling (merged into wallMats with light acoustic tint -> saves 1 DC!)
    wallMats.push({
      mat: makeShopMatrix(s, D * 0.5, 0, H, W + 0.2, 0.16, D + 0.2),
      col: 0xc8d0da,
    });

    // 4) 4 recessed bright fluorescent/warm ceiling light troughs per shop + dark brushed-aluminum trim frames (0 extra DC!)
    for (const lz of [2.4, 6.2]) {
      for (const lx of [-2.3, 2.3]) {
        lightMats.push(makeShopMatrix(s, lz, lx, H - 0.10, 1.76, 0.06, 2.30));
        // 4 dark brushed-aluminum bezel rails framing each ceiling light panel
        steelMats.push(makeShopMatrix(s, lz - 1.19, lx, H - 0.12, 1.94, 0.08, 0.08));
        steelMats.push(makeShopMatrix(s, lz + 1.19, lx, H - 0.12, 1.94, 0.08, 0.08));
        steelMats.push(makeShopMatrix(s, lz, lx - 0.93, H - 0.12, 0.08, 0.08, 2.30));
        steelMats.push(makeShopMatrix(s, lz, lx + 0.93, H - 0.12, 0.08, 0.08, 2.30));
      }
    }

    // 5) Dark brushed-steel storefront frame: left/right doorway posts, top header, open sliding door frames tucked to left/right, baseboard trim
    steelMats.push(makeShopMatrix(s, 0.05, -dHalf, 1.62, 0.16, 3.24, 0.26));
    steelMats.push(makeShopMatrix(s, 0.05, dHalf, 1.62, 0.16, 3.24, 0.26));
    steelMats.push(makeShopMatrix(s, 0.05, 0, 3.24, W + 0.2, 0.18, 0.30));
    // Flanking display window bottom knee-walls & outer posts
    for (const side of [-1, 1]) {
      const winCenterX = side * (dHalf + sideWinW * 0.5);
      steelMats.push(makeShopMatrix(s, 0.05, winCenterX, 0.32, sideWinW, 0.64, 0.24));
      steelMats.push(makeShopMatrix(s, 0.05, side * (W * 0.5 - 0.08), 1.62, 0.16, 3.24, 0.26));
      // Open automatic sliding door panel frame tucked just inside the display window!
      steelMats.push(makeShopMatrix(s, 0.22, side * (dHalf + 0.65), 1.55, 1.15, 3.05, 0.07));
      // Clear alpha-blended flanking display window glass
      glassMats.push(makeShopMatrix(s, 0.05, winCenterX, 1.92, sideWinW - 0.18, 2.55, 0.05));
    }
    // Interior baseboard + ceiling cornice molding along back & side walls
    steelMats.push(makeShopMatrix(s, D - 0.16, 0, 0.12, W - 0.2, 0.24, 0.08));
    steelMats.push(makeShopMatrix(s, D * 0.5, -W * 0.5 + 0.16, 0.12, 0.08, 0.24, D - 0.3));
    steelMats.push(makeShopMatrix(s, D * 0.5, W * 0.5 - 0.16, 0.12, 0.08, 0.24, D - 0.3));
    steelMats.push(makeShopMatrix(s, D - 0.16, 0, H - 0.14, W - 0.2, 0.14, 0.10));
    steelMats.push(makeShopMatrix(s, D * 0.5, -W * 0.5 + 0.16, H - 0.14, 0.10, 0.14, D - 0.3));
    steelMats.push(makeShopMatrix(s, D * 0.5, W * 0.5 - 0.16, H - 0.14, 0.10, 0.14, D - 0.3));

    // Wave 32 (Nora Fix #3): Shop-themed textured interior wall cladding panels (flush inside room walls!)
    const cosA = Math.cos(s.angle);
    const sinA = Math.sin(s.angle);
    const nBack = new THREE.Vector3(-cosA, 0, -sinA);
    const nLeft = new THREE.Vector3(-sinA, 0, cosA);
    const nRight = new THREE.Vector3(sinA, 0, -cosA);
    const wIn = W * 0.5 - 0.14;
    const dIn = D - 0.15;
    // Wave 35: Single panoramic Back wall quad -> displays EXACTLY 1 centered hero mural (METZGEREI / WERKZEUG) flanked by clean tiles/pegboard!
    const hasHeroCenterMural = s.id === "hardware" || s.id === "deli";
    pushThemedWallQuad(
      s, sIdx,
      shopLocalToWorld(s, dIn, -wIn, 0.22),
      shopLocalToWorld(s, dIn, wIn, 0.22),
      shopLocalToWorld(s, dIn, wIn, H - 0.18),
      shopLocalToWorld(s, dIn, -wIn, H - 0.18),
      nBack,
      0,
      1
    );
    // Left & Right side walls sample ONLY the clean flanking pattern [0..0.24] on Hardware/Deli -> ZERO 4x repeated signage!
    const sideEndU = hasHeroCenterMural ? 0.24 : 1.0;
    pushThemedWallQuad(
      s, sIdx,
      shopLocalToWorld(s, 0.22, -wIn, 0.22),
      shopLocalToWorld(s, dIn * 0.5, -wIn, 0.22),
      shopLocalToWorld(s, dIn * 0.5, -wIn, H - 0.18),
      shopLocalToWorld(s, 0.22, -wIn, H - 0.18),
      nLeft,
      0,
      sideEndU
    );
    pushThemedWallQuad(
      s, sIdx,
      shopLocalToWorld(s, dIn * 0.5, -wIn, 0.22),
      shopLocalToWorld(s, dIn, -wIn, 0.22),
      shopLocalToWorld(s, dIn, -wIn, H - 0.18),
      shopLocalToWorld(s, dIn * 0.5, -wIn, H - 0.18),
      nLeft,
      0,
      sideEndU
    );
    pushThemedWallQuad(
      s, sIdx,
      shopLocalToWorld(s, dIn, wIn, 0.22),
      shopLocalToWorld(s, dIn * 0.5, wIn, 0.22),
      shopLocalToWorld(s, dIn * 0.5, wIn, H - 0.18),
      shopLocalToWorld(s, dIn, wIn, H - 0.18),
      nRight,
      0,
      sideEndU
    );
    pushThemedWallQuad(
      s, sIdx,
      shopLocalToWorld(s, dIn * 0.5, wIn, 0.22),
      shopLocalToWorld(s, 0.22, wIn, 0.22),
      shopLocalToWorld(s, 0.22, wIn, H - 0.18),
      shopLocalToWorld(s, dIn * 0.5, wIn, H - 0.18),
      nRight,
      0,
      sideEndU
    );
  }
  // Procedural checkout counters, POS, shelves & merch boxes removed in Wave 32 -> replaced by Mila & Lena's verified AAA GLBs!

  const unitBox = ensureUV2(new THREE.BoxGeometry(1, 1, 1));

  const addColoredInst = (
    items: { mat: THREE.Matrix4; col: number }[],
    mat: THREE.Material,
    name: string,
    receiveShadow = true
  ) => {
    const inst = new THREE.InstancedMesh(unitBox, mat, items.length);
    inst.name = name;
    inst.receiveShadow = receiveShadow;
    items.forEach((it, i) => {
      inst.setMatrixAt(i, it.mat);
      inst.setColorAt(i, colorTmp.setHex(it.col));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    shopRoot.add(inst);
  };

  const addPlainInst = (
    mats: THREE.Matrix4[],
    mat: THREE.Material,
    name: string,
    receiveShadow = true
  ) => {
    const inst = new THREE.InstancedMesh(unitBox, mat, mats.length);
    inst.name = name;
    inst.receiveShadow = receiveShadow;
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    shopRoot.add(inst);
  };

  addColoredInst(floorMats, floorMat, "wave31_shop_floors", true);
  addColoredInst(wallMats, wallMat, "wave31_shop_walls_and_ceilings", true);
  addPlainInst(lightMats, lightTroughMat, "wave31_shop_light_troughs", false);
  addPlainInst(steelMats, darkSteelMat, "wave31_shop_steel_frames", true);
  addPlainInst(glassMats, glassMat, "wave31_shop_display_glass", false);
  // Wave 32 (Nora Fix #3): Merged UV-mapped shop-themed interior wall cladding (1 DC for all 6 shops!)
  const twGeo = new THREE.BufferGeometry();
  twGeo.setAttribute("position", new THREE.Float32BufferAttribute(twPos, 3));
  twGeo.setAttribute("normal", new THREE.Float32BufferAttribute(twNorm, 3));
  twGeo.setAttribute("uv", new THREE.Float32BufferAttribute(twUv, 2));
  twGeo.setIndex(twIdx);
  ensureUV2(twGeo);
  const themedWallMesh = new THREE.Mesh(twGeo, themedWallMat);
  themedWallMesh.name = "wave32_shop_themed_walls";
  themedWallMesh.receiveShadow = true;
  shopRoot.add(themedWallMesh);

  // Wave 33 (Nora Fix #4): Grounded dark Contact AO floor skirts under counters, shelves, meat counter & tool wall (+1 DC instanced!)
  {
    const aoGeo = new THREE.PlaneGeometry(1, 1);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      color: 0x050608,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    const aoList: THREE.Matrix4[] = [];
    for (const s of WALKABLE_SHOPS) {
      // Checkout counter (right-front)
      aoList.push(makeShopMatrix(s, 2.75, 2.85, 0.014, 1.35, 1, 2.65));
      // Gondola shelf (left aisle)
      if (s.id !== "fashion" && s.id !== "sports") {
        aoList.push(makeShopMatrix(s, 4.4, -2.95, 0.014, 1.25, 1, 2.95));
      }
      // Hero rear fixture (meat counter / tool wall / mannequin)
      if (s.id === "deli") {
        aoList.push(makeShopMatrix(s, 6.2, 0.0, 0.014, 3.35, 1, 1.85));
      } else if (s.id === "hardware") {
        aoList.push(makeShopMatrix(s, 7.65, 0.0, 0.014, 3.15, 1, 1.35));
      } else if (s.id === "fashion" || s.id === "sports") {
        aoList.push(makeShopMatrix(s, 5.8, 0.0, 0.014, 1.25, 1, 1.25));
      }
    }
    const aoInst = new THREE.InstancedMesh(aoGeo, aoMat, aoList.length);
    aoInst.name = "wave33_shop_fixture_contact_ao";
    aoList.forEach((m, i) => aoInst.setMatrixAt(i, m));
    aoInst.instanceMatrix.needsUpdate = true;
    shopRoot.add(aoInst);
  }

  // Wave 32: Load & Instance Mila & Lena's Verified AAA Shop GLBs (0 transmission, 100% AO, InstancedMesh for lean DrawCalls!)
  void loadWalkableShopAAAGLBs(shopRoot);

  // 11) Single-DrawCall Backlit Entrance Fascia Sign Atlas across all 6 walkable shops!
  const signAtlasTex = createWalkableShopSignAtlas();
  const signMat = new THREE.MeshStandardMaterial({
    map: signAtlasTex,
    emissiveMap: signAtlasTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.92,
    roughness: 0.28,
    metalness: 0.15,
  });

  const sPos: number[] = [];
  const sNorm: number[] = [];
  const sUv: number[] = [];
  const sIdxArr: number[] = [];
  let sVert = 0;

  WALKABLE_SHOPS.forEach((s, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const u0 = col * 0.5 + 0.008;
    const u1 = (col + 1) * 0.5 - 0.008;
    const vTop = 1.0 - row / 3 - 0.008;
    const vBot = 1.0 - (row + 1) / 3 + 0.008;

    const signW = 5.6;
    const signH = 0.92;
    const hw = signW * 0.5;
    const hh = signH * 0.5;
    const center = shopLocalToWorld(s, -0.14, 0, 3.82);
    const rotY = Math.atan2(Math.cos(s.angle), Math.sin(s.angle));
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    // Inward-facing quad (-Z local)
    const corners = [
      new THREE.Vector3(hw, -hh, 0),
      new THREE.Vector3(-hw, -hh, 0),
      new THREE.Vector3(-hw, hh, 0),
      new THREE.Vector3(hw, hh, 0),
    ];
    const n = new THREE.Vector3(0, 0, -1).applyQuaternion(q).normalize();
    const base = sVert;
    for (const cPt of corners) {
      cPt.applyQuaternion(q);
      sPos.push(center.x + cPt.x, center.y + cPt.y, center.z + cPt.z);
      sNorm.push(n.x, n.y, n.z);
    }
    sUv.push(u0, vBot, u1, vBot, u1, vTop, u0, vTop);
    sIdxArr.push(base, base + 1, base + 2, base, base + 2, base + 3);
    sVert += 4;
  });

  const signGeo = new THREE.BufferGeometry();
  signGeo.setAttribute("position", new THREE.Float32BufferAttribute(sPos, 3));
  signGeo.setAttribute("normal", new THREE.Float32BufferAttribute(sNorm, 3));
  signGeo.setAttribute("uv", new THREE.Float32BufferAttribute(sUv, 2));
  signGeo.setIndex(sIdxArr);
  ensureUV2(signGeo);
  const signMesh = new THREE.Mesh(signGeo, signMat);
  signMesh.name = "wave31_walkable_shop_signs";
  shopRoot.add(signMesh);
}

async function loadWalkableShopAAAGLBs(shopRoot: THREE.Group): Promise<void> {
  const loader = new GLTFLoader();
  const loadOne = (url: string) =>
    new Promise<THREE.Group | null>((resolve) => {
      loader.load(url, (gltf) => resolve(gltf.scene), undefined, () => resolve(null));
    });

  const sanitizeMat = (mat: THREE.Material) => {
    const std = mat as THREE.MeshStandardMaterial;
    if (std && std.isMeshStandardMaterial) {
      const phys = std as THREE.MeshPhysicalMaterial;
      if ("transmission" in phys && phys.transmission > 0) phys.transmission = 0;
      std.envMapIntensity = Math.min(std.envMapIntensity ?? 1.0, 1.05);
      if (std.emissive && (std.emissive.r > 0.05 || std.emissive.g > 0.05 || std.emissive.b > 0.05)) {
        std.emissiveIntensity = Math.min(0.42, std.emissiveIntensity || 0.35);
      }
    }
  };

  type Placement = { pos: THREE.Vector3; rotY: number; rotX?: number; rotZ?: number; scale?: number };

  const mountInstanced = (tpl: THREE.Group | null, placements: Placement[], tag: string, castShadow = false) => {
    if (!tpl || placements.length === 0) return;
    tpl.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    tpl.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const dummy = new THREE.Object3D();
    const localM = new THREE.Matrix4();
    const finalM = new THREE.Matrix4();
    meshes.forEach((src, mIdx) => {
      ensureUV2(src.geometry);
      const mats = Array.isArray(src.material) ? src.material : [src.material];
      mats.forEach(sanitizeMat);
      localM.copy(src.matrixWorld);
      const inst = new THREE.InstancedMesh(src.geometry, src.material, placements.length);
      inst.name = `${tag}_p${mIdx}`;
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      inst.frustumCulled = true;
      placements.forEach((pl, i) => {
        dummy.position.copy(pl.pos);
        dummy.rotation.set(pl.rotX ?? 0, pl.rotY, pl.rotZ ?? 0);
        const sc = pl.scale ?? 1.0;
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        finalM.multiplyMatrices(dummy.matrix, localM);
        inst.setMatrixAt(i, finalM);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      shopRoot.add(inst);
    });
  };

  const mountSingle = (tpl: THREE.Group | null, pl: Placement, tag: string, castShadow = false) => {
    if (!tpl) return;
    const obj = tpl.clone(true);
    obj.name = tag;
    obj.position.copy(pl.pos);
    obj.rotation.set(pl.rotX ?? 0, pl.rotY, pl.rotZ ?? 0);
    const sc = pl.scale ?? 1.0;
    obj.scale.set(sc, sc, sc);
    obj.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        ensureUV2(m.geometry);
        m.castShadow = castShadow;
        m.receiveShadow = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach(sanitizeMat);
      }
    });
    shopRoot.add(obj);
  };

  const [checkoutGlb, shelfGlb, butcherCounterGlb, hardwareWallGlb, mannequinGlb, sledgeGlb] = await Promise.all([
    loadOne("/models/props/prop_shop_checkout_counter_aaa.glb"),
    loadOne("/models/props/prop_shop_retail_shelf_aaa.glb"),
    loadOne("/models/props/prop_butcher_meat_counter_aaa.glb"),
    loadOne("/models/props/prop_hardware_tool_wall_aaa.glb"),
    loadOne("/models/props/prop_winter_mannequin_aaa.glb"),
    loadOne("/models/weapons/weapon_sledgehammer_aaa.glb"),
  ]);

  const checkoutPlacements: Placement[] = [];
  const shelfPlacements: Placement[] = [];
  const mannequinPlacements: Placement[] = [];

  for (const s of WALKABLE_SHOPS) {
    const cosA = Math.cos(s.angle);
    const sinA = Math.sin(s.angle);
    const faceDoorY = Math.atan2(-cosA, -sinA);
    const faceCenterFromRightY = Math.atan2(sinA, -cosA);
    const faceCenterFromLeftY = Math.atan2(-sinA, cosA);

    // 1) Mila Checkout Counter (2.20 x 1.11 x 0.85m, Front +Z) on right-front side facing into the aisle!
    checkoutPlacements.push({
      pos: shopLocalToWorld(s, 2.75, 2.85, 0),
      rotY: faceCenterFromRightY,
    });

    // 2) Mila Retail Gondola Shelf (2.41 x 1.88 x 0.71m, Front +Z) along left aisle (4 retail shops; fashion & sports feature mannequins!)
    if (s.id !== "fashion" && s.id !== "sports") {
      shelfPlacements.push({
        pos: shopLocalToWorld(s, 4.35, -2.35, 0),
        rotY: faceCenterFromLeftY,
      });
    }

    // 3) Shop-Specific Signature Hero Props:
    if (s.id === "deli") {
      // Mila Butcher & Deli Meat Counter (2.80 x 0.97 x 1.29m, Front +Z) prominently in center-back facing doorway!
      mountSingle(butcherCounterGlb, {
        pos: shopLocalToWorld(s, 5.95, 0.15, 0),
        rotY: faceDoorY,
      }, "wave32_butcher_meat_counter_aaa", false);
    } else if (s.id === "hardware") {
      // Mila Winter Hardware Tool Wall (2.60 x 2.10 x 0.73m, Front +Z) flush on back wall facing doorway!
      mountSingle(hardwareWallGlb, {
        pos: shopLocalToWorld(s, s.roomDepth - 0.56, 0.0, 0),
        rotY: faceDoorY,
      }, "wave32_hardware_tool_wall_aaa", false);
      // Lena Forged Sledgehammer (weapon_sledgehammer_aaa.glb) prominently displayed on the hardware counter/workbench!
      mountSingle(sledgeGlb, {
        pos: shopLocalToWorld(s, s.roomDepth - 0.92, 0.62, 0.92),
        rotY: faceDoorY + 0.55,
        rotZ: Math.PI * 0.44,
        scale: 1.15,
      }, "wave32_hardware_sledgehammer_pickup_aaa", false);
    } else if (s.id === "fashion" || s.id === "sports") {
      // Lena Winter Mannequin (prop_winter_mannequin_aaa.glb, Front +Z) featured inside Nordic Fashion & Alpen Sport!
      mannequinPlacements.push({
        pos: shopLocalToWorld(s, 5.8, 0.0, 0),
        rotY: faceDoorY + (s.id === "fashion" ? 0.18 : -0.18),
      });
    }
  }

  mountInstanced(checkoutGlb, checkoutPlacements, "wave32_shop_checkout_aaa", false);
  mountInstanced(shelfGlb, shelfPlacements, "wave32_shop_retail_shelf_aaa", false);
  mountInstanced(mannequinGlb, mannequinPlacements, "wave32_shop_winter_mannequin_aaa", false);
}


/**
 * Architectural Ceiling & Balustrade Depth Polish (+2 DC total!):
 * Hanging festive evergreen garlands draped in catenary swags along the OG1 circular balustrade rim,
 * plus crimson velvet swag bows & chamfered dark-steel walkway rim molding.
 */
export function buildBalustradeGarlandsAndMoldings(
  parentGroup: THREE.Group,
  indoorCoreObjects: THREE.Object3D[],
  balconyInnerR: number,
  og1Height: number
): void {
  const dummy = new THREE.Object3D();

  // 1) Festive Evergreen Garland Swags around OG1 Balustrade Rim (1 DrawCall!)
  const garlandMat = new THREE.MeshStandardMaterial({
    color: 0x1e4d2b,
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.65,
  });
  const swags = 16;
  const segsPerSwag = 4;
  const totalGarland = swags * segsPerSwag;
  const garlandGeo = new THREE.BoxGeometry(1.68, 0.22, 0.22);
  const garlandInst = new THREE.InstancedMesh(garlandGeo, garlandMat, totalGarland);
  garlandInst.name = "wave31_og1_balustrade_garlands";

  const rimR = balconyInnerR - 0.16;
  let gi = 0;
  for (let s = 0; s < swags; s++) {
    const a0 = (s / swags) * Math.PI * 2;
    const a1 = ((s + 1) / swags) * Math.PI * 2;
    for (let k = 0; k < segsPerSwag; k++) {
      const t = (k + 0.5) / segsPerSwag;
      const a = THREE.MathUtils.lerp(a0, a1, t);
      const sag = Math.sin(t * Math.PI) * 0.42;
      const y = og1Height - 0.06 - sag;
      const slope = Math.cos(t * Math.PI) * 0.24;
      dummy.position.set(Math.cos(a) * rimR, y, Math.sin(a) * rimR);
      dummy.rotation.set(0, -a + Math.PI / 2, -slope);
      dummy.scale.set(1.0, 1.0, 1.0);
      dummy.updateMatrix();
      garlandInst.setMatrixAt(gi++, dummy.matrix);
    }
  }
  garlandInst.instanceMatrix.needsUpdate = true;

  // 2) Crimson Satin Garland Bows at every swag anchor + Chamfered Dark-Steel Rim Brackets (1 DrawCall!)
  const bowMat = new THREE.MeshStandardMaterial({
    color: 0xa81c24,
    roughness: 0.46,
    metalness: 0.18,
    emissive: 0x260608,
    emissiveIntensity: 0.25,
  });
  const bowGeo = new THREE.BoxGeometry(0.42, 0.36, 0.22);
  const bowInst = new THREE.InstancedMesh(bowGeo, bowMat, swags);
  bowInst.name = "wave31_og1_garland_bows";
  for (let s = 0; s < swags; s++) {
    const a = (s / swags) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * (rimR - 0.05), og1Height - 0.04, Math.sin(a) * (rimR - 0.05));
    dummy.rotation.set(0, -a + Math.PI / 2, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bowInst.setMatrixAt(s, dummy.matrix);
  }
  bowInst.instanceMatrix.needsUpdate = true;

  parentGroup.add(garlandInst, bowInst);
  indoorCoreObjects.push(garlandInst, bowInst);
}
