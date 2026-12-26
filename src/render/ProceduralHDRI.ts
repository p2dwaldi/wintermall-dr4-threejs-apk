import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";

/**
 * Wave 23 (Luna): Procedural HDR-PMREM Mall Environment Map.
 * Baked once at startup (0 ms runtime cost, 0 extra PointLights, 0 transmission).
 */
export function buildWintermallPMREM(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x101622);

  // 1) Cold winter glass-roof zenith
  const skylight = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.55, 0.82, 1.35).multiplyScalar(1.8),
      side: THREE.DoubleSide,
    })
  );
  skylight.position.set(0, 12, 0);
  skylight.rotation.x = Math.PI / 2;
  envScene.add(skylight);

  // 2) 4 warm 2800K Mall garland / storefront light strips
  const warmMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.45, 1.02, 0.55).multiplyScalar(2.4),
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.2), warmMat);
    strip.position.set(Math.cos(a) * 14, 3.2, Math.sin(a) * 14);
    strip.lookAt(0, 3.2, 0);
    envScene.add(strip);
  }

  // 3) Subtle crimson holiday accent
  const crimsonAccent = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 1.8),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.85, 0.22, 0.24).multiplyScalar(1.2),
      side: THREE.DoubleSide,
    })
  );
  crimsonAccent.position.set(0, 5.2, -13);
  crimsonAccent.lookAt(0, 2.0, 0);
  envScene.add(crimsonAccent);

  // 4) Dark Terrazzo floor bounce
  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 28),
    new THREE.MeshBasicMaterial({ color: 0x241d18, side: THREE.DoubleSide })
  );
  floorBounce.position.set(0, -8, 0);
  floorBounce.rotation.x = -Math.PI / 2;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  const disposedMats = new Set<THREE.Material>();
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      const mat = o.material as THREE.Material;
      if (mat && !disposedMats.has(mat)) {
        disposedMats.add(mat);
        mat.dispose();
      }
    }
  });
  return rt.texture;
}

export function createMallProceduralHDRI(renderer: THREE.WebGLRenderer): {
  envMap: THREE.Texture;
  dispose: () => void;
} {
  const envMap = buildWintermallPMREM(renderer);
  return { envMap, dispose: () => { envMap.dispose(); } };
}

/**
 * Wave 33 (Poly Haven CC0 HDRI IBL): Loads real 1k indoor Poly Haven HDRI (studio_small_09_1k.hdr)
 * via RGBELoader + PMREMGenerator, swapping onto scene.environment asynchronously while keeping
 * buildWintermallPMREM as zero-wait startup & offline fallback.
 */
export function loadMallPolyHavenHDRI(
  renderer: THREE.WebGLRenderer,
  onLoaded: (envMap: THREE.Texture) => void,
  url = "./textures/polyhaven/mall_env_1k.hdr"
): void {
  const loader = new RGBELoader();
  loader.load(
    url,
    (hdrTex) => {
      try {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const rt = pmrem.fromEquirectangular(hdrTex);
        hdrTex.dispose();
        pmrem.dispose();
        onLoaded(rt.texture);
      } catch {
        hdrTex.dispose();
      }
    },
    undefined,
    () => {
      // Offline/fallback: procedural PMREM remains active
    }
  );
}
