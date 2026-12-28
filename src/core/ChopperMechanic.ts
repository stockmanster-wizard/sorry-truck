/**
 * Pure headless motorcycle wheelie / "Hog Crank" + "Grass Clibbins" visual-feel
 * state machine for THE_PACK Skeleton Chopper (`variant === 'the-pack'`).
 *
 * Zero Three.js or DOM dependencies so it is deterministic and trivially unit-testable.
 * Pure visual/feel layer: does NOT alter top speed, hitbox, health, or D1 leaderboard
 * scoring so THE_PACK stays 100% fair alongside Skull Rig and Pit Viper.
 */

export interface ChopperMechanicInput {
  dt: number;
  speed: number;
  steer: number;
  driftHeld: boolean;
  airborne: boolean;
  onGrass: boolean;
}

export interface ChopperMechanicFrame {
  /** Normalized 0..1 wheelie elevation (for smooth fork pitch & camera juice). */
  wheelie01: number;
  /** Pitch-up angle in radians (+0.48 rad max) applied to chopper visual root. */
  wheeliePitchRad: number;
  /** True on the exact frame a sustained >=2s wheelie callout triggers (cosmetic/juice). */
  wheelieCalloutTriggered: boolean;
  /** Signed oscillatory yaw/roll wobble (-1..1) during a brief Grass Clibbins moment. */
  clibbinsWobble: number;
  /** True on the exact frame a Grass Clibbins event triggers (6s cooldown). */
  clibbinsTriggered: boolean;
}

const MAX_WHEELIE_PITCH_RAD = 0.48;
const WHEELIE_MIN_SPEED = 10.0;
const WHEELIE_MAX_STEER = 0.22;
const WHEELIE_CALLOUT_HOLD_SEC = 1.8;
const WHEELIE_CALLOUT_COOLDOWN_SEC = 4.0;

const CLIBBINS_MIN_SPEED = 19.0;
const CLIBBINS_MIN_STEER = 0.65;
const CLIBBINS_DURATION_SEC = 0.45;
const CLIBBINS_COOLDOWN_SEC = 6.0;

export class ChopperMechanic {
  private wheelie01 = 0;
  private wheelieHoldSec = 0;
  private wheelieCalloutCd = 0;

  private clibbinsTimer = 0;
  private clibbinsCd = 0;

  reset(): void {
    this.wheelie01 = 0;
    this.wheelieHoldSec = 0;
    this.wheelieCalloutCd = 0;
    this.clibbinsTimer = 0;
    this.clibbinsCd = 0;
  }

  step(input: ChopperMechanicInput): ChopperMechanicFrame {
    const dt = Math.max(0, Math.min(input.dt, 0.1));
    this.wheelieCalloutCd = Math.max(0, this.wheelieCalloutCd - dt);
    this.clibbinsCd = Math.max(0, this.clibbinsCd - dt);

    const wantsWheelie =
      !input.airborne &&
      input.driftHeld &&
      input.speed >= WHEELIE_MIN_SPEED &&
      Math.abs(input.steer) <= WHEELIE_MAX_STEER;

    const targetWheelie = wantsWheelie ? 1 : 0;
    const rate = wantsWheelie ? 5.2 : 7.5;
    this.wheelie01 += (targetWheelie - this.wheelie01) * Math.min(1, dt * rate);
    if (this.wheelie01 < 0.002 && !wantsWheelie) this.wheelie01 = 0;

    let wheelieCalloutTriggered = false;
    if (wantsWheelie && this.wheelie01 > 0.65) {
      this.wheelieHoldSec += dt;
      if (this.wheelieHoldSec >= WHEELIE_CALLOUT_HOLD_SEC && this.wheelieCalloutCd <= 0) {
        wheelieCalloutTriggered = true;
        this.wheelieCalloutCd = WHEELIE_CALLOUT_COOLDOWN_SEC;
        this.wheelieHoldSec = 0;
      }
    } else {
      this.wheelieHoldSec = 0;
    }

    let clibbinsTriggered = false;
    if (
      !input.airborne &&
      input.onGrass &&
      input.driftHeld &&
      input.speed >= CLIBBINS_MIN_SPEED &&
      Math.abs(input.steer) >= CLIBBINS_MIN_STEER &&
      this.clibbinsCd <= 0 &&
      this.clibbinsTimer <= 0
    ) {
      this.clibbinsTimer = CLIBBINS_DURATION_SEC;
      this.clibbinsCd = CLIBBINS_COOLDOWN_SEC;
      clibbinsTriggered = true;
    }

    let clibbinsWobble = 0;
    if (this.clibbinsTimer > 0) {
      const progress = 1 - this.clibbinsTimer / CLIBBINS_DURATION_SEC;
      const decay = 1 - progress;
      clibbinsWobble = Math.sin(progress * Math.PI * 4.5) * decay;
      this.clibbinsTimer = Math.max(0, this.clibbinsTimer - dt);
    }

    return {
      wheelie01: this.wheelie01,
      wheeliePitchRad: this.wheelie01 * MAX_WHEELIE_PITCH_RAD,
      wheelieCalloutTriggered,
      clibbinsWobble,
      clibbinsTriggered,
    };
  }
}
