import * as THREE from "three";
import { getWetBloodRoughnessMap } from "../render/nextGenMallShaders";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ZoneId } from "../types";
import { ensureUV2, getIrregularBloodSplatterTexture, getPBRTextures, getStorefrontGlowTexture, getBrushedSteelTexture, getWovenLinenTexture, getShoppingBagTexture, getGiftParcelTexture, createPaperShoppingBagGeometry } from "./proceduralTextures";

export interface CulledChunk {
  zone: ZoneId;
  group: THREE.Group;
  center: THREE.Vector3;
  cullRadius: number;
}


export interface WorkbenchSpot {
  id: string;
  label: string;
  zone: ZoneId;
  pos: [number, number, number];
  ry: number;
}

export const WORKBENCH_POSITIONS: WorkbenchSpot[] = [
  {
    id: "wb_security",
    label: "Sicherheits-Werkbank",
    zone: "security_shelter",
    pos: [-23.2, 0, 26.8],
    ry: -Math.PI * 0.25,
  },
  {
    id: "wb_sporting_ring",
    label: "Promenade Kombi-Werkbank",
    zone: "shopping_gallery",
    pos: [-39.5, 0, -39.5],
    ry: Math.PI * 0.25,
  },
];

function buildComboWorkbenches(
  wingGroups: Record<string, THREE.Group>,
  outerRing: THREE.Group
): void {
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x262e3d,
    roughness: 0.42,
    metalness: 0.72,
  });
  const woodTopMat = new THREE.MeshStandardMaterial({
    color: 0x7c5333,
    roughness: 0.58,
    metalness: 0.08,
  });
  const blueprintMat = new THREE.MeshStandardMaterial({
    color: 0x2068a8,
    emissive: 0x1a5b9c,
    emissiveIntensity: 0.55,
    roughness: 0.35,
    metalness: 0.1,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffd27d,
    emissive: 0xff922b,
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.1,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: 0xa81c24,
    roughness: 0.45,
    metalness: 0.35,
  });

  const makeBench = (spot: WorkbenchSpot): THREE.Group => {
    const g = new THREE.Group();
    g.name = "ComboWorkbench_" + spot.id;
    g.position.set(spot.pos[0], spot.pos[1], spot.pos[2]);
    g.rotation.y = spot.ry;

    // Heavy steel table base + legs
    const base = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(2.3, 0.86, 1.0)), metalMat);
    base.position.set(0, 0.43, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    // Butcher-block wooden tabletop
    const top = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(2.46, 0.1, 1.12)), woodTopMat);
    top.position.set(0, 0.91, 0);
    top.castShadow = true;
    top.receiveShadow = true;
    g.add(top);

    // Glowing Blueprint Mat on tabletop
    const mat = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(1.15, 0.02, 0.72)), blueprintMat);
    mat.position.set(-0.25, 0.97, 0.04);
    g.add(mat);

    // Red Tool Chest + Steel Vise on right side
    const chest = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.62, 0.38, 0.44)), crimsonMat);
    chest.position.set(0.75, 1.15, -0.18);
    chest.castShadow = true;
    g.add(chest);

    const vise = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.28, 0.22, 0.24)), metalMat);
    vise.position.set(0.78, 1.07, 0.3);
    g.add(vise);

    // Overhead Pegboard + Illuminated Worklamp Arch (0 PointLights -> pure emissive!)
    const peg = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(2.36, 1.15, 0.08)), metalMat);
    peg.position.set(0, 1.54, -0.48);
    peg.castShadow = true;
    g.add(peg);

    const lampBar = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(2.0, 0.09, 0.14)), lampMat);
    lampBar.position.set(0, 2.08, -0.25);
    g.add(lampBar);

    const signBar = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(1.35, 0.18, 0.06)), blueprintMat);
    signBar.position.set(0, 1.82, -0.42);
    g.add(signBar);

    return g;
  };

  const secTarget = wingGroups.security_shelter;
  if (secTarget) secTarget.add(makeBench(WORKBENCH_POSITIONS[0]));
  outerRing.add(makeBench(WORKBENCH_POSITIONS[1]));
}

export interface Wave5ExpansionResult {
  chunks: CulledChunk[];
  flickerMats: THREE.MeshStandardMaterial[];
  beaconMats: THREE.MeshStandardMaterial[];
  propsReady: Promise<number>;
}

function makeSignTexture(title: string, subtitle: string, bg: string, fg: string, border: string): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 256;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = border;
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, 492, 236);
  ctx.fillStyle = fg;
  ctx.font = "900 44px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, 256, 118);
  ctx.font = "700 26px Inter, sans-serif";
  ctx.fillStyle = border;
  ctx.fillText(subtitle, 256, 174);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeExitPortal(x: number, z: number, ry: number, label: string, sub: string): THREE.Group {
  const pg = new THREE.Group();
  pg.position.set(x, 0, z);
  pg.rotation.y = ry;
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b2130, metalness: 0.78, roughness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x8ac4f2,
    transparent: true,
    opacity: 0.32,
    roughness: 0.14,
    metalness: 0.2,
    side: THREE.DoubleSide,
  });
  const jambL = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.6, 5.4, 0.8)), frameMat);
  jambL.position.set(-5.2, 2.7, 0);
  const jambR = jambL.clone();
  jambR.position.set(5.2, 2.7, 0);
  const lintel = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(11.0, 0.8, 0.9)), frameMat);
  lintel.position.set(0, 5.4, 0);
  const leafL = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(2.0, 4.4, 0.08)), glassMat);
  leafL.position.set(-4.0, 2.2, 0.8);
  leafL.rotation.y = 0.72;
  const leafR = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(2.0, 4.4, 0.08)), glassMat);
  leafR.position.set(4.1, 2.2, -0.7);
  leafR.rotation.y = -0.88;
  const signTex = makeSignTexture(label, sub, "#121620", "#ffd27d", "#a81c24");
  const signMesh = new THREE.Mesh(
    ensureUV2(new THREE.PlaneGeometry(6.8, 1.35)),
    new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.7, roughness: 0.35 })
  );
  signMesh.position.set(0, 6.2, 0.48);
  pg.add(jambL, jambR, lintel, leafL, leafR, signMesh);
  return pg;
}

/**
 * 1. Seamless Outer Mall Promenade Ring (R = 44..52, only 3 Draw Calls!)
 */
function buildOuterMallRing(parent: THREE.Group): THREE.Group {
  const ringGroup = new THREE.Group();
  ringGroup.name = "OuterMallPromenadeRing";

  const floorTex = getPBRTextures("terrazzo", 14, 14);
  const ringFloorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    normalMap: floorTex.normalMap,
    roughnessMap: floorTex.roughnessMap,
    aoMap: floorTex.aoMap,
    color: 0xd8c6a8,
    roughness: 0.42,
    metalness: 0.08,
  });

  const floorGeo = ensureUV2(new THREE.RingGeometry(43.5, 52.5, 48, 1));
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, ringFloorMat);
  floorMesh.position.y = 0.01;
  floorMesh.receiveShadow = true;
  ringGroup.add(floorMesh);

  // Wave 18: 360deg Textured Winter Snowfield Ring (R = 24..170, 1 DC) covering every outer gap up to the Alpine Silhouette Ring
  const snowFieldTex = getPBRTextures("snowyAsphalt", 32, 32);
  const snowFieldMat = new THREE.MeshStandardMaterial({
    map: snowFieldTex.map,
    normalMap: snowFieldTex.normalMap,
    roughnessMap: snowFieldTex.roughnessMap,
    aoMap: snowFieldTex.aoMap,
    color: 0x3b485b,
    roughness: 0.96,
    metalness: 0.02,
  });
  const snowFieldGeo = ensureUV2(new THREE.RingGeometry(24.0, 170.0, 48, 1));
  snowFieldGeo.rotateX(-Math.PI / 2);
  const snowFieldMesh = new THREE.Mesh(snowFieldGeo, snowFieldMat);
  snowFieldMesh.position.y = -0.14;
  snowFieldMesh.receiveShadow = false;
  parent.add(snowFieldMesh);

  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, metalness: 0.85, roughness: 0.34 });
  const trussGeo = ensureUV2(new THREE.TorusGeometry(48.0, 0.24, 6, 48));
  trussGeo.rotateX(Math.PI / 2);
  const truss = new THREE.Mesh(trussGeo, brassMat);
  truss.position.y = 6.2;
  ringGroup.add(truss);

  const colGeo = ensureUV2(new THREE.CylinderGeometry(0.42, 0.48, 6.4, 8));
  const colMat = new THREE.MeshStandardMaterial({ color: 0x262c3a, roughness: 0.55, metalness: 0.25 });
  const colInst = new THREE.InstancedMesh(colGeo, colMat, 16);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
    dummy.position.set(Math.cos(a) * 52.2, 3.2, Math.sin(a) * 52.2);
    dummy.rotation.set(0, -a, 0);
    dummy.updateMatrix();
    colInst.setMatrixAt(i, dummy.matrix);
  }
  colInst.instanceMatrix.needsUpdate = true;
  ringGroup.add(colInst);

  parent.add(ringGroup);
  return ringGroup;
}

/**
 * 2. Elena's 8 Low-Draw-Call Environmental Storytelling Vignettes
 * Atrium vignettes stay always visible; wing vignettes sit in distance-culled wing chunks!
 */
function buildElenaVignettes(
  atriumParent: THREE.Group,
  wingGroups: Record<string, THREE.Group>,
  contactShadows: { x: number; y: number; z: number; sx: number; sz: number }[]
): void {
  const dummy = new THREE.Object3D();
  const velvetMat = new THREE.MeshStandardMaterial({ color: 0xa81c24, roughness: 0.72, metalness: 0.08 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.32, metalness: 0.85 });

  // --- V1 (Atrium): Wave 20 Clean Terrazzo Marble (removed pale-blue untextured snow dome) + Subtle Glass Shards & Tipped "WET FLOOR" Sign ---

  const shardGeo = ensureUV2(new THREE.ConeGeometry(0.11, 0.025, 3));
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0xb8d4e8,
    transparent: true,
    opacity: 0.36,
    roughness: 0.14,
    metalness: 0.22,
  });
  const shardInst = new THREE.InstancedMesh(shardGeo, shardMat, 10);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + (i % 3) * 0.35;
    const rr = 0.55 + (i % 4) * 0.28;
    dummy.position.set(-6.4 + Math.cos(a) * rr, 0.022, 8.0 + Math.sin(a) * rr);
    dummy.rotation.set(0.06, a * 1.9, 0.04);
    dummy.scale.set(0.5 + (i % 3) * 0.18, 1, 0.5 + ((i + 1) % 3) * 0.18);
    dummy.updateMatrix();
    shardInst.setMatrixAt(i, dummy.matrix);
  }
  shardInst.instanceMatrix.needsUpdate = true;
  atriumParent.add(shardInst);

  const wetTex = makeSignTexture("WET FLOOR", "ACHTUNG EIS", "#e8b923", "#121620", "#121620");
  const wetSign = new THREE.Mesh(
    ensureUV2(new THREE.BoxGeometry(0.55, 0.82, 0.08)),
    new THREE.MeshStandardMaterial({ map: wetTex, roughness: 0.45, metalness: 0.05 })
  );
  wetSign.position.set(-5.8, 0.16, 8.2);
  wetSign.rotation.set(1.36, 0.45, 0.22);
  atriumParent.add(wetSign);
  contactShadows.push({ x: -5.8, y: 0.015, z: 8.2, sx: 1.0, sz: 1.0 });

  // --- V2 (Wave 25 Nora Veto #2): Irregular Dark Dried Blood Splatters & Smeared Drag Marks (Zero Geometric Circles/Rects!) ---
  const bloodMat = new THREE.MeshStandardMaterial({
    map: getIrregularBloodSplatterTexture(),
    roughnessMap: getWetBloodRoughnessMap(),
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.06,
    envMapIntensity: 1.75,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    transparent: true,
    alphaTest: 0.04,
    depthWrite: false,
    opacity: 0.90,
  });
  const bloodGeo = ensureUV2(new THREE.PlaneGeometry(1.35, 1.35));
  bloodGeo.rotateX(-Math.PI / 2);
  const bloodInst = new THREE.InstancedMesh(bloodGeo, bloodMat, 24);
  const secAngle = (3 * Math.PI) / 4;
  for (let i = 0; i < 24; i++) {
    let bx: number, bz: number, scX: number, scZ: number;
    if (i < 14) {
      // Drag trail toward Security Shelter
      const t = i / 13;
      const rr = 13.8 + t * 17.0;
      const jitter = Math.sin(i * 2.1) * 0.65;
      bx = Math.cos(secAngle) * rr - Math.sin(secAngle) * jitter;
      bz = Math.sin(secAngle) * rr + Math.cos(secAngle) * jitter;
      scX = 0.65 + (i % 3) * 0.28;
      scZ = 0.95 + (i % 4) * 0.32;
    } else {
      // Scattered outbreak splatters across Atrium chaos floor
      const a = ((i - 14) / 10) * Math.PI * 2 + 0.42;
      const rr = 7.4 + ((i * 3.7) % 6.2);
      bx = Math.cos(a) * rr;
      bz = Math.sin(a) * rr;
      scX = 0.72 + (i % 3) * 0.25;
      scZ = 0.68 + ((i + 1) % 3) * 0.28;
    }
    dummy.position.set(bx, 0.018, bz);
    dummy.rotation.set(0, i * 1.37, 0);
    dummy.scale.set(scX, 1, scZ);
    dummy.updateMatrix();
    bloodInst.setMatrixAt(i, dummy.matrix);
  }
  bloodInst.instanceMatrix.needsUpdate = true;
  atriumParent.add(bloodInst);

  // --- V8 (Atrium OG1): Torn Evergreen Garland Dangling Over Burst Gift Pyramid ---
  const garlAngle = 0.52;
  const gx = Math.cos(garlAngle) * 16.4;
  const gz = Math.sin(garlAngle) * 16.4;
  const garlMat = new THREE.MeshStandardMaterial({ color: 0x1d5e3a, roughness: 0.72 });
  const tornGarland = new THREE.Mesh(ensureUV2(new THREE.CylinderGeometry(0.18, 0.22, 4.6, 7)), garlMat);
  tornGarland.position.set(gx, 4.1, gz);
  tornGarland.rotation.set(0.18, 0, -0.28);
  atriumParent.add(tornGarland);

  const giftParcelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getGiftParcelTexture(),
    roughness: 0.74,
    metalness: 0.08,
    envMapIntensity: 0.82,
  });
  const giftGeo = ensureUV2(new THREE.BoxGeometry(0.46, 0.34, 0.42));
  const giftInst = new THREE.InstancedMesh(giftGeo, giftParcelMat, 7);
  const giftPalette = [0x822026, 0x204832, 0x9a7834, 0x641c24, 0x8e6c2c, 0x224432, 0x761e26];
  const gCol = new THREE.Color();
  const giftOffsets: [number, number, number, number][] = [
    [0, 0.17, 0, 0.2], [0.58, 0.17, 0.24, 0.7], [-0.56, 0.17, 0.28, 1.1],
    [0.14, 0.17, -0.56, 0.4], [0.08, 0.50, 0.06, 0.5], [0.92, 0.15, -0.44, 1.3], [-0.88, 0.15, -0.36, 0.8],
  ];
  giftOffsets.forEach(([ox, oy, oz, ry], i) => {
    dummy.position.set(gx + ox, oy, gz + oz);
    dummy.rotation.set(i >= 5 ? 0.32 : 0, ry, i >= 5 ? 0.28 : 0);
    dummy.scale.setScalar(i >= 5 ? 0.82 : 0.96);
    dummy.updateMatrix();
    giftInst.setMatrixAt(i, dummy.matrix);
    giftInst.setColorAt(i, gCol.setHex(giftPalette[i % giftPalette.length]));
  });
  if (giftInst.instanceColor) giftInst.instanceColor.needsUpdate = true;
  giftInst.instanceMatrix.needsUpdate = true;
  atriumParent.add(giftInst);

  // --- V3 (Santa Plaza Chunk): Toppled Velvet Throne + "NORTH POLE PHOTOS" Backdrop ---
  const santaG = new THREE.Group();
  santaG.position.set(0, 0, -45.5);
  const throne = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(1.5, 2.2, 1.1)), velvetMat);
  throne.position.set(-1.2, 0.65, 0);
  throne.rotation.set(0.25, 0.4, 1.18);
  santaG.add(throne);
  const photoTex = makeSignTexture("NORTH POLE", "SANTA PHOTOS", "#1b2638", "#ffd27d", "#a81c24");
  const photoWall = new THREE.Mesh(
    ensureUV2(new THREE.BoxGeometry(5.2, 2.8, 0.18)),
    new THREE.MeshStandardMaterial({ map: photoTex, roughness: 0.5 })
  );
  photoWall.position.set(1.6, 0.85, -1.6);
  photoWall.rotation.set(-0.92, -0.22, 0.08);
  santaG.add(photoWall);
  const spotCard = new THREE.Mesh(
    ensureUV2(new THREE.CircleGeometry(0.45, 12)),
    new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff7a1a, emissiveIntensity: 2.2, roughness: 0.25 })
  );
  spotCard.position.set(-3.2, 2.1, 1.4);
  spotCard.lookAt(0, 0.5, -1.0);
  santaG.add(spotCard);
  wingGroups.santa_plaza.add(santaG);

  // --- V4 (Wave 25 Nora Veto #4): Grounded Fallen Trays (ZERO Floating Trays!) + Sleek Brushed-Steel & Oak Food Court Furniture ---
  const trayGeo = ensureUV2(new THREE.BoxGeometry(0.44, 0.025, 0.32));
  const trayMat = new THREE.MeshStandardMaterial({ color: 0x6e1a20, roughness: 0.64, metalness: 0.08 });
  const trayInst = new THREE.InstancedMesh(trayGeo, trayMat, 10);
  for (let i = 0; i < 10; i++) {
    const fx = -31 - (i % 5) * 3.4 + Math.sin(i * 2.1) * 0.5;
    const fz = -3.8 + Math.floor(i / 5) * 7.6 + Math.cos(i * 1.7) * 0.6;
    // Strictly grounded on floor y = 0.015 (NEVER floating in mid-air!)
    dummy.position.set(fx, 0.015, fz);
    dummy.rotation.set(0, i * 1.15, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trayInst.setMatrixAt(i, dummy.matrix);
  }
  trayInst.instanceMatrix.needsUpdate = true;
  wingGroups.food_court.add(trayInst);

  // Sleek Brushed-Steel & Warm Oak Food-Court Tables + Chairs (replaces clunky blocky CC0 tables/chairs, 2 InstancedMeshes total!)
  {
    const steelLegMat = new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.34, metalness: 0.84, envMapIntensity: 1.25 });
    const oakTopMat = new THREE.MeshStandardMaterial({ color: 0x6e4c32, roughness: 0.66, metalness: 0.05, envMapIntensity: 0.85 });
    const steelMatrices: THREE.Matrix4[] = [];
    const woodMatrices: THREE.Matrix4[] = [];
    const pushBox = (arr: THREE.Matrix4[], px: number, py: number, pz: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) => {
      dummy.position.set(px, py, pz);
      dummy.rotation.set(rx, ry, rz);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      arr.push(dummy.matrix.clone());
    };
    const fcBaseX = -38.5;
    for (let row = 0; row < 4; row++) {
      const tx = fcBaseX - 6.0 + row * 4.2;
      for (const side of [-2.55, 2.55]) {
        const tz = side;
        const rotJ = ((row * 3 + (side > 0 ? 1 : 0)) % 3 - 1) * 0.06;
        // Slim oak tabletop (1.28 x 0.048 x 0.86 m at y=0.76) + central brushed-steel pedestal + base plate
        pushBox(woodMatrices, tx, 0.76, tz, 1.28, 0.048, 0.86, 0, rotJ, 0);
        pushBox(steelMatrices, tx, 0.38, tz, 0.075, 0.74, 0.075, 0, rotJ, 0);
        pushBox(steelMatrices, tx, 0.02, tz, 0.56, 0.036, 0.46, 0, rotJ, 0);
        // 3 sleek chairs around table (leg thickness 0.042m, slim oak seat + backrest)
        const chairSpecs: [number, number, number][] = [
          [tx - 0.36, tz - 0.74, rotJ + 0.14],
          [tx + 0.36, tz - 0.74, rotJ - 0.18],
          [tx, tz + 0.76, Math.PI + rotJ],
        ];
        for (const [cx, cz, cry] of chairSpecs) {
          const cs = Math.cos(cry), sn = Math.sin(cry);
          // Seat (0.42 x 0.036 x 0.40 at y=0.45)
          pushBox(woodMatrices, cx, 0.45, cz, 0.42, 0.036, 0.40, 0, cry, 0);
          // Backrest (0.40 x 0.30 x 0.032 at y=0.73)
          pushBox(woodMatrices, cx - sn * 0.18, 0.73, cz - cs * 0.18, 0.40, 0.30, 0.032, 0, cry, 0);
          // 4 slim brushed-steel legs (0.042m)
          for (const lx of [-0.17, 0.17]) {
            for (const lz of [-0.16, 0.16]) {
              const wx = cx + cs * lx + sn * lz;
              const wz = cz - sn * lx + cs * lz;
              pushBox(steelMatrices, wx, 0.225, wz, 0.042, 0.45, 0.042, 0, cry, 0);
            }
          }
        }
      }
    }
    const unitBox = ensureUV2(new THREE.BoxGeometry(1, 1, 1));
    const steelInst = new THREE.InstancedMesh(unitBox, steelLegMat, steelMatrices.length);
    steelMatrices.forEach((m, i) => steelInst.setMatrixAt(i, m));
    steelInst.instanceMatrix.needsUpdate = true;
    steelInst.receiveShadow = true;
    const woodInst = new THREE.InstancedMesh(unitBox, oakTopMat, woodMatrices.length);
    woodMatrices.forEach((m, i) => woodInst.setMatrixAt(i, m));
    woodInst.instanceMatrix.needsUpdate = true;
    woodInst.receiveShadow = true;
    wingGroups.food_court.add(steelInst, woodInst);
  }

  // --- V5 (Medieval Wing Chunk): Looted Knight Pedestal + Fallen Lance Rack + Crooked Banner ---
  const medG = new THREE.Group();
  medG.position.set(29.0, 0, -29.0);
  medG.rotation.y = Math.PI / 4;
  const ped = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(2.0, 0.68, 2.0)), new THREE.MeshStandardMaterial({ color: 0x4b3624, roughness: 0.82 }));
  ped.position.set(0, 0.34, 0);
  const banner = new THREE.Mesh(ensureUV2(new THREE.PlaneGeometry(1.5, 3.2)), velvetMat);
  banner.position.set(-2.6, 2.4, -1.8);
  banner.rotation.z = 0.28;
  const fallenLance = new THREE.Mesh(ensureUV2(new THREE.CylinderGeometry(0.04, 0.07, 3.1, 6)), goldMat);
  fallenLance.position.set(1.2, 0.08, 1.4);
  fallenLance.rotation.set(Math.PI / 2, 0.35, 0.6);
  medG.add(ped, banner, fallenLance);
  wingGroups.medieval_wing.add(medG);

  // --- V6 (Security Shelter Chunk): Jammed Metal Roller Shutter + Hazard Tape ---
  const secG = new THREE.Group();
  secG.position.set(-20.8, 0, 20.8);
  secG.rotation.y = -Math.PI / 4;
  const shutterMat = new THREE.MeshStandardMaterial({ color: 0x3b4454, metalness: 0.82, roughness: 0.38 });
  const shutter = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(12.4, 2.9, 0.16)), shutterMat);
  shutter.position.set(0, 3.65, 0);
  shutter.rotation.z = 0.07;
  const hazTex = makeSignTexture("QUARANTINE", "SHELTER HUB", "#e8b923", "#121620", "#a81c24");
  const hazTape = new THREE.Mesh(ensureUV2(new THREE.PlaneGeometry(8.5, 0.38)), new THREE.MeshStandardMaterial({ map: hazTex, side: THREE.DoubleSide }));
  hazTape.position.set(0, 1.65, 0.45);
  hazTape.rotation.z = -0.05;
  secG.add(shutter, hazTape);
  wingGroups.security_shelter.add(secG);

  // --- V7 (Shopping Gallery Chunk): Smashed Doorbuster Scattered Boxes ---
  const boxGeo = ensureUV2(new THREE.BoxGeometry(0.62, 0.42, 0.52));
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x9b7952, roughness: 0.85, metalness: 0.04 });
  const boxInst = new THREE.InstancedMesh(boxGeo, boxMat, 16);
  for (let i = 0; i < 16; i++) {
    dummy.position.set(31 + (i % 5) * 3.8, 0.21 + (i % 2) * 0.02, (i % 2 === 0 ? -4.2 : 4.2) + Math.sin(i) * 0.9);
    dummy.rotation.set(i % 4 === 0 ? 0.3 : 0, i * 0.8, 0);
    dummy.scale.set(0.8 + (i % 3) * 0.25, 0.8 + (i % 2) * 0.3, 0.8 + ((i + 1) % 3) * 0.25);
    dummy.updateMatrix();
    boxInst.setMatrixAt(i, dummy.matrix);
  }
  boxInst.instanceMatrix.needsUpdate = true;
  wingGroups.shopping_gallery.add(boxInst);
}

/**
 * 3. Load & Place 05.Mila's 4 Blender 5.3.1 PBR Mall Props into their exact zone-culled chunks!
 */
function loadMilaMallProps(
  atriumParent: THREE.Group,
  wingGroups: Record<string, THREE.Group>,
  parkingGroup: THREE.Group
): Promise<number> {
  const loader = new GLTFLoader();
  const specs: { url: string; placements: { target: THREE.Group; pos: [number, number, number]; ry: number; rx?: number; rz?: number }[] }[] = [
    {
      url: "./models/props/prop_holiday_kiosk.glb",
      placements: [
        { target: atriumParent, pos: [-11.5, 0, 10.5], ry: 0.78 },
      ],
    },
    {
      url: "./models/props/prop_shopping_cart.glb",
      placements: [
        { target: atriumParent, pos: [-13.2, 0, 14.5], ry: 0.9, rz: 1.48 },
        { target: atriumParent, pos: [9.4, 0, 12.2], ry: -0.6 },
        { target: wingGroups.shopping_gallery, pos: [35.5, 0, 3.2], ry: 1.1 },
        { target: wingGroups.shopping_gallery, pos: [41.0, 0, -2.8], ry: -1.8 },
        { target: wingGroups.security_shelter, pos: [-20.5, 0, 20.5], ry: 0.65 },
        { target: parkingGroup, pos: [-11.5, 0, 62.5], ry: 0.4, rz: 1.45 },
      ],
    },
    {
      url: "./models/props/prop_armor_rack.glb",
      placements: [
        { target: wingGroups.medieval_wing, pos: [23.5, 0, -21.5], ry: -0.78 },
        { target: wingGroups.medieval_wing, pos: [31.5, 0, -27.0], ry: 2.35 },
        { target: wingGroups.medieval_wing, pos: [27.0, 0, -33.5], ry: 0.78 },
      ],
    },
    {
      url: "./models/props/prop_food_counter.glb",
      placements: [
        { target: wingGroups.food_court, pos: [-34.0, 0, -5.8], ry: 0 },
        { target: wingGroups.food_court, pos: [-42.5, 0, -5.8], ry: 0 },
        { target: wingGroups.food_court, pos: [-38.0, 0, 5.8], ry: Math.PI },
      ],
    },
    {
      url: "./models/props/prop_snowplow_truck.glb",
      placements: [
        { target: parkingGroup, pos: [-16, 0, 68.5], ry: 0.55 },
      ],
    },
  ];

  const mDummy = new THREE.Object3D();
  const mFinal = new THREE.Matrix4();
  const tasks = specs.map(
    (sp) =>
      new Promise<boolean>((resolve) => {
        loader.load(
          sp.url,
          (gltf) => {
            gltf.scene.updateMatrixWorld(true);
            const prims: { geo: THREE.BufferGeometry; mat: THREE.Material; localMat: THREE.Matrix4 }[] = [];
            gltf.scene.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const m = obj as THREE.Mesh;
                ensureUV2(m.geometry);
                const mat = Array.isArray(m.material) ? m.material[0] : m.material;
                if (mat) {
                  // Wave 9 Lookdev: Cap white-clipping on stainless Food Court hoods to rich warm amber-gold & natural brushed steel
                  if (sp.url.includes("shop_clothing_rack") && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                    const sm = mat as THREE.MeshStandardMaterial;
                    sm.transparent = false;
                    sm.opacity = 1.0;
                    sm.alphaTest = 0;
                    sm.roughness = Math.max(0.58, sm.roughness);
                    sm.metalness = Math.min(0.25, sm.metalness);
                    sm.side = THREE.FrontSide;
                    sm.needsUpdate = true;
                  }
                  if (sp.url.includes("prop_food_counter") && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                    // Wave 23 (Luna Block-Kill): Brushed stainless steel exhaust hood (#8B939C, m 0.80, r 0.30) + slim warm menu/light strip (em 0.38)
                    const sm = mat as THREE.MeshStandardMaterial;
                    const nm = (sm.name || "").toLowerCase();
                    if (nm.includes("menu") || nm.includes("light") || nm.includes("lamp")) {
                      sm.emissive.setHex(0xffd082);
                      sm.emissiveIntensity = 0.36;
                      sm.roughness = 0.36;
                    } else if (nm.includes("stainless") || nm.includes("darksteel") || nm.includes("hood") || nm.includes("steel")) {
                      sm.map = getBrushedSteelTexture();
                      sm.color.setHex(nm.includes("darksteel") ? 0x4e5660 : 0x9aa3ad);
                      sm.metalness = 0.80;
                      sm.roughness = 0.30;
                      sm.envMapIntensity = 1.40;
                      sm.emissive.setHex(0x000000);
                      sm.emissiveIntensity = 0.0;
                    } else {
                      sm.envMapIntensity = 1.15;
                    }
                    sm.needsUpdate = true;
                  }
                  prims.push({ geo: m.geometry, mat, localMat: m.matrixWorld.clone() });
                }
              }
            });
            const byTarget = new Map<THREE.Group, typeof sp.placements>();
            for (const pl of sp.placements) {
              let arr = byTarget.get(pl.target);
              if (!arr) { arr = []; byTarget.set(pl.target, arr); }
              arr.push(pl);
            }
            for (const [target, list] of byTarget.entries()) {
              for (const pr of prims) {
                const inst = new THREE.InstancedMesh(pr.geo, pr.mat, list.length);
                inst.castShadow = !(sp.url.includes("prop_holiday_kiosk") || sp.url.includes("prop_shopping_cart"));
                inst.receiveShadow = true;
                for (let i = 0; i < list.length; i++) {
                  const pl = list[i];
                  mDummy.position.set(pl.pos[0], pl.pos[1], pl.pos[2]);
                  mDummy.rotation.set(pl.rx ?? 0, pl.ry, pl.rz ?? 0);
                  mDummy.scale.set(1, 1, 1);
                  mDummy.updateMatrix();
                  mFinal.multiplyMatrices(mDummy.matrix, pr.localMat);
                  inst.setMatrixAt(i, mFinal);
                }
                inst.instanceMatrix.needsUpdate = true;
                target.add(inst);
              }
            }
            resolve(true);
          },
          undefined,
          () => resolve(false)
        );
      })
  );

  return Promise.all(tasks).then((res) => res.filter(Boolean).length);
}

/**
 * 4. Compact, Atmospheric, Distance-Culled Exterior Districts (parking_lot, film_backlot, holiday_market)
 */

function makeSoftSnowdriftTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 256);

  // Multi-lobe organic feathered snowdrift alpha shape
  const lobes: [number, number, number][] = [
    [128, 128, 96], [84, 118, 68], [174, 134, 66], [122, 86, 60], [136, 168, 58],
  ];
  for (const [cx, cy, r] of lobes) {
    const g = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
    g.addColorStop(0.0, "rgba(220, 234, 248, 0.52)");
    g.addColorStop(0.55, "rgba(196, 214, 236, 0.30)");
    g.addColorStop(0.82, "rgba(168, 192, 220, 0.10)");
    g.addColorStop(1.0, "rgba(160, 192, 228, 0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeArterialSplatterTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 256);

  const blobs: [number, number, number, number][] = [
    [128, 128, 62, 0.94], [96, 108, 38, 0.88], [164, 146, 42, 0.86],
    [118, 168, 32, 0.80], [156, 94, 28, 0.78], [72, 148, 18, 0.72],
    [186, 114, 16, 0.70], [134, 62, 14, 0.68], [88, 192, 12, 0.65],
    [194, 174, 11, 0.64], [54, 116, 10, 0.62], [172, 68, 9, 0.60],
  ];
  for (const [cx, cy, r, a] of blobs) {
    const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    g.addColorStop(0.0, `rgba(122, 12, 18, ${a})`);
    g.addColorStop(0.65, `rgba(168, 22, 30, ${a * 0.85})`);
    g.addColorStop(1.0, "rgba(120, 12, 18, 0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Organic arterial drag streaks
  ctx.strokeStyle = "rgba(148, 16, 24, 0.72)";
  ctx.lineCap = "round";
  const streaks: [number, number, number, number, number][] = [
    [128, 128, 52, 74, 8], [128, 128, 206, 184, 7], [120, 134, 166, 46, 5], [132, 122, 78, 212, 6],
  ];
  for (const [x1, y1, x2, y2, lw] of streaks) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildExteriorDistricts(parent: THREE.Group): { chunks: CulledChunk[]; flickerMats: THREE.MeshStandardMaterial[]; parkingGroup: THREE.Group; backlotGroup: THREE.Group; marketGroup: THREE.Group } {
  const chunks: CulledChunk[] = [];
  const flickerMats: THREE.MeshStandardMaterial[] = [];
  const dummy = new THREE.Object3D();

  // === A. SNOWY BLACK-FRIDAY PARKING LOT ===
  const parking = new THREE.Group();
  parking.name = "Exterior_ParkingLot";
  parking.add(makeExitPortal(-14, 51.5, 0, "PARKING EXIT", "BLACK FRIDAY LOT"));

  // Wave 19 Luna Architectural Mall Exterior Facade flanking Parking Exit (1 InstancedMesh = 1 DC, 0 extra PointLights)
  {
    const facadeTex = getPBRTextures("mallFacade", 2, 1);
    const facadeMat = new THREE.MeshStandardMaterial({
      map: facadeTex.map,
      normalMap: facadeTex.normalMap,
      roughnessMap: facadeTex.roughnessMap,
      aoMap: facadeTex.aoMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.85,
    });
    const wallGeo = ensureUV2(new THREE.BoxGeometry(16.0, 9.6, 1.2));
    const wallInst = new THREE.InstancedMesh(wallGeo, facadeMat, 4);
    const fwDummy = new THREE.Object3D();
    // Leave center bay at x=0 open for Real Mall Glass Foyer Front behind WINTERMALL Entrance Arch!
    const panels: [number, number, number][] = [
      [-27.8, 4.8, 51.2],
      [-43.5, 4.8, 51.2],
      [16.2, 4.8, 51.2],
      [-12.2, 7.6, 51.2],
    ];
    panels.forEach(([px, py, pz], idx) => {
      fwDummy.position.set(px, py, pz);
      fwDummy.rotation.set(0, 0, 0);
      fwDummy.scale.set(idx === 3 ? 0.65 : 1, idx === 3 ? 0.42 : 1, 1);
      fwDummy.updateMatrix();
      wallInst.setMatrixAt(idx, fwDummy.matrix);
    });
    wallInst.instanceMatrix.needsUpdate = true;
    wallInst.receiveShadow = true;
    parking.add(wallInst);

    // Wave 25 (Nora Veto #5): Genuine Shopping-Center Dark-Aluminum Glass Foyer Facade + Ajar Automatic Sliding Doors + Glowing EXIT Sign!
    const foyerGroup = new THREE.Group();
    foyerGroup.position.set(0, 0, 50.6);
    const foyerFrameMat = new THREE.MeshStandardMaterial({ color: 0x181f29, roughness: 0.36, metalness: 0.84, envMapIntensity: 1.25 });
    const foyerGlowTex = getStorefrontGlowTexture("#FFD494", false);
    const foyerGlassMat = new THREE.MeshStandardMaterial({
      color: 0xdbe9f6,
      map: foyerGlowTex,
      emissive: 0xffd28a,
      emissiveMap: foyerGlowTex,
      emissiveIntensity: 0.68,
      roughness: 0.16,
      metalness: 0.18,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.86,
    });
    // Warm interior Atrium vestibule backdrop visible through glass foyer panes
    const vestibuleBack = new THREE.Mesh(ensureUV2(new THREE.PlaneGeometry(14.8, 6.6)), foyerGlassMat);
    vestibuleBack.position.set(0, 3.3, -0.35);
    foyerGroup.add(vestibuleBack);
    // Dark-aluminum structural mullions & canopy cornice (1 InstancedMesh = 1 DC)
    const fBarGeo = ensureUV2(new THREE.BoxGeometry(1, 1, 1));
    const fBars: [number, number, number, number, number, number][] = [
      [0, 6.75, 0.25, 15.6, 0.45, 1.35],  // Upper foyer metal canopy
      [0, 3.55, 0.05, 15.2, 0.22, 0.28],  // Transom crossbar above sliding doors
      [-7.4, 3.3, 0.05, 0.28, 6.6, 0.32], // Left outer pier
      [7.4, 3.3, 0.05, 0.28, 6.6, 0.32],  // Right outer pier
      [-3.6, 3.3, 0.05, 0.22, 6.6, 0.28], // Left door jamb
      [3.6, 3.3, 0.05, 0.22, 6.6, 0.28],  // Right door jamb
      [-2.15, 1.75, 0.12, 1.65, 3.35, 0.10], // Left ajar sliding door frame (partially open!)
      [2.35, 1.75, 0.12, 1.65, 3.35, 0.10],  // Right ajar sliding door frame (partially open!)
    ];
    const fBarInst = new THREE.InstancedMesh(fBarGeo, foyerFrameMat, fBars.length);
    fBars.forEach(([x, y, z, sx, sy, sz], i) => {
      fwDummy.position.set(x, y, z);
      fwDummy.rotation.set(0, 0, i === 6 ? 0.03 : 0);
      fwDummy.scale.set(sx, sy, sz);
      fwDummy.updateMatrix();
      fBarInst.setMatrixAt(i, fwDummy.matrix);
    });
    fBarInst.instanceMatrix.needsUpdate = true;
    foyerGroup.add(fBarInst);
    // Glowing red NOTAUSGANG / EXIT sign above the sliding doors
    const exitSignTex = makeSignTexture("NOTAUSGANG · EXIT", "WINTERMALL FOYER", "#3a0b0e", "#ffd6cc", "#ff2a2a");
    const exitSign = new THREE.Mesh(
      ensureUV2(new THREE.BoxGeometry(2.6, 0.56, 0.14)),
      new THREE.MeshStandardMaterial({
        map: exitSignTex,
        emissiveMap: exitSignTex,
        emissive: 0xff4433,
        emissiveIntensity: 0.85,
        roughness: 0.35,
      })
    );
    exitSign.position.set(0, 4.18, 0.26);
    foyerGroup.add(exitSign);
    parking.add(foyerGroup);

    // Luna's wet snow-slush entry decal right outside Parking Exit (#9BA8B5, roughness 0.16)
    const slushMat = new THREE.MeshStandardMaterial({
      color: 0x9ba8b5,
      roughness: 0.16,
      metalness: 0.06,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const slushMesh = new THREE.Mesh(ensureUV2(new THREE.PlaneGeometry(11.5, 5.2)), slushMat);
    slushMesh.rotation.x = -Math.PI / 2;
    slushMesh.position.set(-14, 0.015, 54.4);
    parking.add(slushMesh);
  }

  const asphaltTex = getPBRTextures("snowyAsphalt", 12, 8);
  const snowAsphalt = new THREE.Mesh(
    ensureUV2(new THREE.PlaneGeometry(74, 46)),
    new THREE.MeshStandardMaterial({
      map: asphaltTex.map,
      normalMap: asphaltTex.normalMap,
      roughnessMap: asphaltTex.roughnessMap,
      aoMap: asphaltTex.aoMap,
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.05,
      envMapIntensity: 1.48,
    })
  );
  snowAsphalt.rotation.x = -Math.PI / 2;
  snowAsphalt.position.set(-16, -0.02, 74);
  snowAsphalt.receiveShadow = true;
  parking.add(snowAsphalt);

  const driftTex = makeSoftSnowdriftTexture();
  const patchGeo = ensureUV2(new THREE.PlaneGeometry(9.5, 7.2));
  patchGeo.rotateX(-Math.PI / 2);
  const patchMat = new THREE.MeshStandardMaterial({
    map: driftTex,
    color: 0x7e94ae,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.55,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const patchInst = new THREE.InstancedMesh(patchGeo, patchMat, 14);
  for (let i = 0; i < 14; i++) {
    dummy.position.set(-44 + (i % 5) * 14 + Math.sin(i * 2) * 3, 0.018, 57 + Math.floor(i / 5) * 13);
    dummy.rotation.set(0, i * 0.72, 0);
    dummy.scale.set(0.95 + (i % 3) * 0.35, 1, 0.85 + (i % 2) * 0.35);
    dummy.updateMatrix();
    patchInst.setMatrixAt(i, dummy.matrix);
  }
  patchInst.instanceMatrix.needsUpdate = true;
  parking.add(patchInst);

  // Subtle emissive headlight cones on 3 abandoned running CC0 sedans (1 DrawCall!)
  const beamGeo = ensureUV2(new THREE.ConeGeometry(1.15, 5.2, 8, 1, true));
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe4a8,
    transparent: true,
    opacity: 0.065,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamInst = new THREE.InstancedMesh(beamGeo, beamMat, 3);
  const beamCoords: [number, number, number][] = [
    [-26, 62, 0.35],
    [-34, 73, 1.2],
    [4, 65, -0.9],
  ];
  beamCoords.forEach(([bx, bz, ry], i) => {
    dummy.position.set(bx + Math.sin(ry) * 4.4, 0.65, bz + Math.cos(ry) * 4.4);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(1, 0.45, 1);
    dummy.updateMatrix();
    beamInst.setMatrixAt(i, dummy.matrix);
  });
  beamInst.instanceMatrix.needsUpdate = true;
  parking.add(beamInst);

  // Sculpted Winter Snowplow Utility Truck (public/models/props/prop_snowplow_truck.glb) is mounted asynchronously via loadMilaProps()

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x252c38, metalness: 0.78, roughness: 0.4 });
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xffd27d, emissive: 0xffb347, emissiveIntensity: 0.44, roughness: 0.28 });
  flickerMats.push(lampHeadMat);
  const poleInst = new THREE.InstancedMesh(ensureUV2(new THREE.CylinderGeometry(0.12, 0.16, 7.8, 6)), poleMat, 6);
  const headInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(0.95, 0.22, 0.45)), lampHeadMat, 6);
  const lampCoords: [number, number, boolean][] = [
    [-34, 60, false], [-14, 60, false], [6, 60, false], [-34, 82, false], [-14, 82, true], [6, 82, false],
  ];
  lampCoords.forEach(([lx, lz, fallen], i) => {
    dummy.position.set(lx, fallen ? 0.35 : 3.9, lz);
    dummy.rotation.set(fallen ? 1.48 : 0, 0.2, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lx, fallen ? 0.35 : 7.8, lz + (fallen ? 3.5 : 0));
    dummy.updateMatrix();
    headInst.setMatrixAt(i, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  headInst.instanceMatrix.needsUpdate = true;
  parking.add(poleInst, headInst);

  const splatterTex = makeArterialSplatterTexture();
  const splatterGeo = ensureUV2(new THREE.PlaneGeometry(4.2, 4.2));
  splatterGeo.rotateX(-Math.PI / 2);
  const splatterMat = new THREE.MeshStandardMaterial({
    map: splatterTex,
    color: 0x6e1218,
    roughness: 0.18,
    metalness: 0.06,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const splatterInst = new THREE.InstancedMesh(splatterGeo, splatterMat, 6);
  const splatterCoords: [number, number, number, number][] = [
    [-14.2, 54.5, 0.4, 1.15],
    [-13.5, 58.2, 1.7, 1.35],
    [-15.1, 61.8, 2.8, 1.05],
    [-12.6, 64.5, 0.9, 0.95],
    [-17.8, 66.2, 2.1, 0.85],
    [-11.2, 60.4, 3.6, 0.80],
  ];
  splatterCoords.forEach(([sx, sz, ry, sc], i) => {
    dummy.position.set(sx, 0.025, sz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(sc, 1, sc * 1.15);
    dummy.updateMatrix();
    splatterInst.setMatrixAt(i, dummy.matrix);
  });
  splatterInst.instanceMatrix.needsUpdate = true;
  parking.add(splatterInst);

  parent.add(parking);
  chunks.push({ zone: "parking_lot", group: parking, center: new THREE.Vector3(-16, 0, 74), cullRadius: 56 });

  // === B. WINTER FILM-SET BACKLOT STUDIO ===
  const backlot = new THREE.Group();
  backlot.name = "Exterior_FilmBacklot";
  backlot.add(makeExitPortal(52.5, 0, -Math.PI / 2, "STUDIO BACKLOT", "EAST EXTERIOR"));

  const backlotTex = getPBRTextures("snowyAsphalt", 8, 10);
  const backlotFloor = new THREE.Mesh(
    ensureUV2(new THREE.PlaneGeometry(46, 54)),
    new THREE.MeshStandardMaterial({
      map: backlotTex.map,
      normalMap: backlotTex.normalMap,
      roughnessMap: backlotTex.roughnessMap,
      aoMap: backlotTex.aoMap,
      color: 0xc8d4e4,
      roughness: 0.84,
      metalness: 0.08,
    })
  );
  backlotFloor.rotation.x = -Math.PI / 2;
  backlotFloor.position.set(76, -0.02, 0);
  backlotFloor.receiveShadow = true;
  backlot.add(backlotFloor);

  const facadeTex = makeSignTexture("WINTER STUDIO", "STAGE 04 BACKLOT", "#232a3a", "#ffd27d", "#ff7a1a");
  const facadeMat = new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.65 });
  const braceMat = new THREE.MeshStandardMaterial({ color: 0x6b4c30, roughness: 0.82 });
  for (const fz of [-13.5, 13.5]) {
    const wall = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(16, 6.2, 0.35)), facadeMat);
    wall.position.set(77, 3.1, fz);
    const brace = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.28, 5.4, 0.28)), braceMat);
    brace.position.set(77, 2.2, fz + (fz > 0 ? 1.8 : -1.8));
    brace.rotation.x = fz > 0 ? -0.55 : 0.55;
    backlot.add(wall, brace);
  }

  const trussMat = new THREE.MeshStandardMaterial({ color: 0x687282, metalness: 0.82, roughness: 0.36 });
  const studioLampMat = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffc878, emissiveIntensity: 2.6, roughness: 0.2 });
  for (const [tx, tz] of [[68, -7.5], [84, 7.5]] as [number, number][]) {
    const tower = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.55, 7.4, 0.55)), trussMat);
    tower.position.set(tx, 3.7, tz);
    const bar = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(3.6, 0.42, 0.5)), studioLampMat);
    bar.position.set(tx, 7.4, tz);
    backlot.add(tower, bar);
  }

  const ramp = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(6.5, 0.35, 3.6)), braceMat);
  ramp.position.set(75, 0.95, 0);
  ramp.rotation.z = 0.28;
  const craneArm = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(6.8, 0.28, 0.28)), trussMat);
  craneArm.position.set(65, 3.1, 6.2);
  craneArm.rotation.z = 0.34;
  backlot.add(ramp, craneArm);

  // Backlot storage crates furnished by upgraded CC0 PBR+AO storage_crate.glb

  parent.add(backlot);
  chunks.push({ zone: "film_backlot", group: backlot, center: new THREE.Vector3(76, 0, 0), cullRadius: 56 });

  // === C. OUTDOOR HOLIDAY MARKET & LOADING DOCK ===
  const market = new THREE.Group();
  market.name = "Exterior_HolidayMarket";
  market.add(makeExitPortal(0, -52.5, Math.PI, "HOLIDAY MARKET", "NORTH PLAZA"));

  const mktTex = getPBRTextures("snowyAsphalt", 10, 8);
  const mktFloor = new THREE.Mesh(
    ensureUV2(new THREE.PlaneGeometry(54, 42)),
    new THREE.MeshStandardMaterial({
      map: mktTex.map,
      normalMap: mktTex.normalMap,
      roughnessMap: mktTex.roughnessMap,
      aoMap: mktTex.aoMap,
      color: 0xd4e2f2,
      roughness: 0.84,
      metalness: 0.05,
    })
  );
  mktFloor.rotation.x = -Math.PI / 2;
  mktFloor.position.set(0, -0.02, -74);
  mktFloor.receiveShadow = true;
  market.add(mktFloor);

  const stallBodyInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(4.4, 2.5, 2.6)), braceMat, 4);
  const stallRoofInst = new THREE.InstancedMesh(
    ensureUV2(new THREE.BoxGeometry(4.9, 0.35, 3.1)),
    new THREE.MeshStandardMaterial({ color: 0xa81c24, emissive: 0xff7a1a, emissiveIntensity: 0.35, roughness: 0.55 }),
    4
  );
  const stallPos: [number, number, number][] = [[-13, -68, 0.25], [13, -68, -0.25], [-13, -81, -0.2], [13, -81, 0.2]];
  stallPos.forEach(([sx, sz, ry], i) => {
    dummy.position.set(sx, 1.25, sz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stallBodyInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(sx, 2.68, sz);
    dummy.updateMatrix();
    stallRoofInst.setMatrixAt(i, dummy.matrix);
  });
  stallBodyInst.instanceMatrix.needsUpdate = true;
  stallRoofInst.instanceMatrix.needsUpdate = true;
  market.add(stallBodyInst, stallRoofInst);

  const delivTruck = new THREE.Mesh(
    ensureUV2(new THREE.BoxGeometry(7.2, 3.1, 2.6)),
    new THREE.MeshStandardMaterial({ color: 0xd4d8df, roughness: 0.55, metalness: 0.22 })
  );
  delivTruck.position.set(0, 1.55, -86);
  delivTruck.rotation.y = 0.14;
  market.add(delivTruck);

  const pineInst = new THREE.InstancedMesh(
    ensureUV2(new THREE.ConeGeometry(1.5, 4.6, 7)),
    new THREE.MeshStandardMaterial({ color: 0x1d5e3a, roughness: 0.8 }),
    6
  );
  [[-22, -62], [22, -62], [-22, -84], [22, -84], [-6, -74], [6, -74]].forEach(([px, pz], i) => {
    dummy.position.set(px, 2.3, pz);
    dummy.rotation.set(0, i, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pineInst.setMatrixAt(i, dummy.matrix);
  });
  pineInst.instanceMatrix.needsUpdate = true;
  market.add(pineInst);

  parent.add(market);
  chunks.push({ zone: "holiday_market", group: market, center: new THREE.Vector3(0, 0, -75), cullRadius: 56 });

  return { chunks, flickerMats, parkingGroup: parking, backlotGroup: backlot, marketGroup: market };
}


interface CC0Placement {
  target: THREE.Group;
  pos: [number, number, number];
  ry: number;
  scale?: number;
  rx?: number;
  rz?: number;
  tint?: number;
}

/**
 * 5. Wave 6: Drop-In of 16.Jana's 12 Upgraded PBR+AO CC0 Props via per-primitive InstancedMesh batching!
 * Keeps Draw Calls ultra-low (e.g. 10 Parking Lot sedans = 5 DC total, 24 Food Court chairs = 1 DC total!).
 */
function loadCC0Props(
  atriumParent: THREE.Group,
  outerRing: THREE.Group,
  wingGroups: Record<string, THREE.Group>,
  parkingGroup: THREE.Group,
  backlotGroup: THREE.Group,
  marketGroup: THREE.Group,
  beaconMats: THREE.MeshStandardMaterial[]
): Promise<number> {
  const loader = new GLTFLoader();

  // Build Food Court 8 tables + 24 chairs (3 chairs per table, slight Black-Friday chaos angles)
  const fcTables: CC0Placement[] = [];
  const fcChairs: CC0Placement[] = [];
  const fcBaseX = -38.5;
  for (let row = 0; row < 4; row++) {
    const tx = fcBaseX - 6.0 + row * 4.2;
    for (const side of [-2.4, 2.4]) {
      const tz = side;
      const rotJitter = ((row * 3 + (side > 0 ? 1 : 0)) % 3 - 1) * 0.08;
      fcTables.push({ target: wingGroups.food_court, pos: [tx, 0, tz], ry: rotJitter, scale: 2.0 });
      fcChairs.push({ target: wingGroups.food_court, pos: [tx - 0.55, 0, tz - 0.92], ry: 0.15 + rotJitter, scale: 2.0 });
      fcChairs.push({ target: wingGroups.food_court, pos: [tx + 0.55, 0, tz - 0.92], ry: -0.22 + rotJitter, scale: 2.0 });
      const tipped = row === 1 && side < 0;
      fcChairs.push({
        target: wingGroups.food_court,
        pos: [tx, 0, tz + 0.98],
        ry: Math.PI + rotJitter * 2,
        rx: tipped ? 1.25 : 0,
        scale: 2.0,
      });
    }
  }

  // Build 10 Real CC0 Parking Lot Sedans in 5 realistic bright/weathered vehicle paints + headlights & taillights!
  const carColors = [0x9e2a2b, 0x9aa8b8, 0xd49a2a, 0x355c7d, 0xcfd6de];
  const sedanLayout: [number, number, number, boolean][] = [
    [-26, 62, 0.35, false], [-8, 66, -0.55, false], [-34, 73, 1.2, false], [-18, 76, 0.15, true],
    [4, 65, -0.9, false], [-2, 79, 0.85, false], [-38, 84, -0.3, false], [-22, 87, 1.5, false],
    [-6, 89, -1.1, false], [10, 77, 0.42, true],
  ];
  // Wave 19: Lena's sculpted prop_winter_sedan.glb (real-world 1.94 x 1.51 x 4.61m, round wheels, built-in emissive lamps!)
  const sedanPlacements: CC0Placement[] = sedanLayout.map(([cx, cz, ry, angled], i) => ({
    target: parkingGroup,
    pos: [cx, 0, cz],
    ry,
    rz: angled ? 0.09 : 0,
    scale: 1.0,
    tint: carColors[i % carColors.length],
  }));

  const specs: { url: string; placements: CC0Placement[] }[] = [
    {
      url: "./models/cc0/mall_cash_register.glb",
      placements: [
        // Atrium Holiday Kiosks + Shopping Gallery + Santa Plaza
        { target: atriumParent, pos: [11.2, 0.92, -9.8], ry: -0.78, scale: 0.72 },
        { target: atriumParent, pos: [-11.2, 0.92, -9.8], ry: 0.78, scale: 0.72 },
        { target: wingGroups.shopping_gallery, pos: [33.5, 0.0, -4.2], ry: 0, scale: 1.85 },
        { target: wingGroups.shopping_gallery, pos: [41.5, 0.0, -4.2], ry: 0, scale: 1.85 },
        { target: wingGroups.shopping_gallery, pos: [37.5, 0.0, 4.2], ry: Math.PI, scale: 1.85 },
        { target: wingGroups.santa_plaza, pos: [-5.1, 0.0, -33.5], ry: Math.PI / 2, scale: 1.8 },
        { target: wingGroups.santa_plaza, pos: [5.1, 0.0, -33.5], ry: -Math.PI / 2, scale: 1.8 },
      ],
    },
    {
      url: "./models/cc0/mall_shop_shelf.glb",
      placements: [
        // Shopping Gallery & Santa Plaza retail walls
        { target: wingGroups.shopping_gallery, pos: [31.2, 0, -6.2], ry: 0, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [36.2, 0, -6.2], ry: 0, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [41.2, 0, -6.2], ry: 0, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [31.2, 0, 6.2], ry: Math.PI, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [36.2, 0, 6.2], ry: Math.PI, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [41.2, 0, 6.2], ry: Math.PI, scale: 2.0 },
        { target: wingGroups.santa_plaza, pos: [-6.4, 0, -38.5], ry: Math.PI / 2, scale: 2.0 },
        { target: wingGroups.santa_plaza, pos: [6.4, 0, -38.5], ry: -Math.PI / 2, scale: 2.0 },
      ],
    },
    {
      url: "./models/cc0/atrium_potted_plant.glb",
      placements: [
        // Atrium ring walkways (8) + Outer Promenade Ring (8)
        ...Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          return { target: atriumParent, pos: [Math.cos(a) * 18.2, 0, Math.sin(a) * 18.2] as [number, number, number], ry: -a, scale: 2.0 };
        }),
        ...Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return { target: outerRing, pos: [Math.cos(a) * 45.2, 0, Math.sin(a) * 45.2] as [number, number, number], ry: -a, scale: 2.0 };
        }),
      ],
    },
    {
      url: "./models/cc0/mall_trashcan.glb",
      placements: [
        { target: atriumParent, pos: [6.5, 0, 15.8], ry: 0.4, scale: 0.92 },
        { target: atriumParent, pos: [-6.5, 0, 15.8], ry: -0.4, scale: 0.92 },
        { target: atriumParent, pos: [15.8, 0, -6.5], ry: 1.2, scale: 0.92 },
        { target: atriumParent, pos: [-15.8, 0, -6.5], ry: -1.2, scale: 0.92 },
        { target: outerRing, pos: [33.5, 0, 33.5], ry: 0.78, scale: 0.92 },
        { target: outerRing, pos: [-33.5, 0, 33.5], ry: -0.78, scale: 0.92 },
        { target: outerRing, pos: [33.5, 0, -33.5], ry: 2.35, scale: 0.92 },
        { target: outerRing, pos: [-33.5, 0, -33.5], ry: -2.35, scale: 0.92 },
        { target: wingGroups.food_court, pos: [-31.0, 0, -5.2], ry: 0, scale: 0.92 },
        { target: wingGroups.food_court, pos: [-45.0, 0, 5.2], ry: Math.PI, scale: 0.92 },
        { target: wingGroups.security_shelter, pos: [-23.5, 0, 22.0], ry: 0.8, scale: 0.92 },
        { target: wingGroups.shopping_gallery, pos: [30.5, 0, 4.6], ry: -0.3, scale: 0.92 },
      ],
    },
    {
      url: "./models/cc0/mall_christmas_tree.glb",
      placements: [
        { target: wingGroups.santa_plaza, pos: [-5.6, 0, -45.5], ry: 0.4, scale: 1.35 },
        { target: wingGroups.santa_plaza, pos: [5.6, 0, -45.5], ry: -0.4, scale: 1.35 },
        { target: marketGroup, pos: [-9.5, 0, -64.0], ry: 0.2, scale: 1.4 },
        { target: marketGroup, pos: [9.5, 0, -64.0], ry: -0.5, scale: 1.4 },
        { target: marketGroup, pos: [0.0, 0, -75.0], ry: 0.9, scale: 1.6 },
      ],
    },
    {
      url: "./models/cc0/mall_snowman.glb",
      placements: [
        { target: wingGroups.santa_plaza, pos: [-3.8, 0, -42.5], ry: 0.35, scale: 1.2 },
        { target: wingGroups.santa_plaza, pos: [3.8, 0, -42.5], ry: -0.35, scale: 1.2 },
        { target: marketGroup, pos: [-7.0, 0, -70.5], ry: 0.5, scale: 1.25 },
        { target: marketGroup, pos: [7.0, 0, -70.5], ry: -0.5, scale: 1.25 },
        { target: marketGroup, pos: [-4.0, 0, -82.0], ry: 0.15, scale: 0.92 },
      ],
    },
    {
      url: "./models/cc0/mall_gift_present.glb",
      placements: [
        // Wave 23: Atrium gifts upgraded to Mila's AAA prop_holiday_gift_display_pyramid.glb
        { target: wingGroups.santa_plaza, pos: [-2.4, 0, -44.0], ry: 0.3, scale: 1.25 },
        { target: wingGroups.santa_plaza, pos: [2.4, 0, -44.0], ry: -0.6, scale: 1.35 },
        { target: wingGroups.santa_plaza, pos: [-1.5, 0, -45.2], ry: 1.1, scale: 1.1 },
        { target: wingGroups.santa_plaza, pos: [1.5, 0, -45.2], ry: 0.8, scale: 1.2 },
        { target: marketGroup, pos: [-2.2, 0, -74.5], ry: 0.4, scale: 1.3 },
        { target: marketGroup, pos: [2.2, 0, -74.5], ry: -0.4, scale: 1.2 },
        { target: marketGroup, pos: [0.0, 0, -73.0], ry: 0.9, scale: 1.4 },
      ],
    },
    {
      url: "./models/cc0/storage_crate.glb",
      placements: [
        // Security Shelter weathered cardboard stacks (desaturated #8c6b4a to blend with Mila's PBR wooden crates)
        { target: wingGroups.security_shelter, pos: [-26.2, 0, 29.8], ry: 0.2, scale: 1.35 },
        { target: wingGroups.security_shelter, pos: [-31.0, 0, 25.2], ry: 0.78, scale: 1.35 },
        // Film-Set Backlot (replaces plain brown boxes!)
        ...Array.from({ length: 10 }, (_, i) => ({
          target: backlotGroup,
          pos: [64 + (i % 4) * 6.5, i >= 7 ? 1.05 : 0, -9 + (i % 3) * 8.5] as [number, number, number],
          ry: i * 0.55,
          scale: 1.5,
        })),
        // Holiday Market Loading Dock behind delivery truck
        { target: marketGroup, pos: [-4.8, 0, -85.0], ry: 0.2, scale: 1.4 },
        { target: marketGroup, pos: [4.8, 0, -85.0], ry: -0.3, scale: 1.4 },
        { target: marketGroup, pos: [-4.8, 1.0, -85.0], ry: 0.55, scale: 1.3 },
        { target: marketGroup, pos: [5.5, 0, -86.2], ry: 0.1, scale: 1.4 },
      ],
    },
    { url: "./models/props/prop_winter_sedan.glb", placements: sedanPlacements },
    {
      url: "./models/cc0/parking_traffic_cone.glb",
      placements: [
        // Framing Mall Parking Exit, Snowplow & Barricades
        { target: parkingGroup, pos: [-15.2, 0, 54.8], ry: 0, scale: 1.2 },
        { target: parkingGroup, pos: [-16.5, 0, 55.2], ry: 0.4, scale: 1.2 },
        { target: parkingGroup, pos: [-11.5, 0, 55.2], ry: -0.3, scale: 1.2 },
        { target: parkingGroup, pos: [-8.5, 0, 54.5], ry: 0.2, scale: 1.2 },
        { target: parkingGroup, pos: [-21.0, 0, 67.0], ry: 0.1, scale: 1.2 },
        { target: parkingGroup, pos: [-19.5, 0, 70.5], ry: 0.5, scale: 1.2 },
        { target: parkingGroup, pos: [-12.0, 0, 71.2], ry: -0.2, scale: 1.2 },
        { target: parkingGroup, pos: [-10.5, 0, 66.5], ry: 0.3, scale: 1.2 },
        { target: parkingGroup, pos: [-28.5, 0, 69.0], ry: 0, scale: 1.2 },
        { target: parkingGroup, pos: [-4.0, 0, 72.5], ry: 0.8, scale: 1.2 },
        { target: backlotGroup, pos: [57.5, 0, -4.5], ry: 0.2, scale: 1.2 },
        { target: backlotGroup, pos: [57.5, 0, 4.5], ry: -0.2, scale: 1.2 },
        { target: marketGroup, pos: [-4.5, 0, -56.0], ry: 0, scale: 1.2 },
        { target: marketGroup, pos: [4.5, 0, -56.0], ry: 0, scale: 1.2 },
      ],
    },
    // --- WAVE 8: 16.Jana's CC0 Pack #2 (8 Interior Mall Props, 100% PBR+AO, InstancedMesh batched!) ---
    {
      url: "./models/cc0/mall_bench.glb",
      placements: [
        // Atrium walkways (4)
        { target: atriumParent, pos: [11.8, 0, 11.8], ry: -Math.PI * 0.75, scale: 1.05 },
        { target: atriumParent, pos: [-11.8, 0, 11.8], ry: Math.PI * 0.75, scale: 1.05 },
        { target: atriumParent, pos: [13.5, 0, -5.2], ry: -Math.PI * 0.35, scale: 1.05 },
        { target: atriumParent, pos: [-13.5, 0, -5.2], ry: Math.PI * 0.35, scale: 1.05 },
        // Shopping & Arcade Gallery (2)
        { target: wingGroups.shopping_gallery, pos: [33.0, 0, 0.2], ry: Math.PI * 0.5, scale: 1.05 },
        { target: wingGroups.shopping_gallery, pos: [43.0, 0, 0.2], ry: -Math.PI * 0.5, scale: 1.05 },
        // Outer Promenade Ring (4)
        ...[0.55, 2.05, 3.65, 5.15].map((a) => ({
          target: outerRing,
          pos: [Math.cos(a) * 57.5, 0, Math.sin(a) * 57.5] as [number, number, number],
          ry: -a + Math.PI * 0.5,
          scale: 1.05,
        })),
        // Outdoor Winter Market (3)
        { target: marketGroup, pos: [-8.5, 0, -64.5], ry: 0.35, scale: 1.05 },
        { target: marketGroup, pos: [8.5, 0, -64.5], ry: -0.35, scale: 1.05 },
        { target: marketGroup, pos: [0.0, 0, -72.0], ry: 0.0, scale: 1.05 },
      ],
    },
    {
      url: "./models/cc0/mall_vending_machine.glb",
      placements: [
        // Food Court (3)
        { target: wingGroups.food_court, pos: [-30.0, 0, -6.4], ry: 0, scale: 2.2 },
        { target: wingGroups.food_court, pos: [-32.0, 0, -6.4], ry: 0, scale: 2.2 },
        { target: wingGroups.food_court, pos: [-45.5, 0, 6.4], ry: Math.PI, scale: 2.2 },
        // Security Shelter (2)
        { target: wingGroups.security_shelter, pos: [-22.4, 0, 29.8], ry: -Math.PI * 0.75, scale: 2.2 },
        { target: wingGroups.security_shelter, pos: [-29.8, 0, 23.4], ry: Math.PI * 0.25, scale: 2.2 },
        // Shopping & Arcade Gallery (2)
        { target: wingGroups.shopping_gallery, pos: [28.2, 0, -6.3], ry: 0, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [47.2, 0, 6.3], ry: Math.PI, scale: 2.2 },
        // Medieval Wing entrance (1)
        { target: wingGroups.medieval_wing, pos: [21.5, 0, -25.8], ry: -Math.PI * 0.25, scale: 2.2 },
      ],
    },
    {
      url: "./models/cc0/shop_clothing_rack.glb",
      placements: [
        // Shopping & Arcade Gallery boutiques (6 — one knocked slightly askew for Black Friday chaos!)
        { target: wingGroups.shopping_gallery, pos: [30.2, 0, -3.5], ry: 0.15, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [34.8, 0, -3.6], ry: -0.22, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [43.8, 0, -3.5], ry: 0.35, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [30.5, 0, 3.6], ry: Math.PI - 0.12, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [35.2, 0, 3.5], ry: Math.PI + 0.28, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [44.2, 0, 3.4], ry: Math.PI - 0.4, scale: 2.2 },
        // Outer Promenade Ring boutiques (4)
        ...[0.9, 1.3, 4.1, 4.5].map((a) => ({
          target: outerRing,
          pos: [Math.cos(a) * 61.2, 0, Math.sin(a) * 61.2] as [number, number, number],
          ry: -a,
          scale: 2.2,
        })),
      ],
    },
    {
      url: "./models/cc0/atrium_lantern.glb",
      placements: [
        // Atrium Christmas Tree perimeter (6 glowing festive lanterns!)
        ...[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2 + 0.26;
          return {
            target: atriumParent,
            pos: [Math.cos(a) * 9.8, 0, Math.sin(a) * 9.8] as [number, number, number],
            ry: -a,
            scale: 1.05,
          };
        }),
        // Santa Plaza (4)
        { target: wingGroups.santa_plaza, pos: [-5.6, 0, -31.5], ry: 0.3, scale: 1.05 },
        { target: wingGroups.santa_plaza, pos: [5.6, 0, -31.5], ry: -0.3, scale: 1.05 },
        { target: wingGroups.santa_plaza, pos: [-5.6, 0, -44.5], ry: 0.2, scale: 1.05 },
        { target: wingGroups.santa_plaza, pos: [5.6, 0, -44.5], ry: -0.2, scale: 1.05 },
        // Outdoor Winter Market entrance (4)
        { target: marketGroup, pos: [-6.8, 0, -58.5], ry: 0, scale: 1.05 },
        { target: marketGroup, pos: [6.8, 0, -58.5], ry: 0, scale: 1.05 },
        { target: marketGroup, pos: [-11.5, 0, -68.0], ry: 0.5, scale: 1.05 },
        { target: marketGroup, pos: [11.5, 0, -68.0], ry: -0.5, scale: 1.05 },
      ],
    },
    {
      url: "./models/cc0/mall_barrier_sawhorse.glb",
      placements: [
        // Security Shelter shutter barricade (2)
        { target: wingGroups.security_shelter, pos: [-19.2, 0, 20.5], ry: -Math.PI * 0.25, scale: 2.5 },
        { target: wingGroups.security_shelter, pos: [-20.8, 0, 19.0], ry: -Math.PI * 0.22, scale: 2.5 },
        // Parking Lot gates & snowplow perimeter (6)
        { target: parkingGroup, pos: [-10.0, 0, 56.5], ry: -0.08, scale: 2.5 },
        { target: parkingGroup, pos: [-25.5, 0, 62.0], ry: 0.45, scale: 2.5 },
        { target: parkingGroup, pos: [-5.5, 0, 62.0], ry: -0.35, scale: 2.5 },
        { target: parkingGroup, pos: [-22.5, 0, 74.5], ry: 0.12, scale: 2.5 },
        { target: parkingGroup, pos: [-9.0, 0, 74.5], ry: -0.15, scale: 2.5 },
        // Outer Ring / Loading Dock gates (4)
        { target: outerRing, pos: [55.0, 0, -22.5], ry: 1.1, scale: 2.5 },
        { target: outerRing, pos: [56.2, 0, -25.0], ry: 1.25, scale: 2.5 },
        { target: outerRing, pos: [-49.5, 0, 32.0], ry: -0.6, scale: 2.5 },
        { target: outerRing, pos: [-51.5, 0, 29.5], ry: -0.5, scale: 2.5 },
      ],
    },
    {
      // Wave 20: Jana NVIDIA SimReady CC-BY-4.0 ABC Fire Extinguisher (3 Prims, 100% AO, 0 transmission)
      url: "./models/props/simready_fire_extinguisher_abc.glb",
      placements: [
        // Atrium pillar niches (4) + visible hero edge near front-right pillar
        { target: atriumParent, pos: [15.0, 0, 8.6], ry: -2.4, scale: 1.35 },
        { target: atriumParent, pos: [-15.0, 0, 8.6], ry: 2.4, scale: 1.35 },
        { target: atriumParent, pos: [15.0, 0, -8.6], ry: -0.7, scale: 1.35 },
        { target: atriumParent, pos: [-15.0, 0, -8.6], ry: 0.7, scale: 1.35 },
        { target: atriumParent, pos: [-7.4, 0, 10.6], ry: 0.65, scale: 1.45 },
        // Security Shelter (2)
        { target: wingGroups.security_shelter, pos: [-25.0, 0, 24.5], ry: 0.78, scale: 1.35 },
        { target: wingGroups.security_shelter, pos: [-28.8, 0, 28.8], ry: -0.78, scale: 1.35 },
        // Food Court & Shopping Gallery (4)
        { target: wingGroups.food_court, pos: [-28.5, 0, 6.2], ry: Math.PI, scale: 1.35 },
        { target: wingGroups.food_court, pos: [-44.5, 0, -6.2], ry: 0, scale: 1.35 },
        { target: wingGroups.shopping_gallery, pos: [28.5, 0, 6.1], ry: Math.PI, scale: 1.35 },
        { target: wingGroups.shopping_gallery, pos: [45.5, 0, -6.1], ry: 0, scale: 1.35 },
      ],
    },
    {
      // Wave 20: Jana NVIDIA SimReady CC-BY-4.0 Utility Cart (1 Prim, 100% AO) at Atrium / Gallery service edges
      url: "./models/props/simready_utility_cart.glb",
      placements: [
        { target: atriumParent, pos: [-8.4, 0, 9.8], ry: 0.55, scale: 0.92 },
        { target: wingGroups.shopping_gallery, pos: [27.2, 0, -5.6], ry: 0.15, scale: 0.92 },
      ],
    },
    {
      // Wave 20: Jana NVIDIA SimReady CC-BY-4.0 Toaster (1 Prim, 100% AO) on Food Court counters
      url: "./models/props/simready_toaster.glb",
      placements: [
        { target: wingGroups.food_court, pos: [-32.4, 0.92, -6.0], ry: 0.15, scale: 1.25 },
        { target: wingGroups.food_court, pos: [-38.8, 0.92, -6.0], ry: -0.25, scale: 1.25 },
      ],
    },
    {
      // Wave 20: Mila Half-Closed Mall Security Shutter Gate (3 Prims, 100% AO) at closed side evacuation bays (clear of walkways!)
      url: "./models/props/prop_mall_shutter_gate_half.glb",
      placements: [
        { target: wingGroups.shopping_gallery, pos: [46.5, 0, -7.8], ry: 0, scale: 1.0 },
        { target: wingGroups.medieval_wing, pos: [25.5, 0, -25.5], ry: Math.PI * 0.25, scale: 1.0 },
      ],
    },
    {
      // Wave 22 + 23: Mila Real-Mall Stone/Oak Seating Planter with Snowy Dwarf Pine (4 Prims, 100% AO)
      url: "./models/props/prop_mall_planter_bench.glb",
      placements: [
        { target: atriumParent, pos: [10.0, 0, 6.2], ry: 0.9, scale: 1.0 },
        { target: atriumParent, pos: [-11.6, 0, 7.6], ry: 0.62, scale: 1.0 },
        { target: atriumParent, pos: [-10.8, 0, -9.8], ry: -0.72, scale: 1.0 },
        { target: atriumParent, pos: [11.2, 0, -9.4], ry: 2.35, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [33.5, 0, 4.4], ry: Math.PI, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [44.2, 0, -4.4], ry: 0.0, scale: 1.0 },
      ],
    },
    {
      // Wave 23: Mila Iconic "WINTERMALL · BLACKEST FRIDAY" Entrance Arch (Parking <-> Atrium, 4.84x3.35m drive-through!)
      url: "./models/props/prop_mall_neon_arch_entrance.glb",
      placements: [
        { target: parkingGroup, pos: [0.0, 0, 51.8], ry: 0.0, scale: 1.0 },
      ],
    },
    {
      // Wave 23/25: Mila Luxury Holiday Gift Display Pyramids (2 in Atrium + 1 Santa Plaza to protect Tris headroom)
      url: "./models/props/prop_holiday_gift_display_pyramid.glb",
      placements: [
        { target: atriumParent, pos: [4.85, 0, 2.75], ry: 0.52, scale: 1.05 },
        { target: atriumParent, pos: [-4.85, 0, 2.75], ry: -0.52, scale: 1.05 },
        { target: wingGroups.santa_plaza, pos: [-4.2, 0, -43.0], ry: 0.4, scale: 1.0 },
      ],
    },
    {
      // Wave 25 (Nora Veto #3): Mila Twin Shopping-Center Escalator Pairs connecting EG<->OG1 in Atrium (5 Prims, 1,260 Tris, 5/5 AO)
      url: "./models/props/prop_mall_escalator_pair.glb",
      placements: [
        { target: atriumParent, pos: [-15.2, 0, -11.4], ry: 0.68, scale: 1.05 },
        { target: atriumParent, pos: [15.2, 0, -11.4], ry: -0.68, scale: 1.05 },
      ],
    },
    {
      // Wave 26: Mila Next-Gen Mall Shop Items (Arcade Cabinets, Glass Display Cases, Clothing Racks -> OG1 Gallery/Arcade & EG Shops, castShadow = false!)
      url: "./models/props/prop_mall_arcade_cabinet_aaa.glb",
      placements: [
        { target: atriumParent, pos: [-11.4, 5.5, 16.4], ry: 2.55, scale: 1.0 },
        { target: atriumParent, pos: [-9.8, 5.5, 17.4], ry: 2.65, scale: 1.0 },
        { target: atriumParent, pos: [9.8, 5.5, 17.4], ry: -2.65, scale: 1.0 },
        { target: atriumParent, pos: [11.4, 5.5, 16.4], ry: -2.55, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [31.5, 0, -5.2], ry: 0.0, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [33.2, 0, -5.2], ry: 0.0, scale: 1.0 },
      ],
    },
    {
      url: "./models/props/prop_mall_glass_display_case.glb",
      placements: [
        { target: atriumParent, pos: [-5.6, 5.5, 18.8], ry: 2.85, scale: 1.0 },
        { target: atriumParent, pos: [5.6, 5.5, 18.8], ry: -2.85, scale: 1.0 },
        { target: atriumParent, pos: [16.8, 5.5, 10.2], ry: -2.15, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [29.8, 0, 4.4], ry: Math.PI, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [35.2, 0, 4.4], ry: Math.PI, scale: 1.0 },
      ],
    },
    {
      url: "./models/props/prop_mall_clothing_rack_aaa.glb",
      placements: [
        { target: atriumParent, pos: [-16.8, 5.5, 10.2], ry: 2.15, scale: 1.0 },
        { target: atriumParent, pos: [18.6, 5.5, 3.8], ry: -1.75, scale: 1.0 },
        { target: atriumParent, pos: [-18.6, 5.5, 3.8], ry: 1.75, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [32.4, 0, 3.8], ry: 0.45, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [38.2, 0, -3.8], ry: -0.45, scale: 1.0 },
      ],
    },
    {
      // Wave 25 (Nora Veto #3): Mila Illuminated Cracked-Glass Mall Directory Totems (4 Prims, 244 Tris, 4/4 AO)
      url: "./models/props/prop_mall_directory_totem.glb",
      placements: [
        { target: atriumParent, pos: [9.8, 0, 8.6], ry: 0.69, scale: 1.0 },
        { target: atriumParent, pos: [-9.8, 0, 8.6], ry: -0.69, scale: 1.0 },
        { target: wingGroups.shopping_gallery, pos: [27.6, 0, -3.6], ry: 2.69, scale: 1.0 },
      ],
    },
    {
      // Wave 22: Mila Food-Court Bistro Table + Upright & Overturned Chairs + Spilled Cups (4 Prims, 100% AO)
      url: "./models/props/prop_foodcourt_bistro_set.glb",
      placements: [
        { target: wingGroups.food_court, pos: [-31.2, 0, 2.2], ry: 0.35, scale: 1.0 },
        { target: wingGroups.food_court, pos: [-33.4, 0, -1.4], ry: -0.35, scale: 1.0 },
        { target: wingGroups.food_court, pos: [-37.0, 0, 2.6], ry: 0.72, scale: 1.0 },
        { target: wingGroups.food_court, pos: [-40.4, 0, 2.4], ry: 1.15, scale: 1.0 },
        { target: wingGroups.food_court, pos: [-44.0, 0, -1.6], ry: -1.35, scale: 1.0 },
        { target: atriumParent, pos: [-14.2, 0, 3.6], ry: 0.45, scale: 1.0 },
        { target: atriumParent, pos: [14.6, 0, -3.4], ry: -0.85, scale: 1.0 },
      ],
    },
    {
      // Wave 22: Jana NVIDIA SimReady CC-BY-4.0 POS Terminal (4 Prims, 100% AO)
      url: "./models/props/simready_pos_terminal.glb",
      placements: [
        { target: wingGroups.security_shelter, pos: [-24.2, 0.92, 23.6], ry: 2.35, scale: 1.35 },
        { target: wingGroups.shopping_gallery, pos: [35.4, 0.92, -4.8], ry: 0.12, scale: 1.35 },
        { target: wingGroups.food_court, pos: [-33.9, 0.92, -4.65], ry: 0.15, scale: 1.45 },
      ],
    },
    {
      // Wave 22: Jana NVIDIA SimReady CC-BY-4.0 Retail Shelf (1 Prim, 100% AO)
      url: "./models/props/simready_retail_shelf.glb",
      placements: [
        { target: wingGroups.shopping_gallery, pos: [39.8, 0, -5.6], ry: 0, scale: 0.95 },
        { target: wingGroups.shopping_gallery, pos: [43.0, 0, 5.6], ry: Math.PI, scale: 0.95 },
        { target: wingGroups.food_court, pos: [-30.4, 0, -4.8], ry: 0, scale: 0.95 },
      ],
    },
    {
      // Wave 22: Jana NVIDIA SimReady CC-BY-4.0 Cordless Drill (5 Prims, 100% AO)
      url: "./models/props/simready_cordless_drill.glb",
      placements: [
        { target: wingGroups.medieval_wing, pos: [21.8, 0.92, -21.2], ry: 0.65, scale: 1.55 },
      ],
    },
    {
      url: "./models/cc0/shop_shopping_basket.glb",
      placements: [
        // Black-Friday floor clutter in Shopping & Arcade Gallery (6)
        { target: wingGroups.shopping_gallery, pos: [32.2, 0, -1.9], ry: 0.6, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [36.8, 0, 2.2], ry: 1.9, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [39.5, 0, -2.5], ry: 2.8, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [41.8, 0, 2.6], ry: 0.3, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [29.4, 0, 1.8], ry: -1.1, scale: 2.0 },
        { target: wingGroups.shopping_gallery, pos: [45.4, 0, -1.4], ry: 1.4, scale: 2.0 },
        // Atrium holiday kiosks (4)
        { target: atriumParent, pos: [10.4, 0, -8.2], ry: 0.5, scale: 2.0 },
        { target: atriumParent, pos: [-10.4, 0, -8.2], ry: -0.9, scale: 2.0 },
        { target: atriumParent, pos: [12.6, 0, -10.8], ry: 2.1, scale: 2.0 },
        { target: atriumParent, pos: [-12.6, 0, -10.8], ry: -2.0, scale: 2.0 },
      ],
    },
    {
      url: "./models/cc0/arcade_machine.glb",
      placements: [
        // Shopping & Arcade Gallery — iconic Arcade Row! (6)
        { target: wingGroups.shopping_gallery, pos: [32.5, 0, 6.2], ry: Math.PI, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [34.1, 0, 6.2], ry: Math.PI, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [38.2, 0, 6.2], ry: Math.PI, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [39.8, 0, 6.2], ry: Math.PI, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [43.5, 0, -6.2], ry: 0, scale: 2.2 },
        { target: wingGroups.shopping_gallery, pos: [45.1, 0, -6.2], ry: 0, scale: 2.2 },
        // Outer Ring Toy Emporium & Arcade Alcove (4)
        ...[0.98, 1.06, 1.14, 1.22].map((a) => ({
          target: outerRing,
          pos: [Math.cos(a) * 61.8, 0, Math.sin(a) * 61.8] as [number, number, number],
          ry: -a - Math.PI * 0.5,
          scale: 2.2,
        })),
      ],
    },
    // --- WAVE 17: Living Wintermall AAA Hero Props (Mila & Finja, <= 5 prims each, 100% AO, 0 transmission) ---
    {
      url: "./models/props/prop_breakable_supply_crate.glb",
      placements: [
        // Security Shelter PBR wooden supply stacks blending with muted cardboard
        { target: wingGroups.security_shelter, pos: [-27.4, 0, 30.8], ry: -0.35, scale: 1.12 },
        { target: wingGroups.security_shelter, pos: [-26.6, 0.85, 30.2], ry: 0.5, scale: 1.02 },
      ],
    },

    {
      url: "./models/props/prop_holiday_vending_deluxe.glb",
      placements: [
        // Weathered Hot Cocoa & Snacks vending machines (Atrium & Food Court)
        { target: atriumParent, pos: [16.2, 0, 8.2], ry: -2.0, scale: 1.0 },
        { target: wingGroups.food_court, pos: [-27.8, 0, 4.8], ry: Math.PI, scale: 1.0 },
      ],
    },
    {
      url: "./models/props/prop_zombie_barricade_gate.glb",
      placements: [
        // Iconic DR4 overturned shopping-cart barricades at corridor/parking choke edges (paths 100% clear!)
        { target: parkingGroup, pos: [-20.5, 0, 55.2], ry: 0.25, scale: 1.0 },
        { target: backlotGroup, pos: [55.8, 0, 6.2], ry: Math.PI * 0.45, scale: 1.0 },
        { target: marketGroup, pos: [6.8, 0, -55.8], ry: -0.25, scale: 1.0 },
      ],
    },
  ];

  const dummy = new THREE.Object3D();
  const finalMat = new THREE.Matrix4();
  const colorTmp = new THREE.Color();

  const tasks = specs.map(
    (sp) =>
      new Promise<boolean>((resolve) => {
        loader.load(
          sp.url,
          (gltf) => {
            gltf.scene.updateMatrixWorld(true);
            const prims: { geo: THREE.BufferGeometry; mat: THREE.Material; localMat: THREE.Matrix4 }[] = [];
            gltf.scene.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const m = obj as THREE.Mesh;
                ensureUV2(m.geometry);
                const mat = Array.isArray(m.material) ? m.material[0] : m.material;
                if (mat) {
                  prims.push({ geo: m.geometry, mat, localMat: m.matrixWorld.clone() });
                }
              }
            });

            // Group placements by target chunk so distance culling stays 100% intact!
            const byTarget = new Map<THREE.Group, CC0Placement[]>();
            for (const pl of sp.placements) {
              let arr = byTarget.get(pl.target);
              if (!arr) {
                arr = [];
                byTarget.set(pl.target, arr);
              }
              arr.push(pl);
            }

            for (const [target, list] of byTarget.entries()) {
              const hasTint = list.some((p) => p.tint !== undefined);
              for (const pr of prims) {
                const useMat = pr.mat.clone();
                const sm = useMat as THREE.MeshStandardMaterial;
                if (sm.isMeshStandardMaterial) {
                  sm.envMapIntensity = 1.45;
                  if (sp.url.includes("prop_winter_sedan")) {
                    sm.envMapIntensity = 1.25;
                    if (sm.emissiveIntensity > 0.40) sm.emissiveIntensity = 0.40;
                  } else if (sp.url.includes("foodcourt_table") || sp.url.includes("foodcourt_chair")) {
                    // Wave 23 (Luna Block-Kill): Woven linen crimson tablecloth (#9E2226, r 0.84)
                    const isRedCloth = sm.color.r > 0.48 && sm.color.g < 0.35 && sm.color.b < 0.35;
                    if (isRedCloth || (sm.name || "").toLowerCase().includes("cloth") || (sm.name || "").toLowerCase().includes("red")) {
                      sm.map = getWovenLinenTexture();
                      sm.color.setHex(0xffffff);
                      sm.roughness = 0.84;
                      sm.metalness = 0.02;
                      sm.emissive.setHex(0x000000);
                      sm.emissiveIntensity = 0.0;
                    } else {
                      sm.color.setHex(0xffffff);
                      sm.emissive.setHex(0x1c140e);
                      sm.emissiveIntensity = 0.08;
                      sm.roughness = 0.56;
                      sm.metalness = 0.06;
                    }
                    sm.needsUpdate = true;
                  } else if (sp.url.includes("mall_trashcan")) {
                    // Wave 23 (Luna Block-Kill): Brushed stainless steel #6C747E (m 0.74, r 0.34) + dark chute #171B22
                    const lum = sm.color.r * 0.299 + sm.color.g * 0.587 + sm.color.b * 0.114;
                    if (lum < 0.22 || (sm.name || "").toLowerCase().includes("top") || (sm.name || "").toLowerCase().includes("lid")) {
                      sm.color.setHex(0x171b22);
                      sm.metalness = 0.35;
                      sm.roughness = 0.55;
                    } else {
                      sm.map = getBrushedSteelTexture();
                      sm.color.setHex(0x88929e);
                      sm.metalness = 0.74;
                      sm.roughness = 0.34;
                      sm.envMapIntensity = 1.35;
                    }
                    sm.needsUpdate = true;
                  } else if (sp.url.includes("prop_mall_neon_arch_entrance") || sp.url.includes("prop_holiday_gift_display_pyramid")) {
                    sm.envMapIntensity = 1.30;
                    if (sm.emissiveIntensity > 0.40) sm.emissiveIntensity = 0.40;
                  } else if (sp.url.includes("parking_traffic_cone")) {
                    sm.emissive.setHex(0x3a1806);
                    sm.emissiveIntensity = 0.22;
                  } else if (sp.url.includes("atrium_lantern")) {
                    sm.emissive.setHex(0x5a3410);
                    sm.emissiveIntensity = 0.42;
                  } else if (sp.url.includes("arcade_machine") || sp.url.includes("mall_vending_machine")) {
                    sm.emissive.setHex(0x162234);
                    sm.emissiveIntensity = 0.28;
                  } else if (sp.url.includes("storage_crate")) {
                    // Wave 17 nit fix: neutralize bright orange CC0 texture into muted weathered cardboard (#8c6b4a visual tone)
                    sm.color.setHex(0x62666b);
                    sm.roughness = 0.92;
                    sm.metalness = 0.02;
                    sm.envMapIntensity = 0.85;
                    sm.emissive.setHex(0x000000);
                    sm.emissiveIntensity = 0.0;
                  } else if (sp.url.includes("prop_zombie_barricade_gate")) {
                    sm.envMapIntensity = 1.15;
                    if (sm.name.toLowerCase().includes("warning") || sm.name.toLowerCase().includes("lamp") || (sm.emissive && sm.emissive.r > 0.35 && sm.emissive.g < 0.25)) {
                      sm.emissiveIntensity = 0.36;
                      beaconMats.push(sm);
                    }
                  } else if (sp.url.includes("prop_mall_info_kiosk")) {
                    sm.envMapIntensity = 1.25;
                    if (sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.08 || sm.name.toLowerCase().includes("screen"))) {
                      sm.emissiveIntensity = 0.40;
                    }
                  } else if (sp.url.includes("prop_holiday_vending_deluxe") || sp.url.includes("prop_breakable_supply_crate")) {
                    sm.envMapIntensity = 1.15;
                  } else if (sp.url.includes("mall_barrier_sawhorse")) {
                    // Wave 20: Replace pixelated sawhorse stripes with crisp 512x512 diagonal yellow/black hazard texture
                    const hc = document.createElement("canvas");
                    hc.width = 512;
                    hc.height = 512;
                    const hctx = hc.getContext("2d")!;
                    hctx.fillStyle = "#e0a91f";
                    hctx.fillRect(0, 0, 512, 512);
                    hctx.fillStyle = "#171a20";
                    for (let x = -512; x < 1024; x += 96) {
                      hctx.beginPath();
                      hctx.moveTo(x, 0);
                      hctx.lineTo(x + 48, 0);
                      hctx.lineTo(x - 208, 512);
                      hctx.lineTo(x - 256, 512);
                      hctx.closePath();
                      hctx.fill();
                    }
                    const htex = new THREE.CanvasTexture(hc);
                    htex.colorSpace = THREE.SRGBColorSpace;
                    htex.wrapS = THREE.RepeatWrapping;
                    htex.wrapT = THREE.RepeatWrapping;
                    sm.map = htex;
                    sm.roughness = 0.62;
                    sm.metalness = 0.08;
                    sm.needsUpdate = true;
                  }
                }
                const inst = new THREE.InstancedMesh(pr.geo, useMat, list.length);
                inst.castShadow = !(
                  sp.url.includes("shop_") ||
                  sp.url.includes("arcade_machine") ||
                  sp.url.includes("mall_vending_machine") ||
                  sp.url.includes("storage_crate") ||
                  sp.url.includes("foodcourt_") ||
                  sp.url.includes("mall_barrier_sawhorse") ||
                  sp.url.includes("parking_traffic_cone") ||
                  sp.url.includes("prop_mall_info_kiosk") ||
                  sp.url.includes("prop_holiday_vending_deluxe") ||
                  sp.url.includes("simready_fire_extinguisher_abc") ||
                  sp.url.includes("simready_utility_cart") ||
                  sp.url.includes("simready_toaster") ||
                  sp.url.includes("prop_mall_shutter_gate_half") ||
                  sp.url.includes("prop_mall_planter_bench") ||
                  sp.url.includes("prop_foodcourt_bistro_set") ||
                  sp.url.includes("simready_pos_terminal") ||
                  sp.url.includes("simready_retail_shelf") ||
                  sp.url.includes("simready_cordless_drill") ||
                  sp.url.includes("mall_gift_present") ||
                  sp.url.includes("atrium_lantern") ||
                  sp.url.includes("atrium_potted_plant") ||
                  sp.url.includes("mall_trashcan") ||
                  sp.url.includes("mall_bench") ||
                  sp.url.includes("mall_christmas_tree") ||
                  sp.url.includes("prop_holiday_gift_display_pyramid") ||
                  sp.url.includes("prop_mall_directory_totem") ||
                  sp.url.includes("prop_holiday_kiosk") ||
                  sp.url.includes("prop_shopping_cart") ||
                  sp.url.includes("prop_mall_arcade_cabinet_aaa") ||
                  sp.url.includes("prop_mall_glass_display_case") ||
                  sp.url.includes("prop_mall_clothing_rack_aaa")
                );
                inst.receiveShadow = true;
                for (let i = 0; i < list.length; i++) {
                  const pl = list[i];
                  const sc = pl.scale ?? 1;
                  dummy.position.set(pl.pos[0], pl.pos[1], pl.pos[2]);
                  dummy.rotation.set(pl.rx ?? 0, pl.ry, pl.rz ?? 0);
                  dummy.scale.set(sc, sc, sc);
                  dummy.updateMatrix();
                  finalMat.multiplyMatrices(dummy.matrix, pr.localMat);
                  inst.setMatrixAt(i, finalMat);
                  if (hasTint) {
                    colorTmp.setHex(pl.tint ?? 0xffffff);
                    inst.setColorAt(i, colorTmp);
                  }
                }
                inst.instanceMatrix.needsUpdate = true;
                if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
                target.add(inst);
              }
            }
            resolve(true);
          },
          undefined,
          () => resolve(false)
        );
      })
  );

  return Promise.all(tasks).then((res) => res.filter(Boolean).length);
}

export function buildWave5WorldExpansion(
  parent: THREE.Group,
  contactShadows: { x: number; y: number; z: number; sx: number; sz: number }[]
): Wave5ExpansionResult {
  const outerRing = buildOuterMallRing(parent);

  // Per-wing distance-culled chunks so Atrium/OG1 never pay Draw Calls for far wing props/vignettes!
  const wingCenters: [ZoneId, [number, number, number]][] = [
    ["santa_plaza",      [0, 0, -40]],
    ["food_court",       [-39, 0, 0]],
    ["medieval_wing",    [28, 0, -28]],
    ["security_shelter", [-27, 0, 27]],
    ["shopping_gallery", [39, 0, 0]],
  ];
  const wingGroups: Record<string, THREE.Group> = {};
  const wingChunks: CulledChunk[] = [];
  for (const [zid, c] of wingCenters) {
    const g = new THREE.Group();
    g.name = "WingChunk_" + zid;
    parent.add(g);
    wingGroups[zid] = g;
    wingChunks.push({ zone: zid, group: g, center: new THREE.Vector3(c[0], c[1], c[2]), cullRadius: 23 });
  }

  buildElenaVignettes(parent, wingGroups, contactShadows);
  buildComboWorkbenches(wingGroups, outerRing);
  const { chunks: extChunks, flickerMats, parkingGroup, backlotGroup, marketGroup } = buildExteriorDistricts(parent);
  const milaReady = loadMilaMallProps(parent, wingGroups, parkingGroup);
  const beaconMats: THREE.MeshStandardMaterial[] = [];
  const cc0Ready = loadCC0Props(parent, outerRing, wingGroups, parkingGroup, backlotGroup, marketGroup, beaconMats);
  const propsReady = Promise.all([milaReady, cc0Ready]).then(([a, b]) => a + b);
  wingChunks.push({ zone: "shopping_gallery", group: outerRing, center: new THREE.Vector3(0, 0, 0), cullRadius: -38 });
  // Wave 23 (Sandro "Mall nöd so leer"): +1 DC Blackest-Friday Shopping Bags + +1 DC Overhead Holiday Festoon Bulbs
  {
    const bagGeo = createPaperShoppingBagGeometry();
    const bagMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: getShoppingBagTexture(),
      roughness: 0.84,
      metalness: 0.02,
      envMapIntensity: 0.70,
    });
    const bagSpots: [number, number, number, number, number][] = [
      [8.6, 7.8, 0.4, 0, 0x822228], [9.2, 7.4, 1.2, 1.38, 0x9c7b34], [-9.4, 8.2, -0.6, 0, 0x204a34],
      [-10.2, 8.8, 0.8, 1.42, 0x822228], [12.4, -7.8, 0.5, 0, 0x2c3c54], [13.0, -8.3, -1.1, 1.4, 0x9c7b34],
      [-12.2, -8.4, 0.2, 0, 0x822228], [-11.5, -9.0, 2.1, 1.35, 0x204a34], [6.2, 13.8, -0.5, 0, 0x9c7b34],
      [-6.8, 13.5, 0.9, 1.4, 0x822228], [14.8, 2.4, 1.1, 0, 0x2c3c54], [-14.8, -2.2, -0.8, 0, 0x822228],
      [7.4, -12.6, 0.3, 1.4, 0x9c7b34], [-7.8, -12.8, -1.2, 0, 0x204a34], [15.4, 6.2, 0.7, 0, 0x822228],
      [-15.2, 5.8, -0.4, 1.36, 0x9c7b34],
      [29.5, -4.2, 0.3, 0, 0x822228], [30.1, -4.5, 1.4, 1.4, 0x9c7b34], [34.8, 4.6, -0.7, 0, 0x2c3c54],
      [35.4, 4.9, 0.6, 1.38, 0x822228], [38.5, -4.8, 1.1, 0, 0x204a34], [41.2, 4.4, -0.3, 0, 0x9c7b34],
      [43.6, -3.8, 0.9, 1.4, 0x822228], [46.2, 3.8, -1.1, 0, 0x2c3c54],
      [-29.2, -3.8, 0.5, 0, 0x822228], [-32.4, 3.9, -0.8, 1.4, 0x9c7b34], [-36.2, -4.2, 0.2, 0, 0x204a34],
      [-39.4, 4.1, 1.3, 0, 0x822228], [-42.8, -3.6, -0.6, 1.38, 0x2c3c54], [-45.4, 3.4, 0.7, 0, 0x9c7b34],
      [-4.8, -34.0, 0.4, 0, 0x822228], [4.8, -35.5, -0.7, 1.4, 0x9c7b34],
      [22.5, -24.5, 0.6, 0, 0x204a34], [29.0, -26.2, -0.5, 0, 0x822228],
    ];
    const bagInst = new THREE.InstancedMesh(bagGeo, bagMat, bagSpots.length);
    bagInst.name = "Wave23_BlackFridayShoppingBags";
    bagInst.receiveShadow = true;
    const bDummy = new THREE.Object3D();
    const bCol = new THREE.Color();
    for (let i = 0; i < bagSpots.length; i++) {
      const [bx, bz, ry, rz, hex] = bagSpots[i];
      bDummy.position.set(bx, rz > 0.5 ? 0.085 : 0.005, bz);
      bDummy.rotation.set(0, ry, rz > 0.5 ? 1.48 : (i % 3 === 0 ? 0.06 : -0.04));
      bDummy.scale.set(0.88 + (i % 3) * 0.08, 0.88 + (i % 2) * 0.10, 0.92);
      bDummy.updateMatrix();
      bagInst.setMatrixAt(i, bDummy.matrix);
      bagInst.setColorAt(i, bCol.setHex(hex));
    }
    bagInst.instanceMatrix.needsUpdate = true;
    if (bagInst.instanceColor) bagInst.instanceColor.needsUpdate = true;
    parent.add(bagInst);

    const bulbGeo = new THREE.OctahedronGeometry(0.11, 0);
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0xffdf9a, emissive: 0xffc864, emissiveIntensity: 0.44, roughness: 0.25 });
    const bulbPositions: [number, number, number][] = [];
    for (let sIdx = 0; sIdx < 6; sIdx++) {
      const a = (sIdx / 6) * Math.PI * 2 + 0.26;
      for (let k = 0; k < 8; k++) {
        const t = (k + 0.5) / 8;
        const r = 5.2 + t * 14.5;
        bulbPositions.push([Math.cos(a) * r, 8.65 - Math.sin(t * Math.PI) * 1.15, Math.sin(a) * r]);
      }
    }
    for (let g = 0; g < 3; g++) {
      const xBase = 28.5 + g * 7.2;
      for (let k = 0; k < 6; k++) {
        const t = k / 5;
        bulbPositions.push([xBase + (t - 0.5) * 2.4, 5.95 - Math.sin(t * Math.PI) * 0.65, -5.8 + t * 11.6]);
      }
    }
    const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbPositions.length);
    bulbInst.name = "Wave23_HolidayFestoonBulbs";
    for (let i = 0; i < bulbPositions.length; i++) {
      bDummy.position.set(bulbPositions[i][0], bulbPositions[i][1], bulbPositions[i][2]);
      bDummy.rotation.set(0, i * 0.7, 0);
      bDummy.scale.setScalar(1.0);
      bDummy.updateMatrix();
      bulbInst.setMatrixAt(i, bDummy.matrix);
    }
    bulbInst.instanceMatrix.needsUpdate = true;
    parent.add(bulbInst);
  }
  return { chunks: [...wingChunks, ...extChunks], flickerMats, beaconMats, propsReady };
}
