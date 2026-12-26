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

  // 1) Wave 24 Gritty DR4 Dark Slate Mall Terrazzo grout base (matte charcoal)
  aCtx.fillStyle = "#20242c";
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = "rgb(235,235,235)"; // roughness ~0.92
  rCtx.fillRect(0, 0, size, size);
  oCtx.fillStyle = "rgb(108,108,108)";
  oCtx.fillRect(0, 0, size, size);
  height.fill(0.14);

  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  // 2) 4x4 Weathered Dark Slate-Stone Mall Terrazzo tiles (real Willamette Megaplex zombie-outbreak grit!)
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const x = tx * step + 2;
      const y = ty * step + 2;
      const w = step - 4;
      const h = step - 4;
      const v = Math.floor((rand() - 0.5) * 14);
      aCtx.fillStyle = `rgb(${82 + v}, ${86 + v}, ${94 + v})`;
      aCtx.fillRect(x, y, w, h);

      // Wave 28: High-contrast waxed tile centers (roughness 0.14-0.28) vs scuffed foot-traffic matte patches (0.58-0.78)
      const rv = Math.floor(38 + rand() * 34);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(x, y, w, h);
      // Matte foot-traffic scuff streaks across worn paths
      const scuffCount = 2 + Math.floor(rand() * 3);
      for (let sc = 0; sc < scuffCount; sc++) {
        const sx = x + rand() * w;
        const sy = y + rand() * h;
        const sr = (step * 0.18) + rand() * (step * 0.28);
        const sg = rCtx.createRadialGradient(sx, sy, sr * 0.1, sx, sy, sr);
        const scuffVal = Math.floor(155 + rand() * 48); // 0.60 - 0.79 matte scuff
        sg.addColorStop(0, `rgba(${scuffVal},${scuffVal},${scuffVal},0.75)`);
        sg.addColorStop(1, `rgba(${scuffVal},${scuffVal},${scuffVal},0.0)`);
        rCtx.fillStyle = sg;
        rCtx.fillRect(x, y, w, h);
      }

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
      // Outbreak grime scuffs & occasional dried rust-blood smear near worn tile edges
      if (rand() > 0.45) {
        const gx = x + rand() * w;
        const gy = y + rand() * h;
        const gr = 18 + rand() * 34;
        const grimeG = aCtx.createRadialGradient(gx, gy, 2, gx, gy, gr);
        grimeG.addColorStop(0, rand() > 0.65 ? "rgba(62, 18, 20, 0.24)" : "rgba(18, 20, 26, 0.28)");
        grimeG.addColorStop(1, "rgba(0, 0, 0, 0)");
        aCtx.fillStyle = grimeG;
        aCtx.fillRect(x, y, w, h);
      }
      // Subtle weathered chamfer edge
      aCtx.strokeStyle = "rgba(150,162,178,0.14)";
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

      // Wave 24 Anti-Plastic Rule #4: True 3-Stage Wet Winter Asphalt
      // Stage 1: Dry salt-dusted asphalt patches (roughness ~0.92)
      // Stage 2: Damp darkened tire tracks along the entrance approach (roughness ~0.58)
      // Stage 3: Thin reflective icy meltwater puddles in low depressions (roughness ~0.14)
      let r = 38 + grain + micro;
      let g = 42 + grain + micro;
      let b = 50 + grain + micro;
      let rough = 0.90 + (hash2d(x, y, 947) - 0.5) * 0.06;
      let ao = 0.86 + (hash2d(x >> 1, y >> 1, 953) - 0.5) * 0.12;
      let h = 0.48 + (grain + micro) * 0.009;

      // Stage 1: Dry road-salt dusted outer margins & ridges (r ~0.92)
      const edgeDist = Math.min(nx, 1 - nx);
      if (edgeDist < 0.22) {
        const edgeFactor = (1 - edgeDist / 0.22);
        const streak = 0.52 + 0.48 * valueNoise(nx * 24, ny * 6, 977);
        const saltAlpha = Math.min(0.36, edgeFactor * edgeFactor * streak * 0.40);
        r = r * (1 - saltAlpha) + 162 * saltAlpha;
        g = g * (1 - saltAlpha) + 170 * saltAlpha;
        b = b * (1 - saltAlpha) + 182 * saltAlpha;
        rough = Math.max(rough, 0.92);
      }

      // Stage 2: Damp darkened tire tracks (x ~ 0.34 and 0.66, r ~0.58)
      const trackA = Math.exp(-Math.pow((nx - 0.34) / 0.075, 2));
      const trackB = Math.exp(-Math.pow((nx - 0.66) / 0.075, 2));
      const track = Math.min(1, trackA + trackB);
      if (track > 0.04) {
        r = r * (1 - track * 0.40) + 20 * (track * 0.40);
        g = g * (1 - track * 0.40) + 23 * (track * 0.40);
        b = b * (1 - track * 0.40) + 29 * (track * 0.40);
        rough = rough * (1 - track * 0.85) + 0.58 * (track * 0.85);
        h -= track * 0.05;
      }

      // Stage 3: Thin reflective icy meltwater puddles in low spots (r ~0.14)
      const puddleN = fbm(nx * 3.8 + 0.7, ny * 3.8 + 1.2, 967, 3);
      const puddle = Math.max(0, Math.min(1, (0.37 - puddleN) * 9.5));
      if (puddle > 0.02) {
        r = r * (1 - puddle * 0.52) + 10 * (puddle * 0.52);
        g = g * (1 - puddle * 0.52) + 16 * (puddle * 0.52);
        b = b * (1 - puddle * 0.52) + 26 * (puddle * 0.52);
        rough = rough * (1 - puddle) + 0.14 * puddle;
        h = h * (1 - puddle * 0.85) + 0.14 * puddle;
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
        ? createTerrazzoMarbleTextures(1024)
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
          r = 34; g = 36; b = 42;
          rough = 0.92;
          ao = 0.42;
          h = 0.12;
        } else {
          // Wave 24 Gritty DR4 Weathered Slate-Stone Mall Terrazzo (kills bright white dollhouse floor!)
          const grime = fbm(nx * 4.5 + 2.1, ny * 4.5 + 1.4, seed + 29, 3);
          const smear = fbm(nx * 10.5, ny * 10.5, seed + 53, 3);
          const base = 98 + (n1 - 0.5) * 26 - grime * 22;
          r = base - 2;
          g = base + 1;
          b = base + 6;
          if (fleck > 0.86) {
            r *= 0.56; g *= 0.56; b *= 0.60;
          } else if (fleck < 0.07) {
            r = Math.min(180, r + 18); g = Math.min(184, g + 18); b = Math.min(192, b + 20);
          }
          // Subtle dried outbreak scuff/rust-blood smudges in worn tile spots
          if (smear > 0.68 && grime > 0.52) {
            const smAmt = Math.min(1, (smear - 0.68) * 4.2);
            r = r * (1 - smAmt * 0.45) + 58 * (smAmt * 0.45);
            g = g * (1 - smAmt * 0.62) + 20 * (smAmt * 0.62);
            b = b * (1 - smAmt * 0.62) + 22 * (smAmt * 0.62);
          }
          rough = 0.22 + scuff * 0.36;
          ao = 0.82 + n1 * 0.14 - grime * 0.10;
          h = 0.52 + n1 * 0.12 - scuff * 0.08;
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
        // Wave 24 Anti-Plastic Rule #4: True 3-Stage Wet Winter Asphalt
        // Stage 1: Dry salt-dusted asphalt patches (r ~0.92)
        // Stage 2: Damp darkened tire tracks along the entrance approach (r ~0.58)
        // Stage 3: Thin reflective icy meltwater puddles in low spots (r ~0.14)
        const grit = valueNoise(nx * 96, ny * 96, seed + 5);
        const macro = fbm(nx * 5.5, ny * 5.5, seed + 17, 4);
        const puddleField = fbm(nx * 4.2 + 1.3, ny * 4.2 + 0.7, seed + 73, 4);
        const crack = Math.abs(fbm(nx * 14, ny * 14, seed + 41, 3) - 0.5);
        const trackA = Math.exp(-Math.pow((nx - 0.32) / 0.095, 2));
        const trackB = Math.exp(-Math.pow((nx - 0.68) / 0.095, 2));
        const tireDamp = Math.max(trackA, trackB) * (0.72 + 0.28 * valueNoise(nx * 12, ny * 18, seed + 91));
        const puddleMask = Math.max(0, Math.min(1, (0.37 - puddleField) * 8.5));
        const saltDust = Math.max(0, Math.min(1, (macro - 0.56) * 4.2)) * (1 - tireDamp * 0.85) * (1 - puddleMask);
        const stallLine = (Math.abs(nx - 0.08) < 0.015 || Math.abs(nx - 0.92) < 0.015) && ny > 0.08 && ny < 0.92;

        let ar = 40 + grit * 24 + macro * 12;
        let ag = 44 + grit * 24 + macro * 14;
        let ab = 54 + grit * 26 + macro * 16;
        if (crack < 0.024) { ar *= 0.52; ag *= 0.52; ab *= 0.56; }
        if (stallLine) {
          ar = ar * 0.38 + 214 * 0.62;
          ag = ag * 0.38 + 184 * 0.62;
          ab = ab * 0.38 + 92 * 0.62;
        }
        ar = ar * (1 - saltDust * 0.55) + (188 + grit * 26) * (saltDust * 0.55);
        ag = ag * (1 - saltDust * 0.55) + (196 + grit * 24) * (saltDust * 0.55);
        ab = ab * (1 - saltDust * 0.55) + (210 + grit * 20) * (saltDust * 0.55);

        const dampDark = 1 - tireDamp * 0.38;
        ar *= dampDark;
        ag *= dampDark;
        ab *= dampDark * 1.04;

        const puddleDark = 1 - puddleMask * 0.50;
        r = ar * puddleDark + 12 * puddleMask;
        g = ag * puddleDark + 18 * puddleMask;
        b = ab * puddleDark + 30 * puddleMask;

        const rDry = 0.90 + grit * 0.05;
        const rDamp = 0.58 - grit * 0.04;
        const rStage12 = rDry * (1 - tireDamp) + rDamp * tireDamp;
        rough = rStage12 * (1 - puddleMask) + 0.14 * puddleMask;

        ao = crack < 0.024 ? 0.48 : (0.74 + grit * 0.14 - puddleMask * 0.12);
        h = (0.38 + grit * 0.24 - (crack < 0.024 ? 0.28 : 0)) * (1 - puddleMask * 0.85) + 0.12 * puddleMask;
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

  // 3) Wave 25 Real Shopping-Center Interior Depth: stocked shelves, clothing racks, glowing SALE neon & display mannequins
  ctx.fillStyle = "rgba(8,10,16,0.78)";
  ctx.fillRect(0, 0, 256, 24);
  // Warm interior ceiling strip lights
  ctx.fillStyle = dimOutbreak ? "rgba(255,150,120,0.55)" : "rgba(255,236,195,0.85)";
  ctx.fillRect(22, 10, 54, 5);
  ctx.fillRect(100, 10, 56, 5);
  ctx.fillRect(180, 10, 54, 5);
  // Glowing neon SALE sign inside window bay
  ctx.fillStyle = "rgba(195,28,36,0.88)";
  ctx.fillRect(102, 46, 52, 22);
  ctx.fillStyle = "rgba(255,238,200,0.95)";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("SALE", 128, 62);
  // Deep stocked retail shelving units & hanging clothes silhouettes
  ctx.fillStyle = "rgba(12,14,22,0.76)";
  ctx.fillRect(12, 118, 68, 128);
  ctx.fillRect(94, 110, 68, 136);
  ctx.fillRect(176, 122, 68, 124);
  // Lit shelf strips with merchandise silhouettes
  const shelfLit = dimOutbreak ? "rgba(195,85,78,0.42)" : "rgba(255,214,148,0.62)";
  ctx.fillStyle = shelfLit;
  for (const sy of [138, 166, 194, 222]) {
    ctx.fillRect(16, sy, 60, 5);
    ctx.fillRect(98, sy - 6, 60, 5);
    ctx.fillRect(180, sy + 2, 60, 5);
  }
  // Merchandise boxes / hanging silhouettes on shelves
  ctx.fillStyle = "rgba(26,30,42,0.82)";
  for (let i = 0; i < 9; i++) {
    const mx = 18 + i * 24 + (i % 3) * 3;
    ctx.fillRect(mx, 126 + (i % 2) * 28, 12, 12);
    ctx.fillRect(mx + 4, 182 + (i % 3) * 14, 10, 14);
  }
  // Subtle interior glass divider posts
  ctx.fillStyle = "rgba(10,13,20,0.68)";
  ctx.fillRect(83, 0, 6, 256);
  ctx.fillRect(167, 0, 6, 256);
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


// === WAVE 24: Anti-Plastic 3D Structure & Character Material Realism Helpers ===

let _shoppingBagTex: THREE.CanvasTexture | null = null;
export function getShoppingBagTexture(): THREE.CanvasTexture {
  if (_shoppingBagTex) return _shoppingBagTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#dfd7ca";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 256; x += 4) {
      const h = Math.sin(x * 19.3 + y * 47.1) * 43758.5453;
      const f = h - Math.floor(h);
      const v = Math.round(206 + f * 26);
      ctx.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
      ctx.fillRect(x, y, 4, 2);
    }
  }
  ctx.fillStyle = "rgba(24,20,18,0.18)";
  ctx.fillRect(0, 0, 256, 30);
  ctx.fillStyle = "rgba(18,16,14,0.38)";
  ctx.fillRect(0, 30, 256, 3);
  ctx.fillStyle = "rgba(20,18,16,0.24)";
  ctx.fillRect(36, 0, 3, 256);
  ctx.fillRect(217, 0, 3, 256);
  ctx.fillStyle = "rgba(220,182,102,0.78)";
  ctx.fillRect(24, 96, 208, 6);
  ctx.fillRect(24, 152, 208, 4);
  ctx.strokeStyle = "rgba(228,196,120,0.82)";
  ctx.lineWidth = 3;
  ctx.strokeRect(64, 108, 128, 38);
  ctx.fillStyle = "rgba(242,226,184,0.86)";
  ctx.font = "bold 18px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("WINTERMALL", 128, 127);
  const botGrad = ctx.createLinearGradient(0, 208, 0, 256);
  botGrad.addColorStop(0, "rgba(0,0,0,0)");
  botGrad.addColorStop(1, "rgba(12,10,8,0.40)");
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, 208, 256, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _shoppingBagTex = tex;
  return tex;
}

let _giftParcelTex: THREE.CanvasTexture | null = null;
export function getGiftParcelTexture(): THREE.CanvasTexture {
  if (_giftParcelTex) return _giftParcelTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#dad0c2";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  for (let i = -256; i < 512; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(18,12,8,0.32)";
  ctx.fillRect(108, 0, 44, 256);
  ctx.fillRect(0, 108, 256, 44);
  const ribGradV = ctx.createLinearGradient(112, 0, 144, 0);
  ribGradV.addColorStop(0, "#9e7420");
  ribGradV.addColorStop(0.5, "#dfc06a");
  ribGradV.addColorStop(1, "#8e661c");
  ctx.fillStyle = ribGradV;
  ctx.fillRect(112, 0, 32, 256);
  const ribGradH = ctx.createLinearGradient(0, 112, 0, 144);
  ribGradH.addColorStop(0, "#9e7420");
  ribGradH.addColorStop(0.5, "#dfc06a");
  ribGradH.addColorStop(1, "#8e661c");
  ctx.fillStyle = ribGradH;
  ctx.fillRect(0, 112, 256, 32);
  ctx.fillStyle = "#e6cc82";
  ctx.beginPath();
  ctx.arc(128, 128, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#765212";
  ctx.lineWidth = 2;
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _giftParcelTex = tex;
  return tex;
}

let _concretePillarTex: THREE.CanvasTexture | null = null;
export function getWeatheredConcretePillarTexture(): THREE.CanvasTexture {
  if (_concretePillarTex) return _concretePillarTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#626973";
  ctx.fillRect(0, 0, 256, 512);
  for (let y = 0; y < 512; y += 3) {
    for (let x = 0; x < 256; x += 3) {
      const h = Math.sin(x * 13.7 + y * 31.3) * 43758.5453;
      const f = h - Math.floor(h);
      const blotch = Math.sin(x * 0.045) * Math.cos(y * 0.025) * 10;
      const v = Math.max(38, Math.min(172, Math.round(96 + (f - 0.5) * 32 + blotch)));
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      ctx.fillRect(x, y, 3, 3);
    }
  }
  for (const sy of [96, 208, 320, 428]) {
    ctx.fillStyle = "rgba(18,22,28,0.52)";
    ctx.fillRect(0, sy, 256, 3);
    ctx.fillStyle = "rgba(210,218,228,0.16)";
    ctx.fillRect(0, sy + 3, 256, 2);
    for (const tx of [48, 128, 208]) {
      ctx.fillStyle = "rgba(16,20,26,0.65)";
      ctx.beginPath();
      ctx.arc(tx, sy - 24, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const grimeGrad = ctx.createLinearGradient(0, 368, 0, 512);
  grimeGrad.addColorStop(0, "rgba(24,28,34,0.0)");
  grimeGrad.addColorStop(0.55, "rgba(204,214,224,0.30)");
  grimeGrad.addColorStop(1, "rgba(18,22,28,0.64)");
  ctx.fillStyle = grimeGrad;
  ctx.fillRect(0, 368, 256, 144);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  _concretePillarTex = tex;
  return tex;
}

let _hazardChevronTex: THREE.CanvasTexture | null = null;
export function getHazardChevronTexture(): THREE.CanvasTexture {
  if (_hazardChevronTex) return _hazardChevronTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#d89c22";
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = "#161920";
  for (let x = -128; x < 384; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 30, 128);
    ctx.lineTo(x + 94, 0);
    ctx.lineTo(x + 64, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "rgba(16,18,22,0.60)";
  ctx.fillRect(0, 0, 256, 8);
  ctx.fillRect(0, 120, 256, 8);
  for (let i = 0; i < 40; i++) {
    const sx = (i * 37) % 256;
    const sy = 14 + ((i * 53) % 98);
    ctx.fillStyle = "rgba(255,244,210,0.14)";
    ctx.fillRect(sx, sy, 14, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(2, 1);
  tex.needsUpdate = true;
  _hazardChevronTex = tex;
  return tex;
}

export function createPaperShoppingBagGeometry(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(0.34, 0.40, 0.16, 1, 1, 1);
  const pos = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = y + 0.20;
    const t = ny / 0.40;
    const sx = 1.04 - t * 0.14;
    const sz = 1.06 - t * 0.26;
    pos.setXYZ(i, x * sx, ny, z * sz);
  }
  body.computeVertexNormals();
  const handleParts: THREE.BufferGeometry[] = [body];
  for (const zSide of [-0.052, 0.052]) {
    const arch = new THREE.TorusGeometry(0.055, 0.008, 3, 4, Math.PI);
    arch.translate(0, 0.395, zSide);
    handleParts.push(arch);
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (const g of handleParts) {
    const ng = g.index ? g.toNonIndexed() : g;
    const p = ng.attributes.position;
    const n = ng.attributes.normal;
    const u = ng.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      uvs.push(u ? u.getX(i) : 0.1, u ? u.getY(i) : 0.05);
    }
    if (ng !== g) ng.dispose();
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return ensureUV2(merged);
}

export function tuneCharacterMaterialRealism(sm: THREE.MeshStandardMaterial): void {
  const n = (sm.name || "").toLowerCase();
  const isEyeOrGlass = n.includes("sclera") || n.includes("iris") || n.includes("pupil") || n.includes("eye") || n.includes("visor") || n.includes("glass");
  if (isEyeOrGlass) {
    sm.roughness = Math.min(sm.roughness, 0.24);
    sm.envMapIntensity = 1.25;
    sm.needsUpdate = true;
    return;
  }
  const isMetal = n.includes("metal") || n.includes("brass") || n.includes("gold") || n.includes("buckle") || n.includes("sidearm") || n.includes("filter") || sm.metalness > 0.55;
  const isLeather = n.includes("leather") || n.includes("boot") || n.includes("glove") || n.includes("belt") || n.includes("rubber") || n.includes("tape");
  const isSkin = n.includes("skin") || n.includes("face") || n.includes("lip") || n.includes("hand");
  if (isMetal) {
    sm.roughness = Math.max(0.28, Math.min(0.42, sm.roughness || 0.34));
    sm.envMapIntensity = 1.28;
    if (!sm.bumpMap) { sm.bumpMap = getCharacterMicroDetailBump(); sm.bumpScale = 0.014; }
  } else if (isLeather) {
    // Wave 25 Anti-Doll: weathered matte-satin leather (roughness 0.68-0.78, zero plastic sheen!)
    sm.roughness = Math.max(0.68, Math.min(0.78, sm.roughness || 0.72));
    sm.metalness = Math.min(sm.metalness, 0.05);
    sm.envMapIntensity = 0.74;
    if (!sm.bumpMap) { sm.bumpMap = getCharacterMicroDetailBump(); sm.bumpScale = 0.036; }
  } else if (isSkin) {
    sm.roughness = Math.max(0.62, Math.min(0.70, sm.roughness || 0.66));
    sm.metalness = 0.0;
    sm.envMapIntensity = 0.62;
    if (!sm.bumpMap) { sm.bumpMap = getCharacterMicroDetailBump(); sm.bumpScale = 0.024; }
  } else {
    sm.roughness = Math.max(0.84, Math.min(0.92, sm.roughness || 0.88));
    sm.metalness = Math.min(sm.metalness, 0.03);
    sm.envMapIntensity = 0.72;
    if (!sm.bumpMap) { sm.bumpMap = getCharacterMicroDetailBump(); sm.bumpScale = 0.038; }
  }
  sm.needsUpdate = true;
}

// === WAVE 25: Irregular Dark Dried Blood Splatter & Smeared Drag Decal Texture (Zero Geometric Circles!) ===
let _bloodSplatterTex: THREE.CanvasTexture | null = null;
export function getIrregularBloodSplatterTexture(): THREE.CanvasTexture {
  if (_bloodSplatterTex) return _bloodSplatterTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 256);

  // Irregular jagged central pool made of overlapping offset organic blobs
  const cx = 128, cy = 128;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  const lobes = 28;
  for (let i = 0; i <= lobes; i++) {
    const a = (i / lobes) * Math.PI * 2;
    const jag = 0.55 + 0.28 * Math.sin(a * 3.0 + 0.7) + 0.18 * Math.cos(a * 7.0 - 1.1) + 0.12 * Math.sin(a * 11.0 + 2.3);
    const rad = 52 * jag;
    const px = Math.cos(a) * rad * 1.18;
    const py = Math.sin(a) * rad * 0.86;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, 72);
  grad.addColorStop(0.0, "rgba(74, 6, 9, 0.96)");
  grad.addColorStop(0.55, "rgba(96, 10, 14, 0.90)");
  grad.addColorStop(0.85, "rgba(56, 10, 12, 0.72)");
  grad.addColorStop(1.0, "rgba(42, 8, 10, 0.0)");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Smeared directional drag streaks & splatter tails
  for (let i = 0; i < 16; i++) {
    const a = (i * 2.39996) + 0.25;
    const dist = 36 + (i % 5) * 14;
    const len = 18 + (i % 4) * 12;
    const w = 2.4 + (i % 3) * 1.8;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist);
    ctx.rotate(a);
    ctx.fillStyle = i % 2 === 0 ? "rgba(82, 8, 11, 0.86)" : "rgba(58, 9, 11, 0.78)";
    ctx.beginPath();
    ctx.ellipse(0, 0, len * 0.5, w, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Fine arterial satellite droplets & dried grime flecks
  for (let i = 0; i < 42; i++) {
    const a = i * 1.913;
    const r = 48 + ((i * 23) % 68);
    const dr = 1.6 + (i % 5) * 1.1;
    ctx.fillStyle = i % 3 === 0 ? "rgba(64, 7, 10, 0.84)" : "rgba(98, 12, 16, 0.82)";
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, dr * 1.35, dr * 0.75, a, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _bloodSplatterTex = tex;
  return tex;
}


let cornerAOCache: THREE.CanvasTexture | null = null;
/**
 * Wave 28: Soft vertical alpha-gradient dark Corner AO skirt texture
 * rgba(5, 8, 14, 0.68) at floor junction fading smoothly to 0.0 at top (0.55m height).
 */
export function getCornerAOTexture(): THREE.CanvasTexture {
  if (cornerAOCache) return cornerAOCache;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 64, 128);
  const grad = ctx.createLinearGradient(0, 128, 0, 0);
  grad.addColorStop(0.0, "rgba(5, 8, 14, 0.70)");
  grad.addColorStop(0.22, "rgba(5, 8, 14, 0.44)");
  grad.addColorStop(0.55, "rgba(5, 8, 14, 0.16)");
  grad.addColorStop(1.0, "rgba(5, 8, 14, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cornerAOCache = tex;
  return tex;
}

// === WAVE 29: DR4 Blackest-Friday Outbreak Floor Debris, Road Flares, Mall Wayfinding & UG Parking Markings ===
let outbreakDebrisCache: THREE.CanvasTexture | null = null;
/**
 * Wave 29: Alpha-blended Blackest-Friday outbreak floor scatter texture
 * (crumpled -70% SALE paper flyers, glittering broken storefront glass shards, trampled pine needles, footprints & oil smudges).
 */
export function getOutbreakFloorDebrisTexture(): THREE.CanvasTexture {
  if (outbreakDebrisCache) return outbreakDebrisCache;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 512, 512);

  // Subtle dark grime & shoe-scuff smudges
  for (let i = 0; i < 16; i++) {
    const sx = 64 + ((i * 97) % 384);
    const sy = 64 + ((i * 151) % 384);
    const sr = 26 + (i % 5) * 12;
    const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, sr);
    g.addColorStop(0, "rgba(12, 14, 18, 0.34)");
    g.addColorStop(1, "rgba(12, 14, 18, 0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Muddy boot footprints
  for (let i = 0; i < 8; i++) {
    const fx = 90 + ((i * 131) % 330);
    const fy = 85 + ((i * 179) % 340);
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate((i * 1.13) % (Math.PI * 2));
    ctx.fillStyle = "rgba(18, 20, 24, 0.38)";
    ctx.beginPath();
    ctx.ellipse(0, -10, 9, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, 12, 7.5, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Trampled dark-green pine needles
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 65; i++) {
    const nx = 44 + ((i * 83) % 424);
    const ny = 44 + ((i * 127) % 424);
    const ang = ((i * 53) % 314) / 100;
    const len = 10 + (i % 12);
    ctx.strokeStyle = i % 2 === 0 ? "rgba(32, 62, 36, 0.78)" : "rgba(48, 76, 40, 0.68)";
    ctx.beginPath();
    ctx.moveTo(nx, ny);
    ctx.lineTo(nx + Math.cos(ang) * len, ny + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Crumpled -70% BLACKEST FRIDAY paper flyers (6 organic scattered sheets)
  const flyers: [number, number, number, string, string][] = [
    [124, 138, 0.38, "#e6dfd2", "#b81d24"],
    [352, 162, -0.62, "#dfd6c4", "#a81a20"],
    [214, 344, 0.85, "#eae3d4", "#c42026"],
    [388, 358, -0.28, "#d8cfbe", "#9e1820"],
    [98, 320, -1.12, "#e2dacb", "#b81d24"],
    [275, 112, 1.35, "#ddd4c2", "#a51b22"],
  ];
  for (const [fx, fy, rot, paper, accent] of flyers) {
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(rot);
    ctx.fillStyle = "rgba(8, 10, 14, 0.42)";
    ctx.fillRect(-26, -18, 56, 38);
    ctx.fillStyle = paper;
    ctx.beginPath();
    ctx.moveTo(-28, -20);
    ctx.lineTo(26, -18);
    ctx.lineTo(29, 19);
    ctx.lineTo(-25, 21);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(-26, -18, 52, 12);
    ctx.fillStyle = "#fff8ee";
    ctx.font = "900 10px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("-70% SALE", 0, -12);
    ctx.fillStyle = "rgba(30, 32, 38, 0.58)";
    ctx.fillRect(-22, 0, 42, 3);
    ctx.fillRect(-22, 6, 32, 3);
    ctx.fillRect(-22, 12, 38, 3);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-18, -19);
    ctx.lineTo(14, 19);
    ctx.stroke();
    ctx.restore();
  }

  // Glittering angular broken storefront glass shards
  for (let i = 0; i < 42; i++) {
    const gx = 56 + ((i * 113) % 400);
    const gy = 56 + ((i * 167) % 400);
    const sz = 5 + (i % 9);
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate((i * 0.91) % (Math.PI * 2));
    ctx.fillStyle = i % 3 === 0 ? "rgba(235, 248, 255, 0.88)" : "rgba(182, 224, 248, 0.65)";
    ctx.beginPath();
    ctx.moveTo(0, -sz);
    ctx.lineTo(sz * 0.85, sz * 0.35);
    ctx.lineTo(-sz * 0.65, sz * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  outbreakDebrisCache = tex;
  return tex;
}

let flareBounceCache: THREE.CanvasTexture | null = null;
export function getFlareFloorBounceTexture(): THREE.CanvasTexture {
  if (flareBounceCache) return flareBounceCache;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 3, 64, 64, 62);
  g.addColorStop(0.0, "rgba(255, 160, 120, 0.95)");
  g.addColorStop(0.18, "rgba(255, 48, 32, 0.72)");
  g.addColorStop(0.55, "rgba(210, 22, 18, 0.28)");
  g.addColorStop(1.0, "rgba(180, 12, 12, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  flareBounceCache = tex;
  return tex;
}

let mallWayfindingCache: THREE.CanvasTexture | null = null;
export function getMallWayfindingSignTexture(): THREE.CanvasTexture {
  if (mallWayfindingCache) return mallWayfindingCache;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#171c24";
  ctx.fillRect(0, 0, 1024, 256);
  for (let y = 0; y < 256; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(0, y, 1024, 1);
  }
  ctx.fillStyle = "#11161f";
  ctx.fillRect(28, 28, 968, 200);
  ctx.strokeStyle = "#c9a054";
  ctx.lineWidth = 5;
  ctx.strokeRect(28, 28, 968, 200);
  ctx.fillStyle = "rgba(214, 168, 84, 0.45)";
  ctx.fillRect(54, 128, 916, 2);
  ctx.fillStyle = "#fff3d6";
  ctx.font = "800 40px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("ATRIUM   ·   FOOD COURT   ·   ARCADE", 512, 82);
  ctx.fillStyle = "#f2be5c";
  ctx.font = "700 30px system-ui, -apple-system, sans-serif";
  ctx.fillText("←  ROLLTREPPE OG1       ·       UG PARKDECK B1  ↓", 512, 178);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  mallWayfindingCache = tex;
  return tex;
}

let ugParkingMarkingsCache: THREE.CanvasTexture | null = null;
export function getUgParkingMarkingsTexture(): THREE.CanvasTexture {
  if (ugParkingMarkingsCache) return ugParkingMarkingsCache;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = "rgba(10, 12, 16, 0.42)";
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(155, 0);
  ctx.bezierCurveTo(165, 160, 145, 340, 160, 512);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(355, 0);
  ctx.bezierCurveTo(365, 160, 345, 340, 360, 512);
  ctx.stroke();
  ctx.fillStyle = "rgba(222, 226, 232, 0.72)";
  ctx.fillRect(18, 12, 16, 488);
  ctx.fillRect(478, 12, 16, 488);
  ctx.fillRect(18, 12, 476, 14);
  ctx.fillStyle = "rgba(224, 168, 52, 0.76)";
  for (let y = 52; y < 480; y += 92) {
    ctx.fillRect(249, y, 14, 54);
  }
  ctx.fillStyle = "rgba(232, 236, 240, 0.76)";
  ctx.font = "900 44px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("B1 · AUSFAHRT", 256, 140);
  ctx.beginPath();
  ctx.moveTo(256, 210);
  ctx.lineTo(318, 286);
  ctx.lineTo(280, 286);
  ctx.lineTo(280, 392);
  ctx.lineTo(232, 392);
  ctx.lineTo(232, 286);
  ctx.lineTo(194, 286);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(228, 174, 62, 0.78)";
  ctx.font = "800 32px system-ui, -apple-system, sans-serif";
  ctx.fillText("LAGER  →", 256, 456);
  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 160; i++) {
    const cx = (i * 97) % 512;
    const cy = (i * 151) % 512;
    ctx.fillStyle = "rgba(0,0,0," + (0.18 + (i % 4) * 0.14).toFixed(2) + ")";
    ctx.fillRect(cx, cy, 8 + (i % 18), 6 + (i % 14));
  }
  ctx.globalCompositeOperation = "source-over";
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  ugParkingMarkingsCache = tex;
  return tex;
}

let ugNotausgangCache: THREE.CanvasTexture | null = null;
export function getUgNotausgangSignTexture(): THREE.CanvasTexture {
  if (ugNotausgangCache) return ugNotausgangCache;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#180a0c";
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = "#b81822";
  ctx.fillRect(14, 14, 484, 164);
  ctx.strokeStyle = "#ffd6d8";
  ctx.lineWidth = 5;
  ctx.strokeRect(20, 20, 472, 152);
  ctx.fillStyle = "#fff4f4";
  ctx.font = "900 54px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("NOTAUSGANG  →", 256, 98);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  ugNotausgangCache = tex;
  return tex;
}
