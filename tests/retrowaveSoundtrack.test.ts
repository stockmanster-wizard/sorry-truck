import { describe, expect, it } from 'vitest';
import {
  RETROWAVE_TRACKS,
  getTotalTrackBars,
  mapReactorBpmToTrack,
  midiToHz,
  resolveTrackStep,
} from '../src/audio/RetrowaveTracks';

describe('RetrowaveTracks', () => {
  it('provides 3 distinct multi-section cyber-retrowave tracks in authentic BPM ranges', () => {
    expect(RETROWAVE_TRACKS.length).toBe(3);
    const ids = new Set(RETROWAVE_TRACKS.map((t) => t.id));
    expect(ids.size).toBe(3);

    const styles = new Set(RETROWAVE_TRACKS.map((t) => t.style));
    expect(styles.size).toBe(3);

    for (const track of RETROWAVE_TRACKS) {
      expect(track.baseBpm).toBeGreaterThanOrEqual(90);
      expect(track.maxBpm).toBeGreaterThan(track.baseBpm);
      expect(track.maxBpm).toBeLessThanOrEqual(155);
      expect(track.sections.length).toBeGreaterThanOrEqual(3);
      expect(getTotalTrackBars(track)).toBeGreaterThanOrEqual(24);
    }
  });

  it('maps MusicReactor BPM (142..164) smoothly and clamps within each track range', () => {
    for (const track of RETROWAVE_TRACKS) {
      expect(mapReactorBpmToTrack(142, track)).toBeCloseTo(track.baseBpm, 5);
      expect(mapReactorBpmToTrack(164, track)).toBeCloseTo(track.maxBpm, 5);
      expect(mapReactorBpmToTrack(120, track)).toBeCloseTo(track.baseBpm, 5);
      expect(mapReactorBpmToTrack(200, track)).toBeCloseTo(track.maxBpm, 5);
      const mid = mapReactorBpmToTrack(153, track);
      expect(mid).toBeGreaterThan(track.baseBpm);
      expect(mid).toBeLessThan(track.maxBpm);
    }
  });

  it('converts MIDI notes accurately to Hz (A4 = 440 Hz, E2 = 82.41 Hz)', () => {
    expect(midiToHz(69)).toBeCloseTo(440, 4);
    expect(midiToHz(40)).toBeCloseTo(82.4069, 3);
    expect(midiToHz(52)).toBeCloseTo(164.8138, 3);
  });

  it('resolves every 16th-note step deterministically with valid pitches, pads, and Simmons tom fills', () => {
    for (const track of RETROWAVE_TRACKS) {
      const totalSteps = getTotalTrackBars(track) * 16;
      let padTriggers = 0;
      let kickHits = 0;
      let snareHits = 0;
      let leadNotes = 0;
      let tomHits = 0;

      for (let step = 0; step < totalSteps; step++) {
        const res = resolveTrackStep(track, step, 3, 0.5);
        expect(res.track.id).toBe(track.id);
        expect(res.stepInBar).toBe(step % 16);
        expect(res.chord.padNotes.length).toBeGreaterThanOrEqual(3);
        if (res.padTrigger) padTriggers++;
        if (res.kickHit) kickHits++;
        if (res.snareHit) snareHits++;
        if (res.leadNote) {
          leadNotes++;
          expect(midiToHz(res.leadNote.midi)).toBeGreaterThan(100);
          expect(res.leadNote.durSteps).toBeGreaterThan(0);
        }
        if (res.tomMidi !== null) {
          tomHits++;
          expect(res.tomPan).toBeGreaterThanOrEqual(-1);
          expect(res.tomPan).toBeLessThanOrEqual(1);
        }
      }

      expect(padTriggers).toBe(getTotalTrackBars(track));
      expect(kickHits).toBeGreaterThan(totalSteps / 16);
      expect(snareHits).toBeGreaterThanOrEqual(totalSteps / 16);
      expect(leadNotes).toBeGreaterThan(16);
      expect(tomHits).toBeGreaterThanOrEqual(4);

      // Seamless loop wrap
      const first = resolveTrackStep(track, 0, 2, 0.2);
      const wrapped = resolveTrackStep(track, totalSteps, 2, 0.2);
      expect(wrapped.barInTrack).toBe(first.barInTrack);
      expect(wrapped.chord.name).toBe(first.chord.name);
    }
  });
});
