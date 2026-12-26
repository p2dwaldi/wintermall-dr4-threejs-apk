#!/usr/bin/env node
/**
 * Wintermall: Blackest Friday — NVIDIA Skill2Env Deterministic Monte Carlo Balance Audit
 * Fixed seed: 424242 | 1,000 runs across Casual / Average / Hardcore player archetypes
 * Tests all 20 Combo Weapons x 13 Zombie/Boss Archetypes + Shop-Staff 1:1 Matching.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";

// 1. Parse COMBO_WEAPONS directly from src/weapons/comboWeapons.ts
function parseWeapons() {
  const src = fs.readFileSync(path.join(ROOT, "src/weapons/comboWeapons.ts"), "utf8");
  const m = src.match(/export const COMBO_WEAPONS: WeaponDef\[\] = (\[[\s\S]*?\n\]);/);
  if (!m) throw new Error("Could not locate COMBO_WEAPONS array");
  return new Function("return " + m[1])();
}

// 2. Parse ARCHETYPE_SPECS directly from src/entities/zombieSystem.ts
function parseArchetypes() {
  const src = fs.readFileSync(path.join(ROOT, "src/entities/zombieSystem.ts"), "utf8");
  const m = src.match(/const ARCHETYPE_SPECS: Record<ZombieArchetype, ArchetypeSpec> = (\{[\s\S]*?\n\});/);
  if (!m) throw new Error("Could not locate ARCHETYPE_SPECS");
  return new Function("return " + m[1])();
}

// Deterministic Mulberry32 PRNG
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function effectiveDps(w) {
  const lightDps = w.damage / w.cooldown;
  const heavyDps = w.heavyDamage / (w.cooldown * 1.42);
  const baseMix = lightDps * 0.65 + heavyDps * 0.35;
  const dotBonus = w.element === "fire" ? 14 : w.element === "electric" ? 10 : w.element === "ice" ? 6 : w.element === "explosive" ? 12 : 0;
  const crowdFactor = 1 + ((w.arcDeg - 120) / 360) * 0.35 + ((w.range - 2.8) / 4.0) * 0.25;
  return (baseMix + dotBonus) * crowdFactor;
}

function simulateRaidRun(rng, weapons, specs, profile) {
  let hp = 100;
  const maxHp = 100;
  let scrap = 0;
  let healsUsed = 0;
  // Pick a random weapon from the 20 combo weapons
  const w = weapons[Math.floor(rng() * weapons.length)];
  let dur = w.maxDurability;

  // Encounter: 8 regular/staff zombies + 1 evo/brute + 1 maniac boss
  const regularKeys = ["normal", "fresh", "food_chef", "food_barista", "security_guard", "santa_elf", "holiday_shopper", "medieval_reenactor", "retail_clerk"];
  const eliteKeys = ["evo", "brute"];
  const bossKeys = ["boss_santa", "boss_black_knight"];

  const wave = [];
  for (let i = 0; i < 8; i++) wave.push(regularKeys[Math.floor(rng() * regularKeys.length)]);
  wave.push(eliteKeys[Math.floor(rng() * eliteKeys.length)]);
  wave.push(bossKeys[Math.floor(rng() * bossKeys.length)]);

  let elapsed = 0;
  let kills = 0;
  const dotDps = w.element === "fire" ? 14 : w.element === "electric" ? 10 : 0;

  for (const key of wave) {
    const z = specs[key];
    let zHp = z.hp;
    let zAtkTimer = z.isBoss ? 1.45 : 1.25;

    while (zHp > 0 && hp > 0) {
      const isHeavy = rng() < profile.heavyMix;
      const swingTime = (isHeavy ? w.cooldown * 1.42 : w.cooldown) + profile.reactionDelay;
      elapsed += swingTime;

      if (rng() < profile.accuracy) {
        const dmg = (isHeavy ? w.heavyDamage : w.damage) * (dur > 0 ? 1.0 : 0.45);
        zHp -= dmg + dotDps * swingTime;
        dur = Math.max(0, dur - (isHeavy ? 2 : 1));
      }

      zAtkTimer -= swingTime;
      if (zAtkTimer <= 0 && zHp > 0) {
        zAtkTimer = (z.isBoss ? 1.45 : 1.25) * (w.element === "ice" ? 1.4 : 1.0);
        // Dodge check (with Stride i-frames!)
        if (rng() >= profile.dodgeRate) {
          hp -= z.damage;
        }
      }

      // Food court / mall healing faucet when low HP
      if (hp > 0 && hp < 38 && healsUsed < 2) {
        hp = Math.min(maxHp, hp + 42);
        healsUsed++;
      }
      // Scrap weapon repair/swap sink if broken
      if (dur <= 0 && scrap >= 25) {
        dur = w.maxDurability;
        scrap -= 25;
      }
    }

    if (hp <= 0) break;
    kills++;
    scrap += z.isBoss ? 35 : 8;
  }

  return { survived: hp > 0, hpLeft: Math.max(0, hp), kills, elapsed, weaponId: w.id, durLeft: dur, scrap };
}

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[idx];
}

const weapons = parseWeapons();
const specs = parseArchetypes();
const weaponMetrics = weapons.map((w) => {
  const dps = effectiveDps(w);
  const ttkNormal = specs.normal.hp / dps;
  const ttkBrute = specs.brute.hp / dps;
  const ttkBoss = specs.boss_santa.hp / dps;
  const killsPerWeapon = Math.floor((w.maxDurability * (w.damage * 0.65 + w.heavyDamage * 0.35)) / specs.normal.hp);
  return { id: w.id, name: w.name, element: w.element, dps, ttkNormal, ttkBrute, ttkBoss, maxDurability: w.maxDurability, killsPerWeapon };
});

const dpsList = weaponMetrics.map((m) => m.dps).sort((a, b) => a - b);
const medianDps = percentile(dpsList, 50);
const outliers = weaponMetrics.filter((m) => m.dps > medianDps * 1.28 || m.dps < medianDps * 0.75);

const PROFILES = {
  Casual:   { accuracy: 0.65, heavyMix: 0.15, dodgeRate: 0.25, reactionDelay: 0.24 },
  Average:  { accuracy: 0.82, heavyMix: 0.35, dodgeRate: 0.48, reactionDelay: 0.12 },
  Hardcore: { accuracy: 0.95, heavyMix: 0.55, dodgeRate: 0.76, reactionDelay: 0.04 },
};

const rng = makeRng(424242);
const simSummary = {};
for (const [name, prof] of Object.entries(PROFILES)) {
  const runs = [];
  for (let i = 0; i < 1000; i++) runs.push(simulateRaidRun(rng, weapons, specs, prof));
  const survived = runs.filter((r) => r.survived).length;
  const hps = runs.map((r) => r.hpLeft).sort((a, b) => a - b);
  const times = runs.map((r) => r.elapsed).sort((a, b) => a - b);
  simSummary[name] = {
    survivalPct: ((survived / runs.length) * 100).toFixed(1),
    hpP05: percentile(hps, 5).toFixed(0),
    hpP50: percentile(hps, 50).toFixed(0),
    hpP95: percentile(hps, 95).toFixed(0),
    timeP50: percentile(times, 50).toFixed(1),
  };
}

// Shop-Staff 1:1 matching audit
const SHOP_STAFF_MAP = {
  santa_plaza: ["santa_elf", "boss_santa"],
  food_court: ["food_chef", "food_barista"],
  medieval_wing: ["medieval_reenactor", "boss_black_knight"],
  security_shelter: ["security_guard"],
  shopping_gallery: ["retail_clerk"],
};
const zSrc = fs.readFileSync(path.join(ROOT, "src/entities/zombieSystem.ts"), "utf8");
const shopStaffViolations = [];
const STRICT_WING_STAFF_RULES = {
  santa_plaza: {
    required: ["santa_elf", "boss_santa"],
    allowed: ["santa_elf", "zombie_santa_mall", "boss_santa", "crystal_jeweler"],
  },
  food_court: {
    required: ["food_chef", "food_barista"],
    allowed: ["food_chef", "food_barista", "zombie_vault_guard"],
  },
  medieval_wing: {
    required: ["medieval_reenactor", "hardware_clerk", "boss_black_knight"],
    allowed: ["medieval_reenactor", "hardware_clerk", "boss_black_knight"],
  },
  security_shelter: {
    required: ["security_guard", "techzone_clerk", "pharmacy_clerk"],
    allowed: ["security_guard", "techzone_clerk", "pharmacy_clerk", "zombie_hazmat_bio"],
  },
  shopping_gallery: {
    required: ["retail_clerk"],
    allowed: ["retail_clerk", "zombie_santa_mall", "sector51_tech"],
  },
};

const spawnFnMatch = zSrc.match(/private\s+spawnInitialMallPopulation\(\)[\s\S]*?\n  \}/);
const spawnBody = spawnFnMatch ? spawnFnMatch[0] : zSrc;

// 1) Inspect ALL spawnInWing("zone", [...]) calls
for (const [zone, rule] of Object.entries(STRICT_WING_STAFF_RULES)) {
  const rx = new RegExp('spawnInWing\\("' + zone + '",\\s*\\[([^\\]]+)\\]', "g");
  const matches = [...spawnBody.matchAll(rx)];
  if (matches.length === 0) {
    shopStaffViolations.push({ zone, error: "spawnInWing not found" });
    continue;
  }
  const spawned = matches.flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  for (const req of rule.required) {
    if (!spawned.includes(req)) {
      shopStaffViolations.push({ zone, error: "missing required staff: " + req });
    }
  }
  for (const s of spawned) {
    if (!rule.allowed.includes(s)) {
      shopStaffViolations.push({ zone, error: "foreign/mismatched wing staff: " + s });
    }
  }
}

// 2) Inspect ALL direct this.spawnZombie("arch", "zone", ...) calls in themed interior wings!
for (const m of spawnBody.matchAll(/this\.spawnZombie\(\s*"([^"]+)"\s*,\s*"([^"]+)"/g)) {
  const [, arch, zone] = m;
  const rule = STRICT_WING_STAFF_RULES[zone];
  if (rule && !rule.allowed.includes(arch)) {
    shopStaffViolations.push({ zone, error: "foreign/mismatched direct spawnZombie: " + arch });
  }
}

// 3) Inspect forbiddenStaffMap SEMANTICALLY (each of the 5 shops has its exact dedicated archetype!)
const fmapMatch = zSrc.match(/const\s+forbiddenStaffMap[\s\S]*?=\s*\{([\s\S]*?)\};/);
if (!fmapMatch) {
  shopStaffViolations.push({ zone: "forbidden_shops", error: "missing forbiddenStaffMap" });
} else {
  const fmap = {};
  for (const m of fmapMatch[1].matchAll(/(emp_[a-z0-9_]+)\s*:\s*"([^"]+)"/g)) {
    fmap[m[1]] = m[2];
  }
  const expectedForbidden = {
    emp_area51: "sector51_tech",
    emp_crystal_cave: "crystal_jeweler",
    emp_bank_vault: "zombie_vault_guard",
    emp_terracotta: "medieval_reenactor",
    emp_prepper: "zombie_hazmat_bio",
  };
  for (const [empId, expectedArch] of Object.entries(expectedForbidden)) {
    if (fmap[empId] !== expectedArch) {
      shopStaffViolations.push({ zone: "forbidden_shops", error: `${empId} mapped to ${fmap[empId] ?? "none"}, expected ${expectedArch}` });
    }
  }
  const fgSrc = fs.readFileSync(path.join(ROOT, "src/gameplay/forbiddenGearSystem.ts"), "utf8");
  for (const m of fgSrc.matchAll(/zone:\s*"([^"]+)"[\s\S]*?employeeId:\s*"(emp_[^"]+)"/g)) {
    const [, zone, empId] = m;
    const rule = STRICT_WING_STAFF_RULES[zone];
    const arch = fmap[empId];
    if (rule && (!arch || !rule.allowed.includes(arch))) {
      shopStaffViolations.push({ zone, error: `forbidden shop staff ${empId} (${arch}) not allowed in ${zone}` });
    }
  }
}

if (shopStaffViolations.length > 0) {
  console.error("STRICT 1:1 SHOP-STAFF VIOLATIONS:", shopStaffViolations);
  process.exit(1);
}

console.log(JSON.stringify({
  weaponCount: weapons.length,
  archetypeCount: Object.keys(specs).length,
  medianDps: Number(medianDps.toFixed(1)),
  minDps: Number(dpsList[0].toFixed(1)),
  maxDps: Number(dpsList[dpsList.length - 1].toFixed(1)),
  outliers: outliers.map((o) => ({ id: o.id, dps: Number(o.dps.toFixed(1)), ratio: Number((o.dps / medianDps).toFixed(2)) })),
  ttkNormalRange: [
    Number(Math.min(...weaponMetrics.map((m) => m.ttkNormal)).toFixed(2)),
    Number(Math.max(...weaponMetrics.map((m) => m.ttkNormal)).toFixed(2)),
  ],
  ttkBossRange: [
    Number(Math.min(...weaponMetrics.map((m) => m.ttkBoss)).toFixed(2)),
    Number(Math.max(...weaponMetrics.map((m) => m.ttkBoss)).toFixed(2)),
  ],
  simSummary,
  shopStaffViolations,
  weaponMetrics: weaponMetrics.map((m) => ({
    id: m.id,
    dps: Number(m.dps.toFixed(1)),
    ttkN: Number(m.ttkNormal.toFixed(2)),
    ttkB: Number(m.ttkBoss.toFixed(2)),
    dur: m.maxDurability,
    kpw: m.killsPerWeapon,
  })),
}, null, 2));

// 4. Wave 12 Forbidden Shops 1:1 Staff & Armor Sets DR Cap Check
function auditWave12ForbiddenGear() {
  const src = fs.readFileSync(path.join(ROOT, "src/gameplay/forbiddenGearSystem.ts"), "utf8");
  const shopIds = [...src.matchAll(/id:\s*"(fs_[^"]+)"/g)].map(m => m[1]);
  const empIds = [...src.matchAll(/employeeId:\s*"(emp_[^"]+)"/g)].map(m => m[1]);
  const drVals = [...src.matchAll(/damageReductionPct:\s*(\d+)/g)].map(m => Number(m[1]));
  const oneToOneOk = shopIds.length === 5 && empIds.length === 5 && new Set(shopIds).size === 5 && new Set(empIds).size === 5;
  const drCapOk = drVals.length === 5 && drVals.every(v => v >= 16 && v <= 40);
  console.log(`Wave 12 Forbidden Shops 1:1 Staff: ${shopIds.length} shops / ${empIds.length} staff -> ${oneToOneOk ? "PASS" : "FAIL"}`);
  console.log(`Wave 12 Armor Sets DR (16-30%, cap 40%): [${drVals.join(", ")}] -> ${drCapOk ? "PASS" : "FAIL"}`);
  if (!oneToOneOk || !drCapOk) process.exit(1);
}
auditWave12ForbiddenGear();
