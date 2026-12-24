import * as THREE from "three";

/**
 * Generates a high-dynamic-range procedural equirectangular environment map
 * tailored for a 2-story circular indoor DR4 Christmas Mall:
 * - Cool winter twilight skylight dome at zenith
 * - Warm golden Christmas chandeliers & fairy light ring near horizon
 * - Festive crimson/emerald bounce accents
 * - Grounded dark warm terrazzo floor reflection below horizon
 */
export function createMallProceduralHDRI(renderer: THREE.WebGLRenderer): {
  envMap: THREE.Texture;
  dispose: () => void;
} {
  const width = 256;
  const height = 128;
  const data = new Float32Array(width * height * 4);

  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height; // 0 = top (zenith), 1 = bottom (nadir)
    const phi = v * Math.PI; // 0..PI
    const cosPhi = Math.cos(phi); // +1 zenith, -1 nadir
    const sinPhi = Math.sin(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = u * Math.PI * 2.0;

      let r = 0.08;
      let g = 0.08;
      let b = 0.11;

      if (cosPhi >= 0) {
        // Upper hemisphere: mall ceiling + circular glass skylight dome
        const zenithFactor = Math.pow(cosPhi, 1.35);
        // Cool winter dusk skylight at zenith (HDR peak ~3.8)
        r = 0.42 + zenithFactor * 1.45;
        g = 0.52 + zenithFactor * 1.85;
        b = 0.72 + zenithFactor * 2.65;

        // Structural dome ribs (subtle dark radial bands)
        const rib = Math.abs(Math.sin(theta * 6.0));
        if (rib < 0.07 && cosPhi > 0.25) {
          r *= 0.35;
          g *= 0.35;
          b *= 0.4;
        }

        // Warm golden mall chandelier ring around elevation 20..42 deg
        const ringBand = Math.exp(-Math.pow((cosPhi - 0.48) / 0.12, 2.0));
        const lampPulse = Math.pow(0.5 + 0.5 * Math.cos(theta * 8.0), 6.0);
        const lampIntensity = ringBand * (0.55 + lampPulse * 5.5);
        r += lampIntensity * 1.35;
        g += lampIntensity * 0.92;
        b += lampIntensity * 0.42;

        // Festive horizon glow (Christmas tree & shop neon warmth)
        const horizonBand = Math.exp(-Math.pow(cosPhi / 0.16, 2.0));
        const warmShop = 0.5 + 0.5 * Math.sin(theta * 5.0 + 0.4);
        const crimsonAccent = Math.pow(0.5 + 0.5 * Math.cos(theta * 3.0 - 0.7), 4.0);
        r += horizonBand * (1.25 * warmShop + 1.15 * crimsonAccent);
        g += horizonBand * (0.78 * warmShop + 0.22 * crimsonAccent);
        b += horizonBand * (0.34 * warmShop + 0.20 * crimsonAccent);
      } else {
        // Lower hemisphere: warm dark terrazzo floor bounce
        const floorFade = clamp01(-cosPhi);
        r = 0.28 * (1.0 - floorFade * 0.65) + 0.06;
        g = 0.22 * (1.0 - floorFade * 0.65) + 0.05;
        b = 0.18 * (1.0 - floorFade * 0.65) + 0.06;
      }

      // Subtle starlight / fairy-light specular highlights for crisp metallic reflections
      if (sinPhi > 0.4 && cosPhi > -0.05 && cosPhi < 0.35) {
        const spark = Math.pow(0.5 + 0.5 * Math.sin(theta * 24.0) * Math.cos(phi * 18.0), 16.0);
        r += spark * 2.8;
        g += spark * 2.1;
        b += spark * 1.1;
      }

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const hdrTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  hdrTex.colorSpace = THREE.LinearSRGBColorSpace;
  hdrTex.minFilter = THREE.LinearFilter;
  hdrTex.magFilter = THREE.LinearFilter;
  hdrTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(hdrTex);

  hdrTex.dispose();
  pmrem.dispose();

  return {
    envMap: envRT.texture,
    dispose: () => envRT.dispose()
  };
}
