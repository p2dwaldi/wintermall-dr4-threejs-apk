import * as THREE from "three";

/**
 * Crimson-Desert-Style Steep Parallax Occlusion Mapping (SPOM) + Micro-Contact Shadows
 * + Optional World-Space Wet/Dry Terrazzo Roughness Modulation (0.15 wet vs 0.62 dry).
 * Zero extra render targets, zero extra texture samplers, grazing-angle & distance fade
 * for rock-solid 60 FPS on Galaxy S23 Ultra.
 */
export function applySPOMRelief(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  heightScale = 0.032,
  steps = 6,
  isMobile = false,
  worldWetDryRoughness = false
): void {
  const effSteps = isMobile ? Math.min(3, steps) : steps;
  const fadeNear = isMobile ? 8.0 : 14.0;
  const fadeFar = isMobile ? 18.0 : 34.0;
  const prevCompile = mat.onBeforeCompile;
  mat.customProgramCacheKey = () =>
    `spom_v4_${heightScale.toFixed(3)}_${effSteps}_${isMobile ? "m" : "d"}_${worldWetDryRoughness ? "wd" : "std"}`;

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);

    shader.uniforms.uSpomScale = { value: heightScale };
    shader.uniforms.uSpomSteps = { value: effSteps };
    shader.uniforms.uSpomFadeNear = { value: fadeNear };
    shader.uniforms.uSpomFadeFar = { value: fadeFar };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vSpomViewDir;
        varying float vSpomDist;
        ${worldWetDryRoughness ? "varying vec3 vWetWorldPos;" : ""}`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vSpomViewDir = -mvPosition.xyz;
        vSpomDist = length(mvPosition.xyz);
        ${worldWetDryRoughness ? "vWetWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;" : ""}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uSpomScale;
        uniform float uSpomSteps;
        uniform float uSpomFadeNear;
        uniform float uSpomFadeFar;
        varying vec3 vSpomViewDir;
        varying float vSpomDist;
        ${worldWetDryRoughness ? "varying vec3 vWetWorldPos;" : ""}
        float spomSelfShadow = 1.0;`
      )
      .replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
          vec2 spomUv = vMapUv;
          float distFade = 1.0 - smoothstep(uSpomFadeNear, uSpomFadeFar, vSpomDist);
          #ifdef USE_AOMAP
            if (distFade > 0.02) {
              vec3 V = normalize(vSpomViewDir);
              vec3 N = normalize(vNormal);
              float ndotv = clamp(abs(dot(N, V)), 0.18, 1.0);
              float angleFade = smoothstep(0.18, 0.55, ndotv);
              float effScale = uSpomScale * distFade * angleFade;

              // Tangent-space view approximation from screen derivatives (works on any UV mesh!)
              vec3 dPosX = dFdx(-vSpomViewDir);
              vec3 dPosY = dFdy(-vSpomViewDir);
              vec2 dUvX = dFdx(spomUv);
              vec2 dUvY = dFdy(spomUv);
              vec3 T = normalize(dPosX * dUvY.y - dPosY * dUvX.y + vec3(1e-5));
              vec3 B = normalize(-dPosX * dUvY.x + dPosY * dUvX.x + vec3(1e-5));
              vec2 viewTS = vec2(dot(V, T), dot(V, B)) / max(ndotv, 0.35);
              vec2 deltaUv = clamp(viewTS * effScale, vec2(-0.045), vec2(0.045)) / uSpomSteps;

              float layerDepth = 1.0 / uSpomSteps;
              float curLayer = 0.0;
              vec2 curUv = spomUv;
              float h = 1.0 - texture2D(aoMap, curUv).r;
              for (int i = 0; i < 8; i++) {
                if (float(i) >= uSpomSteps || curLayer >= h) break;
                curUv -= deltaUv;
                h = 1.0 - texture2D(aoMap, curUv).r;
                curLayer += layerDepth;
              }
              vec2 prevUv = curUv + deltaUv;
              float afterD = h - curLayer;
              float beforeD = (1.0 - texture2D(aoMap, prevUv).r) - curLayer + layerDepth;
              float weight = clamp(afterD / (afterD - beforeD + 1e-4), 0.0, 1.0);
              spomUv = mix(curUv, prevUv, weight);

              // Micro contact-shadow darkening in deep grout/brick recesses
              float hCenter = texture2D(aoMap, spomUv).r;
              float hLight = texture2D(aoMap, spomUv + vec2(0.004, 0.004)).r;
              spomSelfShadow = mix(1.0, clamp(1.0 - max(0.0, hLight - hCenter) * 1.45, 0.62, 1.0), distFade);
            }
          #endif
          vec4 sampledDiffuseColor = texture2D(map, spomUv);
          diffuseColor *= sampledDiffuseColor;
          diffuseColor.rgb *= spomSelfShadow;
        #endif`
      );

    if (worldWetDryRoughness) {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        {
          // Low-frequency world-space wet/dry roughness modulation (0.15 glossy melted snow/blood vs 0.62 dry tiles)
          float w1 = sin(vWetWorldPos.x * 0.19 + cos(vWetWorldPos.z * 0.17) * 1.4);
          float w2 = cos(vWetWorldPos.z * 0.23 - sin(vWetWorldPos.x * 0.21) * 1.2);
          float w3 = sin((vWetWorldPos.x + vWetWorldPos.z) * 0.11);
          float wetRaw = (w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.5 + 0.5;
          float atriumWet = smoothstep(17.5, 4.0, length(vWetWorldPos.xz)) * 0.30;
          float foodWet = smoothstep(14.5, 3.0, length(vWetWorldPos.xz - vec2(-38.0, 0.0))) * 0.25;
          float wetMask = smoothstep(0.42, 0.72, wetRaw + atriumWet + foodWet);
          float tileVar = clamp(roughnessFactor, 0.35, 1.0);
          roughnessFactor = clamp(mix(0.62, 0.15, wetMask) * (0.85 + 0.30 * tileVar), 0.14, 0.72);
        }`
      );
    }
  };
  mat.needsUpdate = true;
}
