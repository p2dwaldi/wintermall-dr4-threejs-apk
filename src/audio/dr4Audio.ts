/**
 * Wintermall: Blackest Friday — Procedural Web Audio SFX Engine (Zero external assets)
 * Auto-unlocks on first user gesture; 100% safe in headless browsers.
 */
export class DR4Audio {
  private ctx: AudioContext | null = null;
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked) return;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
    } catch {
      // Headless / restricted audio environment — silent no-op
    }
  }

  private getContext(): AudioContext | null {
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== "running") return null;
    return this.ctx;
  }

  /** Meaty melee slash + impact crunch */
  public playMeleeSlash(isHeavy = false, isFire = false): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Noise whoosh / flame crackle
    const dur = isHeavy ? 0.24 : 0.15;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const env = Math.sin((i / data.length) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * (isFire ? 0.75 : 0.45);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(isFire ? 950 : 620, now);
    filter.frequency.exponentialRampToValueAtTime(isFire ? 260 : 190, now + dur);
    filter.Q.value = isFire ? 1.4 : 2.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isHeavy ? 0.30 : 0.20, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
  }

  /** Wet meaty impact crunch + zombie groan */
  public playZombieImpact(isKill = false): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Low punch thud
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(isKill ? 140 : 115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (isKill ? 0.18 : 0.11));

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isKill ? 0.26 : 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isKill ? 0.20 : 0.12));

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (isKill ? 0.21 : 0.13));

    // Subtle zombie groan on kill
    if (isKill) {
      const gOsc = ctx.createOscillator();
      gOsc.type = "triangle";
      gOsc.frequency.setValueAtTime(165 + Math.random() * 40, now + 0.03);
      gOsc.frequency.exponentialRampToValueAtTime(72, now + 0.28);
      const gGain = ctx.createGain();
      gGain.gain.setValueAtTime(0.11, now + 0.03);
      gGain.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
      gOsc.connect(gGain).connect(ctx.destination);
      gOsc.start(now + 0.03);
      gOsc.stop(now + 0.30);
    }
  }

  /** Festive combo milestone chime */
  public playComboMilestone(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.12, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.24);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.25);
    });
  }
}
