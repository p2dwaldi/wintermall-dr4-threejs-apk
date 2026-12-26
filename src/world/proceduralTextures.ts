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
  | "snowyAsphalt"
  | "mallFacade";


const POLYHAVEN_MAP: Partial<Record<TexturePreset, { prefix: string; tint?: string }>> = {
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


export function createTerrazzoMarbleTextures(size = 512): {
  albedoCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  aoCanvas: HTMLCanvasElement;
  height: Float32Array;
} {
  const albedoC = document.createElement("canvas");
  const roughC = document.createElement("canvas");
  const aoC = document.createElement("canvas");
  albedoC.width = roughC.width = aoC.width = size;
  albedoC.height = roughC.height = aoC.height = size;
  const aCtx = albedoC.getContext("2d")!;
  const rCtx = roughC.getContext("2d")!;
  const oCtx = aoC.getContext("2d")!;
  const height = new Float32Array(size * size);

  const tiles = 4;
  const step = size / tiles;

  // 1) Grout base (matte)
  aCtx.fillStyle = "#6B5F50";
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = "rgb(200,200,200)"; // roughness ~0.78
  rCtx.fillRect(0, 0, size, size);
  oCtx.fillStyle = "rgb(142,142,142)";
  oCtx.fillRect(0, 0, size, size);
  height.fill(0.16);

  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  // 2) 4x4 warm Marble-Terrazzo tiles (ZERO harsh black speckles!)
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const x = tx * step + 2;
      const y = ty * step + 2;
      const w = step - 4;
      const h = step - 4;
      const v = Math.floor((rand() - 0.5) * 10);
      aCtx.fillStyle = `rgb(${202 + v}, ${184 + v}, ${152 + v})`;
      aCtx.fillRect(x, y, w, h);

      // Polished tile roughness (0.26-0.34, subtle foot-traffic variation)
      const rv = Math.floor(66 + rand() * 20);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(x, y, w, h);

      oCtx.fillStyle = "rgb(238,238,238)";
      oCtx.fillRect(x, y, w, h);

      // Fill height for tile interior
      for (let py = Math.floor(y); py < Math.floor(y + h); py++) {
        const rowOff = py * size;
        for (let px = Math.floor(x); px < Math.floor(x + w); px++) {
          height[rowOff + px] = 0.62;
        }
      }

      // Soft diagonal marble veining (clipped to tile)
      aCtx.save();
      aCtx.beginPath();
      aCtx.rect(x, y, w, h);
      aCtx.clip();
      for (let k = 0; k < 3; k++) {
        aCtx.strokeStyle = k % 2 === 0 ? "rgba(244,236,222,0.14)" : "rgba(130,114,94,0.09)";
        aCtx.lineWidth = 1.5 + rand() * 2.5;
        aCtx.beginPath();
        const sy = y + rand() * h;
        aCtx.moveTo(x - 4, sy);
        aCtx.bezierCurveTo(
          x + w * 0.35, sy + (rand() - 0.5) * 28,
          x + w * 0.7, sy + (rand() - 0.5) * 28,
          x + w + 4, sy + (rand() - 0.5) * 20
        );
        aCtx.stroke();
      }
      // Ultra-fine warm mineral chips (low contrast, zero pepper noise)
      for (let c = 0; c < 28; c++) {
        aCtx.fillStyle = rand() > 0.5 ? "rgba(235,224,205,0.13)" : "rgba(148,132,110,0.11)";
        aCtx.fillRect(x + rand() * w, y + rand() * h, 1.5 + rand() * 2, 1.5 + rand() * 2);
      }
      // Subtle chamfer highlight
      aCtx.strokeStyle = "rgba(238,228,208,0.22)";
      aCtx.lineWidth = 1;
      aCtx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      aCtx.restore();
    }
  }
  return { albedoCanvas: albedoC, roughnessCanvas: roughC, aoCanvas: aoC, height };
}

export function createWinterAsphaltTextures(size = 512): {
  albedoCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  aoCanvas: HTMLCanvasElement;
  height: Float32Array;
} {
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

  // Pure fine-grain bitumen + linear tire tracks + road-salt edges (ZERO radial swirls!)
  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const idx = (y * size + x) * 4;
      const grain = (hash2d(x, y, 917) - 0.5) * 18;
      const micro = (hash2d(x >> 1, y >> 1, 931) - 0.5) * 10;

      // Base bitumen #1E2228 .. #2B3038
      let r = 36 + grain + micro;
      let g = 41 + grain + micro;
      let b = 49 + grain + micro;
      let rough = 0.76 + (hash2d(x, y, 947) - 0.5) * 0.14;
      let ao = 0.86 + (hash2d(x >> 1, y >> 1, 953) - 0.5) * 0.12;
      let h = 0.48 + (grain + micro) * 0.009;

      // Two straight parallel wet rubber tire tracks (x ~ 0.34 and 0.66)
      const trackA = Math.exp(-Math.pow((nx - 0.34) / 0.065, 2));
      const trackB = Math.exp(-Math.pow((nx - 0.66) / 0.065, 2));
      const track = Math.min(1, trackA + trackB);
      if (track > 0.04) {
        r = r * (1 - track * 0.42) + 22 * (track * 0.42);
        g = g * (1 - track * 0.42) + 25 * (track * 0.42);
        b = b * (1 - track * 0.42) + 31 * (track * 0.42);
        rough = rough * (1 - track * 0.65) + 0.26 * (track * 0.65);
        h -= track * 0.06;
      }

      // Linear road-salt & slush edge streaks along outer margins (x < 18% & x > 82%)
      const edgeDist = Math.min(nx, 1 - nx);
      if (edgeDist < 0.18) {
        const edgeFactor = (1 - edgeDist / 0.18);
        const streak = 0.55 + 0.45 * valueNoise(nx * 24, ny * 6, 977);
        const saltAlpha = Math.min(0.32, edgeFactor * edgeFactor * streak * 0.36);
        r = r * (1 - saltAlpha) + 155 * saltAlpha;
        g = g * (1 - saltAlpha) + 167 * saltAlpha;
        b = b * (1 - saltAlpha) + 180 * saltAlpha;
        rough = rough * (1 - saltAlpha) + 0.45 * saltAlpha;
      }

      // Clean worn yellow parking bay line (#D4A024, 14px wide, ~15% scuff wear)
      const nearLine = Math.abs(nx - 0.055) < 0.0135 || Math.abs(nx - 0.945) < 0.0135;
      if (nearLine && ny > 0.06 && ny < 0.94) {
        const scuff = hash2d(x >> 1, y >> 1, 991);
        if (scuff > 0.15) {
          r = r * 0.18 + 212 * 0.82;
          g = g * 0.18 + 160 * 0.82;
          b = b * 0.18 + 36 * 0.82;
          rough = 0.58;
          h += 0.04;
        }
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
  return { albedoCanvas: albedoC, roughnessCanvas: roughC, aoCanvas: aoC, height };
}

export function createMallFacadeTextures(size = 512): {
  albedoCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  aoCanvas: HTMLCanvasElement;
  height: Float32Array;
} {
  const albedoC = document.createElement("canvas");
  const roughC = document.createElement("canvas");
  const aoC = document.createElement("canvas");
  albedoC.width = roughC.width = aoC.width = size;
  albedoC.height = roughC.height = aoC.height = size;
  const aCtx = albedoC.getContext("2d")!;
  const rCtx = roughC.getContext("2d")!;
  const oCtx = aoC.getContext("2d")!;
  const height = new Float32Array(size * size);

  // 1) Warm-gray architectural concrete panel base (#847B70)
  const grad = aCtx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, "#8E8579");
  grad.addColorStop(0.75, "#80776C");
  grad.addColorStop(1, "#6C645B");
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = "rgb(184,184,184)"; // roughness ~0.72
  rCtx.fillRect(0, 0, size, size);
  oCtx.fillStyle = "rgb(225,225,225)";
  oCtx.fillRect(0, 0, size, size);
  height.fill(0.55);

  // Subtle concrete grain & vertical snowmelt weathering streaks
  let seed = 4201;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 420; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    aCtx.fillStyle = rand() > 0.5 ? "rgba(210,202,192,0.06)" : "rgba(55,50,45,0.07)";
    aCtx.fillRect(gx, gy, 3 + rand() * 8, 2 + rand() * 5);
  }
  for (let s = 0; s < 26; s++) {
    const sx = rand() * size;
    const sw = 4 + rand() * 14;
    const sh = 60 + rand() * 200;
    aCtx.fillStyle = "rgba(35,38,44,0.14)";
    aCtx.fillRect(sx, 0, sw, sh);
  }

  // Architectural concrete expansion joints (#494541)
  aCtx.strokeStyle = "#494541";
  aCtx.lineWidth = 3;
  rCtx.strokeStyle = "rgb(224,224,224)";
  rCtx.lineWidth = 3;
  oCtx.strokeStyle = "rgb(130,130,130)";
  oCtx.lineWidth = 4;
  for (const jx of [128, 256, 384]) {
    aCtx.beginPath(); aCtx.moveTo(jx, 0); aCtx.lineTo(jx, size * 0.78); aCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(jx, 0); rCtx.lineTo(jx, size * 0.78); rCtx.stroke();
    oCtx.beginPath(); oCtx.moveTo(jx, 0); oCtx.lineTo(jx, size * 0.78); oCtx.stroke();
  }
  for (const jy of [130, 260, 396]) {
    aCtx.beginPath(); aCtx.moveTo(0, jy); aCtx.lineTo(size, jy); aCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(0, jy); rCtx.lineTo(size, jy); rCtx.stroke();
    oCtx.beginPath(); oCtx.moveTo(0, jy); oCtx.lineTo(size, jy); oCtx.stroke();
  }

  // Brick pilasters on left & right edges (#6E4638 with #8F857A mortar)
  const drawPilaster = (px0: number, pw: number) => {
    aCtx.fillStyle = "#8F857A";
    aCtx.fillRect(px0, 0, pw, size * 0.78);
    rCtx.fillStyle = "rgb(199,199,199)"; // roughness ~0.78
    rCtx.fillRect(px0, 0, pw, size * 0.78);
    const bh = 16;
    const rows = Math.floor((size * 0.78) / bh);
    for (let row = 0; row < rows; row++) {
      const off = (row % 2) * 14;
      for (let bx = px0 - off; bx < px0 + pw; bx += 28) {
        const bx0 = Math.max(px0 + 1, bx + 1);
        const bw = Math.min(px0 + pw - 1, bx + 26) - bx0;
        if (bw > 2) {
          const dv = Math.floor((rand() - 0.5) * 16);
          aCtx.fillStyle = `rgb(${110 + dv}, ${70 + Math.floor(dv * 0.6)}, ${56 + Math.floor(dv * 0.5)})`;
          aCtx.fillRect(bx0, row * bh + 1, bw, bh - 2);
        }
      }
    }
  };
  drawPilaster(0, 44);
  drawPilaster(size - 44, 44);

  // Bottom dark granite splash plinth (bottom 22%, y = 78%..100% in Canvas Y-down -> bottom of wall!)
  const plinthY = Math.floor(size * 0.78);
  aCtx.fillStyle = "#3E3A37";
  aCtx.fillRect(0, plinthY, size, size - plinthY);
  rCtx.fillStyle = "rgb(158,158,158)"; // roughness ~0.62
  rCtx.fillRect(0, plinthY, size, size - plinthY);
  oCtx.fillStyle = "rgb(185,185,185)";
  oCtx.fillRect(0, plinthY, size, size - plinthY);
  // Plinth coping ledge
  aCtx.fillStyle = "#5B554E";
  aCtx.fillRect(0, plinthY - 4, size, 6);

  // Populate heightfield from canvas luma for clean normal map
  const lumImg = aCtx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < size * size; i++) {
    height[i] = (lumImg[i * 4] * 0.3 + lumImg[i * 4 + 1] * 0.59 + lumImg[i * 4 + 2] * 0.11) / 255;
  }
  return { albedoCanvas: albedoC, roughnessCanvas: roughC, aoCanvas: aoC, height };
}

let obsidianMirrorRuneTex: THREE.CanvasTexture | null = null;
export function createObsidianMirrorRuneTexture(size = 256): THREE.CanvasTexture {
  if (obsidianMirrorRuneTex) return obsidianMirrorRuneTex;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);

  // Outer muted violet-blue arcane border shimmer (#7A559E)
  ctx.strokeStyle = "rgba(122, 85, 158, 0.75)";
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, size - 28, size - 28);

  // Cracked obsidian fractures + sacred receipt runes in cool moon-silver-blue (#8BB8E8)
  ctx.strokeStyle = "#8BB8E8";
  ctx.lineWidth = 2.2;
  ctx.shadowColor = "#7A559E";
  ctx.shadowBlur = 6;
  const cracks: [number, number, number, number][] = [
    [size * 0.5, size * 0.16, size * 0.44, size * 0.48],
    [size * 0.44, size * 0.48, size * 0.62, size * 0.76],
    [size * 0.44, size * 0.48, size * 0.24, size * 0.66],
    [size * 0.58, size * 0.28, size * 0.78, size * 0.44],
    [size * 0.28, size * 0.30, size * 0.46, size * 0.42],
  ];
  for (const [x1, y1, x2, y2] of cracks) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo((x1 + x2) * 0.5 + 8, (y1 + y2) * 0.5 - 6);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  // Subtle geometric rune ring
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.33, 0.2, Math.PI * 1.85);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  obsidianMirrorRuneTex = tex;
  return tex;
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

  if (preset === "terrazzo" || preset === "snowyAsphalt" || preset === "mallFacade") {
    const built =
      preset === "terrazzo"
        ? createTerrazzoMarbleTextures(512)
        : preset === "snowyAsphalt"
          ? createWinterAsphaltTextures(512)
          : createMallFacadeTextures(512);
    const normalC = heightToNormalCanvas(built.height, 512, preset === "mallFacade" ? 2.1 : 1.35);
    const baseSet: PBRTextureSet = {
      map: makeCanvasTexture(built.albedoCanvas, true, 1, 1),
      normalMap: makeCanvasTexture(normalC, false, 1, 1),
      roughnessMap: makeCanvasTexture(built.roughnessCanvas, false, 1, 1),
      aoMap: makeCanvasTexture(built.aoCanvas, false, 1, 1),
    };
    baseCache.set(preset, baseSet);
    const set = (repeatX === 1 && repeatY === 1) ? baseSet : cloneSetWithRepeat(baseSet, repeatX, repeatY);
    repeatCache.set(key, set);
    return set;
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
    snowyAsphalt: 917,
    mallFacade: 1031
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

      if ((preset as TexturePreset) === "terrazzo") {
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
      } else if ((preset as TexturePreset) === "snowyAsphalt") {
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

  if ((preset as TexturePreset) === "terrazzo") {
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

/**
 * Wave 22 (Luna Lookdev): 256x256 Procedural Storefront Interior Glow Map
 * (ceiling spotlight cones + lower shelf/display silhouettes, 0 extra PointLights, 0 transmission).
 */
export function createStorefrontGlowMap(tintHex: string, dimOutbreak = false): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;

  // 1) Vertical interior light gradient (ceiling spots top -> floor shadow bottom)
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, tintHex);
  g.addColorStop(0.35, dimOutbreak ? "#2A1518" : tintHex);
  g.addColorStop(0.78, "#1A1716");
  g.addColorStop(1.0, "#0A0C10");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // 2) 3 soft ceiling spotlight cones (fake interior spots without PointLights)
  for (const sx of [48, 128, 208]) {
    const rad = ctx.createRadialGradient(sx, 24, 6, sx, 90, 96);
    rad.addColorStop(0, dimOutbreak ? "rgba(255,140,120,0.22)" : "rgba(255,244,218,0.45)");
    rad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 256, 256);
  }

  // 3) Subtle shelf/display silhouettes in the lower third for real storefront depth
  ctx.fillStyle = "rgba(14,16,22,0.52)";
  ctx.fillRect(18, 162, 62, 74);
  ctx.fillRect(98, 148, 58, 88);
  ctx.fillRect(174, 168, 64, 68);
  return c;
}

const storefrontGlowCache = new Map<string, THREE.CanvasTexture>();
export function getStorefrontGlowTexture(tintHex: string, dimOutbreak = false): THREE.CanvasTexture {
  const key = `${tintHex}_${dimOutbreak ? "dim" : "lit"}`;
  let tex = storefrontGlowCache.get(key);
  if (!tex) {
    tex = new THREE.CanvasTexture(createStorefrontGlowMap(tintHex, dimOutbreak));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    storefrontGlowCache.set(key, tex);
  }
  return tex;
}


// === WAVE 23: Character Micro-Detail Bump, Brushed Steel & Woven Linen ===
let _charMicroBump: THREE.CanvasTexture | null = null;
export function getCharacterMicroDetailBump(): THREE.CanvasTexture {
  if (_charMicroBump) return _charMicroBump;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 256; x += 2) {
      const weave = ((x >> 1) + (y >> 1)) % 2 === 0 ? 12 : -12;
      const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const grain = ((hash - Math.floor(hash)) - 0.5) * 34;
      const v = Math.max(0, Math.min(255, Math.round(128 + weave + grain)));
      ctx.fillStyle = "rgb(" + v + "," + v + "," + v + ")";
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.needsUpdate = true;
  _charMicroBump = tex;
  return tex;
}

let _brushedSteelTex: THREE.CanvasTexture | null = null;
export function getBrushedSteelTexture(): THREE.CanvasTexture {
  if (_brushedSteelTex) return _brushedSteelTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#7c8590");
  grad.addColorStop(0.5, "#949da8");
  grad.addColorStop(1, "#69727c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const hash = Math.sin(y * 91.7 + 13.3) * 43758.5453;
    const f = hash - Math.floor(hash);
    const alpha = 0.04 + f * 0.12;
    ctx.fillStyle = f > 0.5 ? "rgba(255,255,255," + alpha + ")" : "rgba(20,26,34," + alpha + ")";
    ctx.fillRect(0, y, 256, 1);
  }
  ctx.fillStyle = "rgba(18,22,28,0.28)";
  ctx.fillRect(0, 24, 256, 2);
  ctx.fillRect(0, 232, 256, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  _brushedSteelTex = tex;
  return tex;
}

let _wovenLinenTex: THREE.CanvasTexture | null = null;
export function getWovenLinenTexture(): THREE.CanvasTexture {
  if (_wovenLinenTex) return _wovenLinenTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#9E2226";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? "rgba(255,230,220,0.06)" : "rgba(30,6,8,0.08)";
    ctx.fillRect(0, y, 256, 1);
  }
  for (let x = 0; x < 256; x += 2) {
    ctx.fillStyle = x % 4 === 0 ? "rgba(255,220,210,0.05)" : "rgba(25,4,6,0.07)";
    ctx.fillRect(x, 0, 1, 256);
  }
  const edge = ctx.createRadialGradient(128, 128, 60, 128, 128, 165);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(24,4,6,0.42)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  _wovenLinenTex = tex;
  return tex;
}
