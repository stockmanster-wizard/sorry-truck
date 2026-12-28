export type GamePhase = 'title' | 'playing' | 'busted';
export type VocalTier = 't1' | 't2' | 't3' | 't4' | 'busted';

export const SMALL_EARTH_CIRCUMFERENCE_M = 2 * Math.PI * 110;

export interface GameSnapshot {
  phase: GamePhase;
  apologiesOwed: number;
  apologiesYelled: number;
  propsSmashed: number;
  treesFelled: number;
  buildingsSmashed: number;
  copsWrecked: number;
  distanceMeters: number;
  bigAirCount: number;
  hornHonks: number;
  missionsCompleted: number;
  combo: number;
  comboTimer: number;
  wantedStars: number;
  maxStars: number;
  health: number; // 0..100
  boxedInProgress: number; // 0..1
  shockwaveCooldown: number; // seconds left (0 = ready)
  survivalSec: number;
  vocalTier: VocalTier;
  bareRims: boolean;
  lastCallout: string;
  lastCalloutAge: number;
}

const STAR_THRESHOLDS = [1000, 15000, 50000, 125000, 250000];
const COMBO_WINDOW = 3.5;
const POLITE_WINDOW = 2.5;
const SHOCKWAVE_COOLDOWN = 2.8;
const BOXED_IN_LIMIT = 3.0;

export class GameState {
  private phase: GamePhase = 'title';
  private apologiesOwed = 0;
  private apologiesYelled = 0;
  private propsSmashed = 0;
  private treesFelled = 0;
  private buildingsSmashed = 0;
  private copsWrecked = 0;
  private distanceMeters = 0;
  private bigAirCount = 0;
  private hornHonks = 0;
  private missionsCompleted = 0;
  private combo = 0;
  private comboTimer = 0;
  private comboWindowMultiplier = 1.0;
  private wantedStars = 0;
  private maxStars = 0;
  private health = 100;
  private repairsUsed = 0;
  private fiveStarSec = 0;
  private boxedInTimer = 0;
  private shockwaveCooldown = 0;
  private survivalSec = 0;
  private lastSmashAge = 99;
  private lastSmashAwarded = 0;
  private politeClaimedForLastSmash = true;
  private lastCallout = '';
  private lastCalloutAge = 99;
  private bareRimsAnnounced = false;

  startRun(isTouch = false): void {
    this.phase = 'playing';
    this.apologiesOwed = 0;
    this.apologiesYelled = 0;
    this.propsSmashed = 0;
    this.treesFelled = 0;
    this.buildingsSmashed = 0;
    this.copsWrecked = 0;
    this.distanceMeters = 0;
    this.bigAirCount = 0;
    this.hornHonks = 0;
    this.missionsCompleted = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.comboWindowMultiplier = 1.0;
    this.wantedStars = 0;
    this.maxStars = 0;
    this.health = 100;
    this.repairsUsed = 0;
    this.fiveStarSec = 0;
    this.boxedInTimer = 0;
    this.shockwaveCooldown = 0;
    this.survivalSec = 0;
    this.lastSmashAge = 99;
    this.lastSmashAwarded = 0;
    this.politeClaimedForLastSmash = true;
    this.lastCallout = isTouch ? "TAP I'M SORRRY!" : 'HIT SPACE TO APOLOGIZE!';
    this.lastCalloutAge = 0;
    this.bareRimsAnnounced = false;
  }

  setComboWindowMultiplier(mult: number): void {
    this.comboWindowMultiplier = Number.isFinite(mult) ? Math.max(1.0, Math.min(2.5, mult)) : 1.0;
  }

  private getEffectiveComboWindow(): number {
    return COMBO_WINDOW * this.comboWindowMultiplier;
  }

  registerSmash(
    baseDollars: number,
    _label: string,
    scoreMultiplier = 1.0,
  ): { awarded: number; combo: number } {
    if (this.phase !== 'playing') return { awarded: 0, combo: this.combo };
    this.combo = this.comboTimer > 0 ? Math.min(10, this.combo + 1) : 1;
    this.comboTimer = this.getEffectiveComboWindow();
    const awarded = Math.round(baseDollars * this.combo * Math.max(1, scoreMultiplier));
    this.apologiesOwed += awarded;
    this.propsSmashed += 1;
    this.lastSmashAge = 0;
    this.lastSmashAwarded = awarded;
    this.politeClaimedForLastSmash = false;
    this.updateWantedStars();
    // Clear the opening control hint once the player starts smashing things
    if (this.lastCallout === 'HIT SPACE TO APOLOGIZE!' || this.lastCallout === "TAP I'M SORRRY!") {
      this.lastCallout = '';
      this.lastCalloutAge = 99;
    }
    return { awarded, combo: this.combo };
  }

  registerNearMiss(scoreMultiplier = 1.0): number {
    if (this.phase !== 'playing') return 0;
    const bonus = Math.round(1500 * Math.max(1, scoreMultiplier));
    this.apologiesOwed += bonus;
    this.comboTimer = this.getEffectiveComboWindow();
    this.updateWantedStars();
    return bonus;
  }

  registerBigAir(scoreMultiplier = 1.0): number {
    if (this.phase !== 'playing') return 0;
    const bonus = Math.round(5000 * Math.max(1, scoreMultiplier));
    this.bigAirCount += 1;
    this.apologiesOwed += bonus;
    this.comboTimer = this.getEffectiveComboWindow();
    this.updateWantedStars();
    return bonus;
  }

  registerBonus(dollars: number, _label?: string): number {
    if (this.phase !== 'playing') return 0;
    const bonus = Math.max(0, Math.round(dollars));
    this.apologiesOwed += bonus;
    this.comboTimer = this.getEffectiveComboWindow();
    this.updateWantedStars();
    return bonus;
  }

  registerMissionComplete(rewardDollars: number): number {
    if (this.phase !== 'playing') return 0;
    this.missionsCompleted += 1;
    const bonus = Math.max(0, Math.round(rewardDollars));
    this.apologiesOwed += bonus;
    this.comboTimer = this.getEffectiveComboWindow();
    this.updateWantedStars();
    this.setCallout('MISSION COMPLETE!');
    return bonus;
  }

  /** Show a milestone celebration banner without duplicating floating world-space +$ popups. */
  showBanner(msg: string): void {
    if (!msg) return;
    this.setCallout(msg);
  }

  registerTreeFelled(): void {
    if (this.phase !== 'playing') return;
    this.treesFelled += 1;
  }

  registerBuildingSmashed(): void {
    if (this.phase !== 'playing') return;
    this.buildingsSmashed += 1;
  }

  registerCopWrecked(): void {
    if (this.phase !== 'playing') return;
    this.copsWrecked += 1;
  }

  registerHorn(): void {
    if (this.phase !== 'playing') return;
    this.hornHonks += 1;
  }

  registerSpikeDisarmed(scoreMultiplier = 1.0): number {
    if (this.phase !== 'playing') return 0;
    const bonus = Math.round(4000 * Math.max(1, scoreMultiplier));
    this.apologiesOwed += bonus;
    this.comboTimer = this.getEffectiveComboWindow();
    this.updateWantedStars();
    return bonus;
  }

  repairRig(amount = 20): number {
    if (this.phase !== 'playing') return this.health;
    const efficiency = Math.max(0.35, 1 - this.repairsUsed * 0.15);
    const effectiveHeal = Math.max(1, Math.round(Math.max(0, amount) * efficiency));
    this.repairsUsed += 1;
    this.health = Math.min(100, this.health + effectiveHeal);
    if (this.health >= 55) this.bareRimsAnnounced = false;
    this.setCallout(
      this.repairsUsed >= 3
        ? `DUCT TAPE PATCH! +${effectiveHeal}%!`
        : `FRESH RUBBER! +${effectiveHeal}% RIG!`,
    );
    return this.health;
  }

  triggerApology(cooldownScale = 1.0): {
    politeBonus: number;
    shockwaveFired: boolean;
    tier: VocalTier;
  } {
    if (this.phase !== 'playing') {
      return { politeBonus: 0, shockwaveFired: false, tier: this.getVocalTier() };
    }
    this.apologiesYelled += 1;
    if (this.lastCallout === 'HIT SPACE TO APOLOGIZE!' || this.lastCallout === "TAP I'M SORRRY!") {
      this.lastCallout = '';
      this.lastCalloutAge = 99;
    }

    let politeBonus = 0;
    if (!this.politeClaimedForLastSmash && this.lastSmashAge <= POLITE_WINDOW && this.lastSmashAwarded > 0) {
      politeBonus = Math.round(this.lastSmashAwarded * 0.5);
      this.apologiesOwed += politeBonus;
      this.politeClaimedForLastSmash = true;
      this.comboTimer = this.getEffectiveComboWindow();
      this.updateWantedStars();
    }

    let shockwaveFired = false;
    if (this.shockwaveCooldown <= 0) {
      this.shockwaveCooldown = SHOCKWAVE_COOLDOWN * Math.max(0.2, cooldownScale);
      shockwaveFired = true;
    }

    return {
      politeBonus,
      shockwaveFired,
      tier: this.getVocalTier(),
    };
  }

  applyDamage(amount: number): boolean {
    if (this.phase !== 'playing') return false;
    this.health = Math.max(0, this.health - amount);
    if (this.health < 55 && !this.bareRimsAnnounced) {
      this.bareRimsAnnounced = true;
      this.setCallout('FRONT TIRES SHREDDED TO BARE RIMS!');
    }
    if (this.health <= 0) {
      this.phase = 'busted';
      this.setCallout('BUSTED');
      return true;
    }
    return false;
  }

  forceBusted(): void {
    this.phase = 'busted';
    this.health = Math.min(this.health, 15);
    this.setCallout('BUSTED');
  }

  update(dt: number, speed: number, nearbyCopsWithin11m: number): boolean {
    if (this.phase !== 'playing') return false;

    this.survivalSec += dt;
    this.distanceMeters += Math.max(0, speed) * dt;
    this.lastSmashAge += dt;
    this.lastCalloutAge += dt;

    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0) this.combo = 0;
    }

    if (this.shockwaveCooldown > 0) {
      this.shockwaveCooldown = Math.max(0, this.shockwaveCooldown - dt);
    }

    if (this.wantedStars >= 5) {
      this.fiveStarSec += dt;
      if (speed > 15) {
        const wearPerSec = 1.2 + Math.min(3.0, this.fiveStarSec * 0.035);
        this.applyDamage(dt * wearPerSec);
        if (this.phase !== 'playing') return true;
      }
    }

    if (speed < 3.5 && nearbyCopsWithin11m >= 2) {
      this.boxedInTimer += dt;
      if (this.boxedInTimer >= BOXED_IN_LIMIT) {
        this.phase = 'busted';
        this.setCallout('BUSTED');
        return true;
      }
    } else {
      this.boxedInTimer = Math.max(0, this.boxedInTimer - dt * 1.6);
    }

    return false;
  }

  getWantedStars(): number {
    return this.wantedStars;
  }

  getVocalTier(): VocalTier {
    if (this.phase === 'busted') return 'busted';
    if (this.wantedStars >= 5 || this.health < 30) return 't4';
    if (this.wantedStars >= 4) return 't3';
    if (this.wantedStars >= 3) return 't2';
    return 't1';
  }

  getSnapshot(): GameSnapshot {
    return {
      phase: this.phase,
      apologiesOwed: this.apologiesOwed,
      apologiesYelled: this.apologiesYelled,
      propsSmashed: this.propsSmashed,
      treesFelled: this.treesFelled,
      buildingsSmashed: this.buildingsSmashed,
      copsWrecked: this.copsWrecked,
      distanceMeters: this.distanceMeters,
      bigAirCount: this.bigAirCount,
      hornHonks: this.hornHonks,
      missionsCompleted: this.missionsCompleted,
      combo: this.combo,
      comboTimer: this.comboTimer,
      wantedStars: this.wantedStars,
      maxStars: this.maxStars,
      health: this.health,
      boxedInProgress: Math.min(1, this.boxedInTimer / BOXED_IN_LIMIT),
      shockwaveCooldown: this.shockwaveCooldown,
      survivalSec: this.survivalSec,
      vocalTier: this.getVocalTier(),
      bareRims: this.health < 55,
      lastCallout: this.lastCallout,
      lastCalloutAge: this.lastCalloutAge,
    };
  }

  private updateWantedStars(): void {
    let stars = 0;
    for (let i = 0; i < STAR_THRESHOLDS.length; i++) {
      if (this.apologiesOwed >= STAR_THRESHOLDS[i]) stars = i + 1;
    }
    if (stars > this.wantedStars) {
      this.wantedStars = stars;
      this.maxStars = Math.max(this.maxStars, stars);
    }
  }

  announce(msg: string): void {
    this.setCallout(msg);
  }

  private setCallout(msg: string): void {
    this.lastCallout = msg;
    this.lastCalloutAge = 0;
  }
}
