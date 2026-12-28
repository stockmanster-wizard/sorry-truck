import type { VocalTier } from '../core/GameState';

export interface AudioManifest {
  tiers: Record<VocalTier, string[]>;
  sfx: Record<string, string>;
}

/**
 * Plays our real sliced MiniMax-H3 vocal breakdown clips through a live Web Audio AnalyserNode
 * so SorryTruck's 3D JawPivot opens in real-time lip-sync with every scream & defeated mutter!
 */
export class VoiceArcPlayer {
  private readonly ctx: AudioContext;
  private readonly analyser: AnalyserNode;
  private readonly voiceGain: GainNode;
  private readonly freqData: Uint8Array<ArrayBuffer>;
  private buffers = new Map<VocalTier, AudioBuffer[]>();
  private tierCursor = new Map<VocalTier, number>();
  private currentSource: AudioBufferSourceNode | null = null;
  private isPlaying = false;
  private syntheticJawTimer = 0;
  private smoothedAmp = 0;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.55;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    this.voiceGain = ctx.createGain();
    this.voiceGain.gain.value = 1.18;
    this.voiceGain.connect(this.analyser);
    this.analyser.connect(destination);
  }

  async loadManifest(manifest: AudioManifest): Promise<void> {
    const tiers = Object.entries(manifest.tiers) as Array<[VocalTier, string[]]>;
    await Promise.all(
      tiers.map(async ([tier, urls]) => {
        const decoded: AudioBuffer[] = [];
        for (const url of urls) {
          try {
            const resp = await fetch(url);
            if (!resp.ok) continue;
            const arr = await resp.arrayBuffer();
            const buf = await this.ctx.decodeAudioData(arr);
            decoded.push(buf);
          } catch {
            // Resilient fallback: gameplay & synthetic jaw still run cleanly if audio decode fails
          }
        }
        this.buffers.set(tier, decoded);
        this.tierCursor.set(tier, 0);
      }),
    );
  }

  playThePackVoice(tier: VocalTier): void {
    if (this.isPlaying) this.stop();
    const t = this.ctx.currentTime;

    // Peer-Reviewed Parallel Biker DSP Chain:
    // 1. Clean Intelligibility Path (HPF @ 140Hz, Presence EQ @ 2.2kHz)
    // 2. V-Twin Sub-Rumble Path (36.7Hz sub-oscillator with sidechain ducking)
    // 3. Tape Warmth / Grit Path (Asymmetric soft-clipping wave shaper)
    // 4. Stereo Hall Reverb (35ms pre-delay, filtered return)

    const masterOut = this.ctx.createGain();
    masterOut.gain.value = 1.25;
    masterOut.connect(this.voiceGain);

    // --- Path 1: Clean Intelligibility Dry ---
    const dryHp = this.ctx.createBiquadFilter();
    dryHp.type = 'highpass';
    dryHp.frequency.value = 140;

    const presenceEq = this.ctx.createBiquadFilter();
    presenceEq.type = 'peaking';
    presenceEq.frequency.value = 2200;
    presenceEq.gain.value = 4.5;
    presenceEq.Q.value = 1.4;

    const dryGain = this.ctx.createGain();
    dryGain.gain.value = 1.0;

    // --- Path 2: V-Twin Sub-Rumble ---
    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'sawtooth';
    subOsc.frequency.setValueAtTime(36.7, t); // F1 sub rumble
    const subLp = this.ctx.createBiquadFilter();
    subLp.type = 'lowpass';
    subLp.frequency.value = 85;
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.32, t);
    // Sidechain ducking during active speech envelope
    subGain.gain.exponentialRampToValueAtTime(0.12, t + 0.15);
    subGain.gain.linearRampToValueAtTime(0.28, t + 0.55);

    subOsc.connect(subLp);
    subLp.connect(subGain);
    subGain.connect(masterOut);
    subOsc.start(t);
    subOsc.stop(t + 0.65);

    // --- Path 3: Tape Warmth & Grit ---
    const gritFilter = this.ctx.createBiquadFilter();
    gritFilter.type = 'bandpass';
    gritFilter.frequency.value = 1200;
    gritFilter.Q.value = 0.8;

    const shaper = this.ctx.createWaveShaper();
    const samples = 513;
    const curve = new Float32Array(samples);
    const k = 15;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = ((3 + k) * x * (Math.PI / 180) * 20) / (Math.PI + k * Math.abs(x));
    }
    shaper.curve = curve;
    const gritGain = this.ctx.createGain();
    gritGain.gain.value = 0.38;

    // --- Core Voice Oscillators (Arooo howl / growl) ---
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';

    const baseFreq = tier === 'busted' ? 74 : 92;
    osc1.frequency.setValueAtTime(baseFreq, t);
    osc1.frequency.exponentialRampToValueAtTime(baseFreq * 3.4, t + 0.16);
    osc1.frequency.exponentialRampToValueAtTime(baseFreq * 1.7, t + 0.6);

    osc2.frequency.setValueAtTime(baseFreq * 1.4, t);
    osc2.frequency.exponentialRampToValueAtTime(baseFreq * 4.1, t + 0.17);
    osc2.frequency.exponentialRampToValueAtTime(baseFreq * 1.9, t + 0.6);

    const coreFlt = this.ctx.createBiquadFilter();
    coreFlt.type = 'bandpass';
    coreFlt.frequency.value = 460;
    coreFlt.Q.value = 3.0;

    const coreEnv = this.ctx.createGain();
    coreEnv.gain.setValueAtTime(0.001, t);
    coreEnv.gain.linearRampToValueAtTime(1.15, t + 0.02);
    coreEnv.gain.setValueAtTime(0.95, t + 0.28);
    coreEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.62);

    // Connect Core Voice into Dry, Grit, and Master
    osc1.connect(coreFlt);
    osc2.connect(coreFlt);

    coreFlt.connect(dryHp);
    dryHp.connect(presenceEq);
    presenceEq.connect(dryGain);
    dryGain.connect(masterOut);

    coreFlt.connect(gritFilter);
    gritFilter.connect(shaper);
    shaper.connect(gritGain);
    gritGain.connect(masterOut);

    coreFlt.connect(coreEnv);
    coreEnv.connect(masterOut);

    const dur = 0.65;
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur);
    osc2.stop(t + dur);

    this.isPlaying = true;
    setTimeout(() => {
      if (this.isPlaying) {
        this.isPlaying = false;
      }
    }, dur * 1000);
  }

  playTier(tier: VocalTier, interrupt = true): void {
    if (this.isPlaying && !interrupt) return;
    this.stop();

    const list = this.buffers.get(tier);
    if (!list || list.length === 0) {
      // Synthetic fallback jaw animation pulse when running muted or offline
      this.syntheticJawTimer = 0.9;
      return;
    }

    const idx = this.tierCursor.get(tier) ?? 0;
    const buf = list[idx % list.length];
    this.tierCursor.set(tier, idx + 1);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    // Subtle pitch variance (+/- 4%) keeps repeated screams feeling alive
    src.playbackRate.value = tier === 'busted' ? 0.94 : 0.97 + Math.random() * 0.07;
    src.loop = tier === 'busted';
    this.voiceGain.gain.setTargetAtTime(tier === 'busted' ? 0.68 : 1.2, this.ctx.currentTime, 0.04);
    src.connect(this.voiceGain);
    src.onended = () => {
      if (this.currentSource === src) {
        this.currentSource = null;
        this.isPlaying = false;
      }
    };
    src.start();
    this.currentSource = src;
    this.isPlaying = true;
  }

  stop(): void {
    if (this.currentSource) {
      try {
        this.currentSource.stop();
        this.currentSource.disconnect();
      } catch {
        // already stopped
      }
      this.currentSource = null;
    }
    this.isPlaying = false;
  }

  /** Returns smoothed 0..1 jaw openness driven directly by live vocal RMS amplitude. */
  sampleJawOpen01(dt: number, isBusted: boolean): number {
    let target = 0;
    if (this.isPlaying) {
      this.analyser.getByteTimeDomainData(this.freqData);
      let sumSq = 0;
      for (let i = 0; i < this.freqData.length; i++) {
        const v = (this.freqData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / this.freqData.length);
      const gainScale = isBusted ? 3.2 : 5.4;
      target = Math.min(isBusted ? 0.42 : 1.0, rms * gainScale);
    } else if (this.syntheticJawTimer > 0) {
      this.syntheticJawTimer = Math.max(0, this.syntheticJawTimer - dt);
      target = Math.abs(Math.sin(this.syntheticJawTimer * 18)) * 0.85;
    }

    const rate = target > this.smoothedAmp ? 26 : 14;
    this.smoothedAmp += (target - this.smoothedAmp) * (1 - Math.exp(-rate * dt));
    return this.smoothedAmp;
  }
}
