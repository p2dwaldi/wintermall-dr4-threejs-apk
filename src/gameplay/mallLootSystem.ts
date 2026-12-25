import * as THREE from "three";
import type { ZoneId } from "../types";
import type { DR4GoreSystem } from "../vfx/dr4GoreSystem";

export type LootKind = "food_gluehwein" | "food_brezel" | "pp_bundle";

export interface BreakableCrate {
  id: number;
  zone: ZoneId;
  pos: THREE.Vector3;
  rotY: number;
  alive: boolean;
  respawnTimer: number;
  lootKind: LootKind;
}

export interface LootPickup {
  active: boolean;
  kind: LootKind;
  pos: THREE.Vector3;
  age: number;
  mesh: THREE.Group;
}

export type ObjectiveKind = "discount_terminal" | "pressure_valve" | "golden_gift_crate";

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
  vel: THREE.Vector3;
  rot: THREE.Euler;
  scale: number;
  age: number;
  maxAge: number;
  isSteam: boolean;
}

export interface MeleeLootResult {
  smashedCrates: number;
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
];

/**
 * Zero-GC Breakable Mall Loot Crates, Glowing Festive Food/PP Pickups & 3D Interactive Event Objectives.
 * Keeps draw calls ultra-low via InstancedMesh (2 draws for all 14 crates + 1 draw for pooled burst debris).
 */
export class MallLootSystem {
  private readonly group = new THREE.Group();
  public readonly crates: BreakableCrate[] = [];
  public readonly pickups: LootPickup[] = [];
  public readonly objectives: InteractiveObjective[] = [];

  private readonly crateBodyInst: THREE.InstancedMesh;
  private readonly crateRibbonInst: THREE.InstancedMesh;
  private readonly debrisInst: THREE.InstancedMesh;
  private readonly debrisPool: DebrisParticle[] = [];
  private debrisCursor = 0;

  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _toTarget = new THREE.Vector3();
  private elapsed = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = "MallLootSystem";
    scene.add(this.group);

    // 1. Breakable Holiday Gift Crates & Supply Boxes (14 instances, 2 draw calls total!)
    const bodyGeo = new THREE.BoxGeometry(0.92, 0.78, 0.92);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a2b,
      roughness: 0.82,
      metalness: 0.08,
      envMapIntensity: 0.9,
    });
    const ribGeo = new THREE.BoxGeometry(0.96, 0.82, 0.18);
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0xa81c24,
      emissive: 0x4a0b10,
      emissiveIntensity: 0.35,
      roughness: 0.42,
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
        respawnTimer: 0,
        lootKind: cfg.lootKind,
      };
      this.crates.push(c);
      this.syncCrateInstance(i);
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
        pos: new THREE.Vector3(),
        age: 0,
        mesh: g,
      });
    }

    // 3. Pre-allocated pool of 48 Wood/Steam Burst Debris Particles (1 DrawCall, Zero-GC!)
    const debGeo = new THREE.BoxGeometry(0.16, 0.12, 0.06);
    const debMat = new THREE.MeshStandardMaterial({
      color: 0xc9a66b,
      roughness: 0.78,
      metalness: 0.05,
    });
    this.debrisInst = new THREE.InstancedMesh(debGeo, debMat, 48);
    this.debrisInst.frustumCulled = false;
    for (let i = 0; i < 48; i++) {
      this.debrisInst.setMatrixAt(i, this._zero);
      this.debrisPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        scale: 1,
        age: 0,
        maxAge: 0.7,
        isSteam: false,
      });
    }
    this.debrisInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.debrisInst);

    // 4. Visible 3D Interactive Event Objectives
    this.buildEventObjectives();
  }

  private buildEventObjectives(): void {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x1b2130, roughness: 0.42, metalness: 0.78 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x7a2024, roughness: 0.45, metalness: 0.55 });
    const goldBoxMat = new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.28, metalness: 0.85 });

    // A) 3 Red Blinking Discount Terminals in shopping_gallery (Blackest-Friday-Stampede)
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

    // B) 3 Hissing Red Pressure Valves behind Food Court counters (Heisser Ofen)
    const valveCoords: [number, number, number][] = [
      [-32.0, 0, -3.8],
      [-37.5, 0,  3.8],
      [-42.5, 0, -3.0],
    ];
    valveCoords.forEach(([x, y, z], idx) => {
      const g = new THREE.Group();
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.35, 8), pipeMat);
      pipe.position.y = 0.68;
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xff5a1f,
        emissive: 0xff3b10,
        emissiveIntensity: 1.9,
        roughness: 0.30,
        metalness: 0.55,
      });
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 6, 12), glowMat);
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

    // C) 1 Golden Gift Drop Crate under the Atrium Tree (Toy-Emporium-Hinterhalt)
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
        label: "Goldene Geschenk-Kiste",
        pos: new THREE.Vector3(4.2, 0, 5.4),
        alive: true,
        respawnTimer: 0,
        mesh: g,
        glowMat,
      });
    }
  }

  private syncCrateInstance(index: number): void {
    const c = this.crates[index];
    if (!c.alive) {
      this.crateBodyInst.setMatrixAt(index, this._zero);
      this.crateRibbonInst.setMatrixAt(index, this._zero);
    } else {
      this._pos.set(c.pos.x, c.pos.y + 0.39, c.pos.z);
      this._quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, c.rotY);
      this._scale.set(1, 1, 1);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.crateBodyInst.setMatrixAt(index, this._mat);
      this.crateRibbonInst.setMatrixAt(index, this._mat);
    }
    this.crateBodyInst.instanceMatrix.needsUpdate = true;
    this.crateRibbonInst.instanceMatrix.needsUpdate = true;
  }

  private spawnBurst(origin: THREE.Vector3, count: number, isSteam: boolean): void {
    for (let i = 0; i < count; i++) {
      const p = this.debrisPool[this.debrisCursor++ % this.debrisPool.length];
      p.active = true;
      p.isSteam = isSteam;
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

  public spawnPickupAt(pos: THREE.Vector3, kind: LootKind): void {
    let slot = this.pickups.find((p) => !p.active);
    if (!slot) slot = this.pickups[0];
    slot.active = true;
    slot.kind = kind;
    slot.pos.set(pos.x, pos.y, pos.z);
    slot.age = 0;
    slot.mesh.position.set(pos.x, pos.y, pos.z);
    slot.mesh.visible = true;
  }

  public applyMeleeHit(
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    range: number,
    gore?: DR4GoreSystem
  ): MeleeLootResult {
    let smashedCrates = 0;
    const smashedObjectives: MeleeLootResult["smashedObjectives"] = [];
    const steamBlasts: THREE.Vector3[] = [];
    const hitRange = Math.max(2.6, range + 0.85);

    // 1. Check breakable crates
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
      c.alive = false;
      c.respawnTimer = 45;
      this.syncCrateInstance(i);
      this.spawnBurst(c.pos, 10, false);
      this.spawnPickupAt(c.pos, c.lootKind);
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
        this.spawnBurst(obj.pos, 18, true);
        steamBlasts.push(obj.pos.clone());
        smashedObjectives.push({ kind: obj.kind, label: obj.label, rewardPP: 250, pos: obj.pos.clone() });
      } else if (obj.kind === "golden_gift_crate") {
        this.spawnBurst(obj.pos, 14, false);
        this.spawnPickupAt(obj.pos, "food_gluehwein");
        smashedObjectives.push({ kind: obj.kind, label: obj.label, rewardPP: 350, pos: obj.pos.clone() });
      } else {
        this.spawnBurst(obj.pos, 12, false);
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

    return { smashedCrates, smashedObjectives, steamBlasts };
  }

  public update(dt: number, playerPos: THREE.Vector3): PickupCollectResult {
    this.elapsed += dt;
    let hpHealed = 0;
    let ppGained = 0;
    const labels: PickupCollectResult["labels"] = [];

    // Respawn smashed crates cleanly over time
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (!c.alive) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) {
          c.alive = true;
          this.syncCrateInstance(i);
        }
      }
    }

    // Pulse 3D interactive objectives (blinking terminals, hissing valves, gleaming golden crate)
    const blink = 1.1 + 1.3 * Math.abs(Math.sin(this.elapsed * 5.2));
    for (const obj of this.objectives) {
      if (!obj.alive) {
        obj.respawnTimer -= dt;
        if (obj.respawnTimer <= 0) {
          obj.alive = true;
          obj.mesh.visible = true;
        }
        continue;
      }
      const odx = obj.pos.x - playerPos.x;
      const odz = obj.pos.z - playerPos.z;
      const nearObj = odx * odx + odz * odz <= 36 * 36;
      obj.mesh.visible = nearObj;
      if (!nearObj) continue;
      obj.glowMat.emissiveIntensity = obj.kind === "discount_terminal" ? blink : 1.3 + 0.65 * Math.sin(this.elapsed * 3.4);
      if (obj.kind === "golden_gift_crate") {
        obj.mesh.rotation.y += dt * 0.65;
      }
    }

    // Animate & auto-collect glowing pickups within 1.8m
    for (const p of this.pickups) {
      if (!p.active) continue;
      p.age += dt;
      p.mesh.rotation.y += dt * 2.2;
      p.mesh.position.y = p.pos.y + Math.sin(this.elapsed * 4.0 + p.age) * 0.08;
      if (Math.abs(playerPos.y - p.pos.y) < 1.8 && Math.hypot(playerPos.x - p.pos.x, playerPos.z - p.pos.z) <= 1.8) {
        p.active = false;
        p.mesh.visible = false;
        if (p.kind === "pp_bundle") {
          ppGained += 120;
          labels.push({ text: "+120 PP SCHROTT-BÜNDEL", color: "#ffd27d" });
        } else {
          hpHealed += 30;
          const foodName = p.kind === "food_gluehwein" ? "GLÜHWEIN-BECHER" : "FESTTAGS-BREZEL";
          labels.push({ text: `+30 HP (${foodName})`, color: "#4dff9e" });
        }
      }
    }

    // Update debris / steam particles
    let debrisDirty = false;
    for (let i = 0; i < this.debrisPool.length; i++) {
      const d = this.debrisPool[i];
      if (!d.active) continue;
      debrisDirty = true;
      d.age += dt;
      if (d.age >= d.maxAge) {
        d.active = false;
        this.debrisInst.setMatrixAt(i, this._zero);
        continue;
      }
      d.vel.y -= (d.isSteam ? -1.4 : 11.5) * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < 0.06) {
        d.pos.y = 0.06;
        d.vel.y *= -0.3;
      }
      d.rot.x += dt * 6;
      d.rot.y += dt * 4.5;
      const fade = 1.0 - d.age / d.maxAge;
      const sc = d.scale * (d.isSteam ? 1.0 + d.age * 1.6 : fade);
      this._quat.setFromEuler(d.rot);
      this._scale.set(sc, sc, sc);
      this._mat.compose(d.pos, this._quat, this._scale);
      this.debrisInst.setMatrixAt(i, this._mat);
    }
    if (debrisDirty) {
      this.debrisInst.instanceMatrix.needsUpdate = true;
    }

    return { hpHealed, ppGained, labels };
  }
}
