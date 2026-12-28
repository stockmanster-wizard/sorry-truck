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

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';

    const baseFreq = tier === 'busted' ? 75 : 95;
    // Badazz biker wolf-howl AROOO! formant glide
    osc1.frequency.setValueAtTime(baseFreq, t);
    osc1.frequency.exponentialRampToValueAtTime(baseFreq * 3.5, t + 0.15);
    osc1.frequency.exponentialRampToValueAtTime(baseFreq * 1.8, t + 0.55);

    osc2.frequency.setValueAtTime(baseFreq * 1.5, t);
    osc2.frequency.exponentialRampToValueAtTime(baseFreq * 4.2, t + 0.16);
    osc2.frequency.exponentialRampToValueAtTime(baseFreq * 2.0, t + 0.55);

    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(450, t);
    flt.frequency.exponentialRampToValueAtTime(880, t + 0.2);
    flt.frequency.exponentialRampToValueAtTime(320, t + 0.55);
    flt.Q.value = 3.5;

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(1.35, t + 0.02);
    g.gain.setValueAtTime(1.15, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.58);

    osc1.connect(flt);
    osc2.connect(flt);
    flt.connect(g);
    g.connect(this.voiceGain);

    const dur = 0.6;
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
