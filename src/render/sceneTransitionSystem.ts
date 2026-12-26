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
    fogDensity: 0.0135,
    exposure: 0.95,
    hemiSkyHex: 0x8ac4f2,
    hemiGroundHex: 0x2b3b52,
    hemiIntensity: 0.76,
    skylightHex: 0x9ecbff,
    skylightIntensity: 1.10,
    rimHex: 0x9cd4ff,
    rimStrength: 0.38,
    snowParkingCount: 180,
    snowAtriumCount: 35,
    windVx: -2.0,
    windVy: -3.0,
  },
  schneesturm: {
    id: "schneesturm",
    label: "Schneesturm",
    fogHex: 0x243245,
    fogDensity: 0.0235,
    exposure: 0.91,
    hemiSkyHex: 0xa8c6df,
    hemiGroundHex: 0x364457,
    hemiIntensity: 0.82,
    skylightHex: 0xb9d4eb,
    skylightIntensity: 0.90,
    rimHex: 0xcbe4fa,
    rimStrength: 0.42,
    snowParkingCount: 320,
    snowAtriumCount: 65,
    windVx: -5.2,
    windVy: -4.0,
  },
  morgengrauen: {
    id: "morgengrauen",
    label: "Morgengrauen",
    fogHex: 0x2b2732,
    fogDensity: 0.0105,
    exposure: 1.02,
    hemiSkyHex: 0xf0b98d,
    hemiGroundHex: 0x3a4b63,
    hemiIntensity: 0.88,
    skylightHex: 0xffcaa0,
    skylightIntensity: 1.25,
    rimHex: 0xffd1a3,
    rimStrength: 0.34,
    snowParkingCount: 65,
    snowAtriumCount: 15,
    windVx: -0.9,
    windVy: -1.8,
  },
};

export interface SceneLookdevPreset {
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
    fogHex: 0x161c28,
    fogDensity: 0.0082,
    exposure: 1.08,
    hemiSkyHex: 0x8aa8cc,
    hemiGroundHex: 0x3b2d24,
    hemiIntensity: 0.92,
    bannerAccent: "#C9A66B",
  },
  security_shelter: {
    id: "security_shelter",
    title: "SICHERHEITS-SCHUTZRAUM",
    subtitle: "UV-Schutz aktiv · Sicher zum Rasten & Speichern",
    fogHex: 0x1e1915,
    fogDensity: 0.0080,
    exposure: 1.00,
    hemiSkyHex: 0xffd18a,
    hemiGroundHex: 0x3e2a1b,
    hemiIntensity: 0.82,
    bannerAccent: "#4A8EF7",
  },
  food_court: {
    id: "food_court",
    title: "FESTIVE FOOD COURT",
    subtitle: "Warmes Kuechenlicht, umgekippte Tische, Rauch.",
    fogHex: 0x201815,
    fogDensity: 0.0096,
    exposure: 1.04,
    hemiSkyHex: 0xffc88a,
    hemiGroundHex: 0x3e2418,
    hemiIntensity: 0.88,
    bannerAccent: "#FF7A1A",
  },
  shops: {
    id: "shops",
    title: "SPERRZONEN-GALERIE",
    subtitle: "Sektor-Shops geoeffnet, Vorraete hinter Glas.",
    fogHex: 0x141b26,
    fogDensity: 0.0092,
    exposure: 1.05,
    hemiSkyHex: 0x9ac0e6,
    hemiGroundHex: 0x2d2420,
    hemiIntensity: 0.86,
    bannerAccent: "#6EAED9",
  },
  snow_parking: {
    id: "snow_parking",
    title: "VERSCHNEITER PARKPLATZ",
    subtitle: "Zugeschneite Ausfahrt, Sirenen im Schneesturm.",
    fogHex: 0x1b293d,
    fogDensity: 0.0115,
    exposure: 0.98,
    hemiSkyHex: 0x8ac4f2,
    hemiGroundHex: 0x1e2c3d,
    hemiIntensity: 0.84,
    bannerAccent: "#8AC4F2",
  },
  biohazard_bunker: {
    id: "biohazard_bunker",
    title: "BIO-CHECKPOINT & SCHNEEBUNKER",
    subtitle: "Quarantaene gebrochen, Vorraete unter Eis.",
    fogHex: 0x152224,
    fogDensity: 0.0128,
    exposure: 0.95,
    hemiSkyHex: 0x7cb0a6,
    hemiGroundHex: 0x1a2620,
    hemiIntensity: 0.78,
    bannerAccent: "#5FA88A",
  },
  staff_corridor: {
    id: "staff_corridor",
    title: "PERSONAL- & LIEFERGANG",
    subtitle: "Kaltes Neonlicht, Stahltueren — nur Personal.",
    fogHex: 0x172320,
    fogDensity: 0.0118,
    exposure: 0.94,
    hemiSkyHex: 0x7cb8a4,
    hemiGroundHex: 0x1e2524,
    hemiIntensity: 0.72,
    bannerAccent: "#8CC7B2",
  },
  loading_bay: {
    id: "loading_bay",
    title: "ANLIEFERUNG & LADERAMPE",
    subtitle: "Rolltor defekt, Paletten im Schneewind.",
    fogHex: 0x18212d,
    fogDensity: 0.0112,
    exposure: 0.96,
    hemiSkyHex: 0x86aac9,
    hemiGroundHex: 0x20262e,
    hemiIntensity: 0.78,
    bannerAccent: "#7CA7CC",
  },
  basement_garage: {
    id: "basement_garage",
    title: "TIEFGARAGE B1 & LAGER",
    subtitle: "Rotes Notlicht flackert, Motoren und Schatten.",
    fogHex: 0x1a1216,
    fogDensity: 0.0135,
    exposure: 0.88,
    hemiSkyHex: 0x8c444c,
    hemiGroundHex: 0x16181e,
    hemiIntensity: 0.62,
    bannerAccent: "#C82630",
  },
};

function zoneToPresetKey(zone: ZoneId): string {
  if (zone === "security_shelter") return "security_shelter";
  if (zone === "backhouse_corridor") return "staff_corridor";
  if (zone === "loading_dock") return "loading_bay";
  if (zone === "ug_garage" || zone === "ug_utility" || zone === "ug_warehouse" || zone === "ug_secret_stash") return "basement_garage";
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
  private lastBannerTime = -10;
  private readonly tmpFog = new THREE.Color();
  private readonly tmpSky = new THREE.Color();
  private readonly tmpGnd = new THREE.Color();
  private readonly tmpDir = new THREE.Color();

  public getWeatherPreset(): WeatherTimePreset {
    return WEATHER_TIME_PRESETS[this.weatherId];
  }

  public setWeatherPreset(id: WeatherTimePresetId): WeatherTimePreset {
    this.weatherId = id;
    return WEATHER_TIME_PRESETS[this.weatherId];
  }

  public cycleWeatherPreset(): WeatherTimePreset {
    const idx = WEATHER_TIME_ORDER.indexOf(this.weatherId);
    this.weatherId = WEATHER_TIME_ORDER[(idx + 1) % WEATHER_TIME_ORDER.length];
    return WEATHER_TIME_PRESETS[this.weatherId];
  }

  public update(
    dt: number,
    elapsedSec: number,
    zone: ZoneId,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    hemiLight: THREE.HemisphereLight | null,
    onBanner?: (title: string, subtitle: string, accent: string) => void,
    dirLight?: THREE.DirectionalLight | null
  ): void {
    const key = zoneToPresetKey(zone);
    const target = PRESETS[key] ?? PRESETS.atrium;
    const weather = WEATHER_TIME_PRESETS[this.weatherId];
    const isExteriorPreset = key === "snow_parking" || key === "biohazard_bunker" || key === "loading_bay";

    if (key !== this.currentPresetKey) {
      this.currentPresetKey = key;
      if (onBanner && elapsedSec - this.lastBannerTime >= 4.0) {
        this.lastBannerTime = elapsedSec;
        onBanner(target.title, target.subtitle, target.bannerAccent);
      }
    }

    const fogHex = isExteriorPreset ? weather.fogHex : target.fogHex;
    const fogDensity = isExteriorPreset ? weather.fogDensity : target.fogDensity;
    const exposure = isExteriorPreset ? weather.exposure : target.exposure;
    const hemiSkyHex = isExteriorPreset ? weather.hemiSkyHex : target.hemiSkyHex;
    const hemiGroundHex = isExteriorPreset ? weather.hemiGroundHex : target.hemiGroundHex;
    const hemiIntensity = isExteriorPreset ? weather.hemiIntensity : target.hemiIntensity;

    const alpha = 1 - Math.exp(-dt * 2.2);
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
    if (dirLight && (isExteriorPreset || key === "atrium")) {
      this.tmpDir.setHex(weather.skylightHex);
      dirLight.color.lerp(this.tmpDir, alpha);
      const targetInt = isExteriorPreset ? weather.skylightIntensity : weather.skylightIntensity * 0.92;
      dirLight.intensity += (targetInt - dirLight.intensity) * alpha;
    }
  }
}
