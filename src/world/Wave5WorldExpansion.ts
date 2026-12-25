import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ZoneId } from "../types";
import { ensureUV2, getPBRTextures } from "./proceduralTextures";

export interface CulledChunk {
  zone: ZoneId;
  group: THREE.Group;
  center: THREE.Vector3;
  cullRadius: number;
}

export interface Wave5ExpansionResult {
  chunks: CulledChunk[];
  flickerMats: THREE.MeshStandardMaterial[];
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

  // --- V1 (Atrium): Broken Skylight Snowdrift + Alpha Glass Shards + Tipped "WET FLOOR" Sign ---
  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xdcebf7,
    emissive: 0x26415c,
    emissiveIntensity: 0.25,
    roughness: 0.78,
    metalness: 0.04,
  });
  const driftGeo = ensureUV2(new THREE.SphereGeometry(3.4, 14, 10));
  driftGeo.scale(1.15, 0.17, 0.92);
  const drift = new THREE.Mesh(driftGeo, snowMat);
  drift.position.set(-8.6, 0.08, 6.4);
  drift.receiveShadow = true;
  atriumParent.add(drift);

  const shardGeo = ensureUV2(new THREE.ConeGeometry(0.18, 0.04, 3));
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0x8ac4f2,
    transparent: true,
    opacity: 0.62,
    roughness: 0.12,
    metalness: 0.28,
  });
  const shardInst = new THREE.InstancedMesh(shardGeo, shardMat, 28);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + (i % 3) * 0.4;
    const rr = 1.6 + ((i * 37) % 28) * 0.12;
    dummy.position.set(-8.6 + Math.cos(a) * rr, 0.03, 6.4 + Math.sin(a) * rr);
    dummy.rotation.set(0.1, a * 1.7, 0.05);
    dummy.scale.set(0.8 + (i % 4) * 0.45, 1, 0.8 + ((i + 1) % 3) * 0.5);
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

  // --- V2 (Atrium -> Security Shelter): Glossy Crimson Blood Drag Trail & Handprints ---
  const bloodMat = new THREE.MeshStandardMaterial({
    color: 0xa81c24,
    roughness: 0.16,
    metalness: 0.12,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    transparent: true,
    opacity: 0.92,
  });
  const bloodGeo = ensureUV2(new THREE.PlaneGeometry(1.0, 1.0));
  bloodGeo.rotateX(-Math.PI / 2);
  const bloodInst = new THREE.InstancedMesh(bloodGeo, bloodMat, 24);
  const secAngle = (3 * Math.PI) / 4;
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const rr = 14.5 + t * 17.5;
    const jitter = Math.sin(i * 1.9) * 0.55;
    const bx = Math.cos(secAngle) * rr - Math.sin(secAngle) * jitter;
    const bz = Math.sin(secAngle) * rr + Math.cos(secAngle) * jitter;
    dummy.position.set(bx, 0.018, bz);
    dummy.rotation.set(0, -secAngle + (i % 5) * 0.15, 0);
    dummy.scale.set(0.55 + (i % 3) * 0.35, 1, 1.15 + (i % 4) * 0.38);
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

  const giftGeo = ensureUV2(new THREE.BoxGeometry(0.85, 0.85, 0.85));
  const giftInst = new THREE.InstancedMesh(giftGeo, velvetMat, 7);
  const giftOffsets: [number, number, number, number][] = [
    [0, 0.42, 0, 0.2], [0.95, 0.42, 0.3, 0.7], [-0.9, 0.42, 0.4, 1.1],
    [0.2, 0.42, -0.95, 0.4], [0.15, 1.24, 0.1, 0.5], [1.4, 0.34, -0.7, 1.3], [-1.3, 0.34, -0.5, 0.8],
  ];
  giftOffsets.forEach(([ox, oy, oz, ry], i) => {
    dummy.position.set(gx + ox, oy, gz + oz);
    dummy.rotation.set(i >= 5 ? 0.5 : 0, ry, i >= 5 ? 0.4 : 0);
    dummy.scale.setScalar(i >= 5 ? 0.75 : 1.0);
    dummy.updateMatrix();
    giftInst.setMatrixAt(i, dummy.matrix);
  });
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

  // --- V4 (Food Court Chunk): Abandoned Trays, Tipped Coffee Cups & Puddles ---
  const trayGeo = ensureUV2(new THREE.BoxGeometry(0.46, 0.04, 0.34));
  const trayMat = new THREE.MeshStandardMaterial({ color: 0xa81c24, roughness: 0.48, metalness: 0.1 });
  const trayInst = new THREE.InstancedMesh(trayGeo, trayMat, 18);
  for (let i = 0; i < 18; i++) {
    const fx = -30 - (i % 6) * 3.2 + Math.sin(i * 2.1) * 0.6;
    const fz = -4.5 + Math.floor(i / 6) * 4.5 + Math.cos(i * 1.7) * 0.8;
    dummy.position.set(fx, i % 2 === 0 ? 0.84 : 0.03, fz);
    dummy.rotation.set(0, i * 0.9, i % 3 === 0 ? 0.2 : 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    trayInst.setMatrixAt(i, dummy.matrix);
  }
  trayInst.instanceMatrix.needsUpdate = true;
  wingGroups.food_court.add(trayInst);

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
  ];

  const tasks = specs.map(
    (sp) =>
      new Promise<boolean>((resolve) => {
        loader.load(
          sp.url,
          (gltf) => {
            gltf.scene.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const m = obj as THREE.Mesh;
                m.castShadow = true;
                m.receiveShadow = true;
                ensureUV2(m.geometry);
              }
            });
            for (const pl of sp.placements) {
              const inst = gltf.scene.clone(true);
              inst.position.set(pl.pos[0], pl.pos[1], pl.pos[2]);
              inst.rotation.set(pl.rx ?? 0, pl.ry, pl.rz ?? 0);
              pl.target.add(inst);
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
function buildExteriorDistricts(parent: THREE.Group): { chunks: CulledChunk[]; flickerMats: THREE.MeshStandardMaterial[]; parkingGroup: THREE.Group } {
  const chunks: CulledChunk[] = [];
  const flickerMats: THREE.MeshStandardMaterial[] = [];
  const dummy = new THREE.Object3D();

  // === A. SNOWY BLACK-FRIDAY PARKING LOT ===
  const parking = new THREE.Group();
  parking.name = "Exterior_ParkingLot";
  parking.add(makeExitPortal(-14, 51.5, 0, "PARKING EXIT", "BLACK FRIDAY LOT"));

  const snowAsphalt = new THREE.Mesh(
    ensureUV2(new THREE.PlaneGeometry(74, 46)),
    new THREE.MeshStandardMaterial({ color: 0x262e3c, roughness: 0.86, metalness: 0.06 })
  );
  snowAsphalt.rotation.x = -Math.PI / 2;
  snowAsphalt.position.set(-16, -0.02, 74);
  snowAsphalt.receiveShadow = true;
  parking.add(snowAsphalt);

  const patchGeo = ensureUV2(new THREE.PlaneGeometry(7.5, 4.2));
  patchGeo.rotateX(-Math.PI / 2);
  const patchInst = new THREE.InstancedMesh(patchGeo, new THREE.MeshStandardMaterial({ color: 0xcfe2f5, roughness: 0.82, metalness: 0.04 }), 14);
  for (let i = 0; i < 14; i++) {
    dummy.position.set(-44 + (i % 5) * 14 + Math.sin(i * 2) * 3, 0.015, 57 + Math.floor(i / 5) * 13);
    dummy.rotation.set(0, i * 0.6, 0);
    dummy.scale.set(0.9 + (i % 3) * 0.4, 1, 0.8 + (i % 2) * 0.4);
    dummy.updateMatrix();
    patchInst.setMatrixAt(i, dummy.matrix);
  }
  patchInst.instanceMatrix.needsUpdate = true;
  parking.add(patchInst);

  const carPos: [number, number, number, boolean][] = [
    [-26, 62, 0.35, false], [-8, 66, -0.55, true], [-34, 73, 1.2, false], [-18, 76, 0.15, true],
    [4, 65, -0.9, false], [-2, 79, 0.85, false], [-38, 84, -0.3, true], [-22, 87, 1.5, false],
    [-6, 89, -1.1, false], [10, 77, 0.42, true],
  ];
  const carBodyInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(4.2, 0.88, 1.9)), new THREE.MeshStandardMaterial({ color: 0x3b485c, metalness: 0.62, roughness: 0.44 }), carPos.length);
  const carTopInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(2.3, 0.65, 1.65)), new THREE.MeshStandardMaterial({ color: 0x161d2b, metalness: 0.35, roughness: 0.22 }), carPos.length);
  carPos.forEach(([cx, cz, ry, flipped], i) => {
    dummy.position.set(cx, flipped ? 0.62 : 0.56, cz);
    dummy.rotation.set(flipped ? Math.PI * 0.82 : 0, ry, flipped ? 0.2 : 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    carBodyInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(cx, flipped ? 0.35 : 1.22, cz);
    dummy.updateMatrix();
    carTopInst.setMatrixAt(i, dummy.matrix);
  });
  carBodyInst.instanceMatrix.needsUpdate = true;
  carTopInst.instanceMatrix.needsUpdate = true;
  parking.add(carBodyInst, carTopInst);

  const plowG = new THREE.Group();
  plowG.position.set(-16, 0, 68.5);
  plowG.rotation.y = 0.55;
  const truckBody = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(5.2, 2.2, 2.4)), new THREE.MeshStandardMaterial({ color: 0xa81c24, metalness: 0.45, roughness: 0.45 }));
  truckBody.position.y = 1.3;
  const plowBlade = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.45, 1.15, 3.2)), new THREE.MeshStandardMaterial({ color: 0xe6b422, metalness: 0.55, roughness: 0.38 }));
  plowBlade.position.set(3.0, 0.62, 0);
  plowBlade.rotation.y = 0.28;
  plowG.add(truckBody, plowBlade);
  parking.add(plowG);

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x252c38, metalness: 0.78, roughness: 0.4 });
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xffd27d, emissive: 0xffb347, emissiveIntensity: 2.2, roughness: 0.2 });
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

  const snowBlood = new THREE.Mesh(
    ensureUV2(new THREE.PlaneGeometry(3.2, 11.5)),
    new THREE.MeshStandardMaterial({ color: 0xa81c24, roughness: 0.18, polygonOffset: true, polygonOffsetFactor: -2, transparent: true, opacity: 0.85 })
  );
  snowBlood.rotation.x = -Math.PI / 2;
  snowBlood.position.set(-14, 0.025, 58.5);
  parking.add(snowBlood);

  parent.add(parking);
  chunks.push({ zone: "parking_lot", group: parking, center: new THREE.Vector3(-16, 0, 74), cullRadius: 56 });

  // === B. WINTER FILM-SET BACKLOT STUDIO ===
  const backlot = new THREE.Group();
  backlot.name = "Exterior_FilmBacklot";
  backlot.add(makeExitPortal(52.5, 0, -Math.PI / 2, "STUDIO BACKLOT", "EAST EXTERIOR"));

  const backlotFloor = new THREE.Mesh(
    ensureUV2(new THREE.PlaneGeometry(46, 54)),
    new THREE.MeshStandardMaterial({ color: 0x2a303b, roughness: 0.84, metalness: 0.08 })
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

  const crateInst = new THREE.InstancedMesh(ensureUV2(new THREE.BoxGeometry(1.3, 1.3, 1.3)), braceMat, 10);
  for (let i = 0; i < 10; i++) {
    dummy.position.set(64 + (i % 4) * 6.5, 0.65 + (i >= 7 ? 1.3 : 0), -9 + (i % 3) * 8.5);
    dummy.rotation.set(0, i * 0.5, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    crateInst.setMatrixAt(i, dummy.matrix);
  }
  crateInst.instanceMatrix.needsUpdate = true;
  backlot.add(crateInst);

  parent.add(backlot);
  chunks.push({ zone: "film_backlot", group: backlot, center: new THREE.Vector3(76, 0, 0), cullRadius: 56 });

  // === C. OUTDOOR HOLIDAY MARKET & LOADING DOCK ===
  const market = new THREE.Group();
  market.name = "Exterior_HolidayMarket";
  market.add(makeExitPortal(0, -52.5, Math.PI, "HOLIDAY MARKET", "NORTH PLAZA"));

  const mktFloor = new THREE.Mesh(
    ensureUV2(new THREE.PlaneGeometry(54, 42)),
    new THREE.MeshStandardMaterial({ color: 0x2a3342, roughness: 0.85 })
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

  return { chunks, flickerMats, parkingGroup: parking };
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
    wingChunks.push({ zone: zid, group: g, center: new THREE.Vector3(c[0], c[1], c[2]), cullRadius: 26 });
  }

  buildElenaVignettes(parent, wingGroups, contactShadows);
  const { chunks: extChunks, flickerMats, parkingGroup } = buildExteriorDistricts(parent);
  const propsReady = loadMilaMallProps(parent, wingGroups, parkingGroup);
  wingChunks.push({ zone: "shopping_gallery", group: outerRing, center: new THREE.Vector3(0, 0, 0), cullRadius: -24 });
  return { chunks: [...wingChunks, ...extChunks], flickerMats, propsReady };
}
