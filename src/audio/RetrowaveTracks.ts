/**
 * Multi-section Cyber-Retrowave soundtrack compositions (v3 — Maximum Track Contrast).
 *
 * Three unmistakably distinct bands, tempos, drum machines, bass synths, and keys
 * that all stay harmonically compatible with MusicReactor's E-minor pentatonic
 * collision riffs (E, G, A, B, D):
 *
 *  1. NEON APOLOGY (The Midnight)       — 116..128 BPM | Bright G Major | 4-on-floor disco-synth + soaring sax
 *  2. CHROME VENGEANCE (Gunship)        — 138..150 BPM | Dark E Phrygian (Em -> F -> B7) | Chainsaw fuzz bass + industrial drums
 *  3. MIDNIGHT OVERPASS (Timecop1983)   —  94..104 BPM | Bittersweet Em9/Cmaj7 | Half-time ballad + sustained Taurus sub + DX7 waterfall
 */

export type TrackStyle = 'midnight' | 'gunship' | 'timecop';
export type LeadTimbre = 'midnight-sax' | 'gunship-brass' | 'timecop-bell';
export type SectionKind = 'intro' | 'verse' | 'prechorus' | 'chorus' | 'solo' | 'bridge';
export type FillStyle = 'none' | 'toms' | 'snare-stutter' | 'flam';
export type SnareMode = 'backbeat' | 'halftime';

export interface BarChord {
  name: string;
  bassRoot: number;
  padNotes: readonly number[];
  arpNotes: readonly number[];
}

export interface LeadNote {
  step: number;
  midi: number;
  durSteps: number;
  vel: number;
  glideSec?: number;
  scoop?: boolean;
}

export interface TrackSection {
  kind: SectionKind;
  bars: readonly BarChord[];
  /** 16-step bass pattern: 0 = rest, 1 = root, 2 = octave up, 3 = fifth, 4 = accent root. */
  bassPattern: readonly number[];
  /** How many 16th-note steps each bass note sustains (1 = tight 16th, 2 = 8th, 4-8 = lush sustained sub). */
  bassSustainSteps: number;
  /** 16-step arp pattern: -1 = rest, >=0 = index into bar.arpNotes. */
  arpPattern: readonly number[];
  melodyByBar: Readonly<Record<number, readonly LeadNote[]>>;
  energy: number;
  snareActive: boolean;
  /** 'backbeat' = steps 4 & 12 (pop/darksynth), 'halftime' = step 8 only (dreamy 80s ballad). */
  snareMode: SnareMode;
  kickPattern: readonly number[];
  fillStyle: FillStyle;
  crashOnDownbeat: boolean;
  endRiser: boolean;
  padShimmerOctave: boolean;
}

export interface RetrowaveTrack {
  id: string;
  title: string;
  subtitle: string;
  style: TrackStyle;
  baseBpm: number;
  maxBpm: number;
  leadTimbre: LeadTimbre;
  reverbMix: number;
  delayMix: number;
  bassCutoffHz: number;
  bassDrive: number;
  sections: readonly TrackSection[];
}

export interface ResolvedStep {
  track: RetrowaveTrack;
  section: TrackSection;
  barInTrack: number;
  barInSection: number;
  stepInBar: number;
  chord: BarChord;
  bassMidi: number | null;
  bassAccent: boolean;
  bassSustainSteps: number;
  arpMidi: number | null;
  padTrigger: boolean;
  crashHit: boolean;
  riserTrigger: boolean;
  kickHit: boolean;
  snareHit: boolean;
  snareVel: number;
  hatKind: 'none' | 'closed' | 'open';
  clangHit: boolean;
  tomMidi: number | null;
  tomPan: number;
  leadNote: LeadNote | null;
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Map MusicReactor BPM (142..164) smoothly into a track's authentic retrowave BPM range. */
export function mapReactorBpmToTrack(reactorBpm: number, track: RetrowaveTrack): number {
  const t = Math.max(0, Math.min(1, (reactorBpm - 142) / (164 - 142)));
  return track.baseBpm + t * (track.maxBpm - track.baseBpm);
}

// ---------------------------------------------------------------------------
// Shared Chord Library (All pad voicings >= G3 so bass & diesel SFX stay clean)
// ---------------------------------------------------------------------------

const CHORD_G: BarChord = {
  name: 'G',
  bassRoot: 43, // G2
  padNotes: [59, 62, 67, 71], // B3 D4 G4 B4 (bright major!)
  arpNotes: [67, 71, 74, 79, 74, 71],
};

const CHORD_Gmaj7: BarChord = {
  name: 'Gmaj7',
  bassRoot: 43,
  padNotes: [59, 62, 66, 71], // B3 D4 F#4 B4
  arpNotes: [67, 71, 74, 78, 74, 71],
};

const CHORD_D: BarChord = {
  name: 'D',
  bassRoot: 38, // D2
  padNotes: [57, 62, 66, 69], // A3 D4 F#4 A4
  arpNotes: [62, 66, 69, 74, 69, 66],
};

const CHORD_D6: BarChord = {
  name: 'D6',
  bassRoot: 38,
  padNotes: [57, 59, 62, 66],
  arpNotes: [62, 66, 69, 71, 74, 71, 69, 66],
};

const CHORD_Em: BarChord = {
  name: 'Em',
  bassRoot: 40, // E2
  padNotes: [55, 59, 64, 67],
  arpNotes: [64, 67, 71, 76, 71, 67],
};

const CHORD_Em9: BarChord = {
  name: 'Em9',
  bassRoot: 40,
  padNotes: [55, 59, 64, 66],
  arpNotes: [64, 67, 71, 74, 78, 74, 71, 67],
};

const CHORD_C: BarChord = {
  name: 'C',
  bassRoot: 36, // C2
  padNotes: [55, 60, 64, 67],
  arpNotes: [60, 64, 67, 72, 67, 64],
};

const CHORD_Cmaj7: BarChord = {
  name: 'Cmaj7',
  bassRoot: 36,
  padNotes: [55, 59, 60, 64],
  arpNotes: [60, 64, 67, 71, 76, 71, 67, 64],
};

const CHORD_Am7: BarChord = {
  name: 'Am7',
  bassRoot: 45, // A2
  padNotes: [55, 57, 60, 64],
  arpNotes: [60, 64, 67, 69, 72, 69, 67, 64],
};

const CHORD_Am9: BarChord = {
  name: 'Am9',
  bassRoot: 45,
  padNotes: [55, 59, 60, 64],
  arpNotes: [60, 64, 67, 71, 72, 71, 67, 64],
};

const CHORD_Bm7: BarChord = {
  name: 'Bm7',
  bassRoot: 47, // B2
  padNotes: [57, 59, 62, 66],
  arpNotes: [62, 66, 69, 71, 74, 71, 69, 66],
};

const CHORD_B7: BarChord = {
  name: 'B7',
  bassRoot: 47,
  padNotes: [57, 59, 63, 66], // D#4 dark tension
  arpNotes: [59, 63, 66, 71, 75, 71, 66, 63],
};

// E Phrygian darksynth bII chord (F major) — instant Gunship / Carpenter Brut menace!
const CHORD_F_PHRYG: BarChord = {
  name: 'F(bII)',
  bassRoot: 41, // F2 — menacing half-step above E2!
  padNotes: [57, 60, 65, 69], // A3 C4 F4 A4
  arpNotes: [64, 65, 69, 72, 76, 72, 69, 65],
};

const CHORD_Bsus4: BarChord = {
  name: 'Bsus4',
  bassRoot: 47,
  padNotes: [59, 64, 66, 71],
  arpNotes: [59, 64, 66, 71, 76, 71, 66, 64],
};

// ---------------------------------------------------------------------------
// Distinct Rhythm Patterns Per Band
// ---------------------------------------------------------------------------

// Track 1 (The Midnight): Upbeat 80s Sunset Disco-Pop
const KICK_FOUR_ON_FLOOR = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] as const;
const KICK_MIDNIGHT_POP  = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0] as const;
const BASS_OCTAVE_DISCO  = [4, 0, 2, 0, 1, 0, 2, 0, 4, 0, 2, 0, 1, 0, 2, 3] as const;
const BASS_OCTAVE_PUMP   = [4, 1, 2, 1, 4, 1, 2, 1, 4, 1, 2, 1, 4, 3, 2, 1] as const;

// Track 2 (Gunship): Fast Aggressive Cyber-Industrial Darksynth
const KICK_CYBER_STOMP   = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0] as const;
const KICK_CYBER_THRASH  = [1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0] as const;
const BASS_CHAINSAW_16TH = [4, 1, 1, 1, 4, 1, 1, 3, 4, 1, 1, 1, 4, 1, 2, 1] as const;
const BASS_CYBER_GALLOP  = [4, 0, 1, 1, 4, 0, 1, 1, 4, 0, 1, 1, 4, 1, 3, 2] as const;

// Track 3 (Timecop1983): Slow Hypnotic Half-Time 80s Ballad
const KICK_HALFTIME_DREAM = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0] as const;
const KICK_HALFTIME_CHOR  = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0] as const;
const BASS_SUSTAINED_SUB  = [4, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0] as const;
const BASS_DREAM_PULSE    = [4, 0, 0, 0, 0, 0, 2, 0, 1, 0, 0, 0, 0, 0, 3, 0] as const;

// Arp Patterns
const ARP_SUNSET_BOUNCE  = [0, -1, 2, -1, 1, -1, 3, -1, 0, -1, 4, -1, 2, -1, 5, -1] as const;
const ARP_STEADY_16TH    = [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7] as const;
const ARP_CYBER_STACCATO = [0, 0, -1, 2, 0, -1, 3, 2, 0, 0, -1, 4, 3, -1, 2, 1] as const;
const ARP_WATERFALL_16TH = [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 2, 3] as const;

// ---------------------------------------------------------------------------
// TRACK 1: "NEON APOLOGY" — The Midnight style (116..128 BPM | BRIGHT G MAJOR!)
// Euphoric sunset highway anthem: G -> D -> Em -> C, bouncy disco-octave bass & soaring sax!
// ---------------------------------------------------------------------------

const NEON_APOLOGY: RetrowaveTrack = {
  id: 'neon-apology',
  title: 'NEON APOLOGY',
  subtitle: 'MIDNIGHT SUNSET ANTHEM',
  style: 'midnight',
  baseBpm: 116,
  maxBpm: 128,
  leadTimbre: 'midnight-sax',
  reverbMix: 0.34,
  delayMix: 0.24,
  bassCutoffHz: 760,
  bassDrive: 0.12,
  sections: [
    // Bright G-Major Verse (4 bars): Gmaj7 -> D -> Em9 -> Cmaj7
    {
      kind: 'verse',
      bars: [CHORD_Gmaj7, CHORD_D, CHORD_Em9, CHORD_Cmaj7],
      bassPattern: BASS_OCTAVE_DISCO,
      bassSustainSteps: 2,
      arpPattern: ARP_SUNSET_BOUNCE,
      energy: 0.68,
      snareActive: true,
      snareMode: 'backbeat',
      kickPattern: KICK_FOUR_ON_FLOOR,
      fillStyle: 'flam',
      crashOnDownbeat: false,
      endRiser: false,
      padShimmerOctave: false,
      melodyByBar: {
        0: [
          { step: 0, midi: 74, durSteps: 4, vel: 0.78, scoop: true },
          { step: 4, midi: 76, durSteps: 2, vel: 0.74 },
          { step: 6, midi: 79, durSteps: 6, vel: 0.84, glideSec: 0.04 },
        ],
        1: [
          { step: 0, midi: 78, durSteps: 6, vel: 0.78 },
          { step: 8, midi: 74, durSteps: 4, vel: 0.72 },
        ],
        2: [
          { step: 2, midi: 71, durSteps: 4, vel: 0.76, scoop: true },
          { step: 6, midi: 74, durSteps: 4, vel: 0.80 },
          { step: 10, midi: 76, durSteps: 6, vel: 0.84 },
        ],
        3: [
          { step: 0, midi: 79, durSteps: 8, vel: 0.86, scoop: true },
        ],
      },
    },
    // Euphoric Pre-Chorus (4 bars): Am7 -> Bm7 -> Cmaj7 -> D
    {
      kind: 'prechorus',
      bars: [CHORD_Am7, CHORD_Bm7, CHORD_Cmaj7, CHORD_D],
      bassPattern: BASS_OCTAVE_DISCO,
      bassSustainSteps: 2,
      arpPattern: ARP_SUNSET_BOUNCE,
      energy: 0.80,
      snareActive: true,
      snareMode: 'backbeat',
      kickPattern: KICK_FOUR_ON_FLOOR,
      fillStyle: 'snare-stutter',
      crashOnDownbeat: false,
      endRiser: true,
      padShimmerOctave: false,
      melodyByBar: {
        0: [
          { step: 0, midi: 76, durSteps: 6, vel: 0.84 },
          { step: 10, midi: 79, durSteps: 6, vel: 0.88, scoop: true },
        ],
        1: [
          { step: 0, midi: 78, durSteps: 6, vel: 0.86 },
          { step: 10, midi: 81, durSteps: 6, vel: 0.90, scoop: true },
        ],
        2: [
          { step: 0, midi: 83, durSteps: 8, vel: 0.94, scoop: true },
          { step: 12, midi: 79, durSteps: 4, vel: 0.86 },
        ],
        3: [
          { step: 0, midi: 81, durSteps: 10, vel: 0.96, glideSec: 0.05 },
        ],
      },
    },
    // HUGE Sunset Pop Chorus (8 bars): G -> D -> Em -> C (x2)
    {
      kind: 'chorus',
      bars: [CHORD_G, CHORD_D, CHORD_Em, CHORD_C, CHORD_G, CHORD_D, CHORD_Em, CHORD_C],
      bassPattern: BASS_OCTAVE_PUMP,
      bassSustainSteps: 1,
      arpPattern: ARP_STEADY_16TH,
      energy: 1.05,
      snareActive: true,
      snareMode: 'backbeat',
      kickPattern: KICK_MIDNIGHT_POP,
      fillStyle: 'toms',
      crashOnDownbeat: true,
      endRiser: false,
      padShimmerOctave: true,
      melodyByBar: {
        0: [
          { step: 0, midi: 79, durSteps: 6, vel: 0.96, scoop: true },
          { step: 6, midi: 81, durSteps: 2, vel: 0.92 },
          { step: 8, midi: 83, durSteps: 6, vel: 0.98 },
        ],
        1: [
          { step: 0, midi: 81, durSteps: 4, vel: 0.94 },
          { step: 4, midi: 78, durSteps: 6, vel: 0.90 },
          { step: 14, midi: 74, durSteps: 2, vel: 0.88 },
        ],
        2: [
          { step: 0, midi: 76, durSteps: 6, vel: 0.94, scoop: true },
          { step: 8, midi: 79, durSteps: 8, vel: 0.98, glideSec: 0.04 },
        ],
        3: [
          { step: 0, midi: 79, durSteps: 4, vel: 0.92 },
          { step: 4, midi: 76, durSteps: 8, vel: 0.90 },
        ],
        4: [
          { step: 0, midi: 79, durSteps: 4, vel: 0.96 },
          { step: 4, midi: 83, durSteps: 4, vel: 0.98 },
          { step: 8, midi: 86, durSteps: 8, vel: 1.0, glideSec: 0.05, scoop: true },
        ],
        5: [
          { step: 0, midi: 83, durSteps: 4, vel: 0.96 },
          { step: 4, midi: 81, durSteps: 4, vel: 0.94 },
          { step: 8, midi: 78, durSteps: 6, vel: 0.92 },
        ],
        6: [
          { step: 2, midi: 79, durSteps: 4, vel: 0.94, scoop: true },
          { step: 6, midi: 76, durSteps: 4, vel: 0.92 },
          { step: 10, midi: 74, durSteps: 6, vel: 0.90 },
        ],
        7: [
          { step: 0, midi: 79, durSteps: 10, vel: 0.96 },
        ],
      },
    },
    // Sax Solo (8 bars): C -> D -> G -> Em (x2)
    {
      kind: 'solo',
      bars: [CHORD_C, CHORD_D, CHORD_G, CHORD_Em, CHORD_C, CHORD_D, CHORD_Em, CHORD_D],
      bassPattern: BASS_OCTAVE_PUMP,
      bassSustainSteps: 1,
      arpPattern: ARP_SUNSET_BOUNCE,
      energy: 0.98,
      snareActive: true,
      snareMode: 'backbeat',
      kickPattern: KICK_MIDNIGHT_POP,
      fillStyle: 'toms',
      crashOnDownbeat: true,
      endRiser: true,
      padShimmerOctave: true,
      melodyByBar: {
        0: [
          { step: 0, midi: 76, durSteps: 2, vel: 0.90 },
          { step: 2, midi: 79, durSteps: 4, vel: 0.94, scoop: true },
          { step: 6, midi: 83, durSteps: 6, vel: 0.98, glideSec: 0.04 },
        ],
        1: [
          { step: 0, midi: 81, durSteps: 8, vel: 0.94 },
          { step: 12, midi: 78, durSteps: 4, vel: 0.88 },
        ],
        2: [
          { step: 0, midi: 79, durSteps: 6, vel: 0.96, scoop: true },
          { step: 8, midi: 74, durSteps: 6, vel: 0.88 },
        ],
        3: [
          { step: 4, midi: 76, durSteps: 4, vel: 0.90 },
          { step: 8, midi: 79, durSteps: 6, vel: 0.92 },
        ],
        4: [
          { step: 0, midi: 79, durSteps: 4, vel: 0.94 },
          { step: 4, midi: 83, durSteps: 4, vel: 0.98 },
          { step: 8, midi: 86, durSteps: 8, vel: 1.0, glideSec: 0.05, scoop: true },
        ],
        5: [
          { step: 0, midi: 81, durSteps: 6, vel: 0.96 },
          { step: 8, midi: 78, durSteps: 8, vel: 0.92 },
        ],
        6: [
          { step: 0, midi: 79, durSteps: 4, vel: 0.96 },
          { step: 4, midi: 76, durSteps: 4, vel: 0.92 },
          { step: 8, midi: 74, durSteps: 6, vel: 0.90 },
        ],
        7: [
          { step: 0, midi: 78, durSteps: 10, vel: 0.94, scoop: true },
        ],
      },
    },
  ],
};

// ---------------------------------------------------------------------------
// TRACK 2: "CHROME VENGEANCE" — Gunship / Carpenter Brut style (138..150 BPM!)
// Fast, aggressive DARKSYNTH in E Phrygian (Em -> F -> B7): chainsaw bass + crushed industrial drums!
// ---------------------------------------------------------------------------

const CHROME_VENGEANCE: RetrowaveTrack = {
  id: 'chrome-vengeance',
  title: 'CHROME VENGEANCE',
  subtitle: 'INDUSTRIAL CYBER PURSUIT',
  style: 'gunship',
  baseBpm: 138,
  maxBpm: 150,
  leadTimbre: 'gunship-brass',
  reverbMix: 0.24,
  delayMix: 0.18,
  bassCutoffHz: 940,
  bassDrive: 0.85,
  sections: [
    // Menacing E Phrygian Verse (6 bars): Em -> F(bII) -> Em -> B7 -> F(bII) -> B7
    {
      kind: 'verse',
      bars: [CHORD_Em, CHORD_F_PHRYG, CHORD_Em, CHORD_B7, CHORD_F_PHRYG, CHORD_B7],
      bassPattern: BASS_CYBER_GALLOP,
      bassSustainSteps: 1,
      arpPattern: ARP_CYBER_STACCATO,
      energy: 0.72,
      snareActive: true,
      snareMode: 'backbeat',
      kickPattern: KICK_CYBER_STOMP,
      fillStyle: 'snare-stutter',
      crashOnDownbeat: false,
      endRiser: true,
      padShimmerOctave: false,
      melodyByBar: {
        0: [
          { step: 0, midi: 64, durSteps: 3, vel: 0.92 },
          { step: 4, midi: 64, durSteps: 2, vel: 0.86 },
          { step: 12, midi: 67, durSteps: 4, vel: 0.90 },
        ],
        1: [
          { step: 0, midi: 65, durSteps: 6, vel: 0.96 },
        ],
        2: [
          { step: 0, midi: 64, durSteps: 4, vel: 0.92 },
          { step: 6, midi: 71, durSteps: 4, vel: 0.92 },
        ],
        3: [
          { step: 0, midi: 63, durSteps: 8, vel: 0.94 },
        ],
        4: [
          { step: 0, midi: 65, durSteps: 4, vel: 0.94 },
          { step: 8, midi: 69, durSteps: 6, vel: 0.94 },
        ],
        5: [
          { step: 0, midi: 71, durSteps: 4, vel: 0.94 },
          { step: 6, midi: 75, durSteps: 8, vel: 0.98, glideSec: 0.04 },
        ],
      },
    },
    // Thrashing Darksynth Chorus (8 bars): Em -> F -> G -> B7 (x2)
    {
      kind: 'chorus',
      bars: [CHORD_Em, CHORD_F_PHRYG, CHORD_G, CHORD_B7, CHORD_Em, CHORD_F_PHRYG, CHORD_C, CHORD_B7],
      bassPattern: BASS_CHAINSAW_16TH,
      bassSustainSteps: 1,
      arpPattern: ARP_CYBER_STACCATO,
      energy: 1.05,
      snareActive: true,
      snareMode: 'backbeat',
      kickPattern: KICK_CYBER_THRASH,
      fillStyle: 'toms',
      crashOnDownbeat: true,
      endRiser: false,
      padShimmerOctave: true,
      melodyByBar: {
        0: [
          { step: 0, midi: 76, durSteps: 6, vel: 1.0 },
          { step: 8, midi: 76, durSteps: 4, vel: 0.94 },
          { step: 12, midi: 79, durSteps: 4, vel: 0.96 },
        ],
        1: [
          { step: 0, midi: 77, durSteps: 8, vel: 1.0 },
          { step: 10, midi: 76, durSteps: 6, vel: 0.94 },
        ],
        2: [
          { step: 0, midi: 79, durSteps: 6, vel: 0.98 },
          { step: 8, midi: 74, durSteps: 8, vel: 0.92 },
        ],
        3: [
          { step: 0, midi: 75, durSteps: 10, vel: 0.98 },
        ],
        4: [
          { step: 0, midi: 83, durSteps: 6, vel: 1.0, glideSec: 0.03 },
          { step: 8, midi: 79, durSteps: 4, vel: 0.96 },
          { step: 12, midi: 76, durSteps: 4, vel: 0.96 },
        ],
        5: [
          { step: 0, midi: 77, durSteps: 6, vel: 1.0 },
          { step: 8, midi: 81, durSteps: 8, vel: 0.98 },
        ],
        6: [
          { step: 0, midi: 79, durSteps: 6, vel: 0.96 },
          { step: 8, midi: 76, durSteps: 6, vel: 0.94 },
        ],
        7: [
          { step: 0, midi: 75, durSteps: 10, vel: 1.0 },
        ],
      },
    },
    // Dark Industrial Breakdown (4 bars): Em -> F -> Em -> B7
    {
      kind: 'bridge',
      bars: [CHORD_Em, CHORD_F_PHRYG, CHORD_Em, CHORD_B7],
      bassPattern: BASS_CYBER_GALLOP,
      bassSustainSteps: 1,
      arpPattern: ARP_CYBER_STACCATO,
      energy: 0.58,
      snareActive: false,
      snareMode: 'backbeat',
      kickPattern: KICK_CYBER_STOMP,
      fillStyle: 'snare-stutter',
      crashOnDownbeat: false,
      endRiser: true,
      padShimmerOctave: false,
      melodyByBar: {
        0: [{ step: 0, midi: 64, durSteps: 8, vel: 0.84 }],
        1: [{ step: 0, midi: 65, durSteps: 8, vel: 0.88 }],
        2: [{ step: 0, midi: 71, durSteps: 8, vel: 0.90 }],
        3: [{ step: 0, midi: 75, durSteps: 8, vel: 0.96 }],
      },
    },
    // Final Overdrive Solo (6 bars): Em -> F -> G -> B7 -> Em -> B7
    {
      kind: 'solo',
      bars: [CHORD_Em, CHORD_F_PHRYG, CHORD_G, CHORD_B7, CHORD_Em, CHORD_B7],
      bassPattern: BASS_CHAINSAW_16TH,
      bassSustainSteps: 1,
      arpPattern: ARP_STEADY_16TH,
      energy: 1.05,
      snareActive: true,
      snareMode: 'backbeat',
      kickPattern: KICK_CYBER_THRASH,
      fillStyle: 'toms',
      crashOnDownbeat: true,
      endRiser: false,
      padShimmerOctave: true,
      melodyByBar: {
        0: [
          { step: 0, midi: 83, durSteps: 4, vel: 1.0 },
          { step: 6, midi: 79, durSteps: 4, vel: 0.96 },
          { step: 12, midi: 76, durSteps: 4, vel: 0.96 },
        ],
        1: [
          { step: 0, midi: 77, durSteps: 6, vel: 1.0 },
          { step: 8, midi: 81, durSteps: 6, vel: 0.96 },
        ],
        2: [
          { step: 0, midi: 83, durSteps: 6, vel: 1.0 },
          { step: 8, midi: 79, durSteps: 8, vel: 0.94 },
        ],
        3: [
          { step: 0, midi: 75, durSteps: 6, vel: 0.98 },
          { step: 6, midi: 78, durSteps: 8, vel: 1.0 },
        ],
        4: [
          { step: 0, midi: 83, durSteps: 8, vel: 1.0 },
          { step: 10, midi: 79, durSteps: 6, vel: 0.96 },
        ],
        5: [
          { step: 0, midi: 75, durSteps: 10, vel: 0.98 },
        ],
      },
    },
  ],
};

// ---------------------------------------------------------------------------
// TRACK 3: "MIDNIGHT OVERPASS" — Timecop1983 / Kavinsky style (94..104 BPM!)
// Slow, hypnotic HALF-TIME 3AM rain ballad: sustained warm Taurus sub, VHS warble pads & DX7 bell waterfall!
// ---------------------------------------------------------------------------

const MIDNIGHT_OVERPASS: RetrowaveTrack = {
  id: 'midnight-overpass',
  title: 'MIDNIGHT OVERPASS',
  subtitle: '3AM RAIN HALF-TIME DRIFT',
  style: 'timecop',
  baseBpm: 94,
  maxBpm: 104,
  leadTimbre: 'timecop-bell',
  reverbMix: 0.50,
  delayMix: 0.42,
  bassCutoffHz: 460,
  bassDrive: 0.05,
  sections: [
    // Slow Half-Time Nocturne Verse (6 bars): Cmaj7 -> Em9 -> D6 -> Am9 -> Cmaj7 -> D6
    {
      kind: 'verse',
      bars: [CHORD_Cmaj7, CHORD_Em9, CHORD_D6, CHORD_Am9, CHORD_Cmaj7, CHORD_D6],
      bassPattern: BASS_SUSTAINED_SUB,
      bassSustainSteps: 7,
      arpPattern: ARP_WATERFALL_16TH,
      energy: 0.66,
      snareActive: true,
      snareMode: 'halftime',
      kickPattern: KICK_HALFTIME_DREAM,
      fillStyle: 'flam',
      crashOnDownbeat: false,
      endRiser: true,
      padShimmerOctave: false,
      melodyByBar: {
        0: [
          { step: 0, midi: 79, durSteps: 8, vel: 0.82 },
          { step: 10, midi: 76, durSteps: 6, vel: 0.76 },
        ],
        1: [
          { step: 0, midi: 78, durSteps: 10, vel: 0.80 },
        ],
        2: [
          { step: 0, midi: 74, durSteps: 6, vel: 0.78 },
          { step: 10, midi: 71, durSteps: 6, vel: 0.74 },
        ],
        3: [
          { step: 0, midi: 72, durSteps: 10, vel: 0.80 },
        ],
        4: [
          { step: 0, midi: 76, durSteps: 6, vel: 0.84 },
          { step: 8, midi: 79, durSteps: 8, vel: 0.88 },
        ],
        5: [
          { step: 0, midi: 78, durSteps: 12, vel: 0.90 },
        ],
      },
    },
    // Dreamy Sunset Chorus (8 bars): Cmaj7 -> D6 -> Em9 -> Gmaj7 (x2)
    {
      kind: 'chorus',
      bars: [CHORD_Cmaj7, CHORD_D6, CHORD_Em9, CHORD_Gmaj7, CHORD_Cmaj7, CHORD_D6, CHORD_Em9, CHORD_Bm7],
      bassPattern: BASS_DREAM_PULSE,
      bassSustainSteps: 4,
      arpPattern: ARP_WATERFALL_16TH,
      energy: 1.04,
      snareActive: true,
      snareMode: 'halftime',
      kickPattern: KICK_HALFTIME_CHOR,
      fillStyle: 'toms',
      crashOnDownbeat: true,
      endRiser: false,
      padShimmerOctave: true,
      melodyByBar: {
        0: [
          { step: 0, midi: 79, durSteps: 8, vel: 0.96 },
          { step: 10, midi: 76, durSteps: 6, vel: 0.90 },
        ],
        1: [
          { step: 0, midi: 78, durSteps: 6, vel: 0.94 },
          { step: 8, midi: 74, durSteps: 8, vel: 0.88 },
        ],
        2: [
          { step: 0, midi: 83, durSteps: 10, vel: 1.0, glideSec: 0.04 },
          { step: 12, midi: 79, durSteps: 4, vel: 0.92 },
        ],
        3: [
          { step: 0, midi: 78, durSteps: 12, vel: 0.92 },
        ],
        4: [
          { step: 0, midi: 79, durSteps: 6, vel: 0.96 },
          { step: 6, midi: 81, durSteps: 4, vel: 0.96 },
          { step: 10, midi: 83, durSteps: 6, vel: 1.0 },
        ],
        5: [
          { step: 0, midi: 81, durSteps: 6, vel: 0.94 },
          { step: 8, midi: 78, durSteps: 8, vel: 0.90 },
        ],
        6: [
          { step: 0, midi: 76, durSteps: 8, vel: 0.94 },
          { step: 10, midi: 78, durSteps: 6, vel: 0.92 },
        ],
        7: [
          { step: 0, midi: 79, durSteps: 12, vel: 0.96 },
        ],
      },
    },
    // Starlight Half-Time Bridge (10 bars): Am9 -> Bm7 -> Cmaj7 -> D -> ... -> Bsus4
    {
      kind: 'bridge',
      bars: [CHORD_Am9, CHORD_Bm7, CHORD_Cmaj7, CHORD_D, CHORD_Am9, CHORD_Bm7, CHORD_Cmaj7, CHORD_D, CHORD_Em9, CHORD_Bsus4],
      bassPattern: BASS_SUSTAINED_SUB,
      bassSustainSteps: 7,
      arpPattern: ARP_WATERFALL_16TH,
      energy: 0.82,
      snareActive: true,
      snareMode: 'halftime',
      kickPattern: KICK_HALFTIME_DREAM,
      fillStyle: 'flam',
      crashOnDownbeat: false,
      endRiser: true,
      padShimmerOctave: true,
      melodyByBar: {
        0: [{ step: 0, midi: 76, durSteps: 8, vel: 0.86 }, { step: 10, midi: 79, durSteps: 6, vel: 0.88 }],
        1: [{ step: 0, midi: 78, durSteps: 12, vel: 0.88 }],
        2: [{ step: 2, midi: 76, durSteps: 6, vel: 0.88 }, { step: 8, midi: 79, durSteps: 8, vel: 0.92 }],
        3: [{ step: 0, midi: 81, durSteps: 12, vel: 0.94 }],
        4: [{ step: 0, midi: 79, durSteps: 6, vel: 0.90 }, { step: 10, midi: 72, durSteps: 6, vel: 0.84 }],
        5: [{ step: 0, midi: 74, durSteps: 6, vel: 0.88 }, { step: 8, midi: 78, durSteps: 8, vel: 0.90 }],
        6: [{ step: 0, midi: 79, durSteps: 8, vel: 0.94 }, { step: 10, midi: 76, durSteps: 6, vel: 0.88 }],
        7: [{ step: 0, midi: 81, durSteps: 10, vel: 0.94 }],
        8: [{ step: 0, midi: 79, durSteps: 8, vel: 0.92 }],
        9: [{ step: 0, midi: 78, durSteps: 10, vel: 0.94 }],
      },
    },
  ],
};

export const RETROWAVE_TRACKS: readonly RetrowaveTrack[] = [
  NEON_APOLOGY,
  CHROME_VENGEANCE,
  MIDNIGHT_OVERPASS,
];

export function getTotalTrackBars(track: RetrowaveTrack): number {
  let total = 0;
  for (let i = 0; i < track.sections.length; i++) {
    total += track.sections[i].bars.length;
  }
  return total;
}

export function resolveTrackStep(
  track: RetrowaveTrack,
  absoluteStep: number,
  wantedStars: number,
  chaosDrive01: number,
): ResolvedStep {
  const totalBars = getTotalTrackBars(track);
  const totalSteps = totalBars * 16;
  const wrappedStep = ((absoluteStep % totalSteps) + totalSteps) % totalSteps;
  const barInTrack = Math.floor(wrappedStep / 16);
  const stepInBar = wrappedStep % 16;

  let cursor = 0;
  let section = track.sections[0];
  let barInSection = 0;
  for (let i = 0; i < track.sections.length; i++) {
    const s = track.sections[i];
    if (barInTrack < cursor + s.bars.length) {
      section = s;
      barInSection = barInTrack - cursor;
      break;
    }
    cursor += s.bars.length;
  }

  const chord = section.bars[barInSection];
  const isFinalBarOfSection = barInSection === section.bars.length - 1;

  // Bass
  const bassCode = section.bassPattern[stepInBar];
  let bassMidi: number | null = null;
  let bassAccent = false;
  if (bassCode === 1) {
    bassMidi = chord.bassRoot;
  } else if (bassCode === 2) {
    bassMidi = chord.bassRoot + 12;
  } else if (bassCode === 3) {
    bassMidi = chord.bassRoot + 7;
  } else if (bassCode === 4) {
    bassMidi = chord.bassRoot;
    bassAccent = true;
  }

  // Arp
  const arpIdx = section.arpPattern[stepInBar];
  let arpMidi: number | null = null;
  if (arpIdx >= 0) {
    arpMidi = chord.arpNotes[arpIdx % chord.arpNotes.length];
    if ((section.kind === 'chorus' || section.kind === 'solo') && (wantedStars >= 2 || stepInBar % 4 === 2)) {
      arpMidi += 12;
    }
  }

  const padTrigger = stepInBar === 0;
  const crashHit = section.crashOnDownbeat && barInSection === 0 && stepInBar === 0;
  const riserTrigger = section.endRiser && isFinalBarOfSection && stepInBar === 0;

  // Varied turnaround fills
  let tomMidi: number | null = null;
  let tomPan = 0;
  let extraSnareFill = false;
  let snareVel = 1.0;

  if (isFinalBarOfSection && section.fillStyle === 'toms' && stepInBar >= 12) {
    const tomSeq = [57, 52, 48, 43];
    const panSeq = [-0.72, -0.24, 0.24, 0.72];
    tomMidi = tomSeq[stepInBar - 12];
    tomPan = panSeq[stepInBar - 12];
  } else if (isFinalBarOfSection && section.fillStyle === 'flam' && (stepInBar === 14 || stepInBar === 15)) {
    tomMidi = stepInBar === 14 ? 52 : 45;
    tomPan = stepInBar === 14 ? -0.45 : 0.45;
  } else if (isFinalBarOfSection && section.fillStyle === 'snare-stutter' && (stepInBar === 12 || stepInBar === 14 || stepInBar === 15)) {
    extraSnareFill = true;
    snareVel = stepInBar === 12 ? 0.95 : stepInBar === 14 ? 0.85 : 1.08;
  }

  // Kick & Snare (backbeat 4/12 vs dreamy halftime 8!)
  const kickHit = section.kickPattern[stepInBar] === 1;
  const regularSnare =
    section.snareActive &&
    (section.snareMode === 'halftime'
      ? stepInBar === 8
      : stepInBar === 4 || (stepInBar === 12 && tomMidi === null));
  const snareHit = extraSnareFill || regularSnare;

  // Gunship industrial metallic clang accents on high-energy offbeats
  const clangHit =
    track.style === 'gunship' &&
    section.energy >= 0.7 &&
    tomMidi === null &&
    (stepInBar === 6 || stepInBar === 14);

  // Style-specific hi-hats
  let hatKind: 'none' | 'closed' | 'open' = 'none';
  if (tomMidi === null && !extraSnareFill) {
    if (track.style === 'timecop') {
      if (stepInBar % 4 === 2) hatKind = 'closed';
      else if (section.energy >= 0.9 && stepInBar === 12) hatKind = 'open';
    } else if (track.style === 'gunship') {
      if (section.energy >= 0.85 && (stepInBar === 2 || stepInBar === 10)) hatKind = 'open';
      else hatKind = 'closed';
    } else {
      if (section.energy >= 0.85 && (stepInBar === 2 || stepInBar === 10)) hatKind = 'open';
      else if (stepInBar % 2 === 0 || wantedStars >= 3 || chaosDrive01 > 0.55) hatKind = 'closed';
    }
  }

  let leadNote: LeadNote | null = null;
  const barMelody = section.melodyByBar[barInSection];
  if (barMelody) {
    for (let i = 0; i < barMelody.length; i++) {
      if (barMelody[i].step === stepInBar) {
        leadNote = barMelody[i];
        break;
      }
    }
  }

  return {
    track,
    section,
    barInTrack,
    barInSection,
    stepInBar,
    chord,
    bassMidi,
    bassAccent,
    bassSustainSteps: section.bassSustainSteps,
    arpMidi,
    padTrigger,
    crashHit,
    riserTrigger,
    kickHit,
    snareHit,
    snareVel,
    hatKind,
    clangHit,
    tomMidi,
    tomPan,
    leadNote,
  };
}
