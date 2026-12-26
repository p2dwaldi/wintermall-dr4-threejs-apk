import * as THREE from "three";

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}

/**
 * Ensures uv2 attribute exists on BufferGeometry so Three.js aoMap renders properly.
 */
export function ensureUV2(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = geometry.getAttribute("uv");
  if (uv && !geometry.getAttribute("uv2")) {
    geometry.setAttribute("uv2", uv.clone());
  }
  return geometry;
}

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi, seed);
  const b = hash2d(xi + 1, yi, seed);
  const c = hash2d(xi, yi + 1, seed);
  const d = hash2d(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, y * freq, seed + i * 19) * amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return sum;
}

function heightToNormalCanvas(heightField: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const tl = heightField[ym * size + xm];
      const t = heightField[ym * size + x];
      const tr = heightField[ym * size + xp];
      const l = heightField[y * size + xm];
      const r = heightField[y * size + xp];
      const bl = heightField[yp * size + xm];
      const b = heightField[yp * size + x];
      const br = heightField[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function makeCanvasTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

type TexturePreset =
  | "terrazzo"
  | "darkWood"
  | "gunmetal"
  | "redVelvet"
  | "medievalStone"
  | "concreteShelter"
  | "snowPlaster"
  | "fabricDark"
  | "pineFoliage"
  | "giftWrap"
  | "festiveBanner"
  | "snowyAsphalt";


const POLYHAVEN_MAP: Partial<Record<TexturePreset, { prefix: string; tint?: string }>> = {
  terrazzo: { prefix: "./textures/terrazzo" },
  snowPlaster: { prefix: "./textures/wall" },
  darkWood: { prefix: "./textures/wood" },
};
const _texLoader = new THREE.TextureLoader();

function overlayPolyHavenImage(targetTex: THREE.CanvasTexture, url: string, darkenFactor = 1.0, addGrout = false): void {
  _texLoader.load(
    url,
    (loaded) => {
      const img = loaded.image as HTMLImageElement | undefined;
      if (!img || !img.width) return;
      const canvas = targetTex.image as HTMLCanvasElement;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      if (darkenFactor < 0.99) {
        ctx.fillStyle = `rgba(22, 20, 26, ${(1 - darkenFactor).toFixed(2)})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      if (addGrout) {
        // Subtle mall floor slab joints & foot-traffic wear scuffs
        ctx.strokeStyle = "rgba(18, 16, 22, 0.55)";
        ctx.lineWidth = 3;
        const step = canvas.width / 2;
        for (let i = 0; i <= canvas.width; i += step) {
          ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, canvas.height); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(canvas.width, i); ctx.stroke();
        }
      }
      ctx.restore();
      targetTex.needsUpdate = true;
      loaded.dispose();
    },
    undefined,
    () => { /* keep procedural fallback silently */ }
  );
}

const baseCache = new Map<TexturePreset, PBRTextureSet>();
const repeatCache = new Map<string, PBRTextureSet>();

function cloneSetWithRepeat(base: PBRTextureSet, rx: number, ry: number): PBRTextureSet {
  const cloneTex = (t: THREE.CanvasTexture): THREE.CanvasTexture => {
    const c = t.clone() as THREE.CanvasTexture;
    c.wrapS = THREE.RepeatWrapping;
    c.wrapT = THREE.RepeatWrapping;
    c.repeat.set(rx, ry);
    c.colorSpace = t.colorSpace;
    c.needsUpdate = true;
    return c;
  };
  return {
    map: cloneTex(base.map),
    normalMap: cloneTex(base.normalMap),
    roughnessMap: cloneTex(base.roughnessMap),
    aoMap: cloneTex(base.aoMap),
  };
}

export function getPBRTextures(
  preset: TexturePreset,
  repeatX = 1,
  repeatY = 1
): PBRTextureSet {
  const key = `${preset}_${repeatX}_${repeatY}`;
  const hit = repeatCache.get(key);
  if (hit) return hit;
  const baseHit = baseCache.get(preset);
  if (baseHit) {
    const cloned = cloneSetWithRepeat(baseHit, repeatX, repeatY);
    repeatCache.set(key, cloned);
    return cloned;
  }

  const size = 512;
  const albedoC = document.createElement("canvas");
  const roughC = document.createElement("canvas");
  const aoC = document.createElement("canvas");
  albedoC.width = roughC.width = aoC.width = size;
  albedoC.height = roughC.height = aoC.height = size;

  const aCtx = albedoC.getContext("2d")!;
  const rCtx = roughC.getContext("2d")!;
  const oCtx = aoC.getContext("2d")!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  const seedMap: Record<TexturePreset, number> = {
    terrazzo: 11,
    darkWood: 23,
    gunmetal: 37,
    redVelvet: 51,
    medievalStone: 67,
    concreteShelter: 83,
    snowPlaster: 97,
    fabricDark: 113,
    pineFoliage: 131,
    giftWrap: 149,
    festiveBanner: 163,
    snowyAsphalt: 917
  };
  const seed = seedMap[preset];

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const idx = (y * size + x) * 4;
      let r = 180, g = 180, b = 180;
      let rough = 0.5;
      let ao = 0.92;
      let h = 0.5;

      if (preset === "terrazzo") {
        // Polished waxed mall terrazzo tiles with grout seams + scuff marks
        const tiles = 4;
        const fx = (nx * tiles) % 1;
        const fy = (ny * tiles) % 1;
        const grout = fx < 0.025 || fx > 0.975 || fy < 0.025 || fy > 0.975;
        const n1 = fbm(nx * 14, ny * 14, seed, 4);
        const fleck = hash2d(Math.floor(nx * 128), Math.floor(ny * 128), seed + 5);
        const scuff = fbm(nx * 6, ny * 6, seed + 17, 3);

        if (grout) {
          r = 68; g = 64; b = 60;
          rough = 0.88;
          ao = 0.48;
          h = 0.15;
        } else {
          const base = 178 + (n1 - 0.5) * 30;
          r = base + 8;
          g = base + 2;
          b = base - 8;
          if (fleck > 0.88) {
            r *= 0.62; g *= 0.58; b *= 0.54;
          } else if (fleck < 0.07) {
            r = Math.min(255, r + 26); g = Math.min(255, g + 22); b = Math.min(255, b + 14);
          }
          // Scuffed waxed roughness variation
          rough = 0.18 + scuff * 0.34;
          ao = 0.90 + n1 * 0.1;
          h = 0.55 + n1 * 0.12 - scuff * 0.08;
        }
      } else if (preset === "darkWood") {
        const planks = 6;
        const py = (ny * planks) % 1;
        const plankIdx = Math.floor(ny * planks);
        const seam = py < 0.03 || py > 0.97;
        const grain = fbm(nx * 5, ny * 38 + plankIdx * 3.1, seed, 4);
        const fine = valueNoise(nx * 16, ny * 90, seed + 9);
        const tone = 0.72 + (hash2d(plankIdx, 1, seed) - 0.5) * 0.22;
        if (seam) {
          r = 34; g = 22; b = 14;
          rough = 0.9; ao = 0.42; h = 0.1;
        } else {
          r = (92 + grain * 42 + fine * 10) * tone;
          g = (58 + grain * 28 + fine * 7) * tone;
          b = (36 + grain * 16 + fine * 5) * tone;
          rough = 0.38 + (1.0 - grain) * 0.34;
          ao = 0.82 + grain * 0.16;
          h = 0.45 + grain * 0.3 + fine * 0.1;
        }
      } else if (preset === "gunmetal") {
        const brush = fbm(nx * 40, ny * 4, seed, 3);
        const grime = fbm(nx * 8, ny * 8, seed + 12, 4);
        const base = 66 + brush * 34 - grime * 18;
        r = base; g = base + 3; b = base + 8;
        rough = 0.26 + grime * 0.42;
        ao = 0.78 + (1 - grime) * 0.2;
        h = 0.4 + brush * 0.25 + grime * 0.15;
      } else if (preset === "redVelvet") {
        const weave = fbm(nx * 36, ny * 36, seed, 3);
        const fold = fbm(nx * 6, ny * 6, seed + 7, 3);
        r = 132 + fold * 48 + weave * 18;
        g = 18 + fold * 14 + weave * 8;
        b = 26 + fold * 16 + weave * 8;
        rough = 0.74 + weave * 0.18;
        ao = 0.72 + fold * 0.26;
        h = 0.35 + weave * 0.35 + fold * 0.2;
      } else if (preset === "medievalStone") {
        const rows = 8;
        const row = Math.floor(ny * rows);
        const offset = (row % 2) * 0.5;
        const fx = ((nx * 4 + offset) % 1);
        const fy = (ny * rows) % 1;
        const mortar = fx < 0.045 || fx > 0.955 || fy < 0.07 || fy > 0.93;
        const n = fbm(nx * 14, ny * 14, seed, 4);
        const blockTone = 0.8 + hash2d(Math.floor(nx * 4 + offset), row, seed) * 0.35;
        if (mortar) {
          r = 52; g = 50; b = 46;
          rough = 0.95; ao = 0.4; h = 0.1;
        } else {
          const base = (86 + n * 44) * blockTone;
          r = base + 4; g = base + 2; b = base - 2;
          rough = 0.72 + n * 0.24;
          ao = 0.75 + n * 0.22;
          h = 0.5 + n * 0.42;
        }
      } else if (preset === "concreteShelter") {
        const n = fbm(nx * 10, ny * 10, seed, 4);
        const stain = fbm(nx * 4, ny * 4, seed + 21, 3);
        const base = 98 + n * 34 - stain * 24;
        r = base; g = base + 2; b = base + 4;
        rough = 0.68 + n * 0.26;
        ao = 0.74 + (1 - stain) * 0.24;
        h = 0.4 + n * 0.35;
      } else if (preset === "snowPlaster") {
        const n = fbm(nx * 12, ny * 12, seed, 4);
        const base = 198 + n * 32;
        r = base; g = base - 3; b = base - 10;
        rough = 0.56 + n * 0.28;
        ao = 0.84 + n * 0.14;
        h = 0.45 + n * 0.3;
      } else if (preset === "fabricDark") {
        const weave = ((x % 4 === 0 ? 1 : 0) + (y % 4 === 0 ? 1 : 0)) * 0.5;
        const n = fbm(nx * 14, ny * 14, seed, 3);
        r = 52 + n * 24 + weave * 8;
        g = 56 + n * 24 + weave * 8;
        b = 64 + n * 28 + weave * 8;
        rough = 0.78 + n * 0.16;
        ao = 0.76 + n * 0.22;
        h = 0.4 + weave * 0.25 + n * 0.25;
      } else if (preset === "pineFoliage") {
        const n = fbm(nx * 24, ny * 24, seed, 4);
        const needle = valueNoise(nx * 64, ny * 64, seed + 3);
        r = 22 + n * 24 + needle * 14;
        g = 58 + n * 52 + needle * 22;
        b = 28 + n * 20 + needle * 10;
        rough = 0.66 + needle * 0.24;
        ao = 0.58 + n * 0.38;
        h = 0.25 + needle * 0.55 + n * 0.2;
      } else if (preset === "giftWrap") {
        const n = fbm(nx * 20, ny * 20, seed, 3);
        const weave = 0.5 + 0.5 * Math.sin(nx * 96) * Math.sin(ny * 96);
        const onRibbonX = Math.abs(nx - 0.5) < 0.085;
        const onRibbonY = Math.abs(ny - 0.5) < 0.085;
        const onTrim = (!onRibbonX && Math.abs(nx - 0.5) < 0.105) || (!onRibbonY && Math.abs(ny - 0.5) < 0.105);
        if (onRibbonX || onRibbonY) {
          // Metallic satin gold cross-ribbon
          r = 214 + n * 22; g = 172 + n * 18; b = 78 + n * 14;
          rough = 0.26 + n * 0.12;
        } else if (onTrim) {
          // Dark crimson stitched ribbon edge
          r = 112 + n * 14; g = 24 + n * 10; b = 26 + n * 10;
          rough = 0.44 + n * 0.14;
        } else {
          // Deep festive matte paper with subtle diagonal pin-stripes (zero checkerboard!)
          const pin = Math.sin((nx + ny) * 38) > 0.78 ? 14 : 0;
          r = 152 + n * 22 + weave * 8 + pin;
          g = 32 + n * 14 + weave * 5 + pin * 0.4;
          b = 36 + n * 14 + weave * 5 + pin * 0.4;
          rough = 0.54 + n * 0.18;
        }
        ao = 0.85 + n * 0.14;
        h = 0.5 + n * 0.15;
      } else if (preset === "festiveBanner") {
        const n = fbm(nx * 16, ny * 16, seed, 3);
        const border = nx < 0.08 || nx > 0.92 || ny < 0.08 || ny > 0.92;
        if (border) {
          r = 206 + n * 24; g = 166 + n * 20; b = 68 + n * 14;
          rough = 0.32 + n * 0.18;
        } else {
          r = 148 + n * 28; g = 22 + n * 14; b = 26 + n * 14;
          rough = 0.68 + n * 0.18;
        }
        ao = 0.80 + n * 0.18;
        h = 0.45 + n * 0.2;
      } else if (preset === "snowyAsphalt") {
        // Weathered dark winter parking-lot asphalt with aggregate grit, faded stall lines & snow drifts
        const grit = valueNoise(nx * 92, ny * 92, seed + 5);
        const macro = fbm(nx * 6, ny * 6, seed + 17, 4);
        const crack = Math.abs(fbm(nx * 14, ny * 14, seed + 41, 3) - 0.5);
        const snowMask = Math.max(0, Math.min(1, (macro - 0.49) * 3.8));
        const stallLine = (Math.abs(nx - 0.08) < 0.016 || Math.abs(nx - 0.92) < 0.016) && ny > 0.1 && ny < 0.9;
        let ar = 36 + grit * 24 + macro * 14;
        let ag = 42 + grit * 24 + macro * 16;
        let ab = 54 + grit * 26 + macro * 18;
        if (crack < 0.025) { ar *= 0.55; ag *= 0.55; ab *= 0.58; }
        if (stallLine) {
          ar = ar * 0.35 + 215 * 0.65;
          ag = ag * 0.35 + 188 * 0.65;
          ab = ab * 0.35 + 96 * 0.65;
        }
        // Blend windswept cold snow/frost over asphalt
        const sr = 205 + grit * 24;
        const sg = 222 + grit * 20;
        const sb = 242 + grit * 12;
        r = ar * (1 - snowMask) + sr * snowMask;
        g = ag * (1 - snowMask) + sg * snowMask;
        b = ab * (1 - snowMask) + sb * snowMask;
        rough = (0.84 - grit * 0.12) * (1 - snowMask) + (0.68 + grit * 0.18) * snowMask;
        ao = crack < 0.025 ? 0.52 : (0.76 + grit * 0.16 + snowMask * 0.08);
        h = 0.35 + grit * 0.25 + snowMask * 0.38 - (crack < 0.025 ? 0.28 : 0);
      }

      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rv = Math.max(0, Math.min(255, Math.round(rough * 255)));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      const ov = Math.max(0, Math.min(255, Math.round(ao * 255)));
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = ov;
      oImg.data[idx + 3] = 255;

      height[y * size + x] = h;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  // Add crisp Black Friday text on festiveBanner
  if (preset === "festiveBanner") {
    aCtx.fillStyle = "#f7d774";
    aCtx.font = "bold 54px sans-serif";
    aCtx.textAlign = "center";
    aCtx.fillText("BLACK FRIDAY", size / 2, 185);
    aCtx.fillStyle = "#fff4d6";
    aCtx.font = "bold 74px sans-serif";
    aCtx.fillText("-70% SALE", size / 2, 285);
    aCtx.fillStyle = "#f2c14e";
    aCtx.font = "bold 36px sans-serif";
    aCtx.fillText("WINTERMALL", size / 2, 370);
  }

  const normalC = heightToNormalCanvas(height, size, preset === "medievalStone" ? 2.6 : 1.5);

  if (preset === "terrazzo") {
    const rImg2 = rCtx.getImageData(0, 0, size, size);
    const rd = rImg2.data;
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const idx = (py * size + px) * 4;
        const puddle = Math.sin(px * 0.025) * Math.cos(py * 0.029) + Math.sin((px + py) * 0.017) * 0.6;
        const rVal = puddle > 0.68 ? Math.round(0.16 * 255) : Math.round(0.58 * 255);
        rd[idx] = rd[idx + 1] = rd[idx + 2] = rVal;
      }
    }
    rCtx.putImageData(rImg2, 0, 0);
  }

  const baseSet: PBRTextureSet = {
    map: makeCanvasTexture(albedoC, true, 1, 1),
    normalMap: makeCanvasTexture(normalC, false, 1, 1),
    roughnessMap: makeCanvasTexture(roughC, false, 1, 1),
    aoMap: makeCanvasTexture(aoC, false, 1, 1)
  };
  baseCache.set(preset, baseSet);
  const set = (repeatX === 1 && repeatY === 1) ? baseSet : cloneSetWithRepeat(baseSet, repeatX, repeatY);
  repeatCache.set(key, set);
  return set;
}

let contactShadowTex: THREE.CanvasTexture | null = null;

export function getContactShadowTexture(): THREE.CanvasTexture {
  if (contactShadowTex) return contactShadowTex;
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0, "rgba(0, 0, 0, 0.72)");
  grad.addColorStop(0.55, "rgba(0, 0, 0, 0.34)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  contactShadowTex = tex;
  return tex;
}
