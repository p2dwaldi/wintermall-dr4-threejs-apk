import * as THREE from "three";

/**
 * Dramatic Dead Rising 4 Winter Night-Mall procedural equirectangular HDRI:
 * - Deep winter night-blue skylight dome at zenith (eliminates flat daylight look)
 * - Warm golden/amber Christmas chandeliers & fairy-light pools near horizon
 * - Rich crimson & emerald neon shop-sign reflections
 * - Dark polished terrazzo floor bounce below horizon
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
    const v = (y + 0.5) / height;
    const phi = v * Math.PI;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = u * Math.PI * 2.0;

      let r = 0.04;
      let g = 0.045;
      let b = 0.08;

      if (cosPhi >= 0) {
        // Deep winter night skylight dome at zenith
        const zenithFactor = Math.pow(cosPhi, 1.4);
        r = 0.07 + zenithFactor * 0.14;
        g = 0.10 + zenithFactor * 0.24;
        b = 0.22 + zenithFactor * 0.58;

        // Structural dark skylight ribs
        const rib = Math.abs(Math.sin(theta * 6.0));
        if (rib < 0.075 && cosPhi > 0.24) {
          r *= 0.22;
          g *= 0.22;
          b *= 0.26;
        }

        // Warm golden Christmas chandelier & amber fairy-light ring (strong HDR peaks for metallic glint)
        const ringBand = Math.exp(-Math.pow((cosPhi - 0.42) / 0.11, 2.0));
        const lampPulse = Math.pow(0.5 + 0.5 * Math.cos(theta * 8.0), 5.0);
        const lampIntensity = ringBand * (0.35 + lampPulse * 6.2);
        r += lampIntensity * 1.45;
        g += lampIntensity * 0.88;
        b += lampIntensity * 0.30;

        // Rich crimson & emerald festive shop neon accents along horizon
        const horizonBand = Math.exp(-Math.pow(cosPhi / 0.17, 2.0));
        const warmShop = 0.5 + 0.5 * Math.sin(theta * 5.0 + 0.4);
        const crimsonAccent = Math.pow(0.5 + 0.5 * Math.cos(theta * 3.0 - 0.7), 3.5);
        const emeraldAccent = Math.pow(0.5 + 0.5 * Math.sin(theta * 4.0 + 1.2), 4.0);
        r += horizonBand * (1.15 * warmShop + 1.35 * crimsonAccent + 0.12 * emeraldAccent);
        g += horizonBand * (0.64 * warmShop + 0.18 * crimsonAccent + 0.92 * emeraldAccent);
        b += horizonBand * (0.22 * warmShop + 0.18 * crimsonAccent + 0.38 * emeraldAccent);
      } else {
        // Dark polished warm-slate terrazzo floor bounce
        const floorFade = clamp01(-cosPhi);
        r = 0.14 * (1.0 - floorFade * 0.7) + 0.03;
        g = 0.11 * (1.0 - floorFade * 0.7) + 0.03;
        b = 0.12 * (1.0 - floorFade * 0.7) + 0.04;
      }

      // Crisp fairy-light specular sparkles
      if (sinPhi > 0.35 && cosPhi > -0.05 && cosPhi < 0.38) {
        const spark = Math.pow(0.5 + 0.5 * Math.sin(theta * 24.0) * Math.cos(phi * 18.0), 14.0);
        r += spark * 3.4;
        g += spark * 2.3;
        b += spark * 0.95;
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
