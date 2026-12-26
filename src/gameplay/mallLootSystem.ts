import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { ZoneId } from "../types";
import type { DR4GoreSystem } from "../vfx/dr4GoreSystem";
import { ensureUV2 } from "../world/proceduralTextures";
import { BreakableCrateSystem, CrateLootRules } from "./breakableCrateSystem";
import { WALKABLE_SHOPS, shopLocalToWorld } from "../world/walkableShops";

export type LootKind = "food_gluehwein" | "food_brezel" | "pp_bundle";

export interface BreakableCrate {
  id: number;
  zone: ZoneId;
  pos: THREE.Vector3;
  rotY: number;
  alive: boolean;
  lootKind: LootKind;
}

export interface LootPickup {
  active: boolean;
  kind: LootKind;
  ppValue: number;
  pos: THREE.Vector3;
  age: number;
  mesh: THREE.Group;
}

export type ObjectiveKind = "discount_terminal" | "pressure_valve" | "golden_gift_crate" | "ug_fuse_box" | "ferris_flare_launcher";

export interface InteractiveObjective {
  id: string;
  kind: ObjectiveKind;
  zone: ZoneId;
  label: string;
  pos: THREE.Vector3;
  alive: boolean;
  respawnTimer: number;
  mesh: THREE.Group;
  glowMat: THREE.MeshStandardMaterial;
}

interface DebrisParticle {
  active: boolean;
  pos: THREE.Vector3;
  floorY: number;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  scale: number;
  age: number;
  maxAge: number;
  isSteam: boolean;
}

export interface MeleeLootResult {
  smashedCrates: number;
  damagedCrates: number;
  adrenalinGained: number;
  smashedObjectives: { kind: ObjectiveKind; label: string; rewardPP: number; pos: THREE.Vector3 }[];
  steamBlasts: THREE.Vector3[];
}

export interface PickupCollectResult {
  hpHealed: number;
  ppGained: number;
  labels: { text: string; color: string }[];
}

const CRATE_PLACEMENTS: { zone: ZoneId; pos: [number, number, number]; lootKind: LootKind; rotY: number }[] = [
  // Atrium (4 crates)
  { zone: "atrium", pos: [ 6.5, 0,  8.5], lootKind: "food_gluehwein", rotY: 0.4 },
  { zone: "atrium", pos: [-7.5, 0,  9.2], lootKind: "pp_bundle",      rotY: 1.1 },
  { zone: "atrium", pos: [ 9.5, 0, -7.8], lootKind: "food_brezel",    rotY: 0.2 },
  { zone: "atrium", pos: [-9.8, 0, -6.5], lootKind: "food_gluehwein", rotY: 2.0 },
  // Food Court (3 crates)
  { zone: "food_court", pos: [-30.0, 0,  4.8], lootKind: "food_brezel",    rotY: 0.6 },
  { zone: "food_court", pos: [-35.5, 0, -4.6], lootKind: "food_gluehwein", rotY: 1.4 },
  { zone: "food_court", pos: [-41.0, 0,  3.6], lootKind: "pp_bundle",      rotY: 0.9 },
  // Shopping Gallery (3 crates)
  { zone: "shopping_gallery", pos: [30.5, 0, -4.8], lootKind: "pp_bundle",      rotY: 0.3 },
  { zone: "shopping_gallery", pos: [36.0, 0,  4.4], lootKind: "food_gluehwein", rotY: 1.9 },
  { zone: "shopping_gallery", pos: [42.0, 0, -4.2], lootKind: "food_brezel",    rotY: 0.7 },
  // Security Shelter (2 crates)
  { zone: "security_shelter", pos: [-22.5, 0, 21.5], lootKind: "food_gluehwein", rotY: 0.5 },
  { zone: "security_shelter", pos: [-26.5, 0, 25.0], lootKind: "pp_bundle",      rotY: 1.6 },
  // Medieval Wing (2 crates)
  { zone: "medieval_wing", pos: [21.5, 0, -21.5], lootKind: "food_brezel", rotY: 1.2 },
  { zone: "medieval_wing", pos: [26.0, 0, -25.2], lootKind: "pp_bundle",   rotY: 0.8 },
  // Wave 17: +2 UG Crates (y = -5.5 floor height!) & +2 Exterior Crates -> 18 active crates total, 0 respawn faucet
  { zone: "ug_garage", pos: [-18.0, -5.5, 6.5], lootKind: "food_brezel", rotY: 0.35 },
  { zone: "ug_warehouse", pos: [-24.0, -5.5, -14.0], lootKind: "pp_bundle", rotY: 1.7 },
  { zone: "parking_lot", pos: [-10.5, 0, 61.5], lootKind: "food_gluehwein", rotY: 0.5 },
  { zone: "holiday_market", pos: [5.2, 0, -68.0], lootKind: "pp_bundle", rotY: 1.25 },
  // Wave 31: Shop-themed loot crates directly INSIDE the 6 walkable DR4 shops!
  ...WALKABLE_SHOPS.map((s, idx) => {
    const p = shopLocalToWorld(s, 5.2, idx % 2 === 0 ? -0.4 : 0.4, 0);
    const kind: LootKind = s.id === "deli" ? "food_brezel" : s.id === "pharmacy" || s.id === "sports" ? "food_gluehwein" : "pp_bundle";
    return { zone: s.zone, pos: [p.x, p.y, p.z] as [number, number, number], lootKind: kind, rotY: s.angle + 0.35 };
  }),
];

/**
 * Zero-GC Breakable Mall Loot Crates (Mila Wave-17 prop_breakable_supply_crate.glb + Damira 24-splinter pool & balanced non-respawn economy),
 * Glowing Festive Food/PP Pickups & 3D Interactive Event Objectives.
 */
export class MallLootSystem {
  private readonly group = new THREE.Group();
  public readonly crates: BreakableCrate[] = [];
  public readonly pickups: LootPickup[] = [];
  public readonly objectives: InteractiveObjective[] = [];
  public readonly splinters: BreakableCrateSystem;
  public readonly crateRules = new CrateLootRules();
  public readonly ready: Promise<void>;
  public crateGlbLoaded = false;

  private readonly crateBodyInst: THREE.InstancedMesh;
  private readonly crateRibbonInst: THREE.InstancedMesh;
  private crateGlbInsts: { inst: THREE.InstancedMesh; localMat: THREE.Matrix4 }[] = [];
  private readonly debrisInst: THREE.InstancedMesh;
  private readonly debrisPool: DebrisParticle[] = [];
  private debrisCursor = 0;

  private readonly _mat = new THREE.Matrix4();
  private readonly _finalMat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _toTarget = new THREE.Vector3();
  private elapsed = 0;
  private activeCrateGroup: "interior" | "exterior" | "ug" = "interior";

  constructor(scene: THREE.Scene) {
    this.group.name = "MallLootSystem";
    scene.add(this.group);

    this.splinters = new BreakableCrateSystem(scene);

    // 1. Fallback procedural crate mesh while Mila's prop_breakable_supply_crate.glb streams in
    const bodyGeo = new THREE.BoxGeometry(0.92, 0.78, 0.92);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a2b,
      roughness: 0.82,
      metalness: 0.08,
      envMapIntensity: 0.9,
    });
    const ribGeo = new THREE.BoxGeometry(0.96, 0.82, 0.18);
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0x5c4632,
      roughness: 0.65,
      metalness: 0.25,
    });

    this.crateBodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, CRATE_PLACEMENTS.length);
    this.crateBodyInst.castShadow = false;
    this.crateBodyInst.receiveShadow = true;
    this.crateBodyInst.frustumCulled = false;

    this.crateRibbonInst = new THREE.InstancedMesh(ribGeo, ribMat, CRATE_PLACEMENTS.length);
    this.crateRibbonInst.castShadow = false;
    this.crateRibbonInst.receiveShadow = false;
    this.crateRibbonInst.frustumCulled = false;

    this.group.add(this.crateBodyInst, this.crateRibbonInst);

    CRATE_PLACEMENTS.forEach((cfg, i) => {
      const c: BreakableCrate = {
        id: i,
        zone: cfg.zone,
        pos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        rotY: cfg.rotY,
        alive: true,
        lootKind: cfg.lootKind,
      };
      this.crates.push(c);
      this.syncCrateInstance(i);
    });

    // Stream Mila's Wave-17 PBR wooden prop_breakable_supply_crate.glb (3 prims, 100% AO, 0 transmission)
    const loader = new GLTFLoader();
    this.ready = new Promise<void>((resolve) => {
      loader.load(
        "./models/props/prop_breakable_supply_crate.glb",
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const prims: { geo: THREE.BufferGeometry; mat: THREE.Material; localMat: THREE.Matrix4 }[] = [];
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              ensureUV2(m.geometry);
              const mat = Array.isArray(m.material) ? m.material[0] : m.material;
              if (mat) prims.push({ geo: m.geometry, mat, localMat: m.matrixWorld.clone() });
            }
          });
          if (prims.length > 0) {
            for (const pr of prims) {
              const sm = pr.mat as THREE.MeshStandardMaterial;
              if (sm.isMeshStandardMaterial) {
                sm.envMapIntensity = 1.15;
              }
              const inst = new THREE.InstancedMesh(pr.geo, pr.mat, this.crates.length);
              inst.name = "Wave17BreakableSupplyCrates";
              inst.castShadow = false;
              inst.receiveShadow = true;
              inst.frustumCulled = false;
              this.group.add(inst);
              this.crateGlbInsts.push({ inst, localMat: pr.localMat });
            }
            this.crateBodyInst.visible = false;
            this.crateRibbonInst.visible = false;
            this.crateGlbLoaded = true;
            for (let i = 0; i < this.crates.length; i++) {
              this.syncCrateInstance(i);
            }
          }
          resolve();
        },
        undefined,
        () => resolve()
      );
    });

    // 2. Pre-allocated pool of 10 Glowing Pickups (Zero-GC!)
    const foodGlowMat = new THREE.MeshStandardMaterial({
      color: 0x4dff9e,
      emissive: 0x22dd77,
      emissiveIntensity: 1.45,
      roughness: 0.25,
      metalness: 0.2,
    });
    const mugMat = new THREE.MeshStandardMaterial({
      color: 0xa81c24,
      emissive: 0x551014,
      emissiveIntensity: 0.5,
      roughness: 0.35,
      metalness: 0.3,
    });
    const ppGoldMat = new THREE.MeshStandardMaterial({
      color: 0xffd27d,
      emissive: 0xff9e2c,
      emissiveIntensity: 1.35,
      roughness: 0.25,
      metalness: 0.85,
    });
    const ringGeo = new THREE.TorusGeometry(0.32, 0.035, 6, 14);
    ringGeo.rotateX(Math.PI / 2);
    const mugGeo = new THREE.CylinderGeometry(0.14, 0.12, 0.26, 8);
    const bundleGeo = new THREE.OctahedronGeometry(0.22, 0);

    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, i % 3 === 2 ? ppGoldMat : foodGlowMat);
      ring.position.y = 0.06;
      const core = new THREE.Mesh(i % 3 === 2 ? bundleGeo : mugGeo, i % 3 === 2 ? ppGoldMat : mugMat);
      core.position.y = 0.42;
      g.add(ring, core);
      g.visible = false;
      this.group.add(g);
      this.pickups.push({
        active: false,
        kind: i % 3 === 2 ? "pp_bundle" : "food_gluehwein",
        ppValue: 150,
        pos: new THREE.Vector3(),
        age: 0,
        mesh: g,
      });
    }

    // 3. Pre-allocated pool of 24 Objective Steam/Burst Debris Particles (1 DrawCall, Zero-GC!)
    const debGeo = new THREE.BoxGeometry(0.16, 0.12, 0.06);
    const debMat = new THREE.MeshStandardMaterial({
      color: 0xc9a66b,
      roughness: 0.78,
      metalness: 0.05,
    });
    this.debrisInst = new THREE.InstancedMesh(debGeo, debMat, 24);
    this.debrisInst.frustumCulled = false;
    for (let i = 0; i < 24; i++) {
      this.debrisInst.setMatrixAt(i, this._zero);
      this.debrisPool.push({
        active: false,
        pos: new THREE.Vector3(),
        floorY: 0,
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        scale: 1,
        age: 0,
        maxAge: 0.7,
        isSteam: false,
      });
    }
    this.debrisInst.instanceMatrix.needsUpdate = true;
    this.debrisInst.visible = false;
    this.group.add(this.debrisInst);

    // 4. Visible 3D Interactive Event Objectives
    this.buildEventObjectives();
  }

  public resetCratesForRaid(): void {
    this.crateRules.resetForRaid();
    for (let i = 0; i < this.crates.length; i++) {
      this.crates[i].alive = true;
      this.syncCrateInstance(i);
    }
  }

  private buildEventObjectives(): void {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x1b2130, roughness: 0.42, metalness: 0.78 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x7a2024, roughness: 0.45, metalness: 0.55 });
    const goldBoxMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.28, metalness: 0.85 });

    const termCoords: [number, number, number][] = [
      [32.5, 0, -3.2],
      [38.0, 0,  3.6],
      [43.5, 0, -3.2],
    ];
    termCoords.forEach(([x, y, z], idx) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.55, 0.54), steelMat);
      body.position.y = 0.78;
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xff2b3a,
        emissive: 0xff1e2d,
        emissiveIntensity: 2.2,
        roughness: 0.22,
        metalness: 0.2,
      });
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.46, 0.58), glowMat);
      screen.position.y = 1.24;
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.18, 8), glowMat);
      beacon.position.y = 1.64;
      g.add(body, screen, beacon);
      g.position.set(x, y, z);
      this.group.add(g);
      this.objectives.push({
        id: `obj_term_${idx + 1}`,
        kind: "discount_terminal",
        zone: "shopping_gallery",
        label: `90%-Rabatt-Terminal #${idx + 1}`,
        pos: new THREE.Vector3(x, y, z),
        alive: true,
        respawnTimer: 0,
        mesh: g,
        glowMat,
      });
    });

    // Wave 25 (Nora Veto #4): Mount kitchen steam valves flush along back service wall with weathered cast iron (ZERO neon orange rings!)
    const valveCoords: [number, number, number][] = [
      [-35.8, 0, -6.2],
      [-41.5, 0,  6.2],
      [-45.2, 0, -6.2],
    ];
    valveCoords.forEach(([x, y, z], idx) => {
      const g = new THREE.Group();
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.25, 8), pipeMat);
      pipe.position.y = 0.62;
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0x6e1e1a,
        emissive: 0x4a120e,
        emissiveIntensity: 0.24,
        roughness: 0.48,
        metalness: 0.68,
      });
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.032, 5, 10), glowMat);
      wheel.position.set(0, 1.15, 0.18);
      g.add(pipe, wheel);
      g.position.set(x, y, z);
      this.group.add(g);
      this.objectives.push({
        id: `obj_valve_${idx + 1}`,
        kind: "pressure_valve",
        zone: "food_court",
        label: `Ofen-Druckventil #${idx + 1}`,
        pos: new THREE.Vector3(x, y, z),
        alive: true,
        respawnTimer: 0,
        mesh: g,
        glowMat,
      });
    });

    {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.98, 1.18), goldBoxMat);
      box.position.y = 0.49;
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xffd27d,
        emissive: 0xffa822,
        emissiveIntensity: 1.85,
        roughness: 0.22,
        metalness: 0.72,
      });
      const ribA = new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.02, 0.22), glowMat);
      ribA.position.y = 0.49;
      const ribB = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.02, 1.22), glowMat);
      ribB.position.y = 0.49;
      const bow = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), glowMat);
      bow.position.y = 1.12;
      g.add(box, ribA, ribB, bow);
      g.position.set(4.2, 0, 5.4);
      this.group.add(g);
      this.objectives.push({
        id: "obj_golden_gift",
        kind: "golden_gift_crate",
        zone: "atrium",
        label: "Goldene Weihnachts-Drop-Kiste",
        pos: new THREE.Vector3(4.2, 0, 5.4),
        alive: true,
        respawnTimer: 0,
        mesh: g,
        glowMat,
      });
    }

    // Wave 19 Yara Event 1: 3 UG Fuse Boxes (Mitternachts-Stromausfall im UG, em <= 0.44)
    const fuseCoords: [number, number, number][] = [
      [-20, -4.5, 40],
      [-14, -4.5, 48],
      [-8, -4.5, 42],
    ];
    fuseCoords.forEach(([x, y, z], idx) => {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.86, 0.32), pipeMat);
      box.position.y = 1.05;
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xcc2428,
        emissive: 0xd61e26,
        emissiveIntensity: 0.40,
        roughness: 0.32,
        metalness: 0.45,
      });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.36), glowMat);
      lamp.position.y = 1.38;
      g.add(box, lamp);
      g.position.set(x, y, z);
      g.visible = false;
      this.group.add(g);
      this.objectives.push({
        id: `obj_ug_fuse_${idx + 1}`,
        kind: "ug_fuse_box",
        zone: "ug_utility",
        label: `UG-Sicherungskasten #${idx + 1}`,
        pos: new THREE.Vector3(x, y, z),
        alive: true,
        respawnTimer: 0,
        mesh: g,
        glowMat,
      });
    });

    // Wave 19 Yara Event 2: Ferris Wheel Signal Flare Launcher (Riesenrad-Signalfeuer, em <= 0.42)
    {
      const g = new THREE.Group();
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.56, 0.64), pipeMat);
      crate.position.y = 0.28;
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xd4a024,
        emissive: 0xe85a24,
        emissiveIntensity: 0.40,
        roughness: 0.28,
        metalness: 0.55,
      });
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.72, 8), glowMat);
      tube.position.set(0, 0.74, 0);
      tube.rotation.z = 0.18;
      g.add(crate, tube);
      g.position.set(4, 0, 86);
      g.visible = false;
      this.group.add(g);
      this.objectives.push({
        id: "obj_ferris_flare",
        kind: "ferris_flare_launcher",
        zone: "parking_lot",
        label: "Riesenrad-Signalrakete",
        pos: new THREE.Vector3(4, 0, 86),
        alive: true,
        respawnTimer: 0,
        mesh: g,
        glowMat,
      });
    }
  }

  private crateMatchesArea(c: BreakableCrate): boolean {
    if (this.activeCrateGroup === "ug") return c.pos.y < -2.0;
    if (this.activeCrateGroup === "exterior") return c.zone === "parking_lot" || c.zone === "holiday_market";
    return c.pos.y >= -2.0 && c.zone !== "parking_lot" && c.zone !== "holiday_market";
  }

  public setActiveArea(zone: ZoneId, floor: "UG" | "EG" | "OG1"): void {
    const next: "interior" | "exterior" | "ug" =
      floor === "UG" || zone.startsWith("ug_")
        ? "ug"
        : zone === "parking_lot" || zone === "holiday_market" || zone === "film_backlot" || zone === "biohazard_checkpoint" || zone === "doomsday_bunker" || zone === "radar_armored_convoy" || zone === "ferris_wheel_ruin"
        ? "exterior"
        : "interior";
    if (next === this.activeCrateGroup) return;
    this.activeCrateGroup = next;
    this.rebuildCompactCrates();
    for (const obj of this.objectives) {
      const objArea = obj.pos.y < -2.0 ? "ug" : (obj.zone === "parking_lot" || obj.zone === "holiday_market") ? "exterior" : "interior";
      obj.mesh.visible = obj.alive && objArea === this.activeCrateGroup;
    }
  }

  public getBrokenCrateIds(): number[] {
    const ids: number[] = [];
    for (let i = 0; i < this.crates.length; i++) {
      if (!this.crates[i].alive) ids.push(this.crates[i].id);
    }
    return ids;
  }

  public applyBrokenCrateState(brokenIds?: number[], ppDropsUsed?: number): void {
    const brokenSet = new Set(Array.isArray(brokenIds) ? brokenIds : []);
    this.crateRules.resetForRaid();
    if (typeof ppDropsUsed === "number" && Number.isFinite(ppDropsUsed)) {
      this.crateRules.ppDropsThisRaid = Math.max(0, Math.floor(ppDropsUsed));
    }
    for (let i = 0; i < this.crates.length; i++) {
      const isBroken = brokenSet.has(this.crates[i].id);
      this.crates[i].alive = !isBroken;
      if (isBroken && i < this.crateRules.hp.length) this.crateRules.hp[i] = 0;
    }
    this.crateRules.brokenSinceReset = brokenSet.size;
    this.rebuildCompactCrates();
  }

  private rebuildCompactCrates(): void {
    let activeCount = 0;
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (!c.alive || !this.crateMatchesArea(c)) continue;
      this._quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, c.rotY);
      this._pos.set(c.pos.x, c.pos.y + 0.39, c.pos.z);
      this._scale.set(1, 1, 1);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.crateBodyInst.setMatrixAt(activeCount, this._mat);
      this.crateRibbonInst.setMatrixAt(activeCount, this._mat);
      if (this.crateGlbInsts.length > 0) {
        this._pos.set(c.pos.x, c.pos.y, c.pos.z);
        this._scale.set(1.05, 1.05, 1.05);
        this._mat.compose(this._pos, this._quat, this._scale);
        for (let p = 0; p < this.crateGlbInsts.length; p++) {
          this._finalMat.multiplyMatrices(this._mat, this.crateGlbInsts[p].localMat);
          this.crateGlbInsts[p].inst.setMatrixAt(activeCount, this._finalMat);
        }
      }
      activeCount++;
    }
    this.crateBodyInst.count = activeCount;
    this.crateRibbonInst.count = activeCount;
    this.crateBodyInst.instanceMatrix.needsUpdate = true;
    this.crateRibbonInst.instanceMatrix.needsUpdate = true;
    for (let p = 0; p < this.crateGlbInsts.length; p++) {
      this.crateGlbInsts[p].inst.count = activeCount;
      this.crateGlbInsts[p].inst.visible = activeCount > 0;
      this.crateGlbInsts[p].inst.instanceMatrix.needsUpdate = true;
    }
  }

  private syncCrateInstance(_idx: number): void {
    this.rebuildCompactCrates();
  }

  private _unusedSyncCrateInstance(idx: number): void {
    const c = this.crates[idx];
    if (!c.alive) {
      this.crateBodyInst.setMatrixAt(idx, this._zero);
      this.crateRibbonInst.setMatrixAt(idx, this._zero);
      for (let p = 0; p < this.crateGlbInsts.length; p++) {
        this.crateGlbInsts[p].inst.setMatrixAt(idx, this._zero);
        this.crateGlbInsts[p].inst.instanceMatrix.needsUpdate = true;
      }
    } else {
      this._quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, c.rotY);
      this._pos.set(c.pos.x, c.pos.y + 0.39, c.pos.z);
      this._scale.set(1, 1, 1);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.crateBodyInst.setMatrixAt(idx, this._mat);
      this.crateRibbonInst.setMatrixAt(idx, this._mat);

      if (this.crateGlbInsts.length > 0) {
        this._pos.set(c.pos.x, c.pos.y, c.pos.z);
        this._scale.set(1.05, 1.05, 1.05);
        this._mat.compose(this._pos, this._quat, this._scale);
        for (let p = 0; p < this.crateGlbInsts.length; p++) {
          this._finalMat.multiplyMatrices(this._mat, this.crateGlbInsts[p].localMat);
          this.crateGlbInsts[p].inst.setMatrixAt(idx, this._finalMat);
          this.crateGlbInsts[p].inst.instanceMatrix.needsUpdate = true;
        }
      }
    }
    this.crateBodyInst.instanceMatrix.needsUpdate = true;
    this.crateRibbonInst.instanceMatrix.needsUpdate = true;
  }

  public spawnBurst(origin: THREE.Vector3, count = 10, isSteam = false): void {
    for (let i = 0; i < count; i++) {
      const p = this.debrisPool[this.debrisCursor++ % this.debrisPool.length];
      p.active = true;
      p.isSteam = isSteam;
      p.floorY = origin.y + 0.06;
      p.pos.set(
        origin.x + (Math.random() - 0.5) * 0.45,
        origin.y + 0.45 + Math.random() * 0.45,
        origin.z + (Math.random() - 0.5) * 0.45
      );
      const speed = isSteam ? 3.8 + Math.random() * 3.4 : 2.6 + Math.random() * 3.2;
      const ang = Math.random() * Math.PI * 2;
      p.vel.set(Math.cos(ang) * speed, (isSteam ? 2.4 : 3.2) + Math.random() * 2.8, Math.sin(ang) * speed);
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.scale = isSteam ? 2.4 : 0.8 + Math.random() * 0.7;
      p.age = 0;
      p.maxAge = isSteam ? 0.85 : 0.65;
    }
  }

  public spawnPickupAt(pos: THREE.Vector3, kind: LootKind, ppValue = 150): void {
    let slot = this.pickups.find((p) => !p.active);
    if (!slot) slot = this.pickups[0];
    slot.active = true;
    slot.kind = kind;
    slot.ppValue = ppValue;
    slot.pos.set(pos.x, pos.y, pos.z);
    slot.age = 0;
    slot.mesh.position.set(pos.x, pos.y, pos.z);
    slot.mesh.visible = true;
  }

  public applyMeleeHit(
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    range: number,
    gore?: DR4GoreSystem,
    isHeavy = true,
    playerHpRatio = 1.0,
    adrenalinStack = 0
  ): MeleeLootResult {
    let smashedCrates = 0;
    let damagedCrates = 0;
    let adrenalinGained = 0;
    const smashedObjectives: MeleeLootResult["smashedObjectives"] = [];
    const steamBlasts: THREE.Vector3[] = [];
    const hitRange = Math.max(2.6, range + 0.85);

    // 1. Check breakable crates (Damira Wave-17: 50 HP -> 1 heavy / 2 light, 0 respawn faucet, floor-aware splinters)
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (!c.alive) continue;
      if (Math.abs(c.pos.y - origin.y) > 2.2) continue;
      this._toTarget.subVectors(c.pos, origin);
      this._toTarget.y = 0;
      const dist = this._toTarget.length();
      if (dist > hitRange) continue;
      if (dist > 0.65) {
        this._toTarget.divideScalar(dist);
        if (this._toTarget.dot(forward) < -0.15) continue;
      }

      const broke = this.crateRules.hit(i, isHeavy);
      if (!broke) {
        damagedCrates++;
        continue;
      }
      c.alive = false;
      this.syncCrateInstance(i);
      this.splinters.burst(c.pos, c.pos.y);

      const drop = this.crateRules.roll(playerHpRatio, adrenalinStack + adrenalinGained);
      if (drop === "adrenalin") {
        adrenalinGained++;
      } else if (drop === "pp") {
        this.spawnPickupAt(c.pos, "pp_bundle", 150);
      } else {
        this.spawnPickupAt(c.pos, c.lootKind === "food_gluehwein" ? "food_gluehwein" : "food_brezel", 150);
      }
      smashedCrates++;
    }

    // 2. Check interactive 3D event objectives
    for (const obj of this.objectives) {
      if (!obj.alive) continue;
      if (Math.abs(obj.pos.y - origin.y) > 2.2) continue;
      const dist = Math.hypot(obj.pos.x - origin.x, obj.pos.z - origin.z);
      if (dist > hitRange + 0.4) continue;
      obj.alive = false;
      obj.respawnTimer = 55;
      obj.mesh.visible = false;
      if (obj.kind === "pressure_valve") {
        this.spawnBurst(obj.pos, 14, true);
        steamBlasts.push(obj.pos.clone());
        smashedObjectives.push({ kind: obj.kind, label: obj.label, rewardPP: 250, pos: obj.pos.clone() });
      } else if (obj.kind === "golden_gift_crate") {
        this.splinters.burst(obj.pos, obj.pos.y);
        this.spawnPickupAt(obj.pos, "food_gluehwein", 150);
        smashedObjectives.push({ kind: obj.kind, label: obj.label, rewardPP: 350, pos: obj.pos.clone() });
      } else {
        this.spawnBurst(obj.pos, 10, false);
        if (gore) {
          gore.spawnHitBurst(
            new THREE.Vector3(obj.pos.x, obj.pos.y + 1.1, obj.pos.z),
            new THREE.Vector3(0, 1, 0),
            "electric",
            false,
            false
          );
        }
        smashedObjectives.push({ kind: obj.kind, label: obj.label, rewardPP: 250, pos: obj.pos.clone() });
      }
    }

    return { smashedCrates, damagedCrates, adrenalinGained, smashedObjectives, steamBlasts };
  }

  public update(dt: number, playerPos: THREE.Vector3): PickupCollectResult {
    this.elapsed += dt;
    let hpHealed = 0;
    let ppGained = 0;
    const labels: PickupCollectResult["labels"] = [];

    // Update 24-splinter Zero-GC crate splinter physics (EG / OG1 / UG floor-aware!)
    this.splinters.update(dt);

    // Note: Crate 45s respawn is intentionally REMOVED in Wave 17 (fixes 800 PP/min infinite faucet!).

    // Pulse & respawn interactive 3D event objectives
    const pulse = 1.45 + Math.sin(this.elapsed * 5.2) * 0.75;
    for (const obj of this.objectives) {
      if (!obj.alive) {
        obj.respawnTimer -= dt;
        if (obj.respawnTimer <= 0) {
          obj.alive = true;
          obj.mesh.visible = true;
        }
      } else {
        obj.glowMat.emissiveIntensity = pulse;
      }
    }

    // Animate & auto-collect glowing pickups
    for (const p of this.pickups) {
      if (!p.active) continue;
      p.age += dt;
      p.mesh.rotation.y += dt * 2.4;
      p.mesh.position.y = p.pos.y + Math.sin(this.elapsed * 4.2 + p.age) * 0.08;
      if (p.age > 32) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const dist = Math.hypot(playerPos.x - p.pos.x, playerPos.z - p.pos.z);
      if (dist <= 1.85 && Math.abs(playerPos.y - p.pos.y) < 1.8) {
        p.active = false;
        p.mesh.visible = false;
        if (p.kind === "pp_bundle") {
          const val = p.ppValue || 150;
          ppGained += val;
          labels.push({ text: `+${val} PP BONUS!`, color: "#ffd27d" });
        } else if (p.kind === "food_gluehwein") {
          hpHealed += 30;
          labels.push({ text: "GLÜHWEIN +30 HP", color: "#4dff9e" });
        } else {
          hpHealed += 30;
          labels.push({ text: "WINTER-BREZEL +30 HP", color: "#4dff9e" });
        }
      }
    }

    // Update objective burst debris particles with floor-aware bounce
    let dirty = false;
    for (let i = 0; i < this.debrisPool.length; i++) {
      const d = this.debrisPool[i];
      if (!d.active) continue;
      dirty = true;
      d.age += dt;
      if (d.age >= d.maxAge) {
        d.active = false;
        this.debrisInst.setMatrixAt(i, this._zero);
        continue;
      }
      d.vel.y -= (d.isSteam ? 1.5 : 14.5) * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < d.floorY) {
        d.pos.y = d.floorY;
        d.vel.y *= -0.35;
      }
      const fade = Math.max(0.05, 1 - d.age / d.maxAge);
      this._quat.setFromEuler(d.rot);
      this._scale.setScalar(d.scale * fade);
      this._mat.compose(d.pos, this._quat, this._scale);
      this.debrisInst.setMatrixAt(i, this._mat);
    }
    this.debrisInst.visible = dirty;
    if (dirty) this.debrisInst.instanceMatrix.needsUpdate = true;

    return { hpHealed, ppGained, labels };
  }
}
