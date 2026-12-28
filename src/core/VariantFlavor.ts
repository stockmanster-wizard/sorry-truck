/**
 * Pure headless flavor & copy overrides keyed by playable vehicle variant.
 * Keeps r/THE_PACK wholesome-aggro biker copy centralized (ALL CAPS, PG-13,
 * zero em/en dashes for NewsTicker compatibility) without sprinkling variant
 * conditionals across gameplay modules.
 */

export type PlayableRigId = 'skull' | 'pit-viper' | 'the-pack';

export interface RigFlavorPack {
  readonly facecamLabel: string;
  readonly sorryBtnMain: string;
  readonly sorryPopupPool: readonly string[];
  readonly wheeliePopup: string;
  readonly clibbinsPopupPool: readonly string[];
  readonly bustedSubtitle: string;
  readonly facecamIdle: string;
  readonly facecamYell: string;
  readonly facecamWince: string;
  readonly facecamBusted: string;
  readonly facecamTiers: readonly [string, string, string, string];
  readonly stunt360Label: string;
  readonly stunt720Label: string;
  readonly shockwaveHex: number;
  readonly headlineHorn: string;
  readonly headlineBusted: string;
}

const DEFAULT_FLAVOR: RigFlavorPack = {
  facecamLabel: 'CAB CAM',
  sorryBtnMain: "I'M SORRRY!",
  sorryPopupPool: ["I'M SORRRY!"],
  wheeliePopup: 'WHEELIE!',
  clibbinsPopupPool: ['WHOA!'],
  bustedSubtitle: "i'm sorry... i'm sorry... i'm sorry...",
  facecamIdle: 'POLITE',
  facecamYell: "I'M SORRRY!!",
  facecamWince: 'WINCE!!',
  facecamBusted: 'BUSTED...',
  facecamTiers: ['POLITE', 'PANICKING', 'SPIRALING', 'EXHAUSTED'],
  stunt360Label: '360 APOLOGY SPIN!',
  stunt720Label: '720 DOUBLE SORRY!!',
  shockwaveHex: 0x39ff14,
  headlineHorn: 'SUSPECT BLARES AIR HORN AND APOLOGIZES TO TRAFFIC',
  headlineBusted: 'SUSPECT FINALLY PULLED OVER, STILL APOLOGIZING',
};

const PIT_VIPER_FLAVOR: RigFlavorPack = {
  ...DEFAULT_FLAVOR,
  shockwaveHex: 0xff2bd6,
};

const THE_PACK_FLAVOR: RigFlavorPack = {
  facecamLabel: 'HOG CAM',
  sorryBtnMain: 'AROOO! SORRY!!',
  sorryPopupPool: [
    'MY BAD BROTHER!! AROOO!!',
    'I RESPECT YOUR LANE MFER!!',
    'SINCERE APOLOGIES!! STAY HYDRATED!!',
    'ACCOUNTABILITY IS BADAZZ!!',
  ],
  wheeliePopup: 'CRANKIN THE HOG!! AROOO!!',
  clibbinsPopupPool: ['GRASS CLIBBINS!!', 'ALMOST HADDALAYERDOWN!!'],
  bustedSubtitle: "GRASS CLIBBINS GOT ME BROTHER... HADDALAYERDOWN... TELL BARB I'M SORRY!!",
  facecamIdle: "CRANKIN' HOG",
  facecamYell: 'AROOO! SORRY!!',
  facecamWince: 'MY LUMBAR!!',
  facecamBusted: 'HADDALAYERDOWN',
  facecamTiers: ["CRANKIN' HOG", 'SPEAK UP!!', 'NEED WATER!', 'PAST BEDTIME'],
  stunt360Label: '360 HOG CRANK SPIN!!',
  stunt720Label: '720 BADAZZ ZIPPER MERGE!!',
  shockwaveHex: 0xff5a00,
  headlineHorn: 'SKELETON BIKER YELLS: DRINK WATER AND CALL YOUR MOM!',
  headlineBusted: 'CLIBBINS ON ASPHALT! SKELETON RIG HADDALAYERDOWN!',
};

export const RIG_FLAVOR: Record<PlayableRigId, RigFlavorPack> = {
  skull: DEFAULT_FLAVOR,
  'pit-viper': PIT_VIPER_FLAVOR,
  'the-pack': THE_PACK_FLAVOR,
};

export function getRigFlavor(variant: PlayableRigId): RigFlavorPack {
  return RIG_FLAVOR[variant];
}
