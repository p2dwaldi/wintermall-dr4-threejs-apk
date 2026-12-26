import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { FORBIDDEN_SHOPS } from "../gameplay/forbiddenGearSystem";
import { ensureUV2, getPBRTextures, getStorefrontGlowTexture } from "./proceduralTextures";

export interface Wave12ExpansionHandle {
  interiorGroup: THREE.Group;
  exteriorGroup: THREE.Group;
  ready: Promise<number>;
  update: (elapsed: number, isOutdoors: boolean, playerPos?: THREE.Vector3) => void;
}

function makeDiegeticShopSignTexture(title: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#121620";
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 502, 118);
  ctx.fillStyle = accentHex;
  ctx.fillRect(14, 14, 10, 100);
  ctx.fillStyle = "#f4efe6";
  const upper = title.toUpperCase();
  const fontSize = upper.length > 20 ? 27 : 33;
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(upper, 268, 64, 452);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface CulledInteriorItem { obj: THREE.Object3D; x: number; z: number; radius: number; }

function buildForbiddenShopBooths(interiorGroup: THREE.Group, culledItems: CulledInteriorItem[]): void {
  const pbr = getPBRTextures("darkWood");
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x262c38,
    roughness: 0.62,
    metalness: 0.25,
    aoMap: pbr.aoMap,
    normalMap: pbr.normalMap,
    roughnessMap: pbr.roughnessMap,
  });

  const frameGeo = new THREE.BoxGeometry(3.8, 2.8, 0.35);
  ensureUV2(frameGeo);
  const canopyGeo = new THREE.BoxGeometry(4.0, 0.35, 1.35);
  ensureUV2(canopyGeo);
  const signGeo = new THREE.PlaneGeometry(3.5, 0.78);

  for (const shop of FORBIDDEN_SHOPS) {
    const booth = new THREE.Group();
    booth.name = "ForbiddenShop_" + shop.id;
    booth.position.set(shop.pos[0], shop.pos[1], shop.pos[2]);
    booth.rotation.y = shop.yaw;

    const shopGlowSpec: Record<string, { hex: string; em: number }> = {
      fs_area51:       { hex: "#9AD2F5", em: 0.34 },
      fs_crystal_cave: { hex: "#FFB85C", em: 0.38 },
      fs_bank_vault:   { hex: "#E8BA84", em: 0.36 },
      fs_terracotta:   { hex: "#E0984E", em: 0.35 },
      fs_prepper:      { hex: "#88D1B5", em: 0.34 },
    };
    const gs = shopGlowSpec[shop.id] ?? { hex: "#FFD48A", em: 0.36 };
    const glowTex = getStorefrontGlowTexture(gs.hex, false);
    const shopBackMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: glowTex,
      emissive: 0xffffff,
      emissiveMap: glowTex,
      emissiveIntensity: gs.em,
      roughness: 0.22,
      metalness: 0.16,
      envMapIntensity: 1.35,
      aoMap: pbr.aoMap,
    });
    const backWall = new THREE.Mesh(frameGeo, shopBackMat);
    backWall.position.set(0, 1.4, -0.6);
    backWall.receiveShadow = true;
    booth.add(backWall);

    const accentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(shop.accentHex),
      emissive: new THREE.Color(shop.accentHex),
      emissiveIntensity: 0.26,
      roughness: 0.42,
      metalness: 0.35,
    });
    const canopy = new THREE.Mesh(canopyGeo, accentMat);
    canopy.position.set(0, 2.75, -0.05);
    booth.add(canopy);

    // Diegetic storefront signboard mounted cleanly onto the booth canopy (NO floating label spam)
    const signTex = makeDiegeticShopSignTexture(shop.name, shop.accentHex);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.34,
      roughness: 0.45,
      metalness: 0.1,
    });
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(0, 2.75, 0.64);
    booth.add(sign);

    interiorGroup.add(booth);
    culledItems.push({ obj: booth, x: shop.pos[0], z: shop.pos[2], radius: 17 });
  }
}

function buildSuedFaecherProcedural(exteriorGroup: THREE.Group): THREE.Mesh[] {
  const snowPbr = getPBRTextures("snowyAsphalt", 12, 8);
  const metalPbr = getPBRTextures("gunmetal");

  // Extended snowy ground plane for the South Fan (z = 82..148, x = -78..+54)
  const groundGeo = new THREE.PlaneGeometry(132, 66);
  ensureUV2(groundGeo);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xdce6f2,
    map: snowPbr.map,
    aoMap: snowPbr.aoMap,
    normalMap: snowPbr.normalMap,
    roughnessMap: snowPbr.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(-12, -0.03, 115);
  ground.receiveShadow = true;
  exteriorGroup.add(ground);

  // Note: Pine-Gap Radar Domes & Bank-Vault Armored Van are loaded via Lena's bespoke ext_radar_armored_convoy.glb

  // Natural winter streetlamp beacons along plowed snow road (NO yellow paint!)
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 4.8, 6);
  const headGeo = new THREE.BoxGeometry(0.65, 0.16, 0.35);
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xffd27d,
    emissive: 0xffa84c,
    emissiveIntensity: 0.42,
    roughness: 0.3,
  });
  const lampPositions: [number, number][] = [
    [-22, 84], [-10, 84], [-36, 84], [4, 84], [-16, 110], [0, 115],
  ];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4452, roughness: 0.68, metalness: 0.35, aoMap: metalPbr.aoMap, normalMap: metalPbr.normalMap });
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const headInst = new THREE.InstancedMesh(headGeo, lampHeadMat, lampPositions.length);
  const dummy = new THREE.Object3D();
  lampPositions.forEach(([lx, lz], i) => {
    dummy.position.set(lx, 2.4, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lx, 4.85, lz);
    dummy.updateMatrix();
    headInst.setMatrixAt(i, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  headInst.instanceMatrix.needsUpdate = true;
  exteriorGroup.add(poleInst, headInst);

  return [];
}

export function buildWave12Expansion(parent: THREE.Group): Wave12ExpansionHandle {
  const interiorGroup = new THREE.Group();
  interiorGroup.name = "Wave12_InteriorHeroProps";
  parent.add(interiorGroup);

  const exteriorGroup = new THREE.Group();
  exteriorGroup.name = "Wave12_ExteriorLandmarks";
  exteriorGroup.visible = false; // Strictly culled while indoors!
  parent.add(exteriorGroup);

  const culledInteriorItems: CulledInteriorItem[] = [];
  buildForbiddenShopBooths(interiorGroup, culledInteriorItems);
  const animatedBeacons = buildSuedFaecherProcedural(exteriorGroup);

  const loader = new GLTFLoader();

  interface PlacementSpec {
    url: string;
    target: THREE.Group;
    cullRadius?: number;
    instances: { pos: [number, number, number]; ry: number; scale?: number }[];
  }

  const placements: PlacementSpec[] = [
    // Wave 14: Mila's 3 Forbidden-Shop Hero Displays (30m indoor distance culling!)
    {
      url: "./models/props/shop_area51_ufo_display.glb",
      target: interiorGroup,
      cullRadius: 30,
      instances: [{ pos: [36.5, 0, -4.3], ry: 0, scale: 0.92 }],
    },
    {
      url: "./models/props/shop_crystal_cave_showcase.glb",
      target: interiorGroup,
      cullRadius: 30,
      instances: [{ pos: [4.3, 0, -37.5], ry: -Math.PI / 2, scale: 0.92 }],
    },
    {
      url: "./models/props/shop_terracotta_warrior_stand.glb",
      target: interiorGroup,
      cullRadius: 30,
      instances: [{ pos: [29.0, 0, -22.6], ry: -Math.PI / 4, scale: 0.92 }],
    },
    // Mila's 4 Interior Hero Props (walkways 100% clear)
    {
      url: "./models/props/mall_santa_throne_display.glb",
      target: interiorGroup,
      instances: [{ pos: [0, 0, -14.2], ry: 0, scale: 1.0 }],
    },
    {
      url: "./models/props/mall_escalator_bank.glb",
      target: interiorGroup,
      instances: [{ pos: [14.8, 0, -14.8], ry: -Math.PI * 0.25, scale: 1.0 }],
    },
    {
      url: "./models/props/mall_arcade_cabinet_row.glb",
      target: interiorGroup,
      instances: [{ pos: [38.0, 0, 5.4], ry: Math.PI, scale: 1.0 }],
    },
    {
      url: "./models/props/mall_cash_register_counter.glb",
      target: interiorGroup,
      instances: [
        { pos: [36.5, 0, -4.6], ry: 0, scale: 0.92 },
        { pos: [-36.5, 0, 4.6], ry: Math.PI, scale: 0.92 },
      ],
    },
    // Lena's 4 Exterior Landmarks in Klara's Sued-Faecher
    {
      url: "./models/props/ext_doomsday_bunker.glb",
      target: exteriorGroup,
      instances: [{ pos: [-56, 0, 84], ry: Math.PI * 0.35, scale: 1.15 }],
    },
    {
      url: "./models/props/ext_biohazard_checkpoint.glb",
      target: exteriorGroup,
      instances: [{ pos: [-16, 0, 98], ry: Math.PI, scale: 1.1 }],
    },
    {
      url: "./models/props/ext_rusted_ferris_wheel.glb",
      target: exteriorGroup,
      instances: [{ pos: [10, 0, 124], ry: -Math.PI * 0.18, scale: 1.85 }],
    },
    {
      url: "./models/props/ext_radar_armored_convoy.glb",
      target: exteriorGroup,
      instances: [{ pos: [28, 0, 84], ry: -Math.PI * 0.22, scale: 1.15 }],
    },
  ];

  const tasks = placements.map(
    (spec) =>
      new Promise<boolean>((resolve) => {
        loader.load(
          spec.url,
          (gltf) => {
            gltf.scene.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const m = obj as THREE.Mesh;
                ensureUV2(m.geometry);
                m.receiveShadow = true;
                m.castShadow = false; // Zero extra shadow-pass draw calls on mobile!
                const mats = Array.isArray(m.material) ? m.material : [m.material];
                for (const mat of mats) {
                  const sm = mat as THREE.MeshStandardMaterial;
                  if (sm && sm.isMeshStandardMaterial) {
                    sm.envMapIntensity = 1.25;
                    // Guarantee 0 transmission on mobile
                    if ("transmission" in sm && (sm as unknown as { transmission: number }).transmission > 0) {
                      (sm as unknown as { transmission: number }).transmission = 0;
                      sm.transparent = true;
                      sm.opacity = 0.38;
                    }
                  }
                }
              }
            });

            for (let i = 0; i < spec.instances.length; i++) {
              const inst = spec.instances[i];
              const clone = i === 0 ? gltf.scene : gltf.scene.clone(true);
              clone.position.set(inst.pos[0], inst.pos[1], inst.pos[2]);
              clone.rotation.y = inst.ry;
              const sc = inst.scale ?? 1.0;
              clone.scale.set(sc, sc, sc);
              spec.target.add(clone);
              if (spec.target === interiorGroup) {
                culledInteriorItems.push({ obj: clone, x: inst.pos[0], z: inst.pos[2], radius: spec.cullRadius ?? 17 });
              }
            }
            resolve(true);
          },
          undefined,
          () => resolve(false)
        );
      })
  );

  const ready = Promise.all(tasks).then((r) => r.filter(Boolean).length);

  return {
    interiorGroup,
    exteriorGroup,
    ready,
    update(elapsed: number, isOutdoors: boolean, playerPos?: THREE.Vector3) {
      interiorGroup.visible = !isOutdoors;
      exteriorGroup.visible = isOutdoors;
      if (!isOutdoors && playerPos) {
        const px = playerPos.x;
        const pz = playerPos.z;
        for (let i = 0; i < culledInteriorItems.length; i++) {
          const it = culledInteriorItems[i];
          const dx = px - it.x;
          const dz = pz - it.z;
          it.obj.visible = dx * dx + dz * dz <= it.radius * it.radius;
        }
      }
      if (isOutdoors && animatedBeacons.length > 0) {
        const mat = animatedBeacons[0].material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.25 + Math.abs(Math.sin(elapsed * 4.5)) * 0.35;
      }
    },
  };
}
