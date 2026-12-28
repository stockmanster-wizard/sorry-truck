import type { MusicReactorFrame } from './MusicReactor';
import {
  RETROWAVE_TRACKS,
  mapReactorBpmToTrack,
  midiToHz,
  resolveTrackStep,
  type LeadNote,
  type LeadTimbre,
  type RetrowaveTrack,
  type TrackStyle,
} from './RetrowaveTracks';

/**
 * Lush widescreen stereo Web Audio Cyber-Retrowave synthesizer & FX engine (v3).
 *
 * Each track has its own dedicated drum machine, bass synth, pad texture, arp voice,
 * and hero lead so switching tracks feels like changing radio stations across three
 * iconic retrowave sub-genres:
 *   - 'midnight' (The Midnight): Bright G-major disco-synth pop, LinnDrum kit, bouncy Juno octave bass, formant sax
 *   - 'gunship'  (Gunship/Darksynth): Fast E-Phrygian industrial pursuit, crushed snare, chainsaw fuzz bass, OB-Xa brass
 *   - 'timecop'  (Timecop1983): Slow 94 BPM half-time rain ballad, cavernous rim/snare, sustained Taurus sub, VHS warble pads, DX7 bells
 *
 * Signal chain:
 *   [sidechainGain / drumBus / leadBus] -> mudDipEQ (-2.8dB @ 175Hz)
 *     -> airShelfEQ (+5.6dB @ 3.9kHz) -> warmthShaper -> destination (musicBus)
 */
export class RetrowaveEngine {
  private readonly ctx: BaseAudioContext;
  private readonly noiseBuffer: AudioBuffer;

  private readonly masterEqIn: BiquadFilterNode;
  private readonly warmthShaper: WaveShaperNode;
  private readonly chainsawCurve: Float32Array<ArrayBuffer>;
  private readonly saxReedCurve: Float32Array<ArrayBuffer>;

  private readonly sidechainGain: GainNode;
  private readonly drumBus: GainNode;
  private readonly leadBus: GainNode;

  private readonly reverbSend: GainNode;
  private readonly reverbWet: GainNode;
  private readonly delaySend: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly delayWet: GainNode;
  private readonly chorusSend: GainNode;

  private readonly lfoNodes: OscillatorNode[] = [];
  private trackIndex = 0;
  private lastLeadHz: number | null = null;
  private arpPanToggle = 1;

  constructor(ctx: BaseAudioContext, destination: AudioNode, noiseBuffer: AudioBuffer) {
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;
    this.chainsawCurve = this.createTapeCurve(1.45);
    this.saxReedCurve = this.createAsymmetricReedCurve();

    // 0. Master tonal shaping EQ: carve 175Hz mud + 80s glossy air shelf
    this.masterEqIn = ctx.createBiquadFilter();
    this.masterEqIn.type = 'peaking';
    this.masterEqIn.frequency.value = 175;
    this.masterEqIn.Q.value = 1.05;
    this.masterEqIn.gain.value = -2.8;

    const airShelf = ctx.createBiquadFilter();
    airShelf.type = 'highshelf';
    airShelf.frequency.value = 3900;
    airShelf.gain.value = 5.6;

    // 1. Subtle analog tape warmth soft-clipper into destination (musicBus)
    this.warmthShaper = ctx.createWaveShaper();
    this.warmthShaper.curve = this.createTapeCurve(0.18);
    this.warmthShaper.oversample = '2x';

    this.masterEqIn.connect(airShelf);
    airShelf.connect(this.warmthShaper);
    this.warmthShaper.connect(destination);

    // 2. Sidechain-pumped synth bus (bass, pads, arps)
    this.sidechainGain = ctx.createGain();
    this.sidechainGain.gain.value = 1.0;
    this.sidechainGain.connect(this.masterEqIn);

    // 3. Punchy drum bus
    this.drumBus = ctx.createGain();
    this.drumBus.gain.value = 0.88;
    this.drumBus.connect(this.masterEqIn);

    // 4. Hero lead bus
    this.leadBus = ctx.createGain();
    this.leadBus.gain.value = 0.84;
    this.leadBus.connect(this.masterEqIn);

    // 5. Bright 80s Stereo Hall/Plate Reverb (high-passed @ 260Hz)
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 1.0;
    const revHp = ctx.createBiquadFilter();
    revHp.type = 'highpass';
    revHp.frequency.value = 260;
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createHallReverbIR(2.3, 2.4);
    const reverbTone = ctx.createBiquadFilter();
    reverbTone.type = 'lowpass';
    reverbTone.frequency.value = 8800;
    this.reverbWet = ctx.createGain();
    this.reverbWet.gain.value = 0.36;
    this.reverbSend.connect(revHp);
    revHp.connect(convolver);
    convolver.connect(reverbTone);
    reverbTone.connect(this.reverbWet);
    this.reverbWet.connect(this.masterEqIn);

    // 6. Tempo-synced Dotted-8th Stereo Ping-Pong Delay (high-passed @ 320Hz)
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 1.0;
    const delayHp = ctx.createBiquadFilter();
    delayHp.type = 'highpass';
    delayHp.frequency.value = 320;
    this.delayL = ctx.createDelay(1.2);
    this.delayR = ctx.createDelay(1.2);
    this.delayL.delayTime.value = 0.38;
    this.delayR.delayTime.value = 0.38;

    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = 0.36;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 4600;

    const panL = this.createPanner(-0.84);
    const panR = this.createPanner(0.84);
    this.delayWet = ctx.createGain();
    this.delayWet.gain.value = 0.28;

    this.delaySend.connect(delayHp);
    delayHp.connect(this.delayL);
    this.delayL.connect(panL);
    this.delayL.connect(this.delayR);
    this.delayR.connect(panR);
    this.delayR.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(this.delayL);
    panL.connect(this.delayWet);
    panR.connect(this.delayWet);
    this.delayWet.connect(this.masterEqIn);

    // 7. Wide Juno-106 Dual-LFO Stereo Chorus (high-passed @ 220Hz, ±0.76 pan)
    this.chorusSend = ctx.createGain();
    this.chorusSend.gain.value = 0.62;
    const chHp = ctx.createBiquadFilter();
    chHp.type = 'highpass';
    chHp.frequency.value = 220;
    const chDelayL = ctx.createDelay(0.05);
    const chDelayR = ctx.createDelay(0.05);
    chDelayL.delayTime.value = 0.011;
    chDelayR.delayTime.value = 0.016;

    const lfoL = ctx.createOscillator();
    const lfoR = ctx.createOscillator();
    lfoL.type = 'sine';
    lfoR.type = 'sine';
    lfoL.frequency.value = 0.54;
    lfoR.frequency.value = 0.79;
    const lfoDepthL = ctx.createGain();
    const lfoDepthR = ctx.createGain();
    lfoDepthL.gain.value = 0.0028;
    lfoDepthR.gain.value = 0.0030;
    lfoL.connect(lfoDepthL);
    lfoR.connect(lfoDepthR);
    lfoDepthL.connect(chDelayL.delayTime);
    lfoDepthR.connect(chDelayR.delayTime);
    lfoL.start();
    lfoR.start();
    this.lfoNodes.push(lfoL, lfoR);

    const chPanL = this.createPanner(-0.76);
    const chPanR = this.createPanner(0.76);
    this.chorusSend.connect(chHp);
    chHp.connect(chDelayL);
    chHp.connect(chDelayR);
    chDelayL.connect(chPanL);
    chDelayR.connect(chPanR);
    chPanL.connect(this.sidechainGain);
    chPanR.connect(this.sidechainGain);

    this.applyTrackFxSettings(this.getCurrentTrack());
  }

  getCurrentTrack(): RetrowaveTrack {
    return RETROWAVE_TRACKS[this.trackIndex % RETROWAVE_TRACKS.length];
  }

  setTrackIndex(index: number): RetrowaveTrack {
    const len = RETROWAVE_TRACKS.length;
    this.trackIndex = ((index % len) + len) % len;
    this.lastLeadHz = null;
    const track = this.getCurrentTrack();
    this.applyTrackFxSettings(track);
    return track;
  }

  nextTrack(): RetrowaveTrack {
    return this.setTrackIndex(this.trackIndex + 1);
  }

  resetPhraseState(): void {
    this.lastLeadHz = null;
    this.arpPanToggle = 1;
    this.applyTrackFxSettings(this.getCurrentTrack());
  }

  getSixteenthStepSec(reactorBpm: number): number {
    const track = this.getCurrentTrack();
    const bpm = mapReactorBpmToTrack(reactorBpm, track);
    return 60 / bpm / 4;
  }

  scheduleStep(
    absoluteStep: number,
    t: number,
    frame: MusicReactorFrame,
    wantedStars: number,
    dropLeadAndHats: boolean,
  ): void {
    const track = this.getCurrentTrack();
    const style = track.style;
    const stepDur = this.getSixteenthStepSec(frame.bpm);
    const resolved = resolveTrackStep(track, absoluteStep, wantedStars, frame.chaosDrive01);

    const dottedEighth = Math.max(0.18, Math.min(0.68, stepDur * 3));
    this.delayL.delayTime.setTargetAtTime(dottedEighth, t, 0.08);
    this.delayR.delayTime.setTargetAtTime(dottedEighth * 1.015, t, 0.08);

    const pitchMul = frame.pitchMultiplier;
    const drive = frame.overdriveAmount;
    const energy = resolved.section.energy;
    const starBoost = Math.min(1, wantedStars / 5);
    const dynScale = 0.72 + energy * 0.30;

    // 1. Style-specific Kick + click-free sidechain ducking
    if (resolved.kickHit) {
      this.triggerKick(t, pitchMul, 0.64 + energy * 0.22 + drive * 0.06, style);
      const duckFloor = style === 'timecop' ? 0.66 : style === 'gunship' ? 0.42 : 0.48;
      this.triggerSidechainDuck(t, Math.min(0.14, stepDur * 0.86), duckFloor);
    }

    // 2. Style-specific Stereo Snare (arena gate vs crushed industrial vs cavernous ballad rim/snare)
    if (resolved.snareHit && !dropLeadAndHats) {
      this.triggerGatedSnare(t, (0.58 + energy * 0.30 + drive * 0.06) * resolved.snareVel, style);
    }

    // 3. Gunship exclusive metallic industrial clang accents
    if (resolved.clangHit && !dropLeadAndHats) {
      this.triggerIndustrialClang(t, 0.14 * dynScale);
    }

    // 4. Stereo Crash Cymbal on Chorus / Solo downbeats
    if (resolved.crashHit && !dropLeadAndHats) {
      this.triggerStereoCrash(t, 0.28 + drive * 0.04);
    }

    // 5. Rising Stereo Sweep Riser on final bar of build sections
    if (resolved.riserTrigger && !dropLeadAndHats) {
      this.triggerStereoRiser(t, stepDur * 16, 0.16);
    }

    // 6. Style-specific Hi-Hats
    if (resolved.hatKind !== 'none' && !dropLeadAndHats) {
      const styleMul = style === 'timecop' ? 0.68 : style === 'gunship' ? 1.08 : 0.96;
      const hatAmp = ((resolved.hatKind === 'open' ? 0.36 : 0.28) * dynScale + starBoost * 0.04) * styleMul;
      this.triggerHat(t, resolved.hatKind === 'open', hatAmp, style);
    }

    // 7. Simmons Electronic Tom Fills
    if (resolved.tomMidi !== null && !dropLeadAndHats) {
      this.triggerSimmonsTom(t, midiToHz(resolved.tomMidi) * pitchMul, resolved.tomPan, 0.40 * dynScale);
    }

    // 8. Style-specific Analog Bass (Juno bounce vs Chainsaw Fuzz vs Sustained Taurus Sub!)
    if (resolved.bassMidi !== null) {
      const freq = midiToHz(resolved.bassMidi) * pitchMul;
      const bassDur = stepDur * resolved.bassSustainSteps * 0.92;
      const cutoff =
        track.bassCutoffHz *
        (0.72 + energy * 0.52 + starBoost * 0.24 + drive * 0.45) *
        (resolved.bassAccent ? 1.24 : 0.94);
      const bassAmp = (resolved.bassAccent ? 0.31 : 0.25) * dynScale;
      this.triggerBass(t, freq, bassDur, cutoff, bassAmp, Math.max(drive, track.bassDrive), style);
    }

    // 9. Style-specific Stereo Pads (Sunny Juno EP vs Dark Saw Strings vs VHS Tape-Warble Pad!)
    if (resolved.padTrigger) {
      const barDur = stepDur * 16;
      const padCutoff =
        style === 'gunship'
          ? 740 + energy * 850 + starBoost * 240
          : style === 'timecop'
            ? 960 + energy * 920 + starBoost * 220
            : 1120 + energy * 1150 + starBoost * 280;
      const padAmp = 0.088 + energy * 0.074;
      this.triggerPad(
        t,
        resolved.chord.padNotes,
        pitchMul,
        barDur,
        padCutoff,
        padAmp,
        resolved.section.padShimmerOctave,
        style,
      );
    }

    // 10. Style-specific Arpeggiator (Sunset Pop Pluck vs Cyber Square Seq vs Crystalline Bell Waterfall!)
    if (resolved.arpMidi !== null && !dropLeadAndHats) {
      const arpFreq = midiToHz(resolved.arpMidi) * pitchMul;
      const arpVol = (0.14 + energy * 0.10 + starBoost * 0.03) * (style === 'timecop' ? 1.15 : 1.0);
      this.arpPanToggle = -this.arpPanToggle;
      this.triggerArp(t, arpFreq, stepDur * 0.86, arpVol, this.arpPanToggle * 0.66, style);
    }

    // 11. Soaring Hero Lead
    if (resolved.leadNote !== null && !dropLeadAndHats) {
      this.triggerLead(t, resolved.leadNote, stepDur, pitchMul, track.leadTimbre, energy, drive);
    }

    // 12. Chaos Overdrive: 80s Stereo LinnDrum Handclap
    if (
      frame.cowbellEnabled &&
      !dropLeadAndHats &&
      (resolved.section.snareMode === 'halftime'
        ? resolved.stepInBar === 8
        : resolved.stepInBar === 4 || resolved.stepInBar === 12)
    ) {
      this.triggerStereoHandclap(t, 0.22 * dynScale);
    }
  }

  /** Shimmering DX7/Juno synth-pluck fired on light prop/guardrail collision streaks. */
  playSynthRiffNote(hz: number, dest: AudioNode): void {
    if (!Number.isFinite(hz) || hz <= 0) return;
    const t = this.ctx.currentTime;

    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(Math.min(10000, hz * 9.0), t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(1100, hz * 2.4), t + 0.24);
    flt.Q.value = 2.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.30);

    const panDry = this.createPanner(-0.28);
    const slap = this.ctx.createDelay(0.4);
    slap.delayTime.value = 0.145;
    const slapG = this.ctx.createGain();
    slapG.gain.value = 0.42;
    const panWet = this.createPanner(0.55);

    flt.connect(g);
    g.connect(panDry);
    panDry.connect(dest);
    g.connect(slap);
    slap.connect(slapG);
    slapG.connect(panWet);
    panWet.connect(dest);

    const saw = this.ctx.createOscillator();
    const tri = this.ctx.createOscillator();
    saw.type = 'sawtooth';
    tri.type = 'triangle';
    saw.frequency.setValueAtTime(hz, t);
    tri.frequency.setValueAtTime(hz * 2, t);
    const triGain = this.ctx.createGain();
    triGain.gain.value = 0.34;

    saw.connect(flt);
    tri.connect(triGain);
    triGain.connect(flt);

    saw.start(t);
    tri.start(t);
    saw.stop(t + 0.32);
    tri.stop(t + 0.32);
  }

  /** Massive stereo 80s Oberheim Synth-Brass Power-Chord Stab on impacts. */
  playBrassChordStab(rootHz: number, intensity: number, dest: AudioNode): void {
    if (!Number.isFinite(rootHz) || rootHz <= 0) return;
    const t = this.ctx.currentTime;
    const amp = Math.max(0.06, Math.min(0.26, intensity * 0.22));

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 120;

    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(Math.min(7200, rootHz * 28), t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(480, rootHz * 4.8), t + 0.42);
    flt.Q.value = 1.9;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);

    hp.connect(flt);
    flt.connect(g);
    g.connect(dest);

    const ratios = [1, 1.498, 2, 2];
    const detunes = [-5, 4, -9, 9];
    const pans = [0, -0.45, 0.45, -0.25];
    for (let i = 0; i < ratios.length; i++) {
      const osc = this.ctx.createOscillator();
      const pan = this.createPanner(pans[i]);
      osc.type = i === 0 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(rootHz * ratios[i], t);
      osc.detune.value = detunes[i];
      osc.connect(pan);
      pan.connect(hp);
      osc.start(t);
      osc.stop(t + 0.5);
    }
  }

  // ---------------------------------------------------------------------------
  // Private Style-Aware Synth Voices
  // ---------------------------------------------------------------------------

  private triggerKick(t: number, pitchMul: number, amp: number, style: TrackStyle): void {
    const safeMul = Math.max(0.75, Math.min(1.08, pitchMul));

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';

    if (style === 'gunship') {
      osc.frequency.setValueAtTime(175 * safeMul, t);
      osc.frequency.exponentialRampToValueAtTime(41 * safeMul, t + 0.075);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp * 0.68, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
    } else if (style === 'timecop') {
      osc.frequency.setValueAtTime(108 * safeMul, t);
      osc.frequency.exponentialRampToValueAtTime(44 * safeMul, t + 0.11);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp * 0.60, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    } else {
      osc.frequency.setValueAtTime(148 * safeMul, t);
      osc.frequency.exponentialRampToValueAtTime(48 * safeMul, t + 0.088);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp * 0.64, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    }

    osc.connect(g);
    g.connect(this.drumBus);
    osc.start(t);
    osc.stop(t + 0.28);

    const clickAmp = style === 'gunship' ? amp * 0.42 : style === 'timecop' ? amp * 0.12 : amp * 0.28;
    const click = this.ctx.createBufferSource();
    click.buffer = this.noiseBuffer;
    const clickFlt = this.ctx.createBiquadFilter();
    clickFlt.type = 'bandpass';
    clickFlt.frequency.value = style === 'gunship' ? 4200 : style === 'timecop' ? 1800 : 3400;
    clickFlt.Q.value = 1.2;
    const clickG = this.ctx.createGain();
    clickG.gain.setValueAtTime(clickAmp, t);
    clickG.gain.exponentialRampToValueAtTime(0.001, t + 0.015);
    click.connect(clickFlt);
    clickFlt.connect(clickG);
    clickG.connect(this.drumBus);
    click.start(t, 0.05, 0.02);
  }

  private triggerSidechainDuck(t: number, releaseSec: number, floorGain: number): void {
    const g = this.sidechainGain.gain;
    g.setValueAtTime(1.0, t);
    g.linearRampToValueAtTime(floorGain, t + 0.008);
    g.exponentialRampToValueAtTime(1.0, t + Math.max(0.04, releaseSec));
  }

  private triggerGatedSnare(t: number, amp: number, style: TrackStyle): void {
    const body = this.ctx.createOscillator();
    const bodyG = this.ctx.createGain();
    body.type = style === 'gunship' ? 'sawtooth' : 'triangle';
    body.frequency.setValueAtTime(style === 'gunship' ? 240 : style === 'timecop' ? 185 : 215, t);
    body.frequency.exponentialRampToValueAtTime(style === 'gunship' ? 115 : 132, t + 0.065);
    bodyG.gain.setValueAtTime(0.001, t);
    bodyG.gain.linearRampToValueAtTime(amp * (style === 'gunship' ? 0.36 : 0.30), t + 0.003);
    bodyG.gain.exponentialRampToValueAtTime(0.001, t + (style === 'timecop' ? 0.13 : 0.095));
    body.connect(bodyG);
    bodyG.connect(this.drumBus);
    body.start(t);
    body.stop(t + 0.14);

    const snap = this.ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const snapFlt = this.ctx.createBiquadFilter();
    snapFlt.type = 'bandpass';
    snapFlt.frequency.value = style === 'timecop' ? 1950 : style === 'gunship' ? 3600 : 5800;
    snapFlt.Q.value = style === 'timecop' ? 2.4 : 0.85;
    const snapG = this.ctx.createGain();
    snapG.gain.setValueAtTime(0.001, t);
    snapG.gain.linearRampToValueAtTime(amp * (style === 'gunship' ? 0.50 : 0.40), t + 0.002);
    snapG.gain.exponentialRampToValueAtTime(0.001, t + (style === 'timecop' ? 0.045 : 0.065));
    snap.connect(snapFlt);
    snapFlt.connect(snapG);
    snapG.connect(this.drumBus);
    snap.start(t, Math.random() * 0.5, 0.08);

    const holdDur = style === 'timecop' ? 0.24 : style === 'gunship' ? 0.085 : 0.132;
    const endDur = style === 'timecop' ? 0.36 : style === 'gunship' ? 0.115 : 0.165;
    const offsets = [Math.random() * 0.7, (Math.random() * 0.7 + 0.85) % 1.6];
    const pans = style === 'timecop' ? [-0.84, 0.84] : [-0.72, 0.72];

    for (let i = 0; i < 2; i++) {
      const gate = this.ctx.createBufferSource();
      gate.buffer = this.noiseBuffer;
      const gateHp = this.ctx.createBiquadFilter();
      gateHp.type = 'highpass';
      gateHp.frequency.value = style === 'gunship' ? 1100 : 780;
      const gateLp = this.ctx.createBiquadFilter();
      gateLp.type = 'lowpass';
      gateLp.frequency.value = style === 'timecop' ? 7200 : 9000;
      const gateG = this.ctx.createGain();
      gateG.gain.setValueAtTime(0.001, t);
      gateG.gain.linearRampToValueAtTime(amp * (style === 'timecop' ? 0.32 : 0.27), t + 0.007);
      gateG.gain.setValueAtTime(amp * 0.24, t + holdDur);
      gateG.gain.exponentialRampToValueAtTime(0.001, t + endDur);

      const panner = this.createPanner(pans[i]);
      gate.connect(gateHp);
      gateHp.connect(gateLp);
      gateLp.connect(gateG);
      gateG.connect(panner);
      panner.connect(this.drumBus);
      panner.connect(this.reverbSend);
      gate.start(t, offsets[i], endDur + 0.03);
    }
  }

  private triggerIndustrialClang(t: number, amp: number): void {
    const car = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modG = this.ctx.createGain();
    car.type = 'square';
    mod.type = 'sawtooth';
    car.frequency.setValueAtTime(620, t);
    mod.frequency.setValueAtTime(1473, t);
    modG.gain.value = 950;
    mod.connect(modG);
    modG.connect(car.frequency);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2800;
    bp.Q.value = 2.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.095);

    const pan = this.createPanner(this.arpPanToggle * 0.58);
    car.connect(bp);
    bp.connect(g);
    g.connect(pan);
    pan.connect(this.drumBus);
    pan.connect(this.reverbSend);

    car.start(t);
    mod.start(t);
    car.stop(t + 0.11);
    mod.stop(t + 0.11);
  }

  private triggerStereoCrash(t: number, amp: number): void {
    const pans = [-0.80, 0.80];
    const offsets = [0.12, 0.94];
    for (let i = 0; i < 2; i++) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 4400;
      const peak = this.ctx.createBiquadFilter();
      peak.type = 'peaking';
      peak.frequency.value = 8200;
      peak.gain.value = 4.5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.25);

      const pan = this.createPanner(pans[i]);
      src.connect(hp);
      hp.connect(peak);
      peak.connect(g);
      g.connect(pan);
      pan.connect(this.drumBus);
      pan.connect(this.reverbSend);
      src.start(t, offsets[i], 1.3);
    }
  }

  private triggerStereoRiser(t: number, barDur: number, amp: number): void {
    const pans = [-0.75, 0.75];
    const offsets = [0.22, 1.05];
    for (let i = 0; i < 2; i++) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(420, t);
      bp.frequency.exponentialRampToValueAtTime(7600, t + barDur);
      bp.Q.value = 2.8;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(amp, t + barDur * 0.92);
      g.gain.exponentialRampToValueAtTime(0.001, t + barDur);

      const pan = this.createPanner(pans[i]);
      src.connect(bp);
      bp.connect(g);
      g.connect(pan);
      pan.connect(this.drumBus);
      pan.connect(this.reverbSend);
      src.start(t, offsets[i], barDur + 0.04);
    }
  }

  private triggerHat(t: number, open: boolean, amp: number, style: TrackStyle): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = open ? 5600 : style === 'timecop' ? 6200 : 7000;
    const shine = this.ctx.createBiquadFilter();
    shine.type = 'peaking';
    shine.frequency.value = 9200;
    shine.gain.value = 4.2;

    const g = this.ctx.createGain();
    const dur = open ? 0.15 : style === 'timecop' ? 0.065 : 0.040;
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + (style === 'timecop' ? 0.008 : 0.002));
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    const pan = this.createPanner(open ? 0.34 : -0.26);
    src.connect(hp);
    hp.connect(shine);
    shine.connect(g);
    g.connect(pan);
    pan.connect(this.drumBus);
    src.start(t, Math.random() * 0.9, dur + 0.015);
  }

  private triggerStereoHandclap(t: number, amp: number): void {
    const taps = [0, 0.011, 0.022];
    const pans = [-0.65, 0.65, 0.0];
    for (let i = 0; i < taps.length; i++) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2150;
      bp.Q.value = 1.1;
      const g = this.ctx.createGain();
      const start = t + taps[i];
      const dur = i === 2 ? 0.12 : 0.024;
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(amp * (i === 2 ? 0.95 : 0.65), start + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);

      const pan = this.createPanner(pans[i]);
      src.connect(bp);
      bp.connect(g);
      g.connect(pan);
      pan.connect(this.drumBus);
      pan.connect(this.reverbSend);
      src.start(start, (Math.random() * 0.8 + i * 0.3) % 1.6, dur + 0.02);
    }
  }

  private triggerSimmonsTom(t: number, freq: number, pan: number, amp: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.65, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.82, t + 0.17);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    const panner = this.createPanner(pan);
    osc.connect(g);
    g.connect(panner);
    panner.connect(this.drumBus);
    panner.connect(this.reverbSend);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  private triggerBass(
    t: number,
    freq: number,
    dur: number,
    cutoffHz: number,
    amp: number,
    drive: number,
    style: TrackStyle,
  ): void {
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);

    if (style === 'timecop') {
      flt.frequency.setValueAtTime(cutoffHz * 1.45, t);
      flt.frequency.exponentialRampToValueAtTime(Math.max(180, cutoffHz * 0.65), t + dur);
      flt.Q.value = 1.2;

      g.gain.linearRampToValueAtTime(amp * 0.92, t + 0.028);
      g.gain.setValueAtTime(amp * 0.82, t + Math.max(0.04, dur - 0.06));
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);

      const saw = this.ctx.createOscillator();
      const tri = this.ctx.createOscillator();
      saw.type = 'sawtooth';
      tri.type = 'triangle';
      saw.frequency.setValueAtTime(freq, t);
      tri.frequency.setValueAtTime(freq, t);
      saw.detune.value = -4;
      tri.detune.value = 4;

      saw.connect(flt);
      tri.connect(flt);
      flt.connect(g);
      g.connect(this.sidechainGain);

      saw.start(t);
      tri.start(t);
      saw.stop(t + dur + 0.02);
      tri.stop(t + dur + 0.02);
      return;
    }

    if (style === 'gunship') {
      const peakCutoff = Math.min(6200, cutoffHz * 3.4);
      const tailCutoff = Math.max(280, cutoffHz * 0.72);
      flt.frequency.setValueAtTime(peakCutoff, t);
      flt.frequency.exponentialRampToValueAtTime(tailCutoff, t + Math.min(0.095, dur * 0.85));
      flt.Q.value = 4.6;

      g.gain.linearRampToValueAtTime(amp * 0.96, t + 0.003);
      g.gain.setValueAtTime(amp * 0.78, t + dur * 0.52);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);

      const saw = this.ctx.createOscillator();
      const sq = this.ctx.createOscillator();
      saw.type = 'sawtooth';
      sq.type = 'square';
      saw.frequency.setValueAtTime(freq, t);
      sq.frequency.setValueAtTime(freq, t);
      saw.detune.value = -9;
      sq.detune.value = 9;

      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this.chainsawCurve;

      saw.connect(flt);
      sq.connect(flt);
      flt.connect(shaper);
      shaper.connect(g);
      g.connect(this.sidechainGain);

      saw.start(t);
      sq.start(t);
      saw.stop(t + dur + 0.015);
      sq.stop(t + dur + 0.015);
      return;
    }

    // THE MIDNIGHT: Clean, snappy, bouncy 80s Juno-106 octave-jump pop bass
    const peakCutoff = Math.min(5400, cutoffHz * 3.0);
    const tailCutoff = Math.max(220, cutoffHz * 0.56);
    flt.frequency.setValueAtTime(peakCutoff, t);
    flt.frequency.exponentialRampToValueAtTime(tailCutoff, t + Math.min(0.11, dur * 0.82));
    flt.Q.value = 3.2 + drive * 1.4;

    g.gain.linearRampToValueAtTime(amp, t + 0.004);
    g.gain.setValueAtTime(amp * 0.72, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    const saw1 = this.ctx.createOscillator();
    const saw2 = this.ctx.createOscillator();
    saw1.type = 'sawtooth';
    saw2.type = 'sawtooth';
    saw1.frequency.setValueAtTime(freq, t);
    saw2.frequency.setValueAtTime(freq, t);
    saw1.detune.value = -6;
    saw2.detune.value = 6;

    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, t);
    subG.gain.value = 0.22;

    saw1.connect(flt);
    saw2.connect(flt);
    flt.connect(g);
    sub.connect(subG);
    subG.connect(g);
    g.connect(this.sidechainGain);

    const chorusTap = this.ctx.createGain();
    chorusTap.gain.value = 0.26;
    g.connect(chorusTap);
    chorusTap.connect(this.chorusSend);

    saw1.start(t);
    saw2.start(t);
    sub.start(t);
    saw1.stop(t + dur + 0.015);
    saw2.stop(t + dur + 0.015);
    sub.stop(t + dur + 0.015);
  }

  private triggerPad(
    t: number,
    midiNotes: readonly number[],
    pitchMul: number,
    barDur: number,
    cutoffHz: number,
    amp: number,
    shimmerOctave: boolean,
    style: TrackStyle,
  ): void {
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 210;

    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoffHz * 0.72, t);
    flt.frequency.linearRampToValueAtTime(cutoffHz, t + barDur * 0.45);
    flt.frequency.linearRampToValueAtTime(cutoffHz * 0.84, t + barDur);
    flt.Q.value = style === 'gunship' ? 1.6 : 0.9;

    const env = this.ctx.createGain();
    const attack = style === 'timecop' ? Math.min(0.32, barDur * 0.16) : Math.min(0.14, barDur * 0.09);
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(amp, t + attack);
    env.gain.setValueAtTime(amp * 0.90, t + barDur - 0.12);
    env.gain.exponentialRampToValueAtTime(0.001, t + barDur + 0.08);

    hp.connect(flt);
    flt.connect(env);
    env.connect(this.sidechainGain);
    env.connect(this.chorusSend);
    env.connect(this.reverbSend);

    // Optional VHS analog tape-warble LFO for Timecop1983 dreamy nostalgia
    let warbleGain: GainNode | null = null;
    if (style === 'timecop') {
      const warble = this.ctx.createOscillator();
      warbleGain = this.ctx.createGain();
      warble.type = 'sine';
      warble.frequency.value = 0.48;
      warbleGain.gain.value = 14;
      warble.connect(warbleGain);
      warble.start(t);
      warble.stop(t + barDur + 0.12);
    }

    const voiceList = shimmerOctave
      ? [...midiNotes, midiNotes[midiNotes.length - 1] + 12]
      : midiNotes;
    const perVoiceScale = 1 / Math.max(1, voiceList.length);
    const stereoPans = [-0.66, 0.66, -0.40, 0.40, 0.0];
    const detuneSpread = style === 'gunship' ? 15 : 8;

    for (let i = 0; i < voiceList.length; i++) {
      const hz = midiToHz(voiceList[i]) * pitchMul;
      const oscA = this.ctx.createOscillator();
      const oscB = this.ctx.createOscillator();
      const vg = this.ctx.createGain();
      const pan = this.createPanner(stereoPans[i % stereoPans.length]);

      oscA.type = style === 'timecop' ? 'triangle' : 'sawtooth';
      oscB.type = style === 'gunship' ? 'sawtooth' : 'triangle';
      oscA.frequency.setValueAtTime(hz, t);
      oscB.frequency.setValueAtTime(hz, t);
      oscA.detune.value = i % 2 === 0 ? -detuneSpread : detuneSpread;
      oscB.detune.value = i % 2 === 0 ? detuneSpread * 0.65 : -detuneSpread * 0.65;
      if (warbleGain) {
        warbleGain.connect(oscA.detune);
        warbleGain.connect(oscB.detune);
      }
      vg.gain.value = i === voiceList.length - 1 && shimmerOctave ? perVoiceScale * 0.55 : perVoiceScale;

      oscA.connect(vg);
      oscB.connect(vg);
      vg.connect(pan);
      pan.connect(hp);
      oscA.start(t);
      oscB.start(t);
      oscA.stop(t + barDur + 0.1);
      oscB.stop(t + barDur + 0.1);
    }
  }

  private triggerArp(
    t: number,
    freq: number,
    dur: number,
    amp: number,
    pan: number,
    style: TrackStyle,
  ): void {
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(Math.min(10500, freq * (style === 'timecop' ? 7.0 : 8.5)), t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(1000, freq * 2.2), t + dur);
    flt.Q.value = style === 'gunship' ? 3.2 : 1.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur * (style === 'timecop' ? 1.45 : 1.05));

    const panner = this.createPanner(pan);
    flt.connect(g);
    g.connect(panner);
    panner.connect(this.sidechainGain);
    panner.connect(this.delaySend);
    panner.connect(this.reverbSend);

    const osc = this.ctx.createOscillator();
    if (style === 'timecop') {
      osc.type = 'sine';
      const chime = this.ctx.createOscillator();
      const chimeG = this.ctx.createGain();
      chime.type = 'triangle';
      chime.frequency.setValueAtTime(freq * 2, t);
      chimeG.gain.value = 0.35;
      chime.connect(chimeG);
      chimeG.connect(flt);
      chime.start(t);
      chime.stop(t + dur * 1.5 + 0.02);
    } else if (style === 'gunship') {
      osc.type = 'square';
    } else {
      osc.type = 'sawtooth';
    }
    osc.frequency.setValueAtTime(freq, t);
    osc.connect(flt);
    osc.start(t);
    osc.stop(t + dur * 1.5 + 0.02);
  }

  private triggerLead(
    t: number,
    note: LeadNote,
    stepDur: number,
    pitchMul: number,
    timbre: LeadTimbre,
    energy: number,
    drive: number,
  ): void {
    const targetHz = midiToHz(note.midi) * pitchMul;
    const dur = Math.max(0.14, note.durSteps * stepDur * 0.94);
    const startHz = note.glideSec && this.lastLeadHz !== null ? this.lastLeadHz : targetHz;
    this.lastLeadHz = targetHz;

    const amp = (0.18 + energy * 0.16 + drive * 0.04) * note.vel;

    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, t);

    const vib = this.ctx.createOscillator();
    const vibGain = this.ctx.createGain();
    vib.type = 'sine';
    vib.frequency.value = timbre === 'midnight-sax' ? 5.6 : 5.1;
    vibGain.gain.setValueAtTime(0, t);
    vibGain.gain.linearRampToValueAtTime(
      timbre === 'midnight-sax' ? 18 : timbre === 'gunship-brass' ? 11 : 8,
      t + Math.min(0.22, dur * 0.5),
    );
    vib.connect(vibGain);

    if (timbre === 'midnight-sax') {
      flt.frequency.setValueAtTime(1100, t);
      flt.frequency.exponentialRampToValueAtTime(3800 + drive * 1200, t + 0.065);
      flt.frequency.exponentialRampToValueAtTime(2100, t + dur);
      flt.Q.value = 1.9;

      const formant = this.ctx.createBiquadFilter();
      formant.type = 'peaking';
      formant.frequency.value = 1950;
      formant.Q.value = 2.0;
      formant.gain.value = 3.2;

      const reed = this.ctx.createWaveShaper();
      reed.curve = this.saxReedCurve;

      env.gain.linearRampToValueAtTime(amp * 0.84, t + 0.032);
      env.gain.setValueAtTime(amp * 0.70, t + Math.max(0.04, dur - 0.07));
      env.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.07);

      const saw = this.ctx.createOscillator();
      const tri = this.ctx.createOscillator();
      saw.type = 'sawtooth';
      tri.type = 'triangle';

      const effectiveStart = note.scoop ? targetHz * 0.976 : startHz;
      const effectiveGlide = note.scoop ? 0.048 : note.glideSec;
      this.schedulePitch(saw, effectiveStart, targetHz, t, effectiveGlide);
      this.schedulePitch(tri, effectiveStart, targetHz, t, effectiveGlide);
      saw.detune.value = -5;
      tri.detune.value = 5;
      vibGain.connect(saw.detune);
      vibGain.connect(tri.detune);

      const breath = this.ctx.createBufferSource();
      breath.buffer = this.noiseBuffer;
      const breathFlt = this.ctx.createBiquadFilter();
      breathFlt.type = 'bandpass';
      breathFlt.frequency.value = 3200;
      breathFlt.Q.value = 1.8;
      const breathG = this.ctx.createGain();
      breathG.gain.setValueAtTime(amp * 0.16, t);
      breathG.gain.exponentialRampToValueAtTime(amp * 0.04, t + 0.06);
      breathG.gain.exponentialRampToValueAtTime(0.001, t + dur);
      breath.connect(breathFlt);
      breathFlt.connect(breathG);
      breathG.connect(flt);
      breath.start(t, Math.random() * 0.5, dur + 0.04);

      saw.connect(reed);
      tri.connect(reed);
      reed.connect(formant);
      formant.connect(flt);

      saw.start(t);
      tri.start(t);
      saw.stop(t + dur + 0.09);
      tri.stop(t + dur + 0.09);
    } else if (timbre === 'gunship-brass') {
      flt.frequency.setValueAtTime(680, t);
      flt.frequency.exponentialRampToValueAtTime(5600 + drive * 1400, t + 0.055);
      flt.frequency.exponentialRampToValueAtTime(2400, t + dur);
      flt.Q.value = 2.8;

      env.gain.linearRampToValueAtTime(amp * 1.06, t + 0.016);
      env.gain.setValueAtTime(amp * 0.88, t + Math.max(0.03, dur - 0.06));
      env.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.06);

      const saw1 = this.ctx.createOscillator();
      const saw2 = this.ctx.createOscillator();
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      const panL = this.createPanner(-0.46);
      const panR = this.createPanner(0.46);
      const grit = this.ctx.createWaveShaper();
      grit.curve = this.chainsawCurve;

      saw1.type = 'sawtooth';
      saw2.type = 'sawtooth';
      sub.type = 'square';
      this.schedulePitch(saw1, startHz, targetHz, t, note.glideSec);
      this.schedulePitch(saw2, startHz, targetHz, t, note.glideSec);
      this.schedulePitch(sub, startHz * 0.5, targetHz * 0.5, t, note.glideSec);
      saw1.detune.value = -12;
      saw2.detune.value = 12;
      subG.gain.value = 0.28;
      vibGain.connect(saw1.detune);
      vibGain.connect(saw2.detune);

      saw1.connect(panL);
      saw2.connect(panR);
      panL.connect(grit);
      panR.connect(grit);
      sub.connect(subG);
      subG.connect(grit);
      grit.connect(flt);

      saw1.start(t);
      saw2.start(t);
      sub.start(t);
      saw1.stop(t + dur + 0.08);
      saw2.stop(t + dur + 0.08);
      sub.stop(t + dur + 0.08);
    } else {
      flt.frequency.setValueAtTime(10200, t);
      flt.frequency.exponentialRampToValueAtTime(3400, t + dur);
      flt.Q.value = 1.0;

      env.gain.linearRampToValueAtTime(amp * 1.48, t + 0.008);
      env.gain.exponentialRampToValueAtTime(amp * 0.66, t + Math.min(0.32, dur * 0.55));
      env.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.18);

      const carrier = this.ctx.createOscillator();
      const tine = this.ctx.createOscillator();
      const tineG = this.ctx.createGain();
      const mod = this.ctx.createOscillator();
      const modGain = this.ctx.createGain();
      carrier.type = 'sine';
      tine.type = 'sine';
      mod.type = 'sine';
      this.schedulePitch(carrier, startHz, targetHz, t, note.glideSec);
      this.schedulePitch(tine, startHz * 2, targetHz * 2, t, note.glideSec);
      this.schedulePitch(mod, startHz * 3.5, targetHz * 3.5, t, note.glideSec);
      tineG.gain.setValueAtTime(0.48, t);
      tineG.gain.exponentialRampToValueAtTime(0.16, t + Math.min(0.48, dur * 0.8));
      modGain.gain.setValueAtTime(targetHz * 0.98, t);
      modGain.gain.exponentialRampToValueAtTime(24, t + Math.min(0.38, dur * 0.75));
      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      tine.connect(tineG);
      tineG.connect(flt);

      const bodyL = this.ctx.createOscillator();
      const bodyR = this.ctx.createOscillator();
      const panL = this.createPanner(-0.42);
      const panR = this.createPanner(0.42);
      bodyL.type = 'triangle';
      bodyR.type = 'triangle';
      this.schedulePitch(bodyL, startHz, targetHz, t, note.glideSec);
      this.schedulePitch(bodyR, startHz, targetHz, t, note.glideSec);
      bodyL.detune.value = -7;
      bodyR.detune.value = 7;
      vibGain.connect(bodyL.detune);
      vibGain.connect(bodyR.detune);

      const bodyG = this.ctx.createGain();
      bodyG.gain.value = 0.36;

      carrier.connect(flt);
      bodyL.connect(panL);
      bodyR.connect(panR);
      panL.connect(bodyG);
      panR.connect(bodyG);
      bodyG.connect(flt);

      carrier.start(t);
      tine.start(t);
      mod.start(t);
      bodyL.start(t);
      bodyR.start(t);
      carrier.stop(t + dur + 0.20);
      tine.stop(t + dur + 0.20);
      mod.stop(t + dur + 0.20);
      bodyL.stop(t + dur + 0.20);
      bodyR.stop(t + dur + 0.20);
    }

    vib.start(t);
    vib.stop(t + dur + 0.20);

    flt.connect(env);
    env.connect(this.leadBus);
    env.connect(this.reverbSend);
    env.connect(this.delaySend);

    const leadChorus = this.ctx.createGain();
    leadChorus.gain.value = 0.28;
    env.connect(leadChorus);
    leadChorus.connect(this.chorusSend);
  }

  // ---------------------------------------------------------------------------
  // DSP & Utility Helpers
  // ---------------------------------------------------------------------------

  private schedulePitch(
    osc: OscillatorNode,
    startHz: number,
    targetHz: number,
    t: number,
    glideSec?: number,
  ): void {
    if (glideSec && glideSec > 0 && Math.abs(startHz - targetHz) > 0.5) {
      osc.frequency.setValueAtTime(startHz, t);
      osc.frequency.exponentialRampToValueAtTime(targetHz, t + glideSec);
    } else {
      osc.frequency.setValueAtTime(targetHz, t);
    }
  }

  private applyTrackFxSettings(track: RetrowaveTrack): void {
    const t = this.ctx.currentTime;
    this.reverbWet.gain.setValueAtTime(track.reverbMix, t);
    this.delayWet.gain.setValueAtTime(track.delayMix, t);
  }

  private createPanner(pan: number): AudioNode {
    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      return p;
    }
    const g = this.ctx.createGain();
    g.gain.value = 1;
    return g;
  }

  private createTapeCurve(drive: number): Float32Array<ArrayBuffer> {
    const samples = 513;
    const curve = new Float32Array(samples);
    const k = 1 + drive * 6;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * k) / Math.tanh(k);
    }
    return curve;
  }

  private createAsymmetricReedCurve(): Float32Array<ArrayBuffer> {
    const samples = 513;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh((x + 0.12 * x * x) * 1.8) / Math.tanh(1.8);
    }
    return curve;
  }

  private createHallReverbIR(durationSec: number, decay: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const length = Math.floor(sr * durationSec);
    const preDelaySamples = Math.floor(sr * 0.018);
    const ir = this.ctx.createBuffer(2, length, sr);

    let seed = 19831984;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      const baseAlpha = ch === 0 ? 0.64 : 0.58;
      for (let i = preDelaySamples; i < length; i++) {
        const norm = (i - preDelaySamples) / (length - preDelaySamples);
        const env = Math.pow(1 - norm, decay);
        const alpha = baseAlpha * (1 - 0.55 * norm);
        const white = nextRand();
        lp += alpha * (white - lp);
        data[i] = lp * env * 0.68;
      }
    }
    return ir;
  }

  dispose(): void {
    for (const lfo of this.lfoNodes) {
      try {
        lfo.stop();
        lfo.disconnect();
      } catch {
        // ignore
      }
    }
    this.lfoNodes.length = 0;
  }
}
