import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

const FinalAAAFilmicShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uVelocity: { value: new THREE.Vector2(0, 0) },
    uExposure: { value: 0.95 },
    uSharpen: { value: 0.22 },
    uVignette: { value: 0.26 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform vec2 uVelocity;
    uniform float uExposure;
    uniform float uSharpen;
    uniform float uVignette;
    varying vec2 vUv;

    vec3 acesFilmic(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 linearToSrgb(vec3 c) {
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      float speed = length(uVelocity);
      vec3 col;

      // Velocity-based directional motion blur (strictly 0 when stationary)
      if (speed > 0.0005) {
        vec2 dir = uVelocity;
        col = texture2D(tDiffuse, vUv).rgb * 0.28;
        col += texture2D(tDiffuse, clamp(vUv + dir * 0.35, 0.001, 0.999)).rgb * 0.22;
        col += texture2D(tDiffuse, clamp(vUv - dir * 0.35, 0.001, 0.999)).rgb * 0.22;
        col += texture2D(tDiffuse, clamp(vUv + dir * 0.75, 0.001, 0.999)).rgb * 0.14;
        col += texture2D(tDiffuse, clamp(vUv - dir * 0.75, 0.001, 0.999)).rgb * 0.14;
      } else {
        // Crisp CAS-style subtle sharpening when still
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
        vec3 avg = (n + s + e + w) * 0.25;
        vec3 diff = c - avg;
        col = max(vec3(0.0), c + diff * uSharpen);
      }

      // Exposure + ACES Filmic Tone Mapping
      col = acesFilmic(col * uExposure);

      // Tasteful DR4 Christmas warm-gold highlights vs cool winter-blue shadows
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.95, 0.98, 1.05);
      vec3 highlightTint = vec3(1.04, 1.01, 0.96);
      col *= mix(shadowTint, highlightTint, smoothstep(0.15, 0.85, luma));

      // Gentle contrast S-curve
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);

      // Subtle vignette
      vec2 centered = vUv - 0.5;
      float distSq = dot(centered, centered);
      col *= 1.0 - distSq * uVignette * 2.2;

      gl_FragColor = vec4(linearToSrgb(clamp(col, 0.0, 1.0)), 1.0);
    }
  `
};

export class AAAPostPipeline {
  public readonly composer: EffectComposer;
  public readonly bloomPass: UnrealBloomPass;
  public readonly finalPass: ShaderPass;
  public readonly msaaSamples: number;
  public motionBlurMag = 0;

  private prevYaw = 0;
  private prevPitch = 0;
  private prevPos = new THREE.Vector3();
  private initialized = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number
  ) {
    const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || Math.min(width, height) <= 500;
    const isWebGL2 = renderer.capabilities.isWebGL2;
    // Mobile: MSAA 0 for 60 FPS tile-memory savings on Galaxy S23 Ultra; Desktop: up to 4x MSAA
    const maxSamples = isMobile ? 0 : (isWebGL2 ? Math.min(4, renderer.capabilities.maxSamples || 0) : 0);
    this.msaaSamples = maxSamples;

    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: maxSamples,
      depthBuffer: true,
      stencilBuffer: false
    });

    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    // Subtle selective bloom for fairy lights, star topper, Flammenschwert, signage
    // Mobile: 3-mip bloom (nMips = 3) for fast fill-rate; threshold 0.92 keeps Flammenschwert flame tongues crisp
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(isMobile ? Math.floor(width * 0.5) : width, isMobile ? Math.floor(height * 0.5) : height),
      isMobile ? 0.24 : 0.28, // strength
      0.40, // radius
      0.92  // threshold
    );
    if (isMobile) {
      (this.bloomPass as unknown as { nMips: number }).nMips = 3;
    }
    this.composer.addPass(this.bloomPass);

    // Unified final pass: velocity motion blur + crisp sharpening + ACES + Christmas filmic grade + vignette
    this.finalPass = new ShaderPass(FinalAAAFilmicShader);
    this.finalPass.uniforms.uResolution.value.set(
      width * renderer.getPixelRatio(),
      height * renderer.getPixelRatio()
    );
    this.composer.addPass(this.finalPass);
  }

  public setSize(width: number, height: number, dpr: number): void {
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
    this.finalPass.uniforms.uResolution.value.set(width * dpr, height * dpr);
  }

  public updateVelocity(
    cameraPos: THREE.Vector3,
    yaw: number,
    pitch: number,
    dt: number,
    actionBoost: number
  ): void {
    if (!this.initialized || dt <= 0.0001) {
      this.prevPos.copy(cameraPos);
      this.prevYaw = yaw;
      this.prevPitch = pitch;
      this.initialized = true;
      this.finalPass.uniforms.uVelocity.value.set(0, 0);
      this.motionBlurMag = 0;
      return;
    }

    let dYaw = yaw - this.prevYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const dPitch = pitch - this.prevPitch;
    const linSpeed = cameraPos.distanceTo(this.prevPos) / dt;

    this.prevPos.copy(cameraPos);
    this.prevYaw = yaw;
    this.prevPitch = pitch;

    // Wave 39: Reduced camera-turn motion blur
    const angX = THREE.MathUtils.clamp((dYaw / dt) * 0.00055, -0.0022, 0.0022);
    const angY = THREE.MathUtils.clamp((dPitch / dt) * 0.00040, -0.0016, 0.0016);
    const boost = THREE.MathUtils.clamp((linSpeed > 8.0 ? (linSpeed - 8.0) * 0.00035 : 0) + actionBoost * 0.0020, 0, 0.0028);

    let vx = angX + (Math.abs(angX) > 0.0008 ? Math.sign(angX) * boost : boost * 0.45);
    let vy = angY;

    const mag = Math.hypot(vx, vy);
    if (mag < 0.0012) {
      vx = 0;
      vy = 0;
      this.motionBlurMag = 0;
    } else {
      this.motionBlurMag = mag;
    }

    this.finalPass.uniforms.uVelocity.value.set(vx, vy);
  }

  public render(): void {
    const r = this.composer.renderer;
    r.info.autoReset = false;
    r.info.reset();
    this.composer.render();
  }

  public dispose(): void {
    this.bloomPass.dispose();
    this.composer.dispose();
  }
}
