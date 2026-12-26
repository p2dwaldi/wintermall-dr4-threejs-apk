import * as THREE from "three";
import type { ZoneId } from "../types";

export type WeatherTimePresetId = "winternacht" | "schneesturm" | "morgengrauen";

export interface WeatherTimePreset {
  id: WeatherTimePresetId;
  label: string;
  fogHex: number;
  fogDensity: number;
  exposure: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  skylightHex: number;
  skylightIntensity: number;
  rimHex: number;
  rimStrength: number;
  snowParkingCount: number;
  snowAtriumCount: number;
  windVx: number;
  windVy: number;
  skyZenith: number;
  skyMid: number;
  skyHorizon: number;
  skySunRim: number;
  skySunDir: [number, number, number];
  skySunGlow: number;
  skyStars: number;
  skyCloudBand: number;
}

export const WEATHER_TIME_ORDER: readonly WeatherTimePresetId[] = [
  "winternacht",
  "schneesturm",
  "morgengrauen",
];

export const WEATHER_TIME_PRESETS: Record<WeatherTimePresetId, WeatherTimePreset> = {
  winternacht: {
    id: "winternacht",
    label: "Winternacht",
    fogHex: 0x101b2d,
    fogDensity: 0.0132,
    exposure: 0.95,
    hemiSkyHex: 0x8ac4f2,
    hemiGroundHex: 0x26364d,
    hemiIntensity: 0.74,
    skylightHex: 0x9ecbff,
    skylightIntensity: 1.08,
    rimHex: 0x9cd4ff,
    rimStrength: 0.38,
    snowParkingCount: 180,
    snowAtriumCount: 35,
    windVx: -2.0,
    windVy: -3.0,
    skyZenith: 0x091124,
    skyMid: 0x101e38,
    skyHorizon: 0x1c2d4a,
    skySunRim: 0x3a5b82,
    skySunDir: [-0.35, 0.42, -0.84],
    skySunGlow: 0.34,
    skyStars: 0.55,
    skyCloudBand: 0.10,
  },
  schneesturm: {
    id: "schneesturm",
    label: "Schneesturm",
    fogHex: 0x243245,
    fogDensity: 0.0230,
    exposure: 0.91,
    hemiSkyHex: 0xa8c6df,
    hemiGroundHex: 0x344254,
    hemiIntensity: 0.80,
    skylightHex: 0xb9d4eb,
    skylightIntensity: 0.88,
    rimHex: 0xcbe4fa,
    rimStrength: 0.42,
    snowParkingCount: 320,
    snowAtriumCount: 65,
    windVx: -5.2,
    windVy: -4.0,
    skyZenith: 0x1e2736,
    skyMid: 0x2b3748,
    skyHorizon: 0x3a4759,
    skySunRim: 0x4e5e73,
    skySunDir: [0.10, 0.55, -0.83],
    skySunGlow: 0.08,
    skyStars: 0.0,
    skyCloudBand: 0.42,
  },
  morgengrauen: {
    id: "morgengrauen",
    label: "Morgengrauen",
    fogHex: 0x282534,
    fogDensity: 0.0102,
    exposure: 1.01,
    hemiSkyHex: 0xf0b98d,
    hemiGroundHex: 0x354863,
    hemiIntensity: 0.86,
    skylightHex: 0xffcaa0,
    skylightIntensity: 1.26,
    rimHex: 0xffd1a3,
    rimStrength: 0.35,
    snowParkingCount: 0,
    snowAtriumCount: 0,
    windVx: -0.9,
    windVy: -1.8,
    skyZenith: 0x182342,
    skyMid: 0x4e3d5c,
    skyHorizon: 0xd98a54,
    skySunRim: 0xf2ba7e,
    skySunDir: [0.48, 0.14, 0.86],
    skySunGlow: 0.42,
    skyStars: 0.0, // Strict: ZERO stars at dawn!
    skyCloudBand: 0.18,
  },
};


export const WAVE22_ZONE_LOOKDEV = {
  // Wave 35 Horror-Director Cinematic Contrast: 32-38% lower flat ambient fill, deeper moody fog, dramatic light pools + tactical flashlight!
  atrium:           { exposure: 0.91, fogHex: 0x0A0F1A, fogDensity: 0.0112, hemiSky: 0x4E7AA8, hemiGround: 0x141110, hemiInt: 0.25, keyHex: 0xE8C496, keyInt: 1.14, rimHex: 0x9ABCE0, rimStr: 0.34 },
  food_court:       { exposure: 0.89, fogHex: 0x130D0B, fogDensity: 0.0132, hemiSky: 0xC48B4A, hemiGround: 0x16100C, hemiInt: 0.27, keyHex: 0xEEB870, keyInt: 1.12, rimHex: 0xE88B3C, rimStr: 0.32 },
  gallery:          { exposure: 0.91, fogHex: 0x0C121E, fogDensity: 0.0112, hemiSky: 0x5880AC, hemiGround: 0x141212, hemiInt: 0.25, keyHex: 0xDEC09C, keyInt: 1.06, rimHex: 0x84B6DF, rimStr: 0.34 },
  forbidden_shop:   { exposure: 0.87, fogHex: 0x0B0F18, fogDensity: 0.0175, hemiSky: 0x50769A, hemiGround: 0x120F12, hemiInt: 0.23, keyHex: 0xD2AC82, keyInt: 0.98, rimHex: 0xC48A28, rimStr: 0.36 },
  security_shelter: { exposure: 0.91, fogHex: 0x14100D, fogDensity: 0.0108, hemiSky: 0xCCA068, hemiGround: 0x1A1410, hemiInt: 0.33, keyHex: 0xE8BC80, keyInt: 1.06, rimHex: 0xE5A254, rimStr: 0.28 },
  staff_corridor:   { exposure: 0.86, fogHex: 0x0B1211, fogDensity: 0.0215, hemiSky: 0x50786C, hemiGround: 0x101414, hemiInt: 0.23, keyHex: 0x92B8AC, keyInt: 0.86, rimHex: 0x6AA894, rimStr: 0.36 },
  loading_bay:      { exposure: 0.87, fogHex: 0x0D1420, fogDensity: 0.0190, hemiSky: 0x587A9C, hemiGround: 0x12161E, hemiInt: 0.24, keyHex: 0x96B2CC, keyInt: 0.90, rimHex: 0x7CA6CA, rimStr: 0.36 },
  ug_basement:      { exposure: 0.88, fogHex: 0x12090D, fogDensity: 0.0245, hemiSky: 0x6E2A30, hemiGround: 0x100E12, hemiInt: 0.22, keyHex: 0x9E4B50, keyInt: 0.68, rimHex: 0xD43038, rimStr: 0.42 },
  biohazard_bunker: { exposure: 0.86, fogHex: 0x11100A, fogDensity: 0.0235, hemiSky: 0x8A6C2E, hemiGround: 0x10120E, hemiInt: 0.23, keyHex: 0xBE9648, keyInt: 0.82, rimHex: 0xC89432, rimStr: 0.40 },
  parking_night:    { exposure: 0.90, fogHex: 0x0B1322, fogDensity: 0.0140, hemiSky: 0x5E92C4, hemiGround: 0x182232, hemiInt: 0.42, keyHex: 0x8AB8EC, keyInt: 1.14, rimHex: 0x86BCEB, rimStr: 0.34 },
  parking_storm:    { exposure: 0.88, fogHex: 0x192434, fogDensity: 0.0235, hemiSky: 0x7E9DB8, hemiGround: 0x222C3A, hemiInt: 0.48, keyHex: 0x9EBBD4, keyInt: 0.94, rimHex: 0xB2CEE6, rimStr: 0.38 },
  parking_dawn:     { exposure: 0.94, fogHex: 0x1E1B28, fogDensity: 0.0110, hemiSky: 0xC89874, hemiGround: 0x243246, hemiInt: 0.54, keyHex: 0xE6B48C, keyInt: 1.24, rimHex: 0xE6B892, rimStr: 0.32 },
} as const;

export interface SceneLookdevPreset {
  keyHex?: number;
  keyInt?: number;
  id: string;
  title: string;
  subtitle: string;
  fogHex: number;
  fogDensity: number;
  exposure: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  bannerAccent: string;
}

const PRESETS: Record<string, SceneLookdevPreset> = {
  atrium: {
    id: "atrium",
    title: "WINTERMALL ATRIUM",
    subtitle: "Festbeleuchtung flackert, Christbaum unter Strom.",
    fogHex: WAVE22_ZONE_LOOKDEV.atrium.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.atrium.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.atrium.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.atrium.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.atrium.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.atrium.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.atrium.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.atrium.keyInt,
    bannerAccent: "#C9A66B",
  },
  security_shelter: {
    id: "security_shelter",
    title: "SICHERHEITS-SCHUTZRAUM",
    subtitle: "UV-Schutz aktiv · Sicher zum Rasten & Speichern",
    fogHex: WAVE22_ZONE_LOOKDEV.security_shelter.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.security_shelter.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.security_shelter.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.security_shelter.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.security_shelter.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.security_shelter.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.security_shelter.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.security_shelter.keyInt,
    bannerAccent: "#4A8EF7",
  },
  food_court: {
    id: "food_court",
    title: "FESTIVE FOOD COURT",
    subtitle: "Warmes Küchenlicht, umgekippte Tische, Rauch.",
    fogHex: WAVE22_ZONE_LOOKDEV.food_court.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.food_court.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.food_court.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.food_court.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.food_court.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.food_court.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.food_court.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.food_court.keyInt,
    bannerAccent: "#FF7A1A",
  },
  shops: {
    id: "shops",
    title: "SPERRZONEN-GALERIE",
    subtitle: "Sektor-Shops geoeffnet, Vorraete hinter Glas.",
    fogHex: WAVE22_ZONE_LOOKDEV.gallery.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.gallery.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.gallery.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.gallery.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.gallery.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.gallery.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.gallery.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.gallery.keyInt,
    bannerAccent: "#6EAED9",
  },
  snow_parking: {
    id: "snow_parking",
    title: "VERSCHNEITER PARKPLATZ",
    subtitle: "Zugeschneite Ausfahrt, Sirenen im Schneesturm.",
    fogHex: WAVE22_ZONE_LOOKDEV.parking_night.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.parking_night.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.parking_night.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.parking_night.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.parking_night.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.parking_night.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.parking_night.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.parking_night.keyInt,
    bannerAccent: "#8AC4F2",
  },
  biohazard_bunker: {
    id: "biohazard_bunker",
    title: "BIO-CHECKPOINT & SCHNEEBUNKER",
    subtitle: "Quarantaene gebrochen, Vorraete unter Eis.",
    fogHex: WAVE22_ZONE_LOOKDEV.biohazard_bunker.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.biohazard_bunker.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.biohazard_bunker.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.biohazard_bunker.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.biohazard_bunker.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.biohazard_bunker.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.biohazard_bunker.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.biohazard_bunker.keyInt,
    bannerAccent: "#5FA88A",
  },
  staff_corridor: {
    id: "staff_corridor",
    title: "PERSONAL- & LIEFERGANG",
    subtitle: "Kaltes Neonlicht, Stahltueren — nur Personal.",
    fogHex: WAVE22_ZONE_LOOKDEV.staff_corridor.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.staff_corridor.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.staff_corridor.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.staff_corridor.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.staff_corridor.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.staff_corridor.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.staff_corridor.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.staff_corridor.keyInt,
    bannerAccent: "#8CC7B2",
  },
  loading_bay: {
    id: "loading_bay",
    title: "ANLIEFERUNG & LADERAMPE",
    subtitle: "Rolltor defekt, Paletten im Schneewind.",
    fogHex: WAVE22_ZONE_LOOKDEV.loading_bay.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.loading_bay.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.loading_bay.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.loading_bay.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.loading_bay.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.loading_bay.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.loading_bay.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.loading_bay.keyInt,
    bannerAccent: "#7CA7CC",
  },
  basement_garage: {
    id: "basement_garage",
    title: "TIEFGARAGE B1 & LAGER",
    subtitle: "Rotes Notlicht flackert, Motoren und Schatten.",
    fogHex: WAVE22_ZONE_LOOKDEV.ug_basement.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.ug_basement.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.ug_basement.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.ug_basement.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.ug_basement.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.ug_basement.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.ug_basement.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.ug_basement.keyInt,
    bannerAccent: "#C82630",
  },
  basement_utility: {
    id: "basement_utility",
    title: "UG TECHNIK-KELLER",
    subtitle: "Wartungsgänge, Rohre & verborgene Nischen.",
    fogHex: WAVE22_ZONE_LOOKDEV.ug_basement.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.ug_basement.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.ug_basement.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.ug_basement.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.ug_basement.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.ug_basement.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.ug_basement.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.ug_basement.keyInt,
    bannerAccent: "#D4A024",
  },
  basement_warehouse: {
    id: "basement_warehouse",
    title: "UG LAGERHALLE & HOCHREGALE",
    subtitle: "Paletten, Schwerlastregale & halb offene Rolltore.",
    fogHex: WAVE22_ZONE_LOOKDEV.ug_basement.fogHex,
    fogDensity: WAVE22_ZONE_LOOKDEV.ug_basement.fogDensity,
    exposure: WAVE22_ZONE_LOOKDEV.ug_basement.exposure,
    hemiSkyHex: WAVE22_ZONE_LOOKDEV.ug_basement.hemiSky,
    hemiGroundHex: WAVE22_ZONE_LOOKDEV.ug_basement.hemiGround,
    hemiIntensity: WAVE22_ZONE_LOOKDEV.ug_basement.hemiInt,
    keyHex: WAVE22_ZONE_LOOKDEV.ug_basement.keyHex,
    keyInt: WAVE22_ZONE_LOOKDEV.ug_basement.keyInt,
    bannerAccent: "#D47A24",
  }};

const SKY_VERTEX_SHADER = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uSunRim;
uniform vec3 uSunDir;
uniform float uSunGlow;
uniform float uStars;
uniform float uCloudBand;
uniform float uTime;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);

  // 3-Stop Vertical Gradient: Horizon -> Mid -> Zenith (never pitch black!)
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
  col = mix(col, uZenith, smoothstep(0.20, 0.78, h));

  // Warm Horizon Band / Sunrise or Moon Halo
  float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
  float rimBand = pow(1.0 - h, 5.0) * (0.45 + 0.55 * pow(sunDot, 2.0));
  col = mix(col, uSunRim, clamp(rimBand * 0.75, 0.0, 0.75));
  col += uSunRim * (pow(sunDot, 28.0) * 0.55 + pow(sunDot, 5.0) * 0.22) * uSunGlow;

  // Subtle Storm/Cloud Band (100% procedural, 0 Loops)
  float band = sin(d.x * 5.0 + uTime * 0.04) * cos(d.z * 4.2 - uTime * 0.03);
  col += (uHorizon - uZenith) * band * 0.08 * uCloudBand * smoothstep(0.02, 0.55, h);

  // Subtle Stars only in Winternacht (uStars == 0.0 at dawn!)
  if (uStars > 0.01 && h > 0.18) {
    vec2 cell = floor((d.xz / (h + 0.35)) * 95.0);
    float rnd = hash21(cell);
    float star = step(0.992, rnd) * smoothstep(0.18, 0.55, h);
    col += vec3(0.75, 0.85, 1.0) * star * uStars * (0.65 + 0.35 * sin(uTime * 1.8 + rnd * 40.0));
  }

  // Wave 18: Below-horizon lower hemisphere blends into cool shadowed winter snowfield (never flat peach-yellow!)
  if (d.y < 0.0) {
    vec3 snowGround = mix(vec3(0.14, 0.18, 0.25), vec3(0.28, 0.33, 0.42), clamp(uSunGlow, 0.0, 1.0));
    col = mix(col, snowGround, smoothstep(0.0, -0.06, d.y));
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * Luna Wave-16: 360° Winter Alpine Ridge & Pine Tree Silhouette Ring (1 Draw Call, 288 Tris, fog: true).
 */
export function buildAlpineSilhouetteRing(): THREE.Mesh {
  const bands = [
    { r: 158, segs: 48, minH: 18, maxH: 46, baseCol: new THREE.Color(0x141d2e), tipCol: new THREE.Color(0x6e88a8), pine: false },
    { r: 122, segs: 96, minH: 7, maxH: 17, baseCol: new THREE.Color(0x0e191e), tipCol: new THREE.Color(0x2b434a), pine: true },
  ];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  let vOff = 0;

  for (const b of bands) {
    for (let i = 0; i <= b.segs; i++) {
      const a = (i / b.segs) * Math.PI * 2;
      const x = Math.cos(a) * b.r;
      const z = Math.sin(a) * b.r;
      const n = b.pine
        ? (i % 2 === 0 ? 0.25 : 0.72 + 0.28 * Math.abs(Math.sin(a * 13.0)))
        : 0.45 + 0.30 * Math.sin(a * 3.0) + 0.18 * Math.cos(a * 7.0 + 1.1) + 0.12 * Math.sin(a * 13.0);
      const h = b.minH + (b.maxH - b.minH) * Math.max(0, Math.min(1, n));
      pos.push(x, -2.0, z, x, h, z);
      col.push(b.baseCol.r, b.baseCol.g, b.baseCol.b, b.tipCol.r, b.tipCol.g, b.tipCol.b);
      if (i < b.segs) {
        const k = vOff + i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    vOff += (b.segs + 1) * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({ vertexColors: true, fog: true, side: THREE.DoubleSide })
  );
  mesh.name = "wave16_alpine_silhouette_ring";
  mesh.position.set(-14, 0, 32);
  mesh.frustumCulled = false;
  return mesh;
}

function zoneToPresetKey(zone: ZoneId): string {
  if (zone === "security_shelter") return "security_shelter";
  if (zone === "backhouse_corridor") return "staff_corridor";
  if (zone === "loading_dock") return "loading_bay";
  if (zone === "ug_utility") return "basement_utility";
  if (zone === "ug_warehouse" || zone === "ug_secret_stash") return "basement_warehouse";
  if (zone === "ug_garage") return "basement_garage";
  if (zone === "food_court") return "food_court";
  if (zone === "parking_lot" || zone === "holiday_market" || zone === "film_backlot") return "snow_parking";
  if (
    zone === "biohazard_checkpoint" ||
    zone === "doomsday_bunker" ||
    zone === "radar_armored_convoy" ||
    zone === "ferris_wheel_ruin"
  ) {
    return "biohazard_bunker";
  }
  if (zone === "shopping_gallery" || zone === "santa_plaza" || zone === "medieval_wing") {
    return "shops";
  }
  return "atrium";
}

export class SceneTransitionSystem {
  private currentPresetKey = "atrium";
  private weatherId: WeatherTimePresetId = "winternacht";
  private readonly tmpFog = new THREE.Color();
  private readonly tmpSky = new THREE.Color();
  private readonly tmpGnd = new THREE.Color();
  private readonly tmpDir = new THREE.Color();
  private readonly tmpZenith = new THREE.Color();
  private readonly tmpMid = new THREE.Color();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpSunRim = new THREE.Color();
  private readonly tmpSunDir = new THREE.Vector3();

  public skyDome: THREE.Mesh | null = null;
  public alpineRing: THREE.Mesh | null = null;
  private skyUniforms: {
    uZenith: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunRim: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunGlow: { value: number };
    uStars: { value: number };
    uCloudBand: { value: number };
    uTime: { value: number };
  } | null = null;

  public attachAtmosphere(scene: THREE.Scene): void {
    if (this.skyDome) return;
    const p = WEATHER_TIME_PRESETS[this.weatherId];
    this.skyUniforms = {
      uZenith: { value: new THREE.Color(p.skyZenith) },
      uMid: { value: new THREE.Color(p.skyMid) },
      uHorizon: { value: new THREE.Color(p.skyHorizon) },
      uSunRim: { value: new THREE.Color(p.skySunRim) },
      uSunDir: { value: new THREE.Vector3(...p.skySunDir).normalize() },
      uSunGlow: { value: p.skySunGlow },
      uStars: { value: p.skyStars },
      uCloudBand: { value: p.skyCloudBand },
      uTime: { value: 0 },
    };
    const skyGeo = new THREE.SphereGeometry(180, 16, 10);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.name = "wave16_procedural_sky_dome";
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    scene.add(this.skyDome);

    this.alpineRing = buildAlpineSilhouetteRing();
    scene.add(this.alpineRing);

    // Let procedural sky dome render behind everything instead of flat dark background!
    scene.background = null;
  }

  public getWeatherPreset(): WeatherTimePreset {
    return WEATHER_TIME_PRESETS[this.weatherId];
  }

  public setWeatherPreset(id: WeatherTimePresetId, snapSky = true): WeatherTimePreset {
    this.weatherId = id;
    const p = WEATHER_TIME_PRESETS[this.weatherId];
    if (snapSky && this.skyUniforms) {
      this.skyUniforms.uZenith.value.setHex(p.skyZenith);
      this.skyUniforms.uMid.value.setHex(p.skyMid);
      this.skyUniforms.uHorizon.value.setHex(p.skyHorizon);
      this.skyUniforms.uSunRim.value.setHex(p.skySunRim);
      this.skyUniforms.uSunDir.value.set(p.skySunDir[0], p.skySunDir[1], p.skySunDir[2]).normalize();
      this.skyUniforms.uSunGlow.value = p.skySunGlow;
      this.skyUniforms.uStars.value = p.skyStars;
      this.skyUniforms.uCloudBand.value = p.skyCloudBand;
    }
    return p;
  }

  public cycleWeatherPreset(): WeatherTimePreset {
    const idx = WEATHER_TIME_ORDER.indexOf(this.weatherId);
    return this.setWeatherPreset(WEATHER_TIME_ORDER[(idx + 1) % WEATHER_TIME_ORDER.length], false);
  }

  public update(
    dt: number,
    elapsedSec: number,
    zone: ZoneId,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    hemiLight: THREE.HemisphereLight | null,
    onBanner?: (title: string, subtitle: string, accent: string) => void,
    dirLight?: THREE.DirectionalLight | null,
    camera?: THREE.Camera | null,
    activeShop?: { id: string; title: string; subtitle: string; floor: string; accentHex: string } | null
  ): void {
    const key = zoneToPresetKey(zone);
    const target = PRESETS[key] ?? PRESETS.atrium;
    const weather = WEATHER_TIME_PRESETS[this.weatherId];
    const isExteriorPreset = key === "snow_parking" || key === "biohazard_bunker" || key === "loading_bay";

    // Wave 33 (Nora Fix #2): Instant zone/shop banner update for ALL 6 walkable shops + UG + Exterior + Atrium!
    const dynamicSubtitle = activeShop
      ? activeShop.subtitle
      : key === "snow_parking"
        ? weather.id === "morgengrauen"
          ? "Klare Morgenluft über dem Parkplatz."
          : weather.id === "winternacht"
            ? "Eisige Winternacht auf dem verschneiten Parkplatz."
            : "Zugeschneite Ausfahrt, Sirenen im Schneesturm."
        : target.subtitle;
    const dynamicTitle = activeShop
      ? `${activeShop.title} · ${activeShop.floor}`
      : key === "snow_parking" && weather.id === "morgengrauen"
        ? "PARKPLATZ · MORGENGRAUEN"
        : target.title;
    const dynamicAccent = activeShop ? activeShop.accentHex : target.bannerAccent;
    const bannerKey = activeShop
      ? `shop:${activeShop.id}`
      : key === "snow_parking"
        ? `${key}:${weather.id}`
        : key;
    if (bannerKey !== this.currentPresetKey) {
      this.currentPresetKey = bannerKey;
      if (onBanner) {
        onBanner(dynamicTitle, dynamicSubtitle, dynamicAccent);
      }
    }

    const fogHex = isExteriorPreset ? weather.fogHex : target.fogHex;
    const fogDensity = isExteriorPreset ? weather.fogDensity : target.fogDensity;
    const exposure = isExteriorPreset ? weather.exposure : target.exposure;
    const hemiSkyHex = isExteriorPreset ? weather.hemiSkyHex : target.hemiSkyHex;
    const hemiGroundHex = isExteriorPreset ? weather.hemiGroundHex : target.hemiGroundHex;
    const hemiIntensity = isExteriorPreset ? weather.hemiIntensity : target.hemiIntensity;

    const alpha = 1 - Math.exp(-3.6 * dt);
    if (scene.fog && scene.fog instanceof THREE.FogExp2) {
      this.tmpFog.setHex(fogHex);
      scene.fog.color.lerp(this.tmpFog, alpha);
      scene.fog.density += (fogDensity - scene.fog.density) * alpha;
    }
    renderer.toneMappingExposure += (exposure - renderer.toneMappingExposure) * alpha;
    if (hemiLight) {
      this.tmpSky.setHex(hemiSkyHex);
      this.tmpGnd.setHex(hemiGroundHex);
      hemiLight.color.lerp(this.tmpSky, alpha);
      hemiLight.groundColor.lerp(this.tmpGnd, alpha);
      hemiLight.intensity += (hemiIntensity - hemiLight.intensity) * alpha;
    }
    if (dirLight) {
      const targetKeyHex = isExteriorPreset ? weather.skylightHex : (target.keyHex ?? weather.skylightHex);
      const targetKeyInt = isExteriorPreset ? weather.skylightIntensity : (target.keyInt ?? weather.skylightIntensity * 0.92);
      this.tmpDir.setHex(targetKeyHex);
      dirLight.color.lerp(this.tmpDir, alpha);
      dirLight.intensity += (targetKeyInt - dirLight.intensity) * alpha;
    }

    // Wave 16: Zero-GC Sky Dome & Alpine Ring update
    if (this.skyDome && this.skyUniforms) {
      if (camera) {
        this.skyDome.position.copy(camera.position);
      }
      this.skyDome.visible = key !== "basement_garage" && key !== "basement_utility" && key !== "basement_warehouse";
      this.skyUniforms.uTime.value = elapsedSec;
      this.tmpZenith.setHex(weather.skyZenith);
      this.tmpMid.setHex(weather.skyMid);
      this.tmpHorizon.setHex(weather.skyHorizon);
      this.tmpSunRim.setHex(weather.skySunRim);
      this.tmpSunDir.set(weather.skySunDir[0], weather.skySunDir[1], weather.skySunDir[2]).normalize();

      this.skyUniforms.uZenith.value.lerp(this.tmpZenith, alpha);
      this.skyUniforms.uMid.value.lerp(this.tmpMid, alpha);
      this.skyUniforms.uHorizon.value.lerp(this.tmpHorizon, alpha);
      this.skyUniforms.uSunRim.value.lerp(this.tmpSunRim, alpha);
      this.skyUniforms.uSunDir.value.lerp(this.tmpSunDir, alpha).normalize();
      this.skyUniforms.uSunGlow.value += (weather.skySunGlow - this.skyUniforms.uSunGlow.value) * alpha;
      if (weather.id === "morgengrauen" || weather.skyStars <= 0.0) {
        this.skyUniforms.uStars.value = 0.0;
      } else {
        this.skyUniforms.uStars.value += (weather.skyStars - this.skyUniforms.uStars.value) * alpha;
      }
      this.skyUniforms.uCloudBand.value += (weather.skyCloudBand - this.skyUniforms.uCloudBand.value) * alpha;
    }
    if (this.alpineRing) {
      this.alpineRing.visible = isExteriorPreset || key === "atrium";
    }
  }
}
