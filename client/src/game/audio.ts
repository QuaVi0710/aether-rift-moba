/**
 * Zero-asset procedural Web Audio API sound effects engine for MOBA gameplay.
 * Lazily unlocks AudioContext on the first user gesture to respect browser autoplay policies.
 */

export type SfxKind =
  | 'attack'
  | 'crit'
  | 'cast_bolt'
  | 'cast_dash'
  | 'cast_aoe'
  | 'cast_zone'
  | 'heal'
  | 'shield'
  | 'kill'
  | 'level_up'
  | 'turret_shot'
  | 'recall'
  | 'ward'
  | 'buy'
  | 'ping';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private volume = 0.55;
  private muted = false;
  private lastPlayed = new Map<SfxKind, number>();

  private ensureContext(): AudioContext | null {
    if (this.muted || this.volume <= 0.001) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime);
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime);
    }
  }

  /** Plays a synthesized MOBA SFX with lightweight rate-limiting so teamfights never clip. */
  play(kind: SfxKind) {
    const nowMs = performance.now();
    const minGap = kind === 'attack' || kind === 'turret_shot' ? 75 : 45;
    if (nowMs - (this.lastPlayed.get(kind) ?? 0) < minGap) return;
    this.lastPlayed.set(kind, nowMs);

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const t = ctx.currentTime;

    switch (kind) {
      case 'attack':
        this.tone(ctx, 'triangle', 260, 110, 0.09, 0.24, t);
        this.noiseBurst(ctx, 0.06, 1800, 0.14, t);
        break;
      case 'crit':
        this.tone(ctx, 'sawtooth', 420, 140, 0.15, 0.28, t);
        this.tone(ctx, 'sine', 960, 620, 0.11, 0.18, t + 0.02);
        this.noiseBurst(ctx, 0.09, 2600, 0.18, t);
        break;
      case 'cast_bolt':
        this.tone(ctx, 'sine', 680, 290, 0.18, 0.24, t);
        this.tone(ctx, 'triangle', 1020, 480, 0.14, 0.12, t + 0.02);
        break;
      case 'cast_dash':
        this.noiseBurst(ctx, 0.18, 1200, 0.22, t);
        this.tone(ctx, 'sine', 240, 560, 0.16, 0.18, t);
        break;
      case 'cast_aoe':
        this.tone(ctx, 'sawtooth', 170, 58, 0.28, 0.30, t);
        this.noiseBurst(ctx, 0.24, 620, 0.24, t);
        break;
      case 'cast_zone':
        this.tone(ctx, 'sine', 220, 440, 0.36, 0.22, t);
        this.tone(ctx, 'triangle', 330, 660, 0.38, 0.16, t + 0.05);
        break;
      case 'heal':
        this.tone(ctx, 'sine', 523, 784, 0.18, 0.20, t);
        this.tone(ctx, 'sine', 659, 1046, 0.22, 0.16, t + 0.08);
        break;
      case 'shield':
        this.tone(ctx, 'triangle', 392, 587, 0.22, 0.20, t);
        break;
      case 'kill':
        this.tone(ctx, 'sawtooth', 330, 660, 0.14, 0.24, t);
        this.tone(ctx, 'triangle', 495, 990, 0.28, 0.24, t + 0.11);
        break;
      case 'level_up':
        [523, 659, 784, 1046].forEach((freq, i) => {
          this.tone(ctx, 'triangle', freq, freq * 1.02, 0.22, 0.20, t + i * 0.075);
        });
        break;
      case 'turret_shot':
        this.tone(ctx, 'sawtooth', 520, 140, 0.22, 0.24, t);
        break;
      case 'recall':
        this.tone(ctx, 'sine', 320, 640, 0.32, 0.18, t);
        this.tone(ctx, 'sine', 480, 960, 0.32, 0.12, t + 0.06);
        break;
      case 'ward':
        this.tone(ctx, 'sine', 880, 1320, 0.12, 0.16, t);
        break;
      case 'buy':
        this.tone(ctx, 'triangle', 1046, 1318, 0.09, 0.18, t);
        this.tone(ctx, 'triangle', 1318, 1760, 0.12, 0.16, t + 0.07);
        break;
      case 'ping':
        this.tone(ctx, 'sine', 920, 1180, 0.11, 0.16, t);
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    gainPeak: number,
    startTime: number,
  ) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(gainPeak, startTime + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noiseBurst(ctx: AudioContext, duration: number, cutoffHz: number, gainPeak: number, startTime: number) {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainPeak, startTime);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain!);
    src.start(startTime);
  }
}

export const sfx = new SoundEngine();

/** Maps a data-driven skill archetype to its corresponding procedural SFX cue. */
export function sfxForArchetype(archetype: string): SfxKind {
  switch (archetype) {
    case 'DASH_BLINK':
      return 'cast_dash';
    case 'SKILLSHOT_AOE':
    case 'CONE_SWEEP':
      return 'cast_aoe';
    case 'SUMMON_ZONE':
      return 'cast_zone';
    case 'SELF_BUFF':
      return 'shield';
    default:
      return 'cast_bolt';
  }
}
