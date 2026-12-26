import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/**
 * Wave 28 CinemaGradeShader (runs in linear HDR before OutputPass):
 * - Gentle unsharp micro-contrast / clarity (+0.12)
 * - Microscopic edge-only chromatic dispersion (0.0012 at far corners, 0 in center)
 * - DR4 Willamette Megaplex split-tone: deep midnight-blue shadows (#0b1220) vs warm golden highlights (#ffe0b2)
 * - Subtle filmic S-curve contrast & shadow lift
 * - Subtle radial optical vignette + optional velocity directional blur (0 when still)
 */
export const CinemaGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uVelocity: { value: new THREE.Vector2(0, 0) },
    uClarity: { value: 0.18 },
    uChromaticEdge: { value: 0.0009 },
    uVignette: { value: 0.20 },
    uContrast: { value: 0.19 },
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
    uniform float uClarity;
    uniform float uChromaticEdge;
    uniform float uVignette;
    uniform float uContrast;
    varying vec2 vUv;

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec2 centered = vUv - 0.5;
      float radial = length(centered) * 2.0; // 0 at center, ~1.414 at corners
      float speed = length(uVelocity);
      vec3 col;

      if (speed > 0.0015) {
        // Wave 39: Ultra-subtle directional micro-blur (keeps turning razor-sharp on S23 Ultra!)
        vec2 dir = uVelocity;
        col = texture2D(tDiffuse, vUv).rgb * 0.62;
        col += texture2D(tDiffuse, clamp(vUv + dir * 0.30, 0.001, 0.999)).rgb * 0.19;
        col += texture2D(tDiffuse, clamp(vUv - dir * 0.30, 0.001, 0.999)).rgb * 0.19;
      } else {
        // Microscopic edge chromatic dispersion (strictly 0 in center, <= 0.0012 at far corners)
        float edgeMask = pow(clamp(radial, 0.0, 1.42) / 1.42, 2.6);
        vec2 caOffset = centered * (uChromaticEdge * edgeMask);
        float r = texture2D(tDiffuse, clamp(vUv + caOffset, 0.001, 0.999)).r;
        float g = texture2D(tDiffuse, vUv).g;
        float b = texture2D(tDiffuse, clamp(vUv - caOffset, 0.001, 0.999)).b;
        vec3 c = vec3(r, g, b);

        // Gentle unsharp micro-contrast / clarity (+0.12) clamped to avoid halos/fireflies
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
        vec3 avg = (n + s + e + w) * 0.25;
        // Wave 36: Gentle 4K-HDR micro-clarity sharpen clamped tightly (±0.13) so PBR surfaces pop with ZERO harsh halos
        vec3 highPass = clamp(c - avg, vec3(-0.13), vec3(0.13));
        col = max(vec3(0.0), c + highPass * uClarity);
      }

      // Compute perceived luminance in linear HDR space
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float normLuma = luma / (1.0 + luma);

      // Subtle shadow lift so dark corners keep readable detail without crushing to pitch black
      vec3 midnightLift = vec3(0.0032, 0.0052, 0.0095); // subtle #0b1220 shadow lift in linear
      col += midnightLift * (1.0 - smoothstep(0.0, 0.28, normLuma));

      // DR4 Willamette Megaplex split-tone: cool deep midnight-blue shadows vs warm golden holiday highlights (#ffe0b2)
      vec3 coolShadowTint = vec3(0.92, 0.96, 1.07);
      vec3 warmHighlightTint = vec3(1.06, 1.00, 0.91);
      col *= mix(coolShadowTint, warmHighlightTint, smoothstep(0.14, 0.76, normLuma));

      // Gentle filmic S-curve contrast in compressed luminance domain (preserves HDR bloom headroom!)
      float sCurveLuma = mix(normLuma, normLuma * normLuma * (3.0 - 2.0 * normLuma), uContrast);
      float contrastGain = clamp((sCurveLuma + 0.0005) / (normLuma + 0.0005), 0.75, 1.28);
      col *= contrastGain;

      // Subtle radial optical vignette
      float distSq = dot(centered, centered);
      col *= clamp(1.0 - distSq * uVignette * 2.1, 0.58, 1.0);

      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }
  `,
};

export class PostProcessPipeline {
  public readonly composer: EffectComposer;
  public readonly bloomPass: UnrealBloomPass;
  public readonly cinemaGradePass: ShaderPass;
  public readonly outputPass: OutputPass;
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
    const isMobile =
      /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ||
      Math.min(width, height) <= 500;
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const maxSamples = isWebGL2 ? Math.min(4, renderer.capabilities.maxSamples || 0) : 0;
    this.msaaSamples = maxSamples;

    const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.75 : 2.0);
    const rtW = Math.max(1, Math.floor(width * dpr));
    const rtH = Math.max(1, Math.floor(height * dpr));

    const rt = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      samples: maxSamples,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    // Selective High-Threshold UnrealBloomPass: ONLY bright emissives & speculars bloom!
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(
        isMobile ? Math.max(1, Math.floor(width * 0.5)) : width,
        isMobile ? Math.max(1, Math.floor(height * 0.5)) : height
      ),
      0.36, // strength
      0.42, // radius
      0.90  // threshold
    );
    if (isMobile) {
      (this.bloomPass as unknown as { nMips: number }).nMips = 3;
    }
    this.composer.addPass(this.bloomPass);

    // Custom CinemaGradeShader (clarity + split-tone + S-curve + vignette + micro edge CA)
    this.cinemaGradePass = new ShaderPass(CinemaGradeShader);
    this.cinemaGradePass.uniforms.uResolution.value.set(width * dpr, height * dpr);
    this.composer.addPass(this.cinemaGradePass);

    // Three.js native OutputPass: applies renderer.toneMapping (ACESFilmic) + linear-to-sRGB cleanly
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  public setSize(width: number, height: number, dpr?: number): void {
    const isMob = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || Math.min(width, height) <= 500;
    const cappedDpr = Math.min(dpr ?? (window.devicePixelRatio || 1), isMob ? 1.75 : 2.0);
    this.composer.setPixelRatio(cappedDpr);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
    this.cinemaGradePass.uniforms.uResolution.value.set(width * cappedDpr, height * cappedDpr);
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
      this.cinemaGradePass.uniforms.uVelocity.value.set(0, 0);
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

    // Wave 39 (Sandro): Significantly reduced turning smear — razor-sharp camera rotation on S23 Ultra
    const angX = THREE.MathUtils.clamp((dYaw / dt) * 0.00055, -0.0022, 0.0022);
    const angY = THREE.MathUtils.clamp((dPitch / dt) * 0.00040, -0.0016, 0.0016);
    const boost = THREE.MathUtils.clamp(
      (linSpeed > 8.0 ? (linSpeed - 8.0) * 0.00035 : 0) + actionBoost * 0.0020,
      0,
      0.0028
    );

    let vx = angX + (Math.abs(angX) > 0.0006 ? Math.sign(angX) * boost * 0.5 : boost * 0.25);
    let vy = angY;

    const mag = Math.hypot(vx, vy);
    if (mag < 0.0015) {
      vx = 0;
      vy = 0;
      this.motionBlurMag = 0;
    } else {
      this.motionBlurMag = mag;
    }

    this.cinemaGradePass.uniforms.uVelocity.value.set(vx, vy);
  }

  public render(): void {
    const r = this.composer.renderer;
    r.info.autoReset = false;
    r.info.reset();
    this.composer.render();
  }

  public dispose(): void {
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
  }
}
