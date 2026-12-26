import type { ElementType, ZoneId } from "../types";
import { audioZoneFromZoneId, type ZoneAudioId } from "./audioZones";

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

  // Wave 17 (Damira): 5-Zone Procedural Ambience, Elemental Impacts & Zombie Moans
  private zoneBuses: Record<ZoneAudioId, GainNode> | null = null;
  private activeAudioZone: ZoneAudioId = "atrium";
  private pendingAudioZone: ZoneAudioId = "atrium";
  private pendingZoneElapsed = 0;
  private nextZoneEventAt: Record<ZoneAudioId, number> = { atrium: 0, exterior: 0, basement: 0, safehouse: 0, arcade: 0 };
  private arcadeStep = 0;
  private zoneAccents = 0;
  private lastElemImpactMs = 0;
  private elemVoices = 0;
  private nextMoanAt = 0;
  private moanActive = false;
  private static readonly ZONE_IDS: ZoneAudioId[] = ["atrium", "exterior", "basement", "safehouse", "arcade"];
  private static readonly dbToGain = (db: number) => Math.pow(10, db / 20);

  private lastFootstepMs = 0;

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
    if (typeof window !== "undefined") {
      // Wave 38: Immediate boot unlock (works natively on Android WebView with setMediaPlaybackRequiresUserGesture(false))
      this.unlock();
      const onGesture = () => {
        if (!this.isUnlocked()) this.unlock();
      };
      window.addEventListener("gamepadconnected", onGesture);
      window.addEventListener("keydown", onGesture, { passive: true });
      window.addEventListener("pointerdown", onGesture, { passive: true });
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
        this.initZoneAmbience();
      }
      if (this.ctx.state === "suspended" || (this.ctx.state as string) === "interrupted") {
        this.ctx.resume().catch(() => {});
      }
      if (!this.ambientTimer && !this.muted) {
        this.startAmbient();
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

  public getAudioState(): AudioContextState | "uninitialized" {
    return this.ctx ? this.ctx.state : "uninitialized";
  }

  public isUnlocked(): boolean {
    return this.ctx?.state === "running";
  }

  public getMasterGain(): number {
    return this.masterGain ? this.masterGain.gain.value : 0.72;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playFootstep(sprinting = false): void {
    if (!this.ctx || !this.sfxBus || this.muted || this.ctx.state !== "running") return;
    const nowMs = performance.now();
    const minInterval = sprinting ? 260 : 390;
    if (nowMs - this.lastFootstepMs < minInterval) return;
    this.lastFootstepMs = nowMs;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    const pitchJitter = 0.92 + Math.random() * 0.16;
    osc.frequency.setValueAtTime((sprinting ? 128 : 102) * pitchJitter, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.055);
    g.gain.setValueAtTime(sprinting ? 0.13 : 0.085, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.075);

    this.spawnNoise(0.04, 1400 * pitchJitter, "bandpass", sprinting ? 0.055 : 0.032, now, 700, 1.8);
  }

  public playGunshot(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    // Crisp high-frequency crack
    this.spawnNoise(0.14, 2200, "bandpass", 0.28, now, 650, 1.2);
    // Punchy low-end body thump
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playSaveChime(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxBus) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t0 = now + idx * 0.075;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.16, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);
      osc.connect(g).connect(this.sfxBus);
      osc.start(t0);
      osc.stop(t0 + 0.28);
    });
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

  }

  public getActiveAudioZone(): ZoneAudioId {
    return this.activeAudioZone;
  }

  private initZoneAmbience(): void {
    if (!this.ctx || !this.ambienceBus || !this.noiseBuffer || this.zoneBuses) return;
    const ctx = this.ctx;
    const mk = (v: number) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(this.ambienceBus!);
      return g;
    };
    this.zoneBuses = {
      atrium: mk(1),
      exterior: mk(0.0001),
      basement: mk(0.0001),
      safehouse: mk(0.0001),
      arcade: mk(0.0001),
    };

    const loop = ctx.createBufferSource();
    loop.buffer = this.noiseBuffer;
    loop.loop = true;
    loop.start();

    // atrium: warm mall hall air 240-700 Hz
    const hall = ctx.createBiquadFilter();
    hall.type = "bandpass";
    hall.frequency.value = 410;
    hall.Q.value = 0.9;
    const hallG = ctx.createGain();
    hallG.gain.value = 0.05;
    loop.connect(hall).connect(hallG).connect(this.zoneBuses.atrium);

    // exterior: winter wind 420-1150 Hz with 0.14 Hz gust LFO
    const wind = ctx.createBiquadFilter();
    wind.type = "bandpass";
    wind.frequency.value = 780;
    wind.Q.value = 3.8;
    const windG = ctx.createGain();
    windG.gain.value = 0.07;
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.14;
    const gustF = ctx.createGain();
    gustF.gain.value = 260;
    const gustA = ctx.createGain();
    gustA.gain.value = 0.035;
    gust.connect(gustF).connect(wind.frequency);
    gust.connect(gustA).connect(windG.gain);
    gust.start();
    loop.connect(wind).connect(windG).connect(this.zoneBuses.exterior);

    // basement: generator 50 Hz + 100 Hz lowpass 180 Hz
    const humLp = ctx.createBiquadFilter();
    humLp.type = "lowpass";
    humLp.frequency.value = 180;
    const humG = ctx.createGain();
    humG.gain.value = 0.06;
    humLp.connect(humG).connect(this.zoneBuses.basement);
    for (const [f, type, v] of [[50, "sine", 1.0], [100, "triangle", 0.45]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = v;
      o.connect(og).connect(humLp);
      o.start();
    }

    // safehouse: cozy warm 110 Hz hearth bed + gentle radio/fire crackle
    const hearth = ctx.createOscillator();
    hearth.type = "sine";
    hearth.frequency.value = 110;
    const hearthG = ctx.createGain();
    hearthG.gain.value = 0.045;
    hearth.connect(hearthG).connect(this.zoneBuses.safehouse);
    hearth.start();
    const crackle = ctx.createBiquadFilter();
    crackle.type = "highpass";
    crackle.frequency.value = 2200;
    const crackleG = ctx.createGain();
    crackleG.gain.value = 0.006;
    loop.connect(crackle).connect(crackleG).connect(this.zoneBuses.safehouse);

    // arcade / food court: warm room hum (300 Hz lowpass noise)
    const room = ctx.createBiquadFilter();
    room.type = "lowpass";
    room.frequency.value = 300;
    const roomG = ctx.createGain();
    roomG.gain.value = 0.035;
    loop.connect(room).connect(roomG).connect(this.zoneBuses.arcade);

    const t = ctx.currentTime;
    for (const id of SoundEngine.ZONE_IDS) this.nextZoneEventAt[id] = t + 2 + Math.random() * 3;
  }

  /** Called per frame from main.ts. Zero allocations per frame, 0.6s hysteresis, 1.2s crossfade. */
  public updateZoneAmbience(zone: ZoneId, dt: number): void {
    const want = audioZoneFromZoneId(zone);
    if (want !== this.pendingAudioZone) {
      this.pendingAudioZone = want;
      this.pendingZoneElapsed = 0;
    } else if (this.pendingAudioZone !== this.activeAudioZone) {
      this.pendingZoneElapsed += dt;
      if (this.pendingZoneElapsed >= 0.6) {
        this.activeAudioZone = this.pendingAudioZone;
        if (this.ctx && this.zoneBuses) {
          const now = this.ctx.currentTime;
          for (const id of SoundEngine.ZONE_IDS) {
            const p = this.zoneBuses[id].gain;
            p.cancelScheduledValues(now);
            p.setValueAtTime(p.value, now);
            p.linearRampToValueAtTime(id === this.activeAudioZone ? 1 : 0.0001, now + 1.2);
          }
          if (this.muzakGain) {
            this.muzakGain.gain.setTargetAtTime(this.activeAudioZone === "atrium" ? 0.026 : 0.004, now, 0.4);
          }
        }
      }
    }

    if (!this.ctx || !this.zoneBuses || this.muted || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const id = this.activeAudioZone;
    if (now >= this.nextZoneEventAt[id]) {
      this.playZoneAccent(id, now);
    }
  }

  private playZoneAccent(id: ZoneAudioId, now: number): void {
    if (!this.ctx || !this.zoneBuses || this.zoneAccents >= 3) {
      this.nextZoneEventAt[id] = now + 0.5;
      return;
    }
    const bus = this.zoneBuses[id];
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const tone = (type: OscillatorType, f0: number, f1: number, dur: number, gain: number, t0 = now, dest: AudioNode = bus) => {
      const o = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      if (f1 > 0 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(dest);
      this.zoneAccents++;
      o.onended = () => {
        this.zoneAccents = Math.max(0, this.zoneAccents - 1);
        o.disconnect();
        g.disconnect();
      };
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    };

    switch (id) {
      case "atrium": {
        const penta = [1046.5, 1174.7, 1318.5, 1568.0, 1760.0];
        tone(Math.random() < 0.5 ? "sine" : "triangle", penta[(Math.random() * 5) | 0], 0, 1.6, SoundEngine.dbToGain(-26));
        this.nextZoneEventAt[id] = now + rnd(3.5, 6.5);
        break;
      }
      case "exterior": {
        if (Math.random() < 0.5) tone("sine", 1320, 1310, 0.9, 0.035);
        else tone("sawtooth", rnd(180, 260), rnd(120, 160), 0.7, 0.025);
        this.nextZoneEventAt[id] = now + rnd(6, 11);
        break;
      }
      case "basement": {
        tone("sine", 1400, 900, 0.055, 0.05);
        this.nextZoneEventAt[id] = now + rnd(2.5, 5.5);
        break;
      }
      case "safehouse": {
        if (this.noiseBuffer) {
          const s = this.ctx.createBufferSource();
          s.buffer = this.noiseBuffer;
          const hp = this.ctx.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = rnd(2200, 4800);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(rnd(0.012, 0.03), now);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
          s.connect(hp).connect(g).connect(bus);
          this.zoneAccents++;
          s.onended = () => {
            this.zoneAccents = Math.max(0, this.zoneAccents - 1);
            s.disconnect();
            hp.disconnect();
            g.disconnect();
          };
          s.start(now, Math.random() * 1.5, 0.03);
        }
        this.nextZoneEventAt[id] = now + rnd(0.18, 0.6);
        break;
      }
      case "arcade": {
        const lp = this.ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 1800;
        lp.connect(bus);
        const arp = [523.25, 659.25, 783.99, 1046.5];
        for (let i = 0; i < 3; i++) {
          tone("square", arp[(this.arcadeStep + i) % 4], 0, 0.09, SoundEngine.dbToGain(-28), now + i * 0.1, lp);
        }
        this.arcadeStep = (this.arcadeStep + 1) % 4;
        this.nextZoneEventAt[id] = now + rnd(3, 6);
        break;
      }
    }
  }

  /** Wave 17 (Damira): Elemental & Heavy Blunt Impact Synthesis (45ms debounce, max 4 voices). */
  public playElementalImpact(element: ElementType, weaponId: string, isHeavy: boolean): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer || this.muted) return;
    const ms = performance.now();
    if (ms - this.lastElemImpactMs < 45 || this.elemVoices >= 4) return;
    this.lastElemImpactMs = ms;

    const heavyWeapon = weaponId === "goldbar_hammer" || weaponId === "emergency_pickaxe" || weaponId === "rebar_maul";
    const fam: "fire" | "electric" | "ice" | "heavy" | "none" =
      element === "fire"
        ? "fire"
        : element === "electric"
        ? "electric"
        : element === "ice"
        ? "ice"
        : element === "explosive" || heavyWeapon || isHeavy
        ? "heavy"
        : "none";
    if (fam === "none") return;

    const ctx = this.ctx;
    const bus = this.sfxBus;
    const now = ctx.currentTime;
    const k = isHeavy ? 1.15 : 1.0;
    const voice = (node: AudioScheduledSourceNode, tail: AudioNode) => {
      this.elemVoices++;
      node.onended = () => {
        this.elemVoices = Math.max(0, this.elemVoices - 1);
        node.disconnect();
        tail.disconnect();
      };
    };
    const osc = (type: OscillatorType, f0: number, f1: number, dur: number, gain: number, filter?: BiquadFilterNode) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, now);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, now + dur);
      g.gain.setValueAtTime(gain * k, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      if (filter) o.connect(filter).connect(g);
      else o.connect(g);
      g.connect(bus);
      voice(o, g);
      o.start(now);
      o.stop(now + dur + 0.02);
    };
    const noise = (type: BiquadFilterType, f0: number, f1: number, dur: number, gain: number, q = 1.2) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuffer;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.Q.value = q;
      f.frequency.setValueAtTime(f0, now);
      if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, now + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain * k, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      s.connect(f).connect(g).connect(bus);
      voice(s, g);
      s.start(now, Math.random() * 1.2, dur + 0.01);
    };

    if (fam === "fire") {
      noise("bandpass", 900, 300, 0.16, 0.14, 1.4);
      noise("highpass", 1800, 5500, 0.14, 0.11);
      osc("triangle", 160, 65, 0.14, 0.16);
    } else if (fam === "electric") {
      const car = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const mg = ctx.createGain();
      const cg = ctx.createGain();
      car.type = "sawtooth";
      car.frequency.setValueAtTime(2400, now);
      car.frequency.exponentialRampToValueAtTime(380, now + 0.075);
      mod.type = "square";
      mod.frequency.value = 60;
      mg.gain.value = 220;
      mod.connect(mg).connect(car.frequency);
      cg.gain.setValueAtTime(0.12 * k, now);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      car.connect(cg).connect(bus);
      voice(car, cg);
      mod.start(now);
      car.start(now);
      mod.stop(now + 0.08);
      car.stop(now + 0.08);
      osc("square", 60, 60, 0.12, 0.05);
    } else if (fam === "ice") {
      [2600, 3900, 5400].forEach((f, i) =>
        osc(i === 1 ? "triangle" : "sine", f * (1 + (i - 1) * 0.006), f, 0.22 + i * 0.03, 0.055)
      );
      noise("highpass", 5000, 5000, 0.045, 0.12);
    } else {
      osc("sine", 95, 28, 0.13, 0.34);
      const ring = ctx.createBiquadFilter();
      ring.type = "bandpass";
      ring.frequency.value = 720;
      ring.Q.value = 6;
      osc("triangle", 720, 700, 0.26, 0.10, ring);
      noise("bandpass", 1400, 500, 0.12, 0.18, 2.2);
    }
  }

  /** Wave 17 (Damira): Rate-limited proximity zombie moan (5.0-8.5s interval, max 1 voice, <= 14m, -22 dB). */
  public maybePlayZombieMoan(nearestDistM: number, nowSec: number): void {
    if (!this.ctx || !this.sfxBus || this.muted || this.moanActive) return;
    if (nearestDistM > 14 || nowSec < this.nextMoanAt) return;
    this.nextMoanAt = nowSec + 5.0 + Math.random() * 3.5;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dist = Math.max(0, Math.min(1, 1 - nearestDistM / 14));
    const peak = SoundEngine.dbToGain(-22) * dist * dist;
    if (peak < 0.004) return;

    const o = ctx.createOscillator();
    o.type = Math.random() < 0.5 ? "sawtooth" : "triangle";
    o.frequency.setValueAtTime(145, now);
    o.frequency.exponentialRampToValueAtTime(88, now + 1.1);
    const f1 = ctx.createBiquadFilter();
    f1.type = "bandpass";
    f1.frequency.value = 420;
    f1.Q.value = 2.2;
    const f2 = ctx.createBiquadFilter();
    f2.type = "bandpass";
    f2.frequency.value = 640;
    f2.Q.value = 3.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    o.connect(f1);
    o.connect(f2);
    f1.connect(g);
    f2.connect(g);
    g.connect(this.sfxBus);
    this.moanActive = true;
    o.onended = () => {
      this.moanActive = false;
      o.disconnect();
      f1.disconnect();
      f2.disconnect();
      g.disconnect();
    };
    o.start(now);
    o.stop(now + 1.25);
  }

  /** Wave 17: Metallic coin-drop & warm dispense chime for Hot Cocoa & Snacks vending machine. */
  public playCoinDispense(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    const tones = [2250, 2980, 660, 880];
    tones.forEach((f, idx) => {
      const t0 = now + (idx < 2 ? idx * 0.045 : 0.16 + (idx - 2) * 0.075);
      const o = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      o.type = idx < 2 ? "sine" : "triangle";
      o.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(idx < 2 ? 0.08 : 0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + (idx < 2 ? 0.09 : 0.22));
      o.connect(g).connect(this.sfxBus!);
      o.start(t0);
      o.stop(t0 + 0.25);
    });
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
  public playCrunchImpact(kind: "light" | "heavy" | "finisher" | "snowplow" | "lawnmower" | "security_cart"): void {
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

  public playXmasChoirJingle(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const notes = [659.25, 659.25, 659.25, 659.25, 659.25, 659.25, 659.25, 783.99, 523.25, 587.33, 659.25];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.24);
      gain.gain.setValueAtTime(0.001, now + idx * 0.24);
      gain.gain.linearRampToValueAtTime(0.08, now + idx * 0.24 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.24 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.24);
      osc.stop(now + idx * 0.24 + 0.23);
    });
  }

  public playPartyHornCue(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(580, now + 0.14);
    osc.frequency.setValueAtTime(520, now + 0.28);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.07, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playBlackoutShutdown(): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.55);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.62);
  }
}
