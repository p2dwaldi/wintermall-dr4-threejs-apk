import type { ElementType } from "../types";

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private muzakGain: GainNode | null = null;
  private hordeGain: GainNode | null = null;
  private hordeOsc: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private crunchLastMs = 0;
  private mowerOsc: OscillatorNode | null = null;
  private mowerGain: GainNode | null = null;
  private mowerBaseFreq = 78;
  private muted = false;
  private ambientTimer: number | null = null;
  private paTimer: number | null = null;
  private noteIndex = 0;
  private lastImpactMs = 0;
  private activeVoices = 0;
  private readonly maxVoices = 12;

  constructor() {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (!this.ctx) return;
        if (document.hidden) {
          this.ctx.suspend().catch(() => {});
        } else if (!this.muted) {
          this.ctx.resume().catch(() => {});
        }
      });
    }
  }

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();

        const limiter = this.ctx.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.knee.value = 10;
        limiter.ratio.value = 8;
        limiter.attack.value = 0.004;
        limiter.release.value = 0.12;
        limiter.connect(this.ctx.destination);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.72;
        this.masterGain.connect(limiter);

        this.sfxBus = this.ctx.createGain();
        this.sfxBus.gain.value = 0.9;
        this.sfxBus.connect(this.masterGain);

        this.ambienceBus = this.ctx.createGain();
        this.ambienceBus.gain.value = 0.65;
        this.ambienceBus.connect(this.masterGain);

        const sampleRate = this.ctx.sampleRate;
        const len = sampleRate * 2;
        this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }

        this.startAmbient();
        this.initHordeDrone();
        this.initMowerEngine();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Headless / restricted environments gracefully skip audio
    }
  }

  private initHordeDrone(): void {
    if (!this.ctx || !this.ambienceBus) return;
    const osc = this.ctx.createOscillator();
    const filt = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = 50;
    filt.type = "lowpass";
    filt.frequency.value = 210;
    filt.Q.value = 2.4;
    gain.gain.value = 0.0001;
    osc.connect(filt).connect(gain).connect(this.ambienceBus);
    osc.start();
    this.hordeOsc = osc;
    this.hordeGain = gain;
  }

  public setHordeIntensity(ratio: number, bossActive = false): void {
    if (!this.ctx || !this.hordeGain || !this.hordeOsc || this.muted) return;
    const t = this.ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, ratio));
    const targetGain = clamped < 0.05 ? 0.0001 : clamped * (bossActive ? 0.085 : 0.055);
    this.hordeGain.gain.setTargetAtTime(targetGain, t, 0.18);
    this.hordeOsc.frequency.setTargetAtTime(bossActive ? 39 : 50 + clamped * 8, t, 0.2);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0.0001 : 0.72, this.ctx.currentTime, 0.05);
    }
  }

  public playMenuClick(confirm = false): void {
    this.playUiTick(confirm);
  }

  public playCrateSmash(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playPickupChime(isHealth: boolean): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = isHealth ? [523.25, 659.25, 783.99] : [587.33, 880.0];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxBus) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      const t0 = now + idx * 0.06;
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
      osc.connect(g).connect(this.sfxBus);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  }

  public playSteamBlast(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.35);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.40);
  }

  public playZombieGrowl(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(108 + Math.random() * 26, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.28);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  public startAmbient(): void {
    if (this.ambientTimer !== null || !this.ctx || !this.ambienceBus) return;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 980;
    bp.Q.value = 0.85;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2200;
    this.muzakGain = this.ctx.createGain();
    this.muzakGain.gain.value = 0.026;
    bp.connect(lp).connect(this.muzakGain).connect(this.ambienceBus);

    const notes = [329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 261.63, 293.66, 329.63, 392.0, 523.25, 493.88];
    this.ambientTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== "running" || this.muted) return;
      const now = this.ctx.currentTime;
      const freq = notes[this.noteIndex++ % notes.length];
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.85, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
      osc.connect(g).connect(bp);
      osc.start(now);
      osc.stop(now + 1.4);
    }, 1550);

    this.paTimer = window.setInterval(() => {
      if (this.ctx && this.ctx.state === "running" && !this.muted && Math.random() < 0.65) {
        this.playPaAnnouncementChime();
      }
    }, 32000);
  }

  public playPaAnnouncementChime(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    if (this.muzakGain) {
      this.muzakGain.gain.setTargetAtTime(0.010, now, 0.08);
      this.muzakGain.gain.setTargetAtTime(0.026, now + 2.2, 0.35);
    }
    this.spawnNoise(0.16, 2800, "highpass", 0.032, now);
    const tones = [392.0, 493.88, 587.33];
    tones.forEach((f, idx) => {
      const t0 = now + 0.14 + idx * 0.22;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.075, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.95);
      osc.connect(g).connect(this.sfxBus!);
      osc.start(t0);
      osc.stop(t0 + 1.0);
    });
  }

  private spawnNoise(
    duration: number,
    freq: number,
    type: BiquadFilterType,
    gainVal: number,
    startTime: number,
    endFreq?: number,
    q = 1.2
  ): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer || this.activeVoices >= this.maxVoices) return;
    this.activeVoices++;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== undefined) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);
    }
    filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, startTime);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    src.connect(filt).connect(g).connect(this.sfxBus);
    src.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); };
    src.start(startTime, Math.random() * 0.8, duration);
  }

  public playMeleeSwing(heavy = false, element: ElementType = "none"): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = heavy ? 0.28 : 0.19;
    this.spawnNoise(dur, heavy ? 780 : 960, "bandpass", heavy ? 0.18 : 0.13, now, heavy ? 210 : 280, 1.4);

    if (element === "fire") {
      this.spawnNoise(dur + 0.08, 1450, "bandpass", heavy ? 0.22 : 0.15, now, 380, 1.8);
      this.spawnNoise(0.07, 3500, "highpass", 0.08, now);
      const roar = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      roar.type = "triangle";
      roar.frequency.setValueAtTime(heavy ? 165 : 140, now);
      roar.frequency.exponentialRampToValueAtTime(56, now + dur);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      roar.connect(g).connect(this.sfxBus);
      roar.start(now);
      roar.stop(now + dur + 0.02);
    }
  }

  public playMeleeImpact(element: ElementType, isKill = false): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const ms = performance.now();
    if (ms - this.lastImpactMs < 45) return;
    this.lastImpactMs = ms;

    const now = this.ctx.currentTime;
    const thud = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(isKill ? 142 : 120, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.14);
    g.gain.setValueAtTime(isKill ? 0.26 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    thud.connect(g).connect(this.sfxBus);
    thud.start(now);
    thud.stop(now + 0.16);
    this.spawnNoise(0.09, 980, "bandpass", isKill ? 0.22 : 0.15, now, 420, 1.5);

    if (element === "ice") {
      const freqs = [2100, 3180, 4420, 5600];
      freqs.forEach((f, idx) => {
        const o = this.ctx!.createOscillator();
        const og = this.ctx!.createGain();
        o.type = idx % 2 === 0 ? "sine" : "triangle";
        o.frequency.setValueAtTime(f, now + idx * 0.012);
        og.gain.setValueAtTime(0.06, now + idx * 0.012);
        og.gain.exponentialRampToValueAtTime(0.0001, now + 0.18 + idx * 0.03);
        o.connect(og).connect(this.sfxBus!);
        o.start(now + idx * 0.012);
        o.stop(now + 0.28);
      });
      this.spawnNoise(0.11, 4100, "highpass", 0.12, now);
    } else if (element === "electric") {
      const car = this.ctx.createOscillator();
      const mod = this.ctx.createOscillator();
      const modG = this.ctx.createGain();
      const cg = this.ctx.createGain();
      car.type = "sawtooth";
      car.frequency.value = 185;
      mod.frequency.value = 95;
      modG.gain.value = 140;
      mod.connect(modG).connect(car.frequency);
      cg.gain.setValueAtTime(0.12, now);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      car.connect(cg).connect(this.sfxBus);
      mod.start(now);
      car.start(now);
      mod.stop(now + 0.19);
      car.stop(now + 0.19);
      this.spawnNoise(0.08, 3600, "highpass", 0.13, now);
    } else if (element === "fire") {
      this.spawnNoise(0.22, 1800, "bandpass", 0.16, now, 620, 1.6);
    } else if (element === "explosive") {
      const boom = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      boom.type = "sine";
      boom.frequency.setValueAtTime(92, now);
      boom.frequency.exponentialRampToValueAtTime(22, now + 0.34);
      bg.gain.setValueAtTime(0.32, now);
      bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
      boom.connect(bg).connect(this.sfxBus);
      boom.start(now);
      boom.stop(now + 0.38);
      this.spawnNoise(0.30, 520, "lowpass", 0.28, now, 110);
    }
  }

  public playUiTick(confirm = false): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(confirm ? 660 : 440, now);
    if (confirm) osc.frequency.exponentialRampToValueAtTime(990, now + 0.08);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playQuestComplete(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.09;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc.connect(g).connect(this.sfxBus!);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  
  public playForgeChime(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Metallic anvil strike + warm harmonic chime (DR4 Combo-Weapon Forge!)
    const freqs = [523.25, 783.99, 1046.5, 1567.98];
    freqs.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = idx === 0 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(f, now + idx * 0.045);
      osc.frequency.exponentialRampToValueAtTime(f * 1.015, now + idx * 0.045 + 0.32);
      g.gain.setValueAtTime(0.0001, now + idx * 0.045);
      g.gain.linearRampToValueAtTime(0.14 / (idx + 1), now + idx * 0.045 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.045 + 0.42);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.45);
    });
  }

  public playDodge(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    this.spawnNoise(0.16, 620, "bandpass", 0.11, this.ctx.currentTime, 260, 1.3);
  }

  public dispose(): void {
    if (this.ambientTimer !== null) clearInterval(this.ambientTimer);
    if (this.paTimer !== null) clearInterval(this.paTimer);
    this.ctx?.close().catch(() => {});
  }

  private initMowerEngine(): void {
    if (!this.ctx || !this.sfxBus) return;
    const osc = this.ctx.createOscillator();
    const filt = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = this.mowerBaseFreq;
    filt.type = "bandpass";
    filt.frequency.value = 260;
    filt.Q.value = 1.6;
    gain.gain.value = 0.0001;
    osc.connect(filt).connect(gain).connect(this.sfxBus);
    osc.start();
    this.mowerOsc = osc;
    this.mowerGain = gain;
  }

  public setMowerEngineActive(active: boolean, speedRatio = 0.5): void {
    if (!this.ctx || !this.mowerGain || !this.mowerOsc || this.muted) return;
    const now = this.ctx.currentTime;
    const targetGain = active ? 0.075 : 0.0001;
    this.mowerGain.gain.setTargetAtTime(targetGain, now, 0.08);
    if (active) {
      const targetFreq = this.mowerBaseFreq * (0.9 + Math.min(1, speedRatio) * 0.35);
      this.mowerOsc.frequency.setTargetAtTime(targetFreq, now, 0.09);
    }
  }

  /** Wave 14 (Damira): Lawnmower -18% RPM pitch dip on zombie contact with 0.35s recovery. */
  public triggerMowerRpmDip(): void {
    if (!this.ctx || !this.mowerOsc || this.muted) return;
    const now = this.ctx.currentTime;
    const cur = this.mowerOsc.frequency.value || this.mowerBaseFreq;
    this.mowerOsc.frequency.cancelScheduledValues(now);
    this.mowerOsc.frequency.setValueAtTime(cur * 0.82, now);
    this.mowerOsc.frequency.exponentialRampToValueAtTime(Math.max(40, cur), now + 0.35);
  }

  /** Wave 14 (Damira): Zero-GC WebAudio Crunch (Sub-Thump 110->36Hz + Wet Crunch 900-2200Hz + Metal Scrape 2.8-4.5kHz). */
  public playCrunchImpact(kind: "light" | "heavy" | "finisher" | "snowplow" | "lawnmower"): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.crunchLastMs < 45) return; // 45ms voice-steal gate
    this.crunchLastMs = nowMs;
    const now = this.ctx.currentTime;

    const gainScale = kind === "finisher" ? 1.0 : kind === "snowplow" ? 0.95 : kind === "heavy" ? 0.85 : kind === "lawnmower" ? 0.72 : 0.55;

    // 1. Sub-Thump (110 -> 36 Hz, 85 ms)
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(kind === "light" ? 96 : 110, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.085);
    subG.gain.setValueAtTime(0.32 * gainScale, now);
    subG.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    sub.connect(subG).connect(this.sfxBus);
    sub.start(now);
    sub.stop(now + 0.10);

    // 2. Wet Crunch (Bandpass 900-2200 Hz, Q 2.5) reusing shared 2s noiseBuffer
    const wet = this.ctx.createBufferSource();
    wet.buffer = this.noiseBuffer;
    const wetBp = this.ctx.createBiquadFilter();
    wetBp.type = "bandpass";
    wetBp.frequency.setValueAtTime(kind === "lawnmower" ? 1850 : 1350, now);
    wetBp.Q.value = 2.5;
    const wetG = this.ctx.createGain();
    wetG.gain.setValueAtTime(0.26 * gainScale, now);
    wetG.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    wet.connect(wetBp).connect(wetG).connect(this.sfxBus);
    wet.start(now, Math.random() * 1.2, 0.12);

    // 3. Metal Scrape (2.8-4.5 kHz) for heavy / finisher / vehicle
    if (kind !== "light") {
      const met = this.ctx.createBufferSource();
      met.buffer = this.noiseBuffer;
      const metBp = this.ctx.createBiquadFilter();
      metBp.type = "bandpass";
      metBp.frequency.setValueAtTime(kind === "snowplow" ? 3100 : 3900, now);
      metBp.Q.value = 3.2;
      const metG = this.ctx.createGain();
      metG.gain.setValueAtTime(0.16 * gainScale, now);
      metG.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      met.connect(metBp).connect(metG).connect(this.sfxBus);
      met.start(now, Math.random() * 1.2, 0.14);
    }
  }
}
