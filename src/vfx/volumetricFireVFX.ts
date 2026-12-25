import * as THREE from "three";

/**
 * Volumetric GPU Particle Fire & Rising Smoke Shader (Three.js PR #36137 inspired)
 * WebGL 2 compatible, zero voxel grid, zero sorting overhead, multi-slice volumetric depth
 * + dynamic warm flickering point light for Flammenschwert & burning zombies.
 */
const VOLUMETRIC_FIRE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSway;
  varying vec2 vUv;
  varying float vHeight;

  void main() {
    vUv = uv;
    vHeight = uv.y;
    vec3 p = position;
    float wave = sin(uTime * 11.0 + p.y * 5.2 + p.x * 4.0) * 0.032 * uv.y * (1.0 + uSway * 2.2);
    float waveZ = cos(uTime * 9.3 + p.y * 4.6) * 0.028 * uv.y * (1.0 + uSway * 2.2);
    p.x += wave;
    p.z += waveZ;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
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
      p = p * 2.05 + vec2(1.7, -3.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float radial = abs(vUv.x - 0.5) * 2.0;
    vec2 flowUv = vec2(vUv.x * 2.8, vUv.y * 3.4 - uTime * 3.8);
    float n1 = fbm(flowUv);
    float n2 = fbm(flowUv * 1.9 - vec2(0.0, uTime * 2.4));
    float turb = n1 * 0.65 + n2 * 0.35;

    // Volumetric taper: thick at propane blade base, flickering tongues toward tip
    float shape = 1.0 - smoothstep(0.08, 0.96, radial + vHeight * 0.42 - turb * 0.52);
    float baseFade = smoothstep(0.0, 0.12, vHeight) * (1.0 - smoothstep(0.74, 1.0, vHeight));
    float density = clamp(shape * baseFade * (0.75 + turb * 0.95) * uIntensity, 0.0, 1.0);

    if (density < 0.04) discard;

    // Blackbody temperature ramp: white-gold core -> bright ember orange -> deep crimson outer
    vec3 col = mix(uOuterColor, uMidColor, smoothstep(0.12, 0.55, density));
    col = mix(col, uCoreColor, smoothstep(0.55, 0.92, density));
    gl_FragColor = vec4(col * (1.35 + density * 0.95), density * 0.88);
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
    float n = noise(vec2(vUv.x * 3.0, vUv.y * 3.6 - uTime * 2.1)) * 0.65
            + noise(vec2(vUv.x * 6.0 + 2.0, vUv.y * 6.0 - uTime * 3.2)) * 0.35;
    float mask = (1.0 - smoothstep(0.15, 0.95, radial - n * 0.35))
               * smoothstep(0.18, 0.45, vHeight)
               * (1.0 - smoothstep(0.75, 1.0, vHeight));
    float alpha = clamp(mask * n * 0.44 * uIntensity, 0.0, 0.48);
    if (alpha < 0.03) discard;
    // Warm ember under-glow fading to dark soot smoke
    vec3 soot = mix(vec3(0.32, 0.14, 0.06), vec3(0.08, 0.08, 0.10), smoothstep(0.25, 0.85, vHeight));
    gl_FragColor = vec4(soot, alpha);
  }
`;


function makeCrossedPlanesGeo(w: number, h: number, yOff: number, slices: number, segY: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  let vertBase = 0;
  for (let s = 0; s < slices; s++) {
    const a = (s * Math.PI) / slices;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY;
      const y = yOff + v * h;
      for (let ix = 0; ix <= 1; ix++) {
        const u = ix;
        const xLocal = (u - 0.5) * w;
        pos.push(xLocal * ca, y, xLocal * sa);
        uvs.push(u, v);
      }
    }
    for (let iy = 0; iy < segY; iy++) {
      const row0 = vertBase + iy * 2;
      const row1 = row0 + 2;
      idx.push(row0, row0 + 1, row1 + 1, row0, row1 + 1, row1);
    }
    vertBase += (segY + 1) * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

export class VolumetricFireEmitter {
  public readonly group = new THREE.Group();
  private readonly fireMat: THREE.ShaderMaterial;
  private readonly smokeMat: THREE.ShaderMaterial;
  private readonly light?: THREE.PointLight;
  private readonly baseLightIntensity: number;

  constructor(opts: {
    width?: number;
    height?: number;
    withLight?: boolean;
    lightIntensity?: number;
    coreColor?: number;
    midColor?: number;
    outerColor?: number;
  } = {}) {
    const w = opts.width ?? 0.34;
    const h = opts.height ?? 1.18;

    this.fireMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: Math.random() * 10 },
        uSway: { value: 0 },
        uIntensity: { value: 1.15 },
        uCoreColor: { value: new THREE.Color(opts.coreColor ?? 0xfff3c4) },
        uMidColor: { value: new THREE.Color(opts.midColor ?? 0xff7a1a) },
        uOuterColor: { value: new THREE.Color(opts.outerColor ?? 0xb81d0a) },
      },
      vertexShader: VOLUMETRIC_FIRE_VERT,
      fragmentShader: VOLUMETRIC_FIRE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    this.smokeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: Math.random() * 10 },
        uSway: { value: 0 },
        uIntensity: { value: 0.95 },
      },
      vertexShader: VOLUMETRIC_FIRE_VERT,
      fragmentShader: VOLUMETRIC_SMOKE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });

    // 3 crossed volumetric flame slices merged into 1 DrawCall!
    const fireGeo = makeCrossedPlanesGeo(w, h, 0, 3, 6);
    this.group.add(new THREE.Mesh(fireGeo, this.fireMat));

    // 2 crossed rising smoke plumes merged into 1 DrawCall!
    const smokeGeo = makeCrossedPlanesGeo(w * 1.45, h * 1.28, h * 0.08, 2, 5);
    this.group.add(new THREE.Mesh(smokeGeo, this.smokeMat));

    this.baseLightIntensity = opts.lightIntensity ?? 4.2;
    if (opts.withLight) {
      this.light = new THREE.PointLight(0xff7b24, this.baseLightIntensity, 10.5, 1.7);
      this.light.position.set(0, h * 0.55, 0);
      this.group.add(this.light);
    }
  }

  public update(elapsed: number, sway = 0, intensity = 1.15): void {
    this.fireMat.uniforms.uTime.value = elapsed;
    this.fireMat.uniforms.uSway.value = sway;
    this.fireMat.uniforms.uIntensity.value = intensity;
    this.smokeMat.uniforms.uTime.value = elapsed;
    this.smokeMat.uniforms.uSway.value = sway;
    this.smokeMat.uniforms.uIntensity.value = intensity * 0.85;
    if (this.light) {
      const flicker = 0.84 + 0.16 * Math.sin(elapsed * 23.0) + 0.08 * Math.cos(elapsed * 37.0);
      this.light.intensity = this.baseLightIntensity * flicker * intensity;
    }
  }
}

/**
 * 4-Phase Combat VFX: Phase 2 Release 3D Swing Arc Ribbon Trail
 * Preallocated single curved ribbon mesh, zero per-frame allocations!
 */
export class SwingArcTrail {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private life = 0;
  private maxLife = 0.22;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.RingGeometry(1.15, 2.75, 22, 1, -Math.PI * 0.44, Math.PI * 0.88);
    geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({
      color: 0xff8c24,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  public trigger(pos: THREE.Vector3, yaw: number, colorHex: number, isHeavy: boolean): void {
    this.mesh.position.set(pos.x, pos.y + 1.15, pos.z);
    this.mesh.rotation.set(isHeavy ? 0.12 : -0.06, yaw, isHeavy ? 0.18 : -0.14);
    const s = isHeavy ? 1.24 : 1.0;
    this.mesh.scale.set(s, s, s);
    this.mat.color.setHex(colorHex);
    this.maxLife = isHeavy ? 0.28 : 0.20;
    this.life = this.maxLife;
    this.mesh.visible = true;
  }

  public update(dt: number): void {
    if (this.life <= 0) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.mesh.visible = false;
      this.mat.opacity = 0;
      return;
    }
    const t = this.life / this.maxLife;
    this.mat.opacity = t * 0.72;
    this.mesh.rotation.y += dt * 4.8;
  }
}
