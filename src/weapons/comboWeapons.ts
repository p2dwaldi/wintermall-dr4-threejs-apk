import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { WeaponDef } from "../types";
import { VolumetricFireEmitter } from "../vfx/volumetricFireVFX";
import { ensureUV2, getPBRTextures } from "../world/proceduralTextures";

/**
 * 20 DR4-Style Brand-Free Combo Weapons (Flammenschwert = Hero Weapon #1)
 */
export const COMBO_WEAPONS: WeaponDef[] = [
  {
    id: "flammenschwert",
    name: "Flammenschwert",
    category: "elemental",
    damage: 48,
    heavyDamage: 92,
    range: 3.1,
    arcDeg: 135,
    cooldown: 0.34,
    maxDurability: 140,
    element: "fire",
    color: 0xd9481e,
    accentColor: 0xffa62b,
    length: 1.45,
    description: "Breitschwert mit Propangas-Brenner — entzündet Horden sofort."
  },
  {
    id: "frost_halberd",
    name: "Kryo-Hellebarde",
    category: "elemental",
    damage: 49,
    heavyDamage: 96,
    range: 3.4,
    arcDeg: 145,
    cooldown: 0.40,
    maxDurability: 120,
    element: "ice",
    color: 0x3b8ec2,
    accentColor: 0x99ebff,
    length: 1.65,
    description: "Flüssigstickstoff-Klinge friert Zombies knallhart ein."
  },
  {
    id: "tesla_axe",
    name: "Blitz-Spaltaxt",
    category: "elemental",
    damage: 52,
    heavyDamage: 98,
    range: 2.9,
    arcDeg: 125,
    cooldown: 0.42,
    maxDurability: 115,
    element: "electric",
    color: 0x385796,
    accentColor: 0x70d6ff,
    length: 1.35,
    description: "Autobatterie + Feuerwehraxt für Kettenblitze."
  },
  {
    id: "candy_chainsaw",
    name: "Zuckerstangen-Säge",
    category: "bladed",
    damage: 56,
    heavyDamage: 108,
    range: 2.8,
    arcDeg: 115,
    cooldown: 0.38,
    maxDurability: 100,
    element: "none",
    color: 0xd62839,
    accentColor: 0xf7f7f7,
    length: 1.3,
    description: "Doppel-Kettensäge im Weihnachts-Look."
  },
  {
    id: "sledge_grenade",
    name: "Spreng-Vorschlaghammer",
    category: "explosive",
    damage: 64,
    heavyDamage: 130,
    range: 3.0,
    arcDeg: 140,
    cooldown: 0.51,
    maxDurability: 90,
    element: "explosive",
    color: 0x4a4e57,
    accentColor: 0xff5926,
    length: 1.38,
    description: "Schwerer Hammer mit Knallkapsel-Aufschlag."
  },
  {
    id: "plasma_katana",
    name: "Glüh-Katana",
    category: "bladed",
    damage: 46,
    heavyDamage: 88,
    range: 3.0,
    arcDeg: 130,
    cooldown: 0.32,
    maxDurability: 110,
    element: "fire",
    color: 0x262930,
    accentColor: 0xff6b2b,
    length: 1.4,
    description: "Rasend schnelle erhitzte Stahlklinge."
  },
  {
    id: "frost_gloves",
    name: "Eisbrecher-Fäuste",
    category: "elemental",
    damage: 38,
    heavyDamage: 74,
    range: 2.3,
    arcDeg: 110,
    cooldown: 0.24,
    maxDurability: 130,
    element: "ice",
    color: 0x4a90b8,
    accentColor: 0xbaf2ff,
    length: 0.72,
    description: "Schockfrost-Boxhandschuhe für schnelle Serien."
  },
  {
    id: "shock_bat",
    name: "Hochspannungs-Schläger",
    category: "improvised",
    damage: 40,
    heavyDamage: 78,
    range: 2.7,
    arcDeg: 120,
    cooldown: 0.30,
    maxDurability: 125,
    element: "electric",
    color: 0x8f6239,
    accentColor: 0xffe66d,
    length: 1.15,
    description: "Alu-Schläger mit Kupferwickel und Schockspule."
  },
  {
    id: "holiday_wreath_saw",
    name: "Kranz-Kreissäge",
    category: "bladed",
    damage: 50,
    heavyDamage: 94,
    range: 2.9,
    arcDeg: 145,
    cooldown: 0.36,
    maxDurability: 105,
    element: "none",
    color: 0x2b6e3e,
    accentColor: 0xd9383a,
    length: 1.25,
    description: "Festlicher Tannen-Kranz mit rotierendem Sägeblatt."
  },
  {
    id: "medieval_greatsword",
    name: "Schwarzer Zweihänder",
    category: "heavy",
    damage: 62,
    heavyDamage: 122,
    range: 3.5,
    arcDeg: 155,
    cooldown: 0.50,
    maxDurability: 150,
    element: "none",
    color: 0x333740,
    accentColor: 0xc29b4a,
    length: 1.72,
    description: "Massives Ausstellungs-Breitschwert aus dem Mittelalter-Flügel."
  },
  {
    id: "napalm_mace",
    name: "Brand-Morgenstern",
    category: "heavy",
    damage: 58,
    heavyDamage: 112,
    range: 2.9,
    arcDeg: 130,
    cooldown: 0.48,
    maxDurability: 110,
    element: "fire",
    color: 0x5c3a28,
    accentColor: 0xff7722,
    length: 1.3,
    description: "Stachelkeule mit brennendem Öl-Behälter."
  },
  {
    id: "blizzard_staff",
    name: "Wintersturm-Stab",
    category: "elemental",
    damage: 45,
    heavyDamage: 96,
    range: 3.3,
    arcDeg: 150,
    cooldown: 0.38,
    maxDurability: 120,
    element: "ice",
    color: 0x5c7ea3,
    accentColor: 0x80e5ff,
    length: 1.6,
    description: "Zerstäubt Eiskristalle im weiten Bogen."
  },
  {
    id: "volt_spear",
    name: "Lichtbogen-Lanze",
    category: "elemental",
    damage: 47,
    heavyDamage: 90,
    range: 3.6,
    arcDeg: 100,
    cooldown: 0.34,
    maxDurability: 115,
    element: "electric",
    color: 0x3f4c6b,
    accentColor: 0x55d6ff,
    length: 1.75,
    description: "Lange Stosslanze mit Überspannungs-Spitze."
  },
  {
    id: "firework_club",
    name: "Silvester-Raketenkeule",
    category: "explosive",
    damage: 54,
    heavyDamage: 118,
    range: 2.8,
    arcDeg: 135,
    cooldown: 0.44,
    maxDurability: 85,
    element: "explosive",
    color: 0xc22b38,
    accentColor: 0xffd166,
    length: 1.22,
    description: "Gebündelte Feuerwerkskörper am Eisenrohr."
  },
  {
    id: "butcher_cleaver",
    name: "Food-Court-Beil",
    category: "bladed",
    damage: 42,
    heavyDamage: 80,
    range: 2.5,
    arcDeg: 115,
    cooldown: 0.26,
    maxDurability: 130,
    element: "none",
    color: 0x9aa4b0,
    accentColor: 0x703425,
    length: 0.95,
    description: "Schweres Küchenbeil für schnelle Treffer."
  },
  {
    id: "riot_baton_shock",
    name: "Security-Schockstock",
    category: "improvised",
    damage: 39,
    heavyDamage: 76,
    range: 2.5,
    arcDeg: 110,
    cooldown: 0.25,
    maxDurability: 145,
    element: "electric",
    color: 0x22252b,
    accentColor: 0x4deeea,
    length: 0.98,
    description: "Verstärkter Wachdienst-Tonfa mit Elektroschocker."
  },
  {
    id: "ornament_flail",
    name: "Christbaumkugel-Flegel",
    category: "explosive",
    damage: 51,
    heavyDamage: 104,
    range: 3.1,
    arcDeg: 145,
    cooldown: 0.43,
    maxDurability: 95,
    element: "explosive",
    color: 0xd4a437,
    accentColor: 0xe63946,
    length: 1.32,
    description: "Stahlkette mit explosiver Deko-Kugel."
  },
  {
    id: "rebar_maul",
    name: "Beton-Brecher",
    category: "heavy",
    damage: 72,
    heavyDamage: 138,
    range: 3.1,
    arcDeg: 130,
    cooldown: 0.54,
    maxDurability: 140,
    element: "none",
    color: 0x6e7378,
    accentColor: 0x994a2b,
    length: 1.48,
    description: "Armierungseisen mit massivem Betonblock."
  },
  {
    id: "thermite_scythe",
    name: "Thermit-Sense",
    category: "elemental",
    damage: 55,
    heavyDamage: 110,
    range: 3.4,
    arcDeg: 160,
    cooldown: 0.41,
    maxDurability: 105,
    element: "fire",
    color: 0x3b3533,
    accentColor: 0xff5400,
    length: 1.68,
    description: "Weitschwingende Sense mit Weissglut-Schneide."
  },
  {
    id: "cryo_hammer",
    name: "Gletscher-Hammer",
    category: "heavy",
    damage: 60,
    heavyDamage: 124,
    range: 3.0,
    arcDeg: 140,
    cooldown: 0.50,
    maxDurability: 120,
    element: "ice",
    color: 0x4f6d8a,
    accentColor: 0x7ae7ff,
    length: 1.42,
    description: "Schockgefrier-Vorschlaghammer gegen Bosse."
  }
];

/**
 * Builds a grounded PBR 3D weapon mesh for Hank's right-hand socket.
 */

const HERO_WEAPON_URLS: Record<string, string> = {
  flammenschwert: "./models/flammenschwert.glb",
  candy_chainsaw: "./models/weapons/candy_chainsaw.glb",
  tesla_axe: "./models/weapons/tesla_axe.glb",
  frost_halberd: "./models/weapons/frost_halberd.glb",
  plasma_katana: "./models/weapons/plasma_katana.glb",
  sledge_grenade: "./models/weapons/sledge_grenade.glb",
  volt_spear: "./models/weapons/volt_spear.glb",
};

const heroWeaponTemplates = new Map<string, THREE.Group>();
const weaponLoader = new GLTFLoader();

function loadHeroWeapon(id: string, url: string): Promise<THREE.Group | null> {
  return new Promise((resolve) => {
    weaponLoader.load(
      url,
      (gltf) => {
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            ensureUV2(m.geometry);
          }
        });
        heroWeaponTemplates.set(id, gltf.scene);
        resolve(gltf.scene);
      },
      undefined,
      () => resolve(null)
    );
  });
}

const heroWeaponPromises: Record<string, Promise<THREE.Group | null>> = {};
for (const [id, url] of Object.entries(HERO_WEAPON_URLS)) {
  heroWeaponPromises[id] = loadHeroWeapon(id, url);
}

export const heroWeaponsReady: Promise<number> = Promise.all(Object.values(heroWeaponPromises)).then(
  (list) => list.filter(Boolean).length
);

export function getLoadedHeroWeaponCount(): number {
  return heroWeaponTemplates.size;
}

export function updateWeaponVFX(weaponGroup: THREE.Group | null, elapsed: number, swingSpeed = 0): void {
  if (!weaponGroup) return;
  const emitter = weaponGroup.userData.volumetricFire as VolumetricFireEmitter | undefined;
  if (emitter) {
    emitter.update(elapsed, swingSpeed, 1.15 + swingSpeed * 0.45);
  }
}

/**
 * Builds a grounded PBR 3D weapon mesh for Hank's right-hand socket,
 * with sculpted Blender GLB + Volumetric GPU Particle Fire & Smoke on Flammenschwert & fire combos.
 */
export function buildWeaponMesh(weapon: WeaponDef): THREE.Group {
  const g = new THREE.Group();

  const attachFireEmitter = (yStart: number, bladeHeight: number, isHero: boolean) => {
    const fire = new VolumetricFireEmitter({
      width: isHero ? 0.30 : 0.24,
      height: bladeHeight,
      withLight: isHero,
      lightIntensity: isHero ? 3.4 : 0,
      coreColor: 0xffcc33,
      midColor: 0xff6a00,
      outerColor: 0xcc1a00,
    });
    fire.group.position.set(0, yStart, 0);
    fire.group.userData.owned = true;
    g.add(fire.group);
    g.userData.volumetricFire = fire;
  };

  if (weapon.id in HERO_WEAPON_URLS) {
    const holder = new THREE.Group();
    g.add(holder);
    const mountSculpted = (tpl: THREE.Group) => {
      while (holder.children.length > 0) holder.remove(holder.children[0]);
      holder.add(tpl.clone(true));
    };
    const cached = heroWeaponTemplates.get(weapon.id);
    if (cached) {
      mountSculpted(cached);
    } else {
      const fallback = new THREE.Mesh(
        ensureUV2(new THREE.BoxGeometry(0.085, Math.min(1.3, weapon.length * 0.85), 0.025)),
        new THREE.MeshStandardMaterial({ color: weapon.color, metalness: 0.86, roughness: 0.3 })
      );
      fallback.userData.owned = true;
      fallback.position.y = 0.65;
      holder.add(fallback);
      void heroWeaponPromises[weapon.id].then((tpl) => {
        if (tpl) mountSculpted(tpl);
      });
    }
    if (weapon.id === "flammenschwert") {
      attachFireEmitter(0.22, 1.18, true);
    } else if (weapon.element === "fire" || weapon.element === "explosive") {
      attachFireEmitter(0.32, Math.max(0.75, weapon.length * 0.68), false);
    }
    return g;
  }

  const metalTex = getPBRTextures("gunmetal", 1, 1);
  const woodTex = getPBRTextures("darkWood", 1, 1);

  const handleMat = new THREE.MeshStandardMaterial({
    map: woodTex.map,
    normalMap: woodTex.normalMap,
    roughnessMap: woodTex.roughnessMap,
    aoMap: woodTex.aoMap,
    color: 0x5c3c24,
    roughness: 0.85,
    metalness: 0.12,
    envMapIntensity: 1.0
  });

  const bladeMat = new THREE.MeshStandardMaterial({
    map: metalTex.map,
    normalMap: metalTex.normalMap,
    roughnessMap: metalTex.roughnessMap,
    aoMap: metalTex.aoMap,
    color: weapon.color,
    roughness: 0.32,
    metalness: 0.86,
    envMapIntensity: 1.55
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: weapon.accentColor,
    emissive: weapon.element !== "none" ? weapon.accentColor : 0x000000,
    emissiveIntensity: weapon.element !== "none" ? 2.4 : 0.0,
    roughness: 0.25,
    metalness: 0.55,
    envMapIntensity: 1.4
  });

  const handleLen = Math.min(0.45, weapon.length * 0.34);
  const bladeLen = weapon.length - handleLen;

  const handle = new THREE.Mesh(ensureUV2(new THREE.CylinderGeometry(0.032, 0.036, handleLen, 8)), handleMat);
  handle.position.y = handleLen * 0.35;
  g.add(handle);

  const guard = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.22, 0.045, 0.07)), bladeMat);
  guard.position.y = handleLen * 0.85;
  g.add(guard);

  if (weapon.category === "heavy" || weapon.category === "explosive") {
    const shaft = new THREE.Mesh(ensureUV2(new THREE.CylinderGeometry(0.028, 0.03, bladeLen * 0.78, 8)), bladeMat);
    shaft.position.y = handleLen * 0.85 + bladeLen * 0.39;
    g.add(shaft);

    const head = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.26, 0.22, 0.36)), bladeMat);
    head.position.y = handleLen * 0.85 + bladeLen * 0.82;
    g.add(head);

    const coreGeo = ensureUV2(new THREE.CylinderGeometry(0.09, 0.09, 0.39, 10));
    coreGeo.rotateX(Math.PI / 2);
    const core = new THREE.Mesh(coreGeo, accentMat);
    core.position.y = handleLen * 0.85 + bladeLen * 0.82;
    g.add(core);
  } else {
    const blade = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.095, bladeLen, 0.026)), bladeMat);
    blade.position.y = handleLen * 0.85 + bladeLen * 0.5;
    g.add(blade);

    const edge = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.028, bladeLen * 0.94, 0.038)), accentMat);
    edge.position.set(0.048, handleLen * 0.85 + bladeLen * 0.5, 0);
    g.add(edge);
  }

  if (weapon.element === "fire" || weapon.element === "explosive") {
    attachFireEmitter(handleLen * 0.85, Math.max(0.75, bladeLen * 0.95), false);
  }

  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.userData.owned = true;
  });
  return g;
}
