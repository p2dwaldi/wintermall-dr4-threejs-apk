import * as THREE from "three";

/**
 * GameDev-AI Fresnel Rim Lighting Hook (WebGL 2 mobile-safe)
 * Adds crisp winter-skylight or crimson-boss silhouette separation in dark mall corners.
 */
export function applyFresnelRim(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  colorHex = 0x8ac4f2,
  intensity = 0.55,
  power = 2.6
): void {
  const prevCompile = mat.onBeforeCompile;
  const col = new THREE.Color(colorHex);
  mat.customProgramCacheKey = () => `fresnel_rim_v2_${colorHex.toString(16)}_${intensity.toFixed(2)}_${power.toFixed(1)}`;

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);

    shader.uniforms.uRimColor = { value: col };
    shader.uniforms.uRimIntensity = { value: intensity };
    shader.uniforms.uRimPower = { value: power };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimIntensity;
        uniform float uRimPower;`
      )
      .replace(
        "#include <dithering_fragment>",
        `{
          vec3 rimN = normalize(normal);
          vec3 rimV = normalize(vViewPosition);
          float rim = pow(1.0 - clamp(dot(rimN, rimV), 0.0, 1.0), uRimPower);
          gl_FragColor.rgb += uRimColor * rim * uRimIntensity;
        }
        #include <dithering_fragment>`
      );
  };
  mat.needsUpdate = true;
}
