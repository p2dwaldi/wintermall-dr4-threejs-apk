import * as THREE from "three";

/**
 * Wave 3 Volumetric GPU Fire, Charcoal Smoke & Flying Embers System
 * Tuned strictly to avoid pure-white additive blowout:
 * - NormalBlending flame tongues (vivid orange #ff6a00, crimson #cc1a00, golden core #ffcc33)
 * - Dark rising charcoal smoke wisps
 * - Spiraling glowing orange-gold ember particles
 * - Gunmetal blade + red propane tank + copper pipe remain 100% clearly visible!
 */

let _softEmberTex: THREE.CanvasTexture | null = null;
export function getSoftEmberTexture(): THREE.CanvasTexture {
  if (_softEmberTex) return _softEmberTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 64, 64);
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0.0, "rgba(255, 248, 210, 1.0)");
  g.addColorStop(0.28, "rgba(255, 168, 52, 0.92)");
  g.addColorStop(0.62, "rgba(235, 78, 16, 0.42)");
  g.addColorStop(1.0, "rgba(180, 30, 0, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _softEmberTex = tex;
  return tex;
}

const VOLUMETRIC_FIRE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSwingSpeed;
  varying vec2 vUv;
  varying float vHeight;

  void main() {
    vUv = uv;
    vHeight = uv.y;
    vec3 pos = position;
    float sway = sin(uTime * 11.0 + uv.y * 6.5 + pos.x * 9.0) * 0.042 * uv.y;
    float trail = uSwingSpeed * 0.11 * uv.y * uv.y;
    pos.x += sway + trail;
    pos.z += cos(uTime * 8.5 + uv.y * 5.2) * 0.032 * uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const VOLUMETRIC_FIRE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uCoreColor;
  uniform vec3 uMidColor;
  uniform vec3 uOuterColor;
  varying vec2 vUv;
  varying float vHeight;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.05 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float radial = abs(vUv.x - 0.5) * 2.0;
    vec2 flowUv = vec2(vUv.x * 3.2, vUv.y * 3.8 - uTime * 4.4);
    float n1 = fbm(flowUv);
    float n2 = fbm(flowUv * 2.1 - vec2(0.3, uTime * 2.9));
    float turb = n1 * 0.62 + n2 * 0.38;

    // Licking separate flame tongues along blade edges (leave partial gaps so dark gunmetal blade reads clearly!)
    float tongues = smoothstep(0.24, 0.85, turb);
    float shape = 1.0 - smoothstep(0.10, 0.94, radial + vHeight * 0.38 - turb * 0.58);
    float baseFade = smoothstep(0.0, 0.10, vHeight) * (1.0 - smoothstep(0.72, 1.0, vHeight));
    float density = clamp(shape * baseFade * (0.55 + tongues * 0.95) * uIntensity, 0.0, 1.0);

    if (density < 0.08) discard;

    // Rich blackbody palette: deep crimson (#cc1a00) -> vivid orange (#ff6a00) -> golden core (#ffcc33)
    // Strictly capped below white blowout!
    vec3 col = mix(uOuterColor, uMidColor, smoothstep(0.14, 0.56, density));
    col = mix(col, uCoreColor, smoothstep(0.68, 0.96, density) * (1.0 - vHeight * 0.45));
    col = clamp(col * 1.06, vec3(0.0), vec3(1.12, 0.86, 0.32));

    gl_FragColor = vec4(col, clamp(density * 0.82, 0.0, 0.86));
  }
`;

const VOLUMETRIC_SMOKE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;
  varying float vHeight;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    float radial = abs(vUv.x - 0.5) * 2.0;
    float n = noise(vec2(vUv.x * 3.0, vUv.y * 3.5 - uTime * 2.4)) * 0.65
            + noise(vec2(vUv.x * 6.0 + 2.0, vUv.y * 6.0 - uTime * 3.6)) * 0.35;
    float mask = (1.0 - smoothstep(0.12, 0.95, radial - n * 0.38))
               * smoothstep(0.14, 0.44, vHeight)
               * (1.0 - smoothstep(0.76, 1.0, vHeight));
    float alpha = clamp(mask * n * 0.58 * uIntensity, 0.0, 0.58);
    if (alpha < 0.04) discard;
    // Dark rising charcoal smoke with subtle warm ember underglow at base
    vec3 smokeCol = mix(vec3(0.24, 0.09, 0.04), vec3(0.055, 0.052, 0.058), smoothstep(0.18, 0.58, vHeight));
    gl_FragColor = vec4(smokeCol, alpha);
  }
`;

export interface VolumetricFireOptions {
  width?: number;
  height?: number;
  coreColor?: number;
  midColor?: number;
  outerColor?: number;
  withLight?: boolean;
  lightIntensity?: number;
}

export class VolumetricFireEmitter {
  public readonly group = new THREE.Group();
  private readonly fireMat: THREE.ShaderMaterial;
  private readonly smokeMat: THREE.ShaderMaterial;
  private readonly emberPoints: THREE.Points;
  private readonly emberBasePos: Float32Array;
  private readonly emberPhases: Float32Array;
  private readonly flameHeight: number;
  private readonly flameWidth: number;
  public readonly light?: THREE.PointLight;

  constructor(opts: VolumetricFireOptions = {}) {
    const w = opts.width ?? 0.30;
    const h = opts.height ?? 1.05;
    this.flameWidth = w;
    this.flameHeight = h;

    this.fireMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSwingSpeed: { value: 0 },
        uIntensity: { value: 1.0 },
        uCoreColor: { value: new THREE.Color(opts.coreColor ?? 0xffcc33) },
        uMidColor: { value: new THREE.Color(opts.midColor ?? 0xff6a00) },
        uOuterColor: { value: new THREE.Color(opts.outerColor ?? 0xcc1a00) },
      },
      vertexShader: VOLUMETRIC_FIRE_VERT,
      fragmentShader: VOLUMETRIC_FIRE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });

    this.smokeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSwingSpeed: { value: 0 },
        uIntensity: { value: 1.0 },
      },
      vertexShader: VOLUMETRIC_FIRE_VERT,
      fragmentShader: VOLUMETRIC_SMOKE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });

    // Offset flame ribbons slightly along blade edges so dark gunmetal steel blade stays clearly visible!
    const fireGeo = new THREE.PlaneGeometry(w, h, 4, 12);
    fireGeo.translate(0, h * 0.5, 0);
    for (let i = 0; i < 2; i++) {
      const card = new THREE.Mesh(fireGeo, this.fireMat);
      card.rotation.y = (i * Math.PI) / 2 + 0.35;
      card.position.x = (i === 0 ? 1 : -1) * 0.022;
      card.renderOrder = 12;
      this.group.add(card);
    }

    // Dark rising charcoal smoke wisp plumes trailing above blade
    const smokeGeo = new THREE.PlaneGeometry(w * 1.45, h * 1.28, 4, 10);
    smokeGeo.translate(0, h * 0.72, 0);
    for (let i = 0; i < 2; i++) {
      const sc = new THREE.Mesh(smokeGeo, this.smokeMat);
      sc.rotation.y = (i * Math.PI) / 2 + 0.75;
      sc.renderOrder = 11;
      this.group.add(sc);
    }

    // Wave 35 (Nora Wave-34 Polish): Soft circular radial-gradient alpha glow ember sprites hugging tightly near blade (ZERO square quads!)
    const emberCount = 20;
    const posArr = new Float32Array(emberCount * 3);
    this.emberBasePos = new Float32Array(emberCount * 3);
    this.emberPhases = new Float32Array(emberCount);
    for (let i = 0; i < emberCount; i++) {
      const a = (i / emberCount) * Math.PI * 2;
      const r = 0.02 + (i % 4) * 0.014;
      this.emberBasePos[i * 3] = Math.cos(a) * r;
      this.emberBasePos[i * 3 + 1] = (i / emberCount) * h * 0.92;
      this.emberBasePos[i * 3 + 2] = Math.sin(a) * r;
      this.emberPhases[i] = i * 0.73;
      posArr[i * 3] = this.emberBasePos[i * 3];
      posArr[i * 3 + 1] = this.emberBasePos[i * 3 + 1];
      posArr[i * 3 + 2] = this.emberBasePos[i * 3 + 2];
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
    const emberMat = new THREE.PointsMaterial({
      color: 0xffa638,
      map: getSoftEmberTexture(),
      size: 0.056,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.88,
      alphaTest: 0.02,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.emberPoints = new THREE.Points(emberGeo, emberMat);
    this.emberPoints.renderOrder = 13;
    this.group.add(this.emberPoints);

    if (opts.withLight) {
      this.light = new THREE.PointLight(0xff6a1a, opts.lightIntensity ?? 3.4, 6.2, 1.9);
      this.light.position.set(0, h * 0.55, 0);
      this.group.add(this.light);
    }
  }

  public update(elapsed: number, swingSpeed = 0, intensity = 1.0): void {
    this.fireMat.uniforms.uTime.value = elapsed;
    this.fireMat.uniforms.uSwingSpeed.value = swingSpeed;
    this.fireMat.uniforms.uIntensity.value = intensity;
    this.smokeMat.uniforms.uTime.value = elapsed;
    this.smokeMat.uniforms.uSwingSpeed.value = swingSpeed;
    this.smokeMat.uniforms.uIntensity.value = intensity;

    // Animate rising embers
    const posAttr = this.emberPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const count = this.emberPhases.length;
    for (let i = 0; i < count; i++) {
      const ph = this.emberPhases[i];
      const life = ((elapsed * (1.1 + (i % 3) * 0.35) + ph) % 1.0);
      const ang = ph * 3.1 + elapsed * 3.2;
      const rad = (0.022 + life * this.flameWidth * 0.30);
      arr[i * 3] = Math.cos(ang) * rad + swingSpeed * life * 0.08;
      arr[i * 3 + 1] = life * (this.flameHeight * 1.02);
      arr[i * 3 + 2] = Math.sin(ang) * rad;
    }
    posAttr.needsUpdate = true;

    if (this.light) {
      const flicker = 0.88 + 0.18 * Math.sin(elapsed * 19.0) + 0.10 * Math.cos(elapsed * 33.0);
      this.light.intensity = 3.2 * intensity * flicker;
    }
  }
}

/**
 * Melee Swing Arc Trail Ribbon (Zero-GC, vibrant crimson-orange fire slash arc).
 */
export class SwingArcTrail {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private alpha = 0;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.RingGeometry(0.95, 2.35, 22, 1, -Math.PI * 0.42, Math.PI * 0.84);
    geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uAlpha: { value: 0 },
        uColor: { value: new THREE.Color(0xff6a00) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlpha;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float edge = smoothstep(0.0, 0.25, vUv.x) * (1.0 - smoothstep(0.75, 1.0, vUv.x));
          float radial = smoothstep(0.0, 0.4, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
          float a = edge * radial * uAlpha * 0.72;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor * 1.15, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.visible = false;
    this.mesh.renderOrder = 14;
    scene.add(this.mesh);
  }

  public trigger(pos: THREE.Vector3, yaw: number, colorHex: number, isHeavy: boolean): void {
    this.mesh.position.set(pos.x, pos.y + 1.15, pos.z);
    this.mesh.rotation.set(isHeavy ? 0.14 : -0.10, yaw, 0);
    this.mesh.scale.setScalar(isHeavy ? 1.18 : 0.96);
    this.mat.uniforms.uColor.value.setHex(colorHex);
    this.alpha = 1.0;
    this.mesh.visible = true;
  }

  public update(dt: number): void {
    if (this.alpha <= 0) return;
    this.alpha = Math.max(0, this.alpha - dt * 4.4);
    this.mat.uniforms.uAlpha.value = this.alpha;
    if (this.alpha <= 0.01) this.mesh.visible = false;
  }
}
