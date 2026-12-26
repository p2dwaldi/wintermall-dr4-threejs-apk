import * as THREE from "three";
import { createObsidianMirrorRuneTexture } from "../world/proceduralTextures";
import { applyFresnelRim } from "../render/fresnelRim";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { WeatherTimePresetId } from "../render/sceneTransitionSystem";

export type SafehouseStationId =
  | "rest_bed"
  | "gear_locker"
  | "radio_desk"
  | "coffee_lounge"
  | "finja_altar";

export interface SafehouseStationSpec {
  id: SafehouseStationId;
  label: string;
  prompt: string;
  pos: [number, number, number];
  rotY: number;
  glbUrl: string;
  scale: number;
  floor: "EG" | "UG";
}

export const SAFEHOUSE_STATIONS: readonly SafehouseStationSpec[] = [
  {
    id: "rest_bed",
    label: "Rast-Liege",
    prompt: "[Bestätigen] Rast-Liege: Vollheilung, Wetter/Zeit wechseln & Speichern",
    pos: [-31.2, 0, 28.4],
    rotY: Math.PI * 0.25,
    glbUrl: "./models/props/safehouse_rest_bed.glb",
    scale: 1.0,
    floor: "EG",
  },
  {
    id: "gear_locker",
    label: "Ausrüstungs-Spind & Waffenwand",
    prompt: "[Bestätigen] Ausrüstungs-Spind: Rüstungssets öffnen",
    pos: [-29.8, 0, 32.8],
    rotY: -Math.PI * 0.75,
    glbUrl: "./models/props/safehouse_gear_locker_wall.glb",
    scale: 1.0,
    floor: "EG",
  },
  {
    id: "radio_desk",
    label: "Taktik-Funk & CCTV-Pult",
    prompt: "[Bestätigen] Taktik-Funk: Aktives Mall-/Aussen-Event anpingen",
    pos: [-26.2, 0, 23.6],
    rotY: Math.PI * 0.75,
    glbUrl: "./models/props/safehouse_tactical_radio_desk.glb",
    scale: 1.0,
    floor: "EG",
  },
  {
    id: "coffee_lounge",
    label: "Kaffee- & Glühwein-Lounge",
    prompt: "[Bestätigen] Kaffee- & Glühwein-Lounge: Buff «Aufgewärmt» (+15% Tempo, +25 HP)",
    pos: [-28.8, 0, 26.0],
    rotY: Math.PI * 0.25,
    glbUrl: "./models/props/safehouse_coffee_lounge.glb",
    scale: 1.0,
    floor: "EG",
  },
  {
    id: "finja_altar",
    label: "Altar der letzten Quittung",
    prompt: "[Bestätigen] Altar der letzten Quittung untersuchen",
    pos: [-50.5, -5.5, 11.2],
    rotY: Math.PI * 1.25,
    glbUrl: "./models/props/prop_finja_easter_egg.glb",
    scale: 1.0,
    floor: "UG",
  },
];

export interface SafehouseInteractOutcome {
  handled: boolean;
  stationId?: SafehouseStationId;
  fullHeal?: boolean;
  healDelta?: number;
  cycleWeather?: boolean;
  triggerAutosave?: boolean;
  openArmorTab?: boolean;
  pingActiveEvent?: boolean;
  ppDelta?: number;
  medalId?: string;
  toast?: string;
  violetWhisper?: string;
}

/**
 * Wave 15B: Dying-Light Interactive Player Quarters (security_shelter)
 * + Finja Secret «Altar der letzten Quittung» Easter Egg (ug_utility NW niche).
 * Performance: 0 extra PointLights, 0 transmission, em <= 0.44, 100% Zero-GC per-frame.
 */
export class SafehouseSystem {
  public readonly shelterGroup = new THREE.Group();
  public readonly easterEggGroup = new THREE.Group();
  public loadedPropCount = 0;
  public finjaAltarDiscovered = false;

  // Zero-GC active buff timers
  public warmedUpTimer = 0;
  public shadowSightTimer = 0;

  private readonly _loader = new GLTFLoader();
  public readonly ready: Promise<void>;

  constructor() {
    this.shelterGroup.name = "wave15b_dying_light_safehouse";
    this.easterEggGroup.name = "wave15b_finja_easter_egg";
    this.buildLunaSafehouseLookdev();
    this.buildFinjaAltarAmbientGlow();
    this.ready = this.loadAllProps();
  }

  private makeSoftGlowTexture(rgbaInner: string, rgbaOuter: string): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, rgbaInner);
    g.addColorStop(0.55, rgbaOuter);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildLunaSafehouseLookdev(): void {
    // 1. Subtle Blue UV-Protection Threshold Tube & Floor Strip at security_shelter entrance (-20.2, 20.2)
    const uvTubeMat = new THREE.MeshStandardMaterial({
      color: 0x5c95ff,
      roughness: 0.24,
      metalness: 0.05,
      emissive: new THREE.Color(0x4285f4),
      emissiveIntensity: 0.44,
    });
    const uvTube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 4.6, 8), uvTubeMat);
    uvTube.rotation.z = Math.PI / 2;
    uvTube.rotation.y = Math.PI * 0.25;
    uvTube.position.set(-20.2, 3.65, 20.2);
    this.shelterGroup.add(uvTube);

    const uvFloorMat = new THREE.MeshBasicMaterial({
      color: 0x4285f4,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const uvFloorStrip = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.35), uvFloorMat);
    uvFloorStrip.rotation.x = -Math.PI / 2;
    uvFloorStrip.rotation.z = -Math.PI * 0.25;
    uvFloorStrip.position.set(-20.2, 0.04, 20.2);
    this.shelterGroup.add(uvFloorStrip);

    // 2. Warm 2600K Safehouse Overhead Lamp & Fake-Bounce Floor Pool (0 PointLights!)
    const warmLampMat = new THREE.MeshStandardMaterial({
      color: 0xffe1a8,
      roughness: 0.28,
      metalness: 0.05,
      emissive: new THREE.Color(0xffb85c),
      emissiveIntensity: 0.42,
    });
    const warmLamp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.36), warmLampMat);
    warmLamp.rotation.y = Math.PI * 0.25;
    warmLamp.position.set(-28.6, 6.95, 27.6);
    this.shelterGroup.add(warmLamp);

    const warmBounceMat = new THREE.MeshBasicMaterial({
      map: this.makeSoftGlowTexture("rgba(255,184,92,0.52)", "rgba(255,160,64,0.16)"),
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const warmBounce = new THREE.Mesh(new THREE.CircleGeometry(5.8, 24), warmBounceMat);
    warmBounce.rotation.x = -Math.PI / 2;
    warmBounce.position.set(-28.6, 0.035, 27.6);
    this.shelterGroup.add(warmBounce);
  }

  private buildFinjaAltarAmbientGlow(): void {
    // Luna Wave-16 Spec: AdditiveBlending Front-Fill Decal Pair (0 PointLights, warm candle amber + muted sacral violet)
    const floorPoolMat = new THREE.MeshBasicMaterial({
      map: this.makeSoftGlowTexture("rgba(242,172,82,0.95)", "rgba(232,155,66,0.28)"),
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const floorPool = new THREE.Mesh(new THREE.CircleGeometry(2.25, 20), floorPoolMat);
    floorPool.rotation.x = -Math.PI / 2;
    floorPool.position.set(-49.85, -5.46, 11.85);
    this.easterEggGroup.add(floorPool);

    const wallHaloMat = new THREE.MeshBasicMaterial({
      map: this.makeSoftGlowTexture("rgba(155,196,240,0.95)", "rgba(136,96,174,0.30)"),
      transparent: true,
      opacity: 0.19,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wallHalo = new THREE.Mesh(new THREE.CircleGeometry(1.75, 18), wallHaloMat);
    wallHalo.position.set(-50.85, -4.45, 10.85);
    wallHalo.rotation.y = Math.PI * 0.25;
    this.easterEggGroup.add(wallHalo);
  }

  private async loadAllProps(): Promise<void> {
    const loadOne = (spec: SafehouseStationSpec) =>
      new Promise<void>((resolve) => {
        this._loader.load(
          spec.glbUrl,
          (gltf) => {
            const root = gltf.scene;
            root.traverse((obj) => {
              const mesh = obj as THREE.Mesh;
              if (!mesh.isMesh) return;
              mesh.castShadow = false;
              mesh.receiveShadow = true;
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const std = m as THREE.MeshStandardMaterial;
                if (std && std.isMeshStandardMaterial) {
                  if (spec.id === "finja_altar") {
                    const mn = (std.name + " " + mesh.name).toLowerCase();
                    const isMirror = mn.includes("mirror") || mn.includes("obsidian") || mn.includes("glass") || std.metalness > 0.45 || std.roughness < 0.35;
                    if (isMirror) {
                      std.color.setHex(0x0e131d);
                      std.roughness = 0.09;
                      std.metalness = 0.84;
                      std.envMapIntensity = 1.55;
                      std.emissive.setHex(0xffffff);
                      std.emissiveMap = createObsidianMirrorRuneTexture(256);
                      std.emissiveIntensity = 0.40;
                    } else {
                      std.envMapIntensity = 1.15;
                      if (std.emissiveIntensity > 0.40) std.emissiveIntensity = 0.40;
                    }
                    applyFresnelRim(std, 0x9bc6f5, 0.36);
                  } else {
                    if (std.emissiveIntensity > 0.45) std.emissiveIntensity = 0.44;
                    if (std.envMapIntensity !== undefined) std.envMapIntensity = 0.85;
                  }
                }
              }
            });
            root.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
            root.rotation.y = spec.rotY;
            root.scale.setScalar(spec.scale);
            if (spec.floor === "UG") {
              this.easterEggGroup.add(root);
            } else {
              this.shelterGroup.add(root);
            }
            this.loadedPropCount++;
            resolve();
          },
          undefined,
          () => resolve()
        );
      });
    await Promise.all(SAFEHOUSE_STATIONS.map(loadOne));
  }

  public update(dt: number): void {
    if (this.warmedUpTimer > 0) this.warmedUpTimer = Math.max(0, this.warmedUpTimer - dt);
    if (this.shadowSightTimer > 0) this.shadowSightTimer = Math.max(0, this.shadowSightTimer - dt);
  }

  public getSpeedMultiplier(): number {
    return this.warmedUpTimer > 0 ? 1.15 : 1.0;
  }

  public getDamageMultiplier(): number {
    return this.shadowSightTimer > 0 ? 1.20 : 1.0;
  }

  public findNearestStation(playerPos: THREE.Vector3, maxDist = 2.5): SafehouseStationSpec | null {
    const isUg = playerPos.y < -2.2;
    let best: SafehouseStationSpec | null = null;
    let bestD2 = maxDist * maxDist;
    for (let i = 0; i < SAFEHOUSE_STATIONS.length; i++) {
      const s = SAFEHOUSE_STATIONS[i];
      if ((s.floor === "UG") !== isUg) continue;
      if (!isUg && Math.abs(playerPos.y - s.pos[1]) > 1.8) continue;
      const dx = playerPos.x - s.pos[0];
      const dz = playerPos.z - s.pos[2];
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = s;
      }
    }
    return best;
  }

  public getProximityPrompt(playerPos: THREE.Vector3): string | null {
    const st = this.findNearestStation(playerPos, 2.5);
    return st ? st.prompt : null;
  }

  public tryInteract(
    playerPos: THREE.Vector3,
    _unused?: (id: WeatherTimePresetId) => string
  ): SafehouseInteractOutcome {
    const st = this.findNearestStation(playerPos, 2.5);
    if (!st) return { handled: false };

    if (st.id === "rest_bed") {
      return {
        handled: true,
        stationId: "rest_bed",
        fullHeal: true,
        cycleWeather: true,
        triggerAutosave: true,
        toast: "Gerastet! 100% HP · Wetter/Tageszeit gewechselt & gespeichert",
      };
    }
    if (st.id === "gear_locker") {
      return {
        handled: true,
        stationId: "gear_locker",
        openArmorTab: true,
        toast: "Ausrüstungs-Spind geöffnet — Rüstungssets bereit",
      };
    }
    if (st.id === "radio_desk") {
      return {
        handled: true,
        stationId: "radio_desk",
        pingActiveEvent: true,
      };
    }
    if (st.id === "coffee_lounge") {
      this.warmedUpTimer = 60.0;
      return {
        handled: true,
        stationId: "coffee_lounge",
        healDelta: 25,
        toast: "Heisser Glühwein & Kaffee: «Aufgewärmt» (+15% Sprint-Tempo · +25 HP · 60 s)",
      };
    }
    // Finja Secret Easter Egg: Altar der letzten Quittung
    const firstTime = !this.finjaAltarDiscovered;
    this.finjaAltarDiscovered = true;
    this.shadowSightTimer = 60.0;
    return {
      handled: true,
      stationId: "finja_altar",
      ppDelta: firstTime ? 2500 : 0,
      medalId: firstTime ? "FINJA_TRUTH_SEEKER" : undefined,
      violetWhisper: "FINJA FLÜSTERT: «Was du kaufst, besitzt dich.»",
      toast: firstTime
        ? "+2'500 PP «Wahrheitssucher» · Buff «Schattenblick» (+20% Schaden · 60 s)!"
        : "Altar der letzten Quittung · «Schattenblick» (+20% Schaden · 60 s) erneuert!",
    };
  }
}
