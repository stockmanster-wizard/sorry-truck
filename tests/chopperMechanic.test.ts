import { describe, expect, it } from 'vitest';
import { ChopperMechanic } from '../src/core/ChopperMechanic';
import { getRigFlavor } from '../src/core/VariantFlavor';

describe('ChopperMechanic (THE_PACK visual-feel state machine)', () => {
  it('pitches up into a wheelie when holding drift straight at speed and triggers callout after sustained hold', () => {
    const mech = new ChopperMechanic();
    let maxPitch = 0;
    let calloutCount = 0;

    for (let i = 0; i < 150; i++) {
      const frame = mech.step({
        dt: 1 / 60,
        speed: 24,
        steer: 0,
        driftHeld: true,
        airborne: false,
        onGrass: false,
      });
      maxPitch = Math.max(maxPitch, frame.wheeliePitchRad);
      if (frame.wheelieCalloutTriggered) calloutCount++;
    }

    expect(maxPitch).toBeGreaterThan(0.4);
    expect(maxPitch).toBeLessThanOrEqual(0.48);
    expect(calloutCount).toBe(1);
  });

  it('drops wheelie cleanly when steering hard into a powerslide or airborne', () => {
    const mech = new ChopperMechanic();
    for (let i = 0; i < 60; i++) {
      mech.step({ dt: 1 / 60, speed: 24, steer: 0, driftHeld: true, airborne: false, onGrass: false });
    }
    let lastPitch = 1;
    for (let i = 0; i < 60; i++) {
      const f = mech.step({ dt: 1 / 60, speed: 24, steer: 0.9, driftHeld: true, airborne: false, onGrass: false });
      lastPitch = f.wheeliePitchRad;
    }
    expect(lastPitch).toBeLessThan(0.02);
  });

  it('triggers Grass Clibbins wobble once on high-speed off-road drift and respects 6s cooldown', () => {
    const mech = new ChopperMechanic();
    let triggers = 0;
    let maxAbsWobble = 0;

    for (let i = 0; i < 180; i++) {
      const f = mech.step({
        dt: 1 / 60,
        speed: 25,
        steer: 0.85,
        driftHeld: true,
        airborne: false,
        onGrass: true,
      });
      if (f.clibbinsTriggered) triggers++;
      maxAbsWobble = Math.max(maxAbsWobble, Math.abs(f.clibbinsWobble));
    }

    expect(triggers).toBe(1);
    expect(maxAbsWobble).toBeGreaterThan(0.35);
  });

  it('provides PG-13 ALL-CAPS THE_PACK flavor copy with zero em-dashes', () => {
    const flavor = getRigFlavor('the-pack');
    expect(flavor.facecamLabel).toBe('HOG CAM');
    expect(flavor.sorryBtnMain).toContain('AROOO');
    expect(flavor.sorryPopupPool.length).toBeGreaterThanOrEqual(3);
    expect(flavor.headlineHorn).not.toMatch(/[—–]/);
    expect(flavor.headlineBusted).not.toMatch(/[—–]/);
  });
});
