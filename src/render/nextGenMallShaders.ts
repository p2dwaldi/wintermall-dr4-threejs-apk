import * as THREE from "three";

/**
 * Wave 26 (Luna Next-Gen Shader & Lighting Spec):
 * - Volumetric Skylight God-Rays (1 InstancedMesh DC, 0 texture reads, Fresnel soft edge, camera near-fade)
 * - Asynchronous Broken Neon Flicker & Red Emergency Exit Pulse (0 extra DCs, 0 extra lights, Zero-GC)
 * - Radial Wet-Center vs Matte-Rim Blood Roughness Map (HDR-PMREM specular contrast)
 */

export function createSkylightGodRayMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Color(0x8ac4f2) }, // Winternacht #8AC4F2 | Sturm #A9C5DF | Morgengrauen #F4BE8C
      uOpacity: { value: 0.15 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying float vCamDist;
      varying float vPhase;

      void main() {
        vUv = uv;
        vPhase = aPhase;
        mat4 instMat = modelMatrix * instanceMatrix;
        vec4 worldPos = instMat * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(instMat) * normal);
        vec3 toCam = cameraPosition - worldPos.xyz;
        vCamDist = length(toCam);
        vViewDir = toCam / max(vCamDist, 0.0001);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying float vCamDist;
      varying float vPhase;

      void main() {
        float fresnel = pow(abs(dot(normalize(vWorldNormal), normalize(vViewDir))), 2.4);
        float vertFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.70, vUv.y);
        float camFade = smoothstep(1.6, 5.5, vCamDist);
        float dust = 0.84 + 0.16 * sin(vUv.y * 16.0 - uTime * 0.55 + vPhase * 6.2831853);
        float alpha = fresnel * vertFade * camFade * dust * uOpacity;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });
}

export type FlickerMode = "broken_neon" | "exit_pulse" | "fluorescent_hum";

export interface FlickerTarget {
  mat: THREE.MeshStandardMaterial;
  bounceMat?: THREE.MeshBasicMaterial;
  mode: FlickerMode;
  seed: number;
  baseEmissive: number; // strictly <= 0.45
  baseBounceOpacity: number;
}

export function updateMallFlickers(targets: readonly FlickerTarget[], t: number): void {
  for (let i = 0; i < targets.length; i++) {
    const f = targets[i];
    let factor = 1.0;

    if (f.mode === "exit_pulse") {
      factor = 0.36 + 0.64 * (0.5 + 0.5 * Math.sin(t * 2.24 + f.seed));
    } else if (f.mode === "broken_neon") {
      const a = Math.sin(t * 13.7 + f.seed * 7.3);
      const b = Math.sin(t * 37.1 + f.seed * 2.9);
      const prod = a * b;
      if (prod > 0.78) factor = 0.12;
      else if (prod < -0.84) factor = 0.04;
      else factor = 0.92 + 0.08 * Math.sin(t * 53.0 + f.seed);
    } else {
      factor = 0.88 + 0.12 * Math.sin(t * 29.0 + f.seed * 5.1);
    }

    f.mat.emissiveIntensity = Math.min(0.45, f.baseEmissive * factor);
    if (f.bounceMat) f.bounceMat.opacity = f.baseBounceOpacity * factor;
  }
}

let cachedWetBloodRoughnessMap: THREE.CanvasTexture | null = null;

/**
 * Radial specular contrast roughnessMap for blood decals:
 * - Center (r < 0.65): glossy wet fresh crimson blood (roughness ~0.07 -> 18/255)
 * - Outer rim (r 0.65..1.0): dried crusted matte edge (roughness ~0.82 -> 210/255)
 */
export function getWetBloodRoughnessMap(): THREE.CanvasTexture {
  if (cachedWetBloodRoughnessMap) return cachedWetBloodRoughnessMap;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0.0, "rgb(18,18,18)");    // roughness 0.07 (wet mirror center)
  grad.addColorStop(0.58, "rgb(26,26,26)");   // roughness 0.10
  grad.addColorStop(0.74, "rgb(148,148,148)");// transition
  grad.addColorStop(1.0, "rgb(212,212,212)"); // roughness 0.83 (dried matte crust)
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedWetBloodRoughnessMap = tex;
  return tex;
}
