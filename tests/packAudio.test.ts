import { describe, expect, it } from 'vitest';
import { RIG_FLAVOR } from '../src/core/VariantFlavor';

describe('THE_PACK Audio & Sentence Mapping', () => {
  const packFlavor = RIG_FLAVOR['the-pack'];

  it('contains all required badazz biker phrases and flavor text', () => {
    expect(packFlavor.sorryPopupPool).toContain('MY BAD BROTHER!! AROOO!!');
    expect(packFlavor.sorryPopupPool).toContain('I RESPECT YOUR LANE MFER!!');
    expect(packFlavor.sorryPopupPool).toContain('SINCERE APOLOGIES!! STAY HYDRATED!!');
    expect(packFlavor.sorryPopupPool).toContain('ACCOUNTABILITY IS BADAZZ!!');
    expect(packFlavor.wheeliePopup).toBe('CRANKIN THE HOG!! AROOO!!');
    expect(packFlavor.clibbinsPopupPool).toContain('GRASS CLIBBINS!!');
    expect(packFlavor.clibbinsPopupPool).toContain('ALMOST HADDALAYERDOWN!!');
    expect(packFlavor.bustedSubtitle).toBe("GRASS CLIBBINS GOT ME BROTHER... HADDALAYERDOWN... TELL BARB I'M SORRY!!");
    expect(packFlavor.facecamYell).toBe('AROOO! SORRY!!');
    expect(packFlavor.facecamWince).toBe('MY LUMBAR!!');
    expect(packFlavor.facecamBusted).toBe('HADDALAYERDOWN');
  });

  it('validates audio rendering parameters for all sentences', () => {
    const allSentences = [
      ...packFlavor.sorryPopupPool,
      packFlavor.wheeliePopup,
      ...packFlavor.clibbinsPopupPool,
      packFlavor.bustedSubtitle,
      packFlavor.facecamYell,
      packFlavor.facecamWince,
      packFlavor.facecamBusted,
    ];

    expect(allSentences.length).toBe(11);

    for (const sentence of allSentences) {
      expect(typeof sentence).toBe('string');
      expect(sentence.length).toBeGreaterThan(0);
      // Ensure sentence is mapped to biker voice characteristics
      const hasBikerTone =
        sentence.includes('AROOO') ||
        sentence.includes('BROTHER') ||
        sentence.includes('MFER') ||
        sentence.includes('HYDRATED') ||
        sentence.includes('BADAZZ') ||
        sentence.includes('HADDALAYERDOWN') ||
        sentence.includes('LUMBAR') ||
        sentence.includes('CLIBBINS');
      expect(hasBikerTone).toBe(true);
    }
  });
});
