import type { AudioManifest } from './VoiceArcPlayer';
import {
  MusicReactor,
  type MusicCollisionKind,
  type MusicReactorFrame,
  type MusicStateInput,
} from './MusicReactor';

const BASS_SEQ = [82.41, 123.47, 82.41, 110.0, 110.0, 164.81, 110.0, 123.47, 123.47, 185.0, 146.83, 123.47, 82.41, 123.47, 98.0, 110.0];
const TWANG_SEQ = [329.63, 415.3, 493.88, 329.63, 440.0, 554.37, 659.25, 440.0, 493.88, 622.25, 739.99, 493.88, 329.63, 392.0, 493.88, 659.25];
const SCHEDULE_AHEAD_SEC = 0.12;
const MUSIC_BUS_LEVEL = 0.24;

/**
 * Custom stereo SFX stems, continuous diesel + bare-rim spark grind, police siren,
 * and a sample-accurate lookahead Web Audio outlaw country groove driven dynamically
 * by MusicReactor (142-164 BPM, LPF/HPF sweeps, cassette pitch bends, pentatonic riffs,
 * power-chord stabs, and chaos cowbell/overdrive) that stops dead on BUSTED!
 */
export class SfxEngine {
  private readonly ctx: AudioContext;
  private readonly dest: AudioNode;
  private readonly reactor: MusicReactor;
  private sfxBuffers = new Map<string, AudioBuffer>();
  private noiseBuffer: AudioBuffer | null = null;

  private engineOsc: OscillatorNode | null = null;
  private engineProfile: 'diesel' | 'vtwin' = 'diesel';
  private engineGain: GainNode | null = null;
  private rimGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private chopperGain: GainNode | null = null;

  private musicBus: GainNode;
  private musicLpf: BiquadFilterNode;
  private musicHpf: BiquadFilterNode;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private nextNoteTime = 0;
  private musicWantedStars = 0;
  private muted = false;
  private aftermathSource: AudioBufferSourceNode | null = null;

  constructor(ctx: AudioContext, destination: AudioNode, reactor?: MusicReactor) {
    this.ctx = ctx;
    this.dest = destination;
    this.reactor = reactor ?? new MusicReactor();

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0;

    this.musicLpf = ctx.createBiquadFilter();
    this.musicLpf.type = 'lowpass';
    this.musicLpf.frequency.value = 18000;
    this.musicLpf.Q.value = 1.0;

    this.musicHpf = ctx.createBiquadFilter();
    this.musicHpf.type = 'highpass';
    this.musicHpf.frequency.value = 20;
    this.musicHpf.Q.value = 0.7;

    this.musicBus.connect(this.musicLpf);
    this.musicLpf.connect(this.musicHpf);
    this.musicHpf.connect(destination);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    const t = this.ctx.currentTime;
    if (muted) {
      this.musicBus.gain.cancelScheduledValues(t);
      this.musicBus.gain.setTargetAtTime(0, t, 0.012);
      this.chopperGain?.gain.cancelScheduledValues(t);
      this.chopperGain?.gain.setTargetAtTime(0, t, 0.012);
      this.engineGain?.gain.cancelScheduledValues(t);
      this.engineGain?.gain.setTargetAtTime(0, t, 0.012);
      this.sirenGain?.gain.cancelScheduledValues(t);
      this.sirenGain?.gain.setTargetAtTime(0, t, 0.012);
      this.rimGain?.gain.cancelScheduledValues(t);
      this.rimGain?.gain.setTargetAtTime(0, t, 0.012);
      this.stopAftermath();
    } else if (this.musicTimer !== null) {
      this.musicBus.gain.cancelScheduledValues(t);
      this.musicBus.gain.setTargetAtTime(MUSIC_BUS_LEVEL, t, 0.02);
    }
  }

  notifyMusicCollision(kind: MusicCollisionKind, combo = 1): void {
    const reaction = this.reactor.onCollision(kind, combo);
    const frame = this.reactor.getTelemetry();
    const t = this.ctx.currentTime;

    // Snap filter drops immediately for visceral demolition/heavy/landing punch
    if (kind === 'demolition' || kind === 'heavy') {
      this.musicLpf.frequency.cancelScheduledValues(t);
      this.musicLpf.frequency.setValueAtTime(frame.filterCutoffHz, t);
      this.musicLpf.Q.setTargetAtTime(kind === 'demolition' ? 4.2 : 2.6, t, 0.01);
    } else if (kind === 'landing') {
      this.musicHpf.frequency.cancelScheduledValues(t);
      this.musicHpf.frequency.setValueAtTime(frame.highpassHz, t);
      this.musicLpf.frequency.cancelScheduledValues(t);
      this.musicLpf.frequency.setValueAtTime(frame.filterCutoffHz, t);
    }

    if (this.muted) return;

    if (reaction.riffNoteHz !== undefined) {
      this.playCollisionRiffNote(reaction.riffNoteHz);
    }
    if (reaction.powerChordRootHz !== undefined) {
      const intensity = kind === 'demolition' ? 1.0 : kind === 'heavy' ? 0.86 : 0.68;
      this.playImpactChordStab(reaction.powerChordRootHz, intensity);
    }
  }

  updateMusicState(dt: number, state: MusicStateInput): MusicReactorFrame {
    this.musicWantedStars = state.wantedStars;
    const frame = this.reactor.update(dt, state);
    const t = this.ctx.currentTime;

    this.musicLpf.frequency.setTargetAtTime(frame.filterCutoffHz, t, 0.025);
    const sweepRatio = Math.max(0, 1 - Math.min(1, frame.filterCutoffHz / 18000));
    this.musicLpf.Q.setTargetAtTime(1.0 + sweepRatio * 3.4, t, 0.03);
    this.musicHpf.frequency.setTargetAtTime(frame.highpassHz, t, 0.03);

    return frame;
  }

  getMusicTelemetry(): MusicReactorFrame {
    return this.reactor.getTelemetry();
  }

  async loadManifest(manifest: AudioManifest): Promise<void> {
    await Promise.all(
      Object.entries(manifest.sfx).map(async ([key, url]) => {
        try {
          const resp = await fetch(url);
          if (!resp.ok) return;
          const buf = await this.ctx.decodeAudioData(await resp.arrayBuffer());
          this.sfxBuffers.set(key, buf);
        } catch {
          // Graceful silence if a stem fails to decode
        }
      }),
    );
  }

  private ensureNoiseBuffer(): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
    return buf;
  }

  startContinuousLoops(): void {
    if (this.engineOsc) return;

    const engOsc = this.ctx.createOscillator();
    engOsc.type = 'sawtooth';
    engOsc.frequency.value = 46;
    const engFilter = this.ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 175;
    const engGain = this.ctx.createGain();
    engGain.gain.value = 0.0;
    engOsc.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(this.dest);
    engOsc.start();
    this.engineOsc = engOsc;
    this.engineGain = engGain;

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = this.ensureNoiseBuffer();
    noiseSrc.loop = true;
    const rimFilter = this.ctx.createBiquadFilter();
    rimFilter.type = 'bandpass';
    rimFilter.frequency.value = 3100;
    rimFilter.Q.value = 2.4;
    const rimGain = this.ctx.createGain();
    rimGain.gain.value = 0.0;
    noiseSrc.connect(rimFilter);
    rimFilter.connect(rimGain);
    rimGain.connect(this.dest);
    noiseSrc.start();
    this.rimGain = rimGain;

    const sirOsc = this.ctx.createOscillator();
    sirOsc.type = 'triangle';
    sirOsc.frequency.value = 680;
    const sirFilter = this.ctx.createBiquadFilter();
    sirFilter.type = 'bandpass';
    sirFilter.frequency.value = 950;
    const sirGain = this.ctx.createGain();
    sirGain.gain.value = 0.0;
    sirOsc.connect(sirFilter);
    sirFilter.connect(sirGain);
    sirGain.connect(this.dest);
    sirOsc.start();
    this.sirenOsc = sirOsc;
    this.sirenGain = sirGain;

    // Subtle distance-modulated helicopter rotor thump (~11.5 Hz blade-pass envelope)
    const chopNoise = this.ctx.createBufferSource();
    chopNoise.buffer = this.ensureNoiseBuffer();
    chopNoise.loop = true;
    const chopFilter = this.ctx.createBiquadFilter();
    chopFilter.type = 'lowpass';
    chopFilter.frequency.value = 145;
    chopFilter.Q.value = 1.6;
    const chopEnv = this.ctx.createGain();
    chopEnv.gain.value = 0.5;
    const chopLfo = this.ctx.createOscillator();
    chopLfo.type = 'sine';
    chopLfo.frequency.value = 11.5;
    const chopLfoDepth = this.ctx.createGain();
    chopLfoDepth.gain.value = 0.45;
    chopLfo.connect(chopLfoDepth);
    chopLfoDepth.connect(chopEnv.gain);
    const chopperGain = this.ctx.createGain();
    chopperGain.gain.value = 0.0;
    chopNoise.connect(chopFilter);
    chopFilter.connect(chopEnv);
    chopEnv.connect(chopperGain);
    chopperGain.connect(this.dest);
    chopNoise.start();
    chopLfo.start();
    this.chopperGain = chopperGain;
  }

  private scheduleMusicStep(idx: number, t: number): void {
    const frame = this.reactor.getTelemetry();
    const dropTwang = this.reactor.consumeDropTwangStep();
    if (this.muted) return;

    const pitchMul = frame.pitchMultiplier;
    const drive = frame.overdriveAmount;

    // 1. Plucky upright country bass on quarter beats (adds gritty overtone under chaos overdrive)
    if (idx % 2 === 0) {
      const bassFreq = BASS_SEQ[idx] * pitchMul;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bassFreq, t);
      g.gain.setValueAtTime(0.45 + drive * 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      osc.connect(g);
      g.connect(this.musicBus);
      osc.start(t);
      osc.stop(t + 0.2);

      if (drive > 0.05) {
        const grit = this.ctx.createOscillator();
        const gritFlt = this.ctx.createBiquadFilter();
        const gritGain = this.ctx.createGain();
        grit.type = 'sawtooth';
        grit.frequency.setValueAtTime(bassFreq * 2, t);
        gritFlt.type = 'lowpass';
        gritFlt.frequency.value = 520 + drive * 950;
        gritGain.gain.setValueAtTime(0.08 + drive * 0.1, t);
        gritGain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        grit.connect(gritFlt);
        gritFlt.connect(gritGain);
        gritGain.connect(this.musicBus);
        grit.start(t);
        grit.stop(t + 0.15);
      }
    }

    // 2. Telecaster/banjo twang offbeats (silenced during demolition beat-drop; doubles up at 3+ stars)
    if (!dropTwang && (idx % 2 === 1 || this.musicWantedStars >= 3)) {
      const osc = this.ctx.createOscillator();
      const flt = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(TWANG_SEQ[idx] * pitchMul, t);
      flt.type = 'bandpass';
      flt.frequency.value = 1850 + drive * 520;
      flt.Q.value = 1.6 + drive * 1.1;
      const amp = (idx % 2 === 1 ? 0.22 : 0.11) * (1 + drive * 0.22);
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.musicBus);
      osc.start(t);
      osc.stop(t + 0.15);
    }

    // 3. Soft train-beat kick drum (enters at 2+ stars)
    if (this.musicWantedStars >= 2 && idx % 4 === 0) {
      const kickMul = Math.max(0.7, Math.min(1.1, pitchMul));
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118 * kickMul, t);
      osc.frequency.exponentialRampToValueAtTime(42 * kickMul, t + 0.11);
      g.gain.setValueAtTime(0.36 + drive * 0.06, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(g);
      g.connect(this.musicBus);
      osc.start(t);
      osc.stop(t + 0.14);
    }

    // 4. Brushed snare / train-beat hi-hat (silenced during demolition beat-drop; busier at 4+ stars!)
    const hatAccent = idx % 4 === 2;
    if (!dropTwang && (hatAccent || this.musicWantedStars >= 4)) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.ensureNoiseBuffer();
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'highpass';
      flt.frequency.value = hatAccent ? 2800 : 5200;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(hatAccent ? 0.18 : 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (hatAccent ? 0.085 : 0.045));
      src.connect(flt);
      flt.connect(g);
      g.connect(this.musicBus);
      src.start(t, Math.random() * 0.8, 0.1);
    }

    // 5. Rhythmic outlaw cowbell accent unlocked during high combo or chrome bumper overdrive
    if (frame.cowbellEnabled && !dropTwang && (idx % 4 === 0 || idx % 8 === 6)) {
      const cbFilter = this.ctx.createBiquadFilter();
      cbFilter.type = 'bandpass';
      cbFilter.frequency.value = 920;
      cbFilter.Q.value = 3.0;
      const cbGain = this.ctx.createGain();
      const accent = idx % 4 === 0 ? 0.14 : 0.09;
      cbGain.gain.setValueAtTime(accent, t);
      cbGain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      cbFilter.connect(cbGain);
      cbGain.connect(this.musicBus);

      const sq1 = this.ctx.createOscillator();
      const sq2 = this.ctx.createOscillator();
      sq1.type = 'square';
      sq2.type = 'square';
      sq1.frequency.setValueAtTime(540 * pitchMul, t);
      sq2.frequency.setValueAtTime(800 * pitchMul, t);
      sq1.connect(cbFilter);
      sq2.connect(cbFilter);
      sq1.start(t);
      sq2.start(t);
      sq1.stop(t + 0.1);
      sq2.stop(t + 0.1);
    }
  }

  /** Ascending Telecaster blues-pentatonic riff pluck fired on light guardrail/prop streaks. */
  playCollisionRiffNote(hz: number): void {
    if (this.muted || !Number.isFinite(hz) || hz <= 0) return;
    const t = this.ctx.currentTime;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(Math.max(1200, hz * 3.1), t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(850, hz * 1.9), t + 0.18);
    flt.Q.value = 2.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    flt.connect(g);
    g.connect(this.dest);

    const saw = this.ctx.createOscillator();
    const tri = this.ctx.createOscillator();
    saw.type = 'sawtooth';
    tri.type = 'triangle';
    saw.frequency.setValueAtTime(hz, t);
    tri.frequency.setValueAtTime(hz * 1.003, t);
    saw.connect(flt);
    tri.connect(flt);
    saw.start(t);
    tri.start(t);
    saw.stop(t + 0.24);
    tri.stop(t + 0.24);
  }

  /** In-key power-chord stab (root + 5th + octave) punched on medium/heavy/demolition/landing impacts. */
  playImpactChordStab(rootHz: number, intensity = 0.75): void {
    if (this.muted || !Number.isFinite(rootHz) || rootHz <= 0) return;
    const t = this.ctx.currentTime;
    const amp = Math.max(0.05, Math.min(0.32, intensity * 0.26));

    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(rootHz * 14, t);
    flt.frequency.exponentialRampToValueAtTime(rootHz * 2.8, t + 0.34);
    flt.Q.value = 1.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.007);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

    flt.connect(g);
    g.connect(this.dest);

    const ratios = [1, 1.498, 2];
    for (let i = 0; i < ratios.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(rootHz * ratios[i], t);
      osc.detune.value = i === 1 ? -4 : i === 2 ? 4 : 0;
      osc.connect(flt);
      osc.start(t);
      osc.stop(t + 0.4);
    }
  }

  startChaseGroove(): void {
    this.stopAftermath();
    this.stopChaseGroove();
    this.reactor.reset();
    const t = this.ctx.currentTime;
    this.musicLpf.frequency.cancelScheduledValues(t);
    this.musicLpf.frequency.setValueAtTime(18000, t);
    this.musicLpf.Q.setValueAtTime(1.0, t);
    this.musicHpf.frequency.cancelScheduledValues(t);
    this.musicHpf.frequency.setValueAtTime(20, t);
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setValueAtTime(this.muted ? 0 : MUSIC_BUS_LEVEL, t);
    this.musicStep = 0;
    this.nextNoteTime = t + 0.03;

    // 25ms lookahead scheduler locked strictly to hardware AudioContext.currentTime
    this.musicTimer = window.setInterval(() => {
      if (this.ctx.state !== 'running') return;
      if (this.nextNoteTime < this.ctx.currentTime - 0.25) {
        this.nextNoteTime = this.ctx.currentTime + 0.02;
      }
      while (this.nextNoteTime < this.ctx.currentTime + SCHEDULE_AHEAD_SEC) {
        this.scheduleMusicStep(this.musicStep % 16, this.nextNoteTime);
        this.musicStep++;
        this.nextNoteTime += this.reactor.getTelemetry().stepDurationSec;
      }
    }, 25);
  }

  stopChaseGroove(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setValueAtTime(0, t);
    this.chopperGain?.gain.cancelScheduledValues(t);
    this.chopperGain?.gain.setTargetAtTime(0, t, 0.08);
  }

  playRepairChime(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const start = t + i * 0.055;
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.24, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(g);
      g.connect(this.dest);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  /** Rising arcade chime tailored per powerup type (warm sparkle for instant_repair, rising synth triad for timed buffs). */
  playPowerupPickup(type: string): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;

    if (type === 'instant_repair') {
      // Warm harmonic celesta-style major-9th sparkle chime
      const sparkleNotes = [523.25, 659.25, 783.99, 1174.66, 1567.98];
      sparkleNotes.forEach((freq, i) => {
        const start = t + i * 0.048;
        const osc = this.ctx.createOscillator();
        const overtone = this.ctx.createOscillator();
        const g = this.ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(freq * 2, start);

        const overGain = this.ctx.createGain();
        overGain.gain.setValueAtTime(0.32, start);

        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.2, start + 0.006);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.34);

        osc.connect(g);
        overtone.connect(overGain);
        overGain.connect(g);
        g.connect(this.dest);

        osc.start(start);
        overtone.start(start);
        osc.stop(start + 0.36);
        overtone.stop(start + 0.36);
      });
      return;
    }

    // Energetic rising synth triad for timed arcade buffs
    let notes: number[];
    let stepSec = 0.046;
    if (type === 'turbo_espresso') {
      notes = [587.33, 739.99, 880.0, 1174.66];
      stepSec = 0.036;
    } else if (type === 'chrome_bumper') {
      notes = [392.0, 493.88, 587.33, 783.99];
      stepSec = 0.052;
    } else if (type === 'cash_magnet') {
      notes = [659.25, 830.61, 987.77, 1318.51];
      stepSec = 0.042;
    } else {
      // mega_apology & default arcade triad
      notes = [440.0, 554.37, 659.25, 880.0];
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, t);
    filter.frequency.exponentialRampToValueAtTime(4200, t + notes.length * stepSec + 0.14);
    filter.Q.value = 1.8;
    filter.connect(this.dest);

    notes.forEach((freq, i) => {
      const start = t + i * stepSec;
      const body = this.ctx.createOscillator();
      const bite = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const biteGain = this.ctx.createGain();

      body.type = 'triangle';
      body.frequency.setValueAtTime(freq, start);
      bite.type = 'sawtooth';
      bite.frequency.setValueAtTime(freq * 1.004, start);
      biteGain.gain.setValueAtTime(0.32, start);

      const dur = i === notes.length - 1 ? 0.3 : 0.16;
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.24, start + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);

      body.connect(g);
      bite.connect(biteGain);
      biteGain.connect(g);
      g.connect(filter);

      body.start(start);
      bite.start(start);
      body.stop(start + dur + 0.02);
      bite.stop(start + dur + 0.02);
    });
  }

  playNearMissWhoosh(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(860, t + 0.14);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g);
    g.connect(this.dest);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  setEngineProfile(profile: 'diesel' | 'vtwin'): void {
    this.engineProfile = profile;
  }

  /** V-twin shotgun-pipe rev blip layered with a resonant wolf howl ("AROOOOO!!"). */
  playChopperRevHowl(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;

    // 1. Guttural V-twin throttle blip
    const revOsc = this.ctx.createOscillator();
    revOsc.type = 'sawtooth';
    revOsc.frequency.setValueAtTime(64, t);
    revOsc.frequency.exponentialRampToValueAtTime(168, t + 0.14);
    revOsc.frequency.exponentialRampToValueAtTime(72, t + 0.44);

    const revFilter = this.ctx.createBiquadFilter();
    revFilter.type = 'bandpass';
    revFilter.frequency.setValueAtTime(360, t);
    revFilter.Q.value = 2.2;

    const revGain = this.ctx.createGain();
    revGain.gain.setValueAtTime(0.001, t);
    revGain.gain.linearRampToValueAtTime(0.28, t + 0.03);
    revGain.gain.exponentialRampToValueAtTime(0.001, t + 0.46);

    revOsc.connect(revFilter);
    revFilter.connect(revGain);
    revGain.connect(this.dest);
    revOsc.start(t);
    revOsc.stop(t + 0.48);

    // 2. Resonant wolf howl glide (320 -> 740 -> 410 Hz)
    const howlOsc = this.ctx.createOscillator();
    howlOsc.type = 'triangle';
    howlOsc.frequency.setValueAtTime(320, t + 0.04);
    howlOsc.frequency.exponentialRampToValueAtTime(740, t + 0.28);
    howlOsc.frequency.exponentialRampToValueAtTime(410, t + 0.72);

    const howlFilter = this.ctx.createBiquadFilter();
    howlFilter.type = 'bandpass';
    howlFilter.frequency.setValueAtTime(820, t + 0.04);
    howlFilter.Q.value = 3.8;

    const howlGain = this.ctx.createGain();
    howlGain.gain.setValueAtTime(0.001, t + 0.04);
    howlGain.gain.linearRampToValueAtTime(0.22, t + 0.16);
    howlGain.gain.exponentialRampToValueAtTime(0.001, t + 0.74);

    howlOsc.connect(howlFilter);
    howlFilter.connect(howlGain);
    howlGain.connect(this.dest);
    howlOsc.start(t + 0.04);
    howlOsc.stop(t + 0.76);
  }

  /** Authentic dual-tone semi-truck brass air horn with Doppler tail. */
  playAirHorn(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1180, t);
    filter.frequency.exponentialRampToValueAtTime(900, t + 0.09);
    filter.frequency.setValueAtTime(900, t + 0.32);
    filter.frequency.exponentialRampToValueAtTime(640, t + 0.72);
    filter.Q.value = 3.2;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(0.32, t + 0.022);
    env.gain.setValueAtTime(0.28, t + 0.30);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.72);

    filter.connect(env);
    env.connect(this.dest);

    const freqs = [185, 233, 277];
    const detunes = [-5, 4, -3];
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freqs[i], t);
      osc.frequency.setValueAtTime(freqs[i], t + 0.34);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.94, t + 0.72);
      osc.detune.value = detunes[i];
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + 0.75);
    }
  }

  /** Sharp tire blowout bang followed by pressurized air hiss release. */
  playTireBlowout(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;

    // Low-end gunshot thump
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(165, t);
    thump.frequency.exponentialRampToValueAtTime(34, t + 0.14);
    thumpGain.gain.setValueAtTime(0.001, t);
    thumpGain.gain.linearRampToValueAtTime(0.75, t + 0.004);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    thump.connect(thumpGain);
    thumpGain.connect(this.dest);
    thump.start(t);
    thump.stop(t + 0.21);

    const noiseBuf = this.ensureNoiseBuffer();

    // Rubber snap crack
    const crack = this.ctx.createBufferSource();
    crack.buffer = noiseBuf;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.value = 1450;
    crackFilter.Q.value = 0.85;
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, t);
    crackGain.gain.linearRampToValueAtTime(0.62, t + 0.003);
    crackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(this.dest);
    crack.start(t, Math.random() * 0.5, 0.12);

    // Pressurized air hiss release
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = noiseBuf;
    const hissFilter = this.ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.setValueAtTime(3900, t + 0.02);
    hissFilter.frequency.exponentialRampToValueAtTime(1550, t + 0.72);
    hissFilter.Q.value = 1.6;
    const hissGain = this.ctx.createGain();
    hissGain.gain.setValueAtTime(0.001, t);
    hissGain.gain.setValueAtTime(0.001, t + 0.015);
    hissGain.gain.linearRampToValueAtTime(0.26, t + 0.055);
    hissGain.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
    hiss.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(this.dest);
    hiss.start(t, Math.random() * 0.4, 0.76);
  }

  /** Walkie-talkie static click + dual-tone police scanner beep on Wanted Star escalation. */
  playRadioSquelch(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const noiseBuf = this.ensureNoiseBuffer();

    // Opening squelch static click
    const openSrc = this.ctx.createBufferSource();
    openSrc.buffer = noiseBuf;
    const openFlt = this.ctx.createBiquadFilter();
    openFlt.type = 'bandpass';
    openFlt.frequency.value = 2400;
    openFlt.Q.value = 2.0;
    const openGain = this.ctx.createGain();
    openGain.gain.setValueAtTime(0.001, t);
    openGain.gain.linearRampToValueAtTime(0.22, t + 0.006);
    openGain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    openSrc.connect(openFlt);
    openFlt.connect(openGain);
    openGain.connect(this.dest);
    openSrc.start(t, Math.random() * 0.5, 0.06);

    // Dual-tone scanner beep
    const toneFilter = this.ctx.createBiquadFilter();
    toneFilter.type = 'bandpass';
    toneFilter.frequency.value = 1400;
    toneFilter.Q.value = 1.2;
    toneFilter.connect(this.dest);

    const beep1 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    beep1.type = 'triangle';
    beep1.frequency.setValueAtTime(1180, t + 0.045);
    g1.gain.setValueAtTime(0.001, t + 0.045);
    g1.gain.linearRampToValueAtTime(0.16, t + 0.052);
    g1.gain.exponentialRampToValueAtTime(0.001, t + 0.105);
    beep1.connect(g1);
    g1.connect(toneFilter);
    beep1.start(t + 0.045);
    beep1.stop(t + 0.11);

    const beep2 = this.ctx.createOscillator();
    const g2 = this.ctx.createGain();
    beep2.type = 'triangle';
    beep2.frequency.setValueAtTime(1560, t + 0.11);
    g2.gain.setValueAtTime(0.001, t + 0.11);
    g2.gain.linearRampToValueAtTime(0.18, t + 0.118);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.185);
    beep2.connect(g2);
    g2.connect(toneFilter);
    beep2.start(t + 0.11);
    beep2.stop(t + 0.19);

    // Closing squelch snap
    const closeSrc = this.ctx.createBufferSource();
    closeSrc.buffer = noiseBuf;
    const closeFlt = this.ctx.createBiquadFilter();
    closeFlt.type = 'bandpass';
    closeFlt.frequency.value = 2100;
    closeFlt.Q.value = 2.2;
    const closeGain = this.ctx.createGain();
    closeGain.gain.setValueAtTime(0.001, t + 0.185);
    closeGain.gain.linearRampToValueAtTime(0.12, t + 0.192);
    closeGain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    closeSrc.connect(closeFlt);
    closeFlt.connect(closeGain);
    closeGain.connect(this.dest);
    closeSrc.start(t + 0.185, Math.random() * 0.5, 0.045);
  }

  /** Deep visceral building collapse: sub-bass concrete drop, cascading masonry impacts, and glass crash. */
  playBuildingCollapse(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const noiseBuf = this.ensureNoiseBuffer();

    // 1. Heavy sub-bass structural pancake drop
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(102, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 1.35);
    subGain.gain.setValueAtTime(0.001, t);
    subGain.gain.linearRampToValueAtTime(0.68, t + 0.03);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 1.48);
    sub.connect(subGain);
    subGain.connect(this.dest);
    sub.start(t);
    sub.stop(t + 1.52);

    // 2. Sustained low concrete rumble bed
    const rumble = this.ctx.createBufferSource();
    rumble.buffer = noiseBuf;
    const rumbleFlt = this.ctx.createBiquadFilter();
    rumbleFlt.type = 'lowpass';
    rumbleFlt.frequency.setValueAtTime(340, t);
    rumbleFlt.frequency.exponentialRampToValueAtTime(115, t + 1.5);
    rumbleFlt.Q.value = 0.9;
    const rumbleGain = this.ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.001, t);
    rumbleGain.gain.linearRampToValueAtTime(0.46, t + 0.05);
    rumbleGain.gain.setValueAtTime(0.38, t + 0.55);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    rumble.connect(rumbleFlt);
    rumbleFlt.connect(rumbleGain);
    rumbleGain.connect(this.dest);
    rumble.start(t, Math.random() * 0.3, 1.65);

    // 3. Cascading brick & slab crash thuds
    const cascades = [
      { delay: 0.0, freq: 620, q: 0.9, dur: 0.24, amp: 0.42 },
      { delay: 0.16, freq: 480, q: 1.0, dur: 0.28, amp: 0.34 },
      { delay: 0.37, freq: 760, q: 0.85, dur: 0.22, amp: 0.28 },
      { delay: 0.62, freq: 390, q: 1.1, dur: 0.34, amp: 0.24 },
    ];
    for (const c of cascades) {
      const start = t + c.delay;
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(c.freq, start);
      flt.frequency.exponentialRampToValueAtTime(c.freq * 0.48, start + c.dur);
      flt.Q.value = c.q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(c.amp, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, start + c.dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.dest);
      src.start(start, Math.random() * 0.8, c.dur + 0.03);
    }

    // 4. High glass shatter cascade
    const glass = this.ctx.createBufferSource();
    glass.buffer = noiseBuf;
    const glassFlt = this.ctx.createBiquadFilter();
    glassFlt.type = 'highpass';
    glassFlt.frequency.setValueAtTime(3400, t + 0.05);
    const glassGain = this.ctx.createGain();
    glassGain.gain.setValueAtTime(0.001, t + 0.04);
    glassGain.gain.linearRampToValueAtTime(0.18, t + 0.07);
    glassGain.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
    glass.connect(glassFlt);
    glassFlt.connect(glassGain);
    glassGain.connect(this.dest);
    glass.start(t + 0.04, Math.random() * 0.6, 0.56);
  }

  /** Crisp wooden guardrail splinter crack + hollow timber knock. */
  playGuardrailSplinter(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const noiseBuf = this.ensureNoiseBuffer();

    // Primary sharp wood snap
    const snap = this.ctx.createBufferSource();
    snap.buffer = noiseBuf;
    const snapFlt = this.ctx.createBiquadFilter();
    snapFlt.type = 'bandpass';
    snapFlt.frequency.setValueAtTime(1950, t);
    snapFlt.frequency.exponentialRampToValueAtTime(980, t + 0.085);
    snapFlt.Q.value = 1.8;
    const snapGain = this.ctx.createGain();
    snapGain.gain.setValueAtTime(0.001, t);
    snapGain.gain.linearRampToValueAtTime(0.36, t + 0.004);
    snapGain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    snap.connect(snapFlt);
    snapFlt.connect(snapGain);
    snapGain.connect(this.dest);
    snap.start(t, Math.random() * 0.9, 0.11);

    // Secondary trailing splinter crack
    const trailStart = t + 0.048;
    const trail = this.ctx.createBufferSource();
    trail.buffer = noiseBuf;
    const trailFlt = this.ctx.createBiquadFilter();
    trailFlt.type = 'bandpass';
    trailFlt.frequency.setValueAtTime(2600, trailStart);
    trailFlt.Q.value = 2.2;
    const trailGain = this.ctx.createGain();
    trailGain.gain.setValueAtTime(0.001, trailStart);
    trailGain.gain.linearRampToValueAtTime(0.2, trailStart + 0.004);
    trailGain.gain.exponentialRampToValueAtTime(0.001, trailStart + 0.075);
    trail.connect(trailFlt);
    trailFlt.connect(trailGain);
    trailGain.connect(this.dest);
    trail.start(trailStart, Math.random() * 0.9, 0.085);

    // Hollow timber body knock
    const body = this.ctx.createOscillator();
    const bodyGain = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(310, t);
    body.frequency.exponentialRampToValueAtTime(92, t + 0.085);
    bodyGain.gain.setValueAtTime(0.001, t);
    bodyGain.gain.linearRampToValueAtTime(0.28, t + 0.005);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    body.connect(bodyGain);
    bodyGain.connect(this.dest);
    body.start(t);
    body.stop(t + 0.1);
  }

  /** Punchy 4-note brass/arcade victory fanfare on mission completion. */
  playMissionComplete(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1050, t);
    filter.frequency.exponentialRampToValueAtTime(3600, t + 0.36);
    filter.Q.value = 1.5;
    filter.connect(this.dest);

    const steps = [
      { freq: 523.25, offset: 0.0, dur: 0.12 },
      { freq: 659.25, offset: 0.085, dur: 0.12 },
      { freq: 783.99, offset: 0.17, dur: 0.13 },
      { freq: 1046.5, offset: 0.27, dur: 0.46 },
    ];
    for (const s of steps) {
      const start = t + s.offset;
      const brass = this.ctx.createOscillator();
      const body = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const bodyGain = this.ctx.createGain();

      brass.type = 'sawtooth';
      brass.frequency.setValueAtTime(s.freq, start);
      body.type = 'triangle';
      body.frequency.setValueAtTime(s.freq * 0.5, start);
      bodyGain.gain.setValueAtTime(0.45, start);

      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.24, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, start + s.dur);

      brass.connect(g);
      body.connect(bodyGain);
      bodyGain.connect(g);
      g.connect(filter);

      brass.start(start);
      body.start(start);
      brass.stop(start + s.dur + 0.02);
      body.stop(start + s.dur + 0.02);
    }
  }

  /** Crisp mechanical SLR shutter double-click for Photo Mode PNG snaps. */
  playCameraShutter(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const noiseBuf = this.ensureNoiseBuffer();

    const triggerClick = (offset: number, freq: number, dur: number, amp: number) => {
      const start = t + offset;
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(freq, start);
      flt.frequency.exponentialRampToValueAtTime(freq * 0.42, start + dur);
      flt.Q.value = 2.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(amp, start + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.dest);
      src.start(start, Math.random() * 0.8, dur + 0.02);
    };

    // Mirror slap / front curtain
    triggerClick(0.0, 2900, 0.028, 0.42);
    // Mechanical latch ping
    const ping = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(1480, t);
    ping.frequency.exponentialRampToValueAtTime(420, t + 0.022);
    pg.gain.setValueAtTime(0.001, t);
    pg.gain.linearRampToValueAtTime(0.16, t + 0.002);
    pg.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
    ping.connect(pg);
    pg.connect(this.dest);
    ping.start(t);
    ping.stop(t + 0.028);

    // Rear curtain snap
    triggerClick(0.058, 2200, 0.032, 0.3);
  }

  /** Punchy pneumatic impact-wrench double-zip + hydraulic hiss + bright chime for pit-stop repairs. */
  playPitStopWrench(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const noiseBuf = this.ensureNoiseBuffer();

    const triggerZip = (offset: number, startHz: number, endHz: number) => {
      const s = t + offset;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(startHz, s);
      osc.frequency.exponentialRampToValueAtTime(endHz, s + 0.14);
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(1400, s);
      flt.Q.value = 3.2;
      g.gain.setValueAtTime(0.001, s);
      g.gain.linearRampToValueAtTime(0.22, s + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.15);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.dest);
      osc.start(s);
      osc.stop(s + 0.16);
    };

    triggerZip(0.0, 290, 620);
    triggerZip(0.18, 340, 760);
    triggerZip(0.38, 420, 920);

    // Hydraulic air hiss
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = noiseBuf;
    const hf = this.ctx.createBiquadFilter();
    hf.type = 'highpass';
    hf.frequency.setValueAtTime(3400, t + 0.52);
    const hg = this.ctx.createGain();
    hg.gain.setValueAtTime(0.001, t + 0.52);
    hg.gain.linearRampToValueAtTime(0.18, t + 0.54);
    hg.gain.exponentialRampToValueAtTime(0.001, t + 0.78);
    hiss.connect(hf);
    hf.connect(hg);
    hg.connect(this.dest);
    hiss.start(t + 0.52, Math.random() * 0.6, 0.28);

    // Snap-straight chime
    const chime = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(880, t + 0.66);
    chime.frequency.setValueAtTime(1318.5, t + 0.74);
    cg.gain.setValueAtTime(0.001, t + 0.66);
    cg.gain.linearRampToValueAtTime(0.22, t + 0.675);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.96);
    chime.connect(cg);
    cg.connect(this.dest);
    chime.start(t + 0.66);
    chime.stop(t + 0.98);
  }

  /** Metallic mod-shop lock-in clank + 3-note arcade power chord when unlocking a Job Form. */
  playModShopTransform(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const noiseBuf = this.ensureNoiseBuffer();

    const clank = this.ctx.createBufferSource();
    clank.buffer = noiseBuf;
    const cf = this.ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.setValueAtTime(920, t);
    cf.frequency.exponentialRampToValueAtTime(280, t + 0.14);
    cf.Q.value = 4.0;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, t);
    cg.gain.linearRampToValueAtTime(0.38, t + 0.006);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    clank.connect(cf);
    cf.connect(cg);
    cg.connect(this.dest);
    clank.start(t, Math.random() * 0.5, 0.18);

    const chord = [
      { freq: 329.63, off: 0.06, dur: 0.36 },
      { freq: 440.0, off: 0.12, dur: 0.36 },
      { freq: 659.25, off: 0.18, dur: 0.48 },
    ];
    for (const note of chord) {
      const s = t + note.off;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(note.freq, s);
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(1800, s);
      flt.frequency.exponentialRampToValueAtTime(600, s + note.dur);
      g.gain.setValueAtTime(0.001, s);
      g.gain.linearRampToValueAtTime(0.14, s + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, s + note.dur);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.dest);
      osc.start(s);
      osc.stop(s + note.dur + 0.02);
    }
  }

  /** Woody hollow thump when TIMBER HAULER drops a rolling Douglas-fir log. */
  playLogDrop(): void {
    if (this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(185, t);
    osc.frequency.exponentialRampToValueAtTime(62, t + 0.16);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g);
    g.connect(this.dest);
    osc.start(t);
    osc.stop(t + 0.19);
  }

  /** Subtle distance-modulated helicopter rotor thump; safely zeroed when inactive. */
  updateChopperAudio(active: boolean, distMeters: number): void {
    if (!this.chopperGain) return;
    const t = this.ctx.currentTime;
    if (this.muted || !active || !Number.isFinite(distMeters)) {
      this.chopperGain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    const prox = Math.max(0, Math.min(1, 1 - distMeters / 95));
    const target = prox * prox * 0.14;
    this.chopperGain.gain.setTargetAtTime(target, t, 0.1);
  }

  updateDriving(speedRatio: number, driftOrBare: boolean, wantedStars: number, isBusted: boolean): void {
    this.musicWantedStars = wantedStars;
    const t = this.ctx.currentTime;
    const silenced = isBusted || this.muted;
    if (this.engineOsc && this.engineGain) {
      if (silenced) {
        this.engineGain.gain.setTargetAtTime(0, t, this.muted ? 0.012 : 0.08);
      } else if (this.engineProfile === 'vtwin') {
        // 45-degree V-twin choppy "potato-potato" cadence
        const lfoHz = 7.5 + speedRatio * 18;
        const chop = 0.78 + 0.22 * Math.sin(t * Math.PI * 2 * lfoHz);
        this.engineOsc.frequency.setTargetAtTime(34 + speedRatio * 94, t, 0.045);
        this.engineGain.gain.setTargetAtTime((0.075 + speedRatio * 0.125) * chop, t, 0.04);
      } else {
        this.engineOsc.frequency.setTargetAtTime(42 + speedRatio * 64, t, 0.06);
        this.engineGain.gain.setTargetAtTime(0.06 + speedRatio * 0.11, t, 0.08);
      }
    }
    if (this.rimGain) {
      const targetRim = !silenced && driftOrBare && speedRatio > 0.2 ? 0.055 * speedRatio : 0;
      this.rimGain.gain.setTargetAtTime(targetRim, t, this.muted ? 0.012 : 0.06);
    }
    if (this.sirenOsc && this.sirenGain) {
      if (!silenced && wantedStars >= 1) {
        const wail = 660 + Math.sin(t * (3.2 + wantedStars * 0.35)) * 220;
        this.sirenOsc.frequency.setTargetAtTime(wail, t, 0.05);
        this.sirenGain.gain.setTargetAtTime(0.015 + wantedStars * 0.008, t, 0.1);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, t, this.muted ? 0.012 : 0.08);
      }
    }
  }

  playOneShot(name: string, volume = 0.75, playbackRate = 1.0): void {
    if (this.muted) return;
    const buf = this.sfxBuffers.get(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.dest);
    src.start();
  }

  startAftermathBed(): void {
    this.stopAftermath();
    if (this.muted) return;
    const buf = this.sfxBuffers.get('aftermath_bed');
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = 0.9;
    src.connect(g);
    g.connect(this.dest);
    src.start();
    this.aftermathSource = src;
  }

  stopAftermath(): void {
    if (this.aftermathSource) {
      try {
        this.aftermathSource.stop();
      } catch {
        // ignore
      }
      this.aftermathSource = null;
    }
  }
}
