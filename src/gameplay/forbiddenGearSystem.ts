import type { ArmorSetId, ConsumableItemId, ForbiddenShopId, ZoneId } from "../types";

export const GLOBAL_DR_CAP_PCT = 40;
export const GLOBAL_ITEM_COOLDOWN_SEC = 8.0;

export interface ForbiddenShopDef {
  id: ForbiddenShopId;
  name: string;
  signText: string;
  zone: ZoneId;
  pos: [number, number, number];
  yaw: number;
  accentHex: string;
  employeeId: string;
  employeeName: string;
  armorSetId: ArmorSetId;
  featuredItemId: ConsumableItemId;
}

export interface ArmorSetDef {
  id: ArmorSetId;
  name: string;
  shortName: string;
  shopId: ForbiddenShopId;
  damageReductionPct: number; // 16..30%, hard cap 40%
  moveSpeedPct: number;
  maxHpBonus: number;
  ppBonusPct: number;
  elementResistLabel: string;
  bonusDesc: string;
  shortDesc: string;
  shopCost: number;
  accentHex: string;
}

export interface ConsumableItemDef {
  id: ConsumableItemId;
  name: string;
  shortName: string;
  shopCost: number;
  maxStack: number;
  cooldownSec: number;
  healHp: number;
  speedBoostSec: number;
  repairWeaponPct: number;
  aoeFreezeRadius: number;
  aoeShockRadius: number;
  accentHex: string;
  desc: string;
}

/**
 * 5 Forbidden-Places Interior Mall Shops with strict 1:1 Shop <-> Staff mapping.
 * Positioned along wing side alcoves so central 6m walkways stay 100% unobstructed.
 */
export const FORBIDDEN_SHOPS: ForbiddenShopDef[] = [
  {
    id: "fs_area51",
    name: "Area 51 Sci-Fi",
    signText: "Streng geheime Festtags-Gadgets aus Sektor 51 — Umtausch bei Strahlungsschaeden ausgeschlossen.",
    zone: "shopping_gallery",
    pos: [36.5, 0, -5.8],
    yaw: 0,
    accentHex: "#6EAED9",
    employeeId: "emp_area51",
    employeeName: "Sektor-51-Techniker",
    armorSetId: "set_area51",
    featuredItemId: "item_volt_cell",
  },
  {
    id: "fs_crystal_cave",
    name: "Crystal Cave Juwelier",
    signText: "Eiskalte Diamanten und scharfe Kristalle fuer alle, deren Weihnachtswunsch mehr Glanz als Herz braucht.",
    zone: "santa_plaza",
    pos: [5.8, 0, -37.5],
    yaw: -Math.PI / 2,
    accentHex: "#8AC4F2",
    employeeId: "emp_crystal_cave",
    employeeName: "Kristall-Juwelier",
    armorSetId: "set_crystal_cave",
    featuredItemId: "item_cryo_spray",
  },
  {
    id: "fs_bank_vault",
    name: "Bank-Vault Goldhaus",
    signText: "Panzertuer offen, Schliessfaecher voll — heute akzeptieren wir Goldbarren, Brecheisen und schnelle Beine.",
    zone: "food_court",
    pos: [-36.5, 0, 5.8],
    yaw: Math.PI,
    accentHex: "#C9A66B",
    employeeId: "emp_bank_vault",
    employeeName: "Tresor-Filialleiter",
    armorSetId: "set_bank_vault",
    featuredItemId: "item_repair_kit",
  },
  {
    id: "fs_terracotta",
    name: "Terrakotta-Antiquitaeten",
    signText: "Jahrtausendealte Tonkrieger halten laenger als jede Mall-Deko, besonders wenn man sie durch die Menge wirft.",
    zone: "medieval_wing",
    pos: [30.2, 0, -23.8],
    yaw: -Math.PI / 4,
    accentHex: "#FF7A1A",
    employeeId: "emp_terracotta",
    employeeName: "Antiquitaeten-Kurator",
    armorSetId: "set_terrakotta",
    featuredItemId: "item_gluehwein_thermos",
  },
  {
    id: "fs_prepper",
    name: "Doomsday Prepper-Outdoor",
    signText: "Fuer Schneesturm, Stromausfall und hungrige Nachbarn: Vorraete, Planen und Werkzeuge fuer das Fest nach dem Fest.",
    zone: "security_shelter",
    pos: [-23.8, 0, 30.2],
    yaw: (3 * Math.PI) / 4,
    accentHex: "#5FA88A",
    employeeId: "emp_prepper",
    employeeName: "Prepper-Ausruester",
    armorSetId: "set_doomsday_hazmat",
    featuredItemId: "item_adrenalin",
  },
];

/**
 * 5 Damira-Balanced Armor Sets (16-30% DR, hard global cap 40%, clear trade-offs).
 */
export const ARMOR_SETS: ArmorSetDef[] = [
  {
    id: "set_area51",
    name: "Hangar-51-Aufklaerer",
    shortName: "Hangar 51",
    shopId: "fs_area51",
    damageReductionPct: 20,
    moveSpeedPct: 4,
    maxHpBonus: 0,
    ppBonusPct: 0,
    elementResistLabel: "Elektro 35%",
    bonusDesc: "+4% Tempo, Elektro-Stagger -35%, Kettenblitz bei jedem 5. Kill.",
    shortDesc: "Leichte Sektor-51-Huelle mit Visier-Optik: flinkes Ausweichen im Chaos.",
    shopCost: 2600,
    accentHex: "#6EAED9",
  },
  {
    id: "set_crystal_cave",
    name: "Frostkristall-Gaenger",
    shortName: "Frostkristall",
    shopId: "fs_crystal_cave",
    damageReductionPct: 22,
    moveSpeedPct: 0,
    maxHpBonus: 0,
    ppBonusPct: 0,
    elementResistLabel: "Eis 45%",
    bonusDesc: "Frost-Shatter verlaengert Kombo-Timer +0.5 s (max +1.5 s).",
    shortDesc: "Gehaertete Kristall-Platten brechen Kaelte und Bisse im Schneesturm.",
    shopCost: 2600,
    accentHex: "#8AC4F2",
  },
  {
    id: "set_bank_vault",
    name: "Tresor-Brecher",
    shortName: "Tresor-Brecher",
    shopId: "fs_bank_vault",
    damageReductionPct: 30,
    moveSpeedPct: -12,
    maxHpBonus: 10,
    ppBonusPct: 8,
    elementResistLabel: "Stagger -50%",
    bonusDesc: "+10 Max-HP, +8% PP-Bonus (gedeckelt), -12% Tempo.",
    shortDesc: "Schwerer Stahlpanzer aus dem Goldhaus: frisst Treffer weg.",
    shopCost: 3400,
    accentHex: "#C9A66B",
  },
  {
    id: "set_terrakotta",
    name: "Tonkrieger-Waechter",
    shortName: "Tonkrieger",
    shopId: "fs_terracotta",
    damageReductionPct: 28,
    moveSpeedPct: -8,
    maxHpBonus: 0,
    ppBonusPct: 0,
    elementResistLabel: "Explosiv 25%",
    bonusDesc: "Schwerer Treffer gegen 3+ Ziele: naechste Glutwelle +50% (6 s CD).",
    shortDesc: "Antike Terrakotta-Schuppen mit robuster Schulterwehr gegen Horden.",
    shopCost: 3000,
    accentHex: "#FF7A1A",
  },
  {
    id: "set_doomsday_hazmat",
    name: "Krisenbunker-Dekon",
    shortName: "Dekon-Anzug",
    shopId: "fs_prepper",
    damageReductionPct: 16,
    moveSpeedPct: 0,
    maxHpBonus: 0,
    ppBonusPct: 0,
    elementResistLabel: "Bio 60% / Feuer 50%",
    bonusDesc: "Bio-Schutz 60%, Feuerschutz 50%, +10% Heilwirkung.",
    shortDesc: "Dichter Schutzanzug mit Filterhaube fuer Sperrzonen und Kaeltewellen.",
    shopCost: 2800,
    accentHex: "#5FA88A",
  },
];

/**
 * 5 Balanced Consumable Shop Items (Damira-tuned, global 8s CD, stack caps).
 */
export const CONSUMABLE_ITEMS: ConsumableItemDef[] = [
  {
    id: "item_adrenalin",
    name: "Adrenalin-Injektor",
    shortName: "Adrenalin",
    shopCost: 260,
    maxStack: 3,
    cooldownSec: 25,
    healHp: 35,
    speedBoostSec: 4,
    repairWeaponPct: 0,
    aoeFreezeRadius: 0,
    aoeShockRadius: 0,
    accentHex: "#5FA88A",
    desc: "+35 HP sofort & +20% Tempo fuer 4 s (CD 25 s).",
  },
  {
    id: "item_cryo_spray",
    name: "Kryo-Frostkanister",
    shortName: "Kryo-Spray",
    shopCost: 220,
    maxStack: 3,
    cooldownSec: 16,
    healHp: 0,
    speedBoostSec: 0,
    repairWeaponPct: 0,
    aoeFreezeRadius: 6.5,
    aoeShockRadius: 0,
    accentHex: "#8AC4F2",
    desc: "Friert Zombies im 6.5 m Radius ein (CD 16 s).",
  },
  {
    id: "item_volt_cell",
    name: "Sektor-51-Voltzelle",
    shortName: "Voltzelle",
    shopCost: 240,
    maxStack: 3,
    cooldownSec: 18,
    healHp: 0,
    speedBoostSec: 0,
    repairWeaponPct: 0,
    aoeFreezeRadius: 0,
    aoeShockRadius: 7.0,
    accentHex: "#6EAED9",
    desc: "Elektro-Stoss im 7 m Radius fuer 55 Schaden + Stun.",
  },
  {
    id: "item_gluehwein_thermos",
    name: "Festtags-Gluehwein-Thermos",
    shortName: "Thermos",
    shopCost: 160,
    maxStack: 4,
    cooldownSec: 12,
    healHp: 28,
    speedBoostSec: 0,
    repairWeaponPct: 0,
    aoeFreezeRadius: 0,
    aoeShockRadius: 0,
    accentHex: "#FF7A1A",
    desc: "Waermt auf und stellt +28 HP her (CD 12 s).",
  },
  {
    id: "item_repair_kit",
    name: "Feld-Reparaturset",
    shortName: "Reparatur",
    shopCost: 190,
    maxStack: 3,
    cooldownSec: 14,
    healHp: 0,
    speedBoostSec: 0,
    repairWeaponPct: 60,
    aoeFreezeRadius: 0,
    aoeShockRadius: 0,
    accentHex: "#C9A66B",
    desc: "Repariert die aktive Kombiwaffe um +60% Haltbarkeit.",
  },
];

/**
 * Verifies strict 1:1 Shop <-> Employee matching across all 5 Forbidden Shops.
 */
export function assertShopEmployeeOneToOne(): { ok: boolean; shops: number; employees: number; errors: string[] } {
  const errors: string[] = [];
  const shopIds = new Set<string>();
  const empIds = new Set<string>();
  const armorIds = new Set<string>();
  for (const s of FORBIDDEN_SHOPS) {
    if (shopIds.has(s.id)) errors.push("Duplicate shopId: " + s.id);
    if (empIds.has(s.employeeId)) errors.push("Duplicate employeeId: " + s.employeeId);
    if (armorIds.has(s.armorSetId)) errors.push("Duplicate armorSetId: " + s.armorSetId);
    shopIds.add(s.id);
    empIds.add(s.employeeId);
    armorIds.add(s.armorSetId);
    const setExists = ARMOR_SETS.some((a) => a.id === s.armorSetId && a.shopId === s.id);
    if (!setExists) errors.push("Armor set mismatch for shop: " + s.id);
  }
  if (shopIds.size !== empIds.size) {
    errors.push("Shop count != Employee count");
  }
  return { ok: errors.length === 0, shops: shopIds.size, employees: empIds.size, errors };
}

export class ForbiddenGearManager {
  public ownedArmorSets = new Set<ArmorSetId>();
  public equippedArmorSet: ArmorSetId | null = null;
  public consumableCounts: Record<ConsumableItemId, number> = {
    item_adrenalin: 1,
    item_cryo_spray: 1,
    item_volt_cell: 0,
    item_gluehwein_thermos: 2,
    item_repair_kit: 1,
  };
  public selectedQuickslotIdx = 0;
  public globalItemCooldown = 0;
  public itemCooldowns: Record<ConsumableItemId, number> = {
    item_adrenalin: 0,
    item_cryo_spray: 0,
    item_volt_cell: 0,
    item_gluehwein_thermos: 0,
    item_repair_kit: 0,
  };
  public activeSpeedBoostTimer = 0;

  public update(dt: number): void {
    if (this.globalItemCooldown > 0) this.globalItemCooldown = Math.max(0, this.globalItemCooldown - dt);
    if (this.activeSpeedBoostTimer > 0) this.activeSpeedBoostTimer = Math.max(0, this.activeSpeedBoostTimer - dt);
    for (const item of CONSUMABLE_ITEMS) {
      if (this.itemCooldowns[item.id] > 0) {
        this.itemCooldowns[item.id] = Math.max(0, this.itemCooldowns[item.id] - dt);
      }
    }
  }

  public getEquippedArmor(): ArmorSetDef | null {
    if (!this.equippedArmorSet) return null;
    return ARMOR_SETS.find((a) => a.id === this.equippedArmorSet) ?? null;
  }

  public getEffectiveDamageReductionPct(): number {
    const a = this.getEquippedArmor();
    if (!a) return 0;
    return Math.min(GLOBAL_DR_CAP_PCT, Math.max(0, a.damageReductionPct));
  }

  public getSpeedMultiplier(): number {
    const a = this.getEquippedArmor();
    let mult = 1.0 + (a ? a.moveSpeedPct / 100 : 0);
    if (this.activeSpeedBoostTimer > 0) mult *= 1.2;
    return mult;
  }

  public getSelectedQuickItem(): ConsumableItemDef {
    return CONSUMABLE_ITEMS[this.selectedQuickslotIdx % CONSUMABLE_ITEMS.length];
  }

  public cycleQuickslot(delta: number): ConsumableItemDef {
    const n = CONSUMABLE_ITEMS.length;
    this.selectedQuickslotIdx = ((this.selectedQuickslotIdx + delta) % n + n) % n;
    return this.getSelectedQuickItem();
  }

  public buyOrEquipArmor(id: ArmorSetId, getPP: () => number, spendPP: (cost: number) => boolean): { ok: boolean; msg: string } {
    const def = ARMOR_SETS.find((a) => a.id === id);
    if (!def) return { ok: false, msg: "Unbekanntes Set" };
    if (this.ownedArmorSets.has(id)) {
      this.equippedArmorSet = this.equippedArmorSet === id ? null : id;
      return {
        ok: true,
        msg: this.equippedArmorSet ? `${def.name} ausgeruestet (${def.damageReductionPct}% DR)` : `${def.name} abgelegt`,
      };
    }
    if (getPP() < def.shopCost || !spendPP(def.shopCost)) {
      return { ok: false, msg: `Nicht genug PP (${def.shopCost} PP benoetigt)` };
    }
    this.ownedArmorSets.add(id);
    this.equippedArmorSet = id;
    return { ok: true, msg: `${def.name} gekauft & ausgeruestet!` };
  }

  public unlockAllArmorSets(): void {
    for (const a of ARMOR_SETS) this.ownedArmorSets.add(a.id);
    if (!this.equippedArmorSet) this.equippedArmorSet = "set_bank_vault";
  }

  public buyConsumable(id: ConsumableItemId, getPP: () => number, spendPP: (cost: number) => boolean): { ok: boolean; msg: string } {
    const def = CONSUMABLE_ITEMS.find((i) => i.id === id);
    if (!def) return { ok: false, msg: "Unbekanntes Item" };
    const cur = this.consumableCounts[id] ?? 0;
    if (cur >= def.maxStack) return { ok: false, msg: `${def.shortName} bereits voll (${cur}/${def.maxStack})` };
    if (getPP() < def.shopCost || !spendPP(def.shopCost)) {
      return { ok: false, msg: `Nicht genug PP (${def.shopCost} PP)` };
    }
    this.consumableCounts[id] = cur + 1;
    return { ok: true, msg: `${def.name} gekauft (${cur + 1}/${def.maxStack})` };
  }

  public tryUseConsumable(id: ConsumableItemId): { ok: boolean; def?: ConsumableItemDef; reason?: string } {
    const def = CONSUMABLE_ITEMS.find((i) => i.id === id);
    if (!def) return { ok: false, reason: "Unbekannt" };
    const cur = this.consumableCounts[id] ?? 0;
    if (cur <= 0) return { ok: false, reason: `Kein ${def.shortName} mehr vorhanden` };
    if (this.globalItemCooldown > 0) return { ok: false, reason: `Item-Abklingzeit (${this.globalItemCooldown.toFixed(0)}s)` };
    if (this.itemCooldowns[id] > 0) return { ok: false, reason: `${def.shortName} bereit in ${this.itemCooldowns[id].toFixed(0)}s` };
    this.consumableCounts[id] = cur - 1;
    this.globalItemCooldown = GLOBAL_ITEM_COOLDOWN_SEC;
    this.itemCooldowns[id] = def.cooldownSec;
    if (def.speedBoostSec > 0) this.activeSpeedBoostTimer = Math.max(this.activeSpeedBoostTimer, def.speedBoostSec);
    return { ok: true, def };
  }

  public getNearbyShop(x: number, z: number, maxDist = 2.5): ForbiddenShopDef | null {
    for (const s of FORBIDDEN_SHOPS) {
      const dx = x - s.pos[0];
      const dz = z - s.pos[2];
      if (dx * dx + dz * dz <= maxDist * maxDist) return s;
    }
    return null;
  }
}
