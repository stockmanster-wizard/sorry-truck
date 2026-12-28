import * as THREE from 'three';
import type { GameSnapshot } from '../core/GameState';
import type { GraphicsQuality } from '../core/GraphicsQuality';
import type { MissionState } from '../core/MissionDirector';
import type { ActivePowerupEntry } from '../core/PowerupManager';
import type { JobFormDef, JobFormTier } from '../core/JobFormManager';
import type { TruckDamageSnapshot } from '../core/TruckDamageModel';
import type { TruckVariant } from '../entities/SorryTruck';
import { getBroadcastLookShortLabel, type PhotoFilter } from './PhotoMode';
import { getRigFlavor } from '../core/VariantFlavor';
import { localRadarCoords } from '../world/PlanetMath';

export interface HudCallbacks {
  onStart: () => void;
  onOpenLeaderboard: () => void;
  onApologizeClick: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onTogglePhotoMode?: () => void;
  onOpenInfo?: () => void;
  onSelectTruck?: (variant: TruckVariant) => void;
  onSelectGraphics?: (quality: GraphicsQuality) => void;
  onCycleLook?: () => void;
}

const SPEAKER_ON_SVG =
  '<svg class="mute-svg" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">' +
  '<path d="M4 9.5h4.2L13 5.5v13l-4.8-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>' +
  '<path d="M16.2 8.7a4.6 4.6 0 0 1 0 6.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' +
  '<path d="M19.1 5.9a8.6 8.6 0 0 1 0 12.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' +
  '</svg>';

const SPEAKER_OFF_SVG =
  '<svg class="mute-svg" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">' +
  '<path d="M4 9.5h4.2L13 5.5v13l-4.8-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>' +
  '<path d="M16.5 9.2l5 5.6M21.5 9.2l-5 5.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' +
  '</svg>';

export class HudOverlay {
  private readonly root: HTMLElement;
  private cinemaTop!: HTMLElement;
  private cinemaBottom!: HTMLElement;
  private titleOverlay!: HTMLElement;
  private titleClockEl!: HTMLElement;
  private activeHud!: HTMLElement;
  private scoreEl!: HTMLElement;
  private comboEl!: HTMLElement;
  private starsEl!: HTMLElement;
  private starEls: HTMLSpanElement[] = [];
  private healthFill!: HTMLElement;
  private rimTagEl!: HTMLElement;
  private calloutEl!: HTMLElement;
  private boxedBox!: HTMLElement;
  private boxedFill!: HTMLElement;
  private apologyBtn!: HTMLButtonElement;
  private apologySubEl!: HTMLElement;
  private muteBtn!: HTMLButtonElement;
  private muteBtnIcon!: HTMLElement;
  private muteBtnLabel!: HTMLElement;
  private titleMuteBtn!: HTMLButtonElement;
  private titleMuteBtnIcon!: HTMLElement;
  private titleMuteBtnLabel!: HTMLElement;
  private truckChoiceBtns: HTMLButtonElement[] = [];
  private gfxChoiceBtns: HTMLButtonElement[] = [];
  private hudGfxBtn!: HTMLButtonElement;
  private hudGfxLabel!: HTMLElement;
  private hudLookBtn!: HTMLButtonElement;
  private hudLookLabel!: HTMLElement;
  private jobBadgeEl!: HTMLElement;
  private jobBadgeNameEl!: HTMLElement;
  private jobBadgePerkEl!: HTMLElement;
  private wheelPipEls: HTMLElement[] = [];
  private prevJobFormKey = '';
  private prevWheelKey = '';
  private prevBlownCount = 0;
  private facecamHeaderLabel!: HTMLElement;
  private apologyMainEl!: HTMLElement;
  private currentRig: TruckVariant = 'skull';
  private currentGraphicsQuality: GraphicsQuality = 'classic';
  private muteHandler: () => void = () => {};
  private camLabelEl!: HTMLElement;
  private speedEl!: HTMLElement;
  private radarCanvas!: HTMLCanvasElement;
  private radarCtx!: CanvasRenderingContext2D;
  private facecamFrame!: HTMLElement;
  private facecamViewport!: HTMLElement;
  private facecamStatusEl!: HTMLElement;
  private facecamBars!: NodeListOf<HTMLElement>;
  private powerupTrayEl!: HTMLElement;
  private missionCardEl!: HTMLElement;
  private missionTitleEl!: HTMLElement;
  private missionProgressEl!: HTMLElement;
  private missionRewardEl!: HTMLElement;
  private missionFillEl!: HTMLElement;
  private prevMissionKey = '';
  private prevMissionFlash = false;
  private prevPowerupKey = '';
  private powerupPillEls = new Map<string, { el: HTMLElement; fill: HTMLElement; sec: HTMLElement }>();

  // Dirty-diff state to prevent redundant DOM mutations & layout thrashing every frame
  private prevPhase = '';
  private prevClock = '';
  private prevScore = -1;
  private prevSpeed = -1;
  private prevStars = -1;
  private prevFlash = false;
  private prevCombo = -1;
  private prevHealthPct = -1;
  private prevBareRims = false;
  private prevCallout = '';
  private prevCalloutVis = false;
  private prevBoxedPct = -1;
  private prevCooldownText = '';
  private prevFacecamStatus = '';
  private prevWincing = false;
  private prevCritical = false;
  private prevBustedCam = false;
  private frameCounter = 0;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.mount(callbacks);
  }

  private mount(cb: HudCallbacks): void {
    this.root.innerHTML = `
      <div class="cinema-bar cinema-top" id="cinema-top" aria-hidden="true"></div>
      <div class="cinema-bar cinema-bottom" id="cinema-bottom" aria-hidden="true"></div>

      <section class="title-overlay" id="title-overlay">
        <div class="title-top-bar">
          <button
            type="button"
            class="title-mute-btn"
            id="title-mute-btn"
            aria-pressed="false"
            title="Mute / Unmute All Audio (M)"
          >
            <span class="mute-icon" aria-hidden="true">${SPEAKER_ON_SVG}</span>
            <span class="mute-label">RADIO: ON</span>
          </button>
          <div class="broadcast-bug" aria-hidden="true">
            <span class="live-dot"></span>
            <span>CH.04 LIVE &middot; <span id="title-clock">02:14 AM</span></span>
          </div>
        </div>

        <div class="title-stage">
          <h1 class="title-sticker">I'm Sorrry!</h1>
          <div class="title-options-row">
            <div class="rig-picker" role="radiogroup" aria-label="Pick your rig">
              <span class="rig-picker-label">PICK YOUR RIG</span>
              <div class="rig-picker-row">
                <button
                  type="button"
                  class="rig-card is-selected"
                  id="btn-rig-skull"
                  data-rig="skull"
                  role="radio"
                  aria-checked="true"
                >
                  <span class="rig-swatch rig-swatch-skull" aria-hidden="true"></span>
                  <span class="rig-card-text">
                    <span class="rig-card-name">SKULL RIG</span>
                    <span class="rig-card-sub">Blue Semi &middot; Green Shades</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="rig-card"
                  id="btn-rig-pit-viper"
                  data-rig="pit-viper"
                  role="radio"
                  aria-checked="false"
                >
                  <span class="rig-swatch rig-swatch-pit-viper" aria-hidden="true"></span>
                  <span class="rig-card-text">
                    <span class="rig-card-name">PIT VIPER</span>
                    <span class="rig-card-sub">Chrome Aero &middot; Neon Pink</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="rig-card"
                  id="btn-rig-the-pack"
                  data-rig="the-pack"
                  role="radio"
                  aria-checked="false"
                >
                  <span class="rig-swatch rig-swatch-the-pack" aria-hidden="true"></span>
                  <span class="rig-card-text">
                    <span class="rig-card-name">THE PACK</span>
                    <span class="rig-card-sub">Flame Chopper &middot; Badazz</span>
                  </span>
                </button>
              </div>
            </div>
            <div class="gfx-picker" role="radiogroup" aria-label="Broadcast picture">
              <span class="rig-picker-label">BROADCAST</span>
              <div class="gfx-picker-row">
                <button
                  type="button"
                  class="gfx-pill is-selected"
                  id="btn-gfx-classic"
                  data-gfx="classic"
                  role="radio"
                  aria-checked="true"
                >
                  <span class="gfx-pill-name">STD TAPE</span>
                  <span class="gfx-pill-sub">Fast &amp; Classic</span>
                </button>
                <button
                  type="button"
                  class="gfx-pill"
                  id="btn-gfx-ultra"
                  data-gfx="ultra"
                  role="radio"
                  aria-checked="false"
                >
                  <span class="gfx-pill-name">35MM LIVE</span>
                  <span class="gfx-pill-sub">Full Dusk &amp; Surf</span>
                </button>
              </div>
            </div>
          </div>
          <div class="title-actions">
            <button type="button" id="btn-start-game" class="btn-drive">DRIVE</button>
            <button type="button" id="btn-open-lb" class="btn-tag">MOST WANTED</button>
            <button type="button" id="btn-open-info" class="btn-tag">HOW TO PLAY</button>
          </div>
        </div>

        <div class="controls-whisper">WASD &middot; SHIFT &middot; SPACE &middot; H &middot; C &middot; V &middot; P &middot; M &middot; ?</div>
      </section>

      <div class="active-hud hidden" id="active-hud">
        <div class="hud-top-left top-utility-bar">
          <button type="button" class="hud-pill-btn" id="btn-hud-lb">WANTED</button>
          <button type="button" class="hud-pill-btn" id="btn-hud-cam">CAM: <strong id="hud-cam-label">CHASE</strong></button>
          <button type="button" class="hud-pill-btn hud-pill-gfx" id="btn-hud-gfx" title="Switch Broadcast Feed (Tape / 35mm)">FEED: <strong id="hud-gfx-label">TAPE</strong></button>
          <button type="button" class="hud-pill-btn hud-pill-look" id="btn-hud-look" title="Cycle Broadcast Look (V)">LOOK: <strong id="hud-look-label">DUSK</strong></button>
          <button type="button" class="hud-pill-btn hud-pill-photo" id="btn-hud-photo" aria-label="Toggle photo mode">PHOTO</button>
          <button
            type="button"
            class="hud-pill-btn hud-pill-mute"
            id="btn-mute"
            aria-pressed="false"
            title="Mute / Unmute All Audio (M)"
          >
            <span class="mute-icon" aria-hidden="true">${SPEAKER_ON_SVG}</span>
            <span class="mute-label">RADIO</span>
          </button>
          <button
            type="button"
            class="hud-pill-btn hud-pill-info"
            id="btn-hud-info"
            aria-label="Cab Manual and Controls"
            title="Cab Manual & Controls (?)"
          >?</button>
        </div>

        <aside class="mission-card" id="mission-card" aria-live="polite">
          <div class="mission-card-top">
            <span class="mission-tag">DISPATCH</span>
            <span class="mission-reward" id="mission-reward">$20K</span>
          </div>
          <div class="mission-title" id="mission-title">LOADING...</div>
          <div class="mission-bar-row">
            <div class="mission-bar"><div class="mission-fill" id="mission-fill"></div></div>
            <span class="mission-progress" id="mission-progress">0/1</span>
          </div>
        </aside>

        <div class="hud-top-center">
          <div class="callout-banner" id="hud-callout"></div>
          <div class="boxed-warning hidden" id="hud-boxed-box">
            <span>BOXED IN! YELL SORRY!</span>
            <div class="boxed-bar"><div class="boxed-fill" id="hud-boxed-fill"></div></div>
          </div>
        </div>

        <div class="hud-top-right">
          <div class="wanted-stars" id="hud-stars" aria-label="Wanted level"></div>
          <div class="cash-block">
            <span class="cash-label">OWED</span>
            <span class="cash-value" id="hud-score">$0</span>
          </div>
          <div class="combo-badge hidden" id="hud-combo">x1</div>
          <div class="health-wrap">
            <div class="health-meta">
              <span class="rim-meta-left"><span id="hud-rim-tag">TIRES OK</span><span class="wheel-pips" id="hud-wheel-pips" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></span></span>
              <span id="hud-speed">0 MPH</span>
            </div>
            <div class="health-bar"><div class="health-fill" id="hud-health-fill"></div></div>
          </div>
          <div class="job-form-badge hidden" id="hud-job-badge" aria-live="polite">
            <span class="job-form-name" id="hud-job-name"></span>
            <span class="job-form-perk" id="hud-job-perk"></span>
          </div>
          <div class="powerup-tray hidden" id="powerup-tray" aria-live="polite"></div>
        </div>

        <div class="hud-bottom-left">
          <div class="facecam-frame" id="facecam-frame">
            <div class="facecam-header">
              <span class="facecam-dot"></span>
              <span id="facecam-header-label">CAB CAM</span>
            </div>
            <div class="facecam-viewport" id="facecam-viewport">
              <div class="facecam-scanlines"></div>
              <div class="facecam-wave" id="facecam-wave">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
            </div>
            <div class="facecam-status" id="facecam-status">POLITE</div>
          </div>
          <div class="radar-frame">
            <canvas id="globe-radar" width="144" height="144"></canvas>
            <div class="radar-label">GLOBE</div>
          </div>
        </div>

        <div class="hud-bottom-right desktop-only">
          <button type="button" class="sorry-cta-btn" id="btn-hud-sorry">
            <span class="sorry-cta-main">I'M SORRRY!</span>
            <span class="sorry-cta-sub">SPACE</span>
          </button>
        </div>
      </div>
    `;

    this.cinemaTop = this.root.querySelector('#cinema-top')!;
    this.cinemaBottom = this.root.querySelector('#cinema-bottom')!;
    this.titleOverlay = this.root.querySelector('#title-overlay')!;
    this.titleClockEl = this.root.querySelector('#title-clock')!;
    this.activeHud = this.root.querySelector('#active-hud')!;
    this.scoreEl = this.root.querySelector('#hud-score')!;
    this.comboEl = this.root.querySelector('#hud-combo')!;
    this.starsEl = this.root.querySelector('#hud-stars')!;
    this.healthFill = this.root.querySelector('#hud-health-fill')!;
    this.rimTagEl = this.root.querySelector('#hud-rim-tag')!;
    this.calloutEl = this.root.querySelector('#hud-callout')!;
    this.boxedBox = this.root.querySelector('#hud-boxed-box')!;
    this.boxedFill = this.root.querySelector('#hud-boxed-fill')!;
    this.apologyBtn = this.root.querySelector('#btn-hud-sorry')!;
    this.apologyMainEl = this.apologyBtn.querySelector('.sorry-cta-main')!;
    this.apologySubEl = this.apologyBtn.querySelector('.sorry-cta-sub')!;
    this.facecamHeaderLabel = this.root.querySelector('#facecam-header-label')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.muteBtnIcon = this.muteBtn.querySelector('.mute-icon')!;
    this.muteBtnLabel = this.muteBtn.querySelector('.mute-label')!;
    this.titleMuteBtn = this.root.querySelector('#title-mute-btn')!;
    this.titleMuteBtnIcon = this.titleMuteBtn.querySelector('.mute-icon')!;
    this.titleMuteBtnLabel = this.titleMuteBtn.querySelector('.mute-label')!;
    this.muteHandler = cb.onToggleMute;
    this.camLabelEl = this.root.querySelector('#hud-cam-label')!;
    this.hudGfxBtn = this.root.querySelector('#btn-hud-gfx')!;
    this.hudGfxLabel = this.root.querySelector('#hud-gfx-label')!;
    this.hudLookBtn = this.root.querySelector('#btn-hud-look')!;
    this.hudLookLabel = this.root.querySelector('#hud-look-label')!;
    this.jobBadgeEl = this.root.querySelector('#hud-job-badge')!;
    this.jobBadgeNameEl = this.root.querySelector('#hud-job-name')!;
    this.jobBadgePerkEl = this.root.querySelector('#hud-job-perk')!;
    this.wheelPipEls = Array.from(this.root.querySelectorAll<HTMLElement>('#hud-wheel-pips span'));
    this.speedEl = this.root.querySelector('#hud-speed')!;
    this.radarCanvas = this.root.querySelector('#globe-radar')!;
    this.radarCtx = this.radarCanvas.getContext('2d')!;
    this.facecamFrame = this.root.querySelector('#facecam-frame')!;
    this.facecamViewport = this.root.querySelector('#facecam-viewport')!;
    this.facecamStatusEl = this.root.querySelector('#facecam-status')!;
    this.facecamBars = this.root.querySelectorAll('#facecam-wave span');
    this.powerupTrayEl = this.root.querySelector('#powerup-tray')!;
    this.missionCardEl = this.root.querySelector('#mission-card')!;
    this.missionTitleEl = this.root.querySelector('#mission-title')!;
    this.missionProgressEl = this.root.querySelector('#mission-progress')!;
    this.missionRewardEl = this.root.querySelector('#mission-reward')!;
    this.missionFillEl = this.root.querySelector('#mission-fill')!;

    // Pre-create the 5 wanted star elements once (no innerHTML churn every frame!)
    for (let i = 0; i < 5; i++) {
      const span = document.createElement('span');
      span.className = 'star';
      span.textContent = '★';
      this.starsEl.appendChild(span);
      this.starEls.push(span);
    }

    this.root.querySelector('#btn-start-game')!.addEventListener('click', cb.onStart);
    this.root.querySelector('#btn-open-lb')!.addEventListener('click', cb.onOpenLeaderboard);
    this.root.querySelector('#btn-hud-lb')!.addEventListener('click', cb.onOpenLeaderboard);
    this.root.querySelector('#btn-hud-cam')!.addEventListener('click', cb.onCycleCamera);
    const handleMuteClick = () => this.muteHandler();
    this.muteBtn.addEventListener('click', handleMuteClick);
    this.titleMuteBtn.addEventListener('click', handleMuteClick);
    this.apologyBtn.addEventListener('click', cb.onApologizeClick);
    this.root.querySelector('#btn-hud-photo')!.addEventListener('click', () => {
      cb.onTogglePhotoMode?.();
    });
    const handleInfoClick = () => cb.onOpenInfo?.();
    this.root.querySelector('#btn-open-info')!.addEventListener('click', handleInfoClick);
    this.root.querySelector('#btn-hud-info')!.addEventListener('click', handleInfoClick);

    this.truckChoiceBtns = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.rig-card'));
    for (const btn of this.truckChoiceBtns) {
      btn.addEventListener('click', () => {
        const rig = btn.dataset.rig as TruckVariant | undefined;
        if (rig !== 'skull' && rig !== 'pit-viper' && rig !== 'the-pack') return;
        this.setSelectedTruck(rig);
        cb.onSelectTruck?.(rig);
      });
    }

    this.gfxChoiceBtns = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.gfx-pill'));
    for (const btn of this.gfxChoiceBtns) {
      btn.addEventListener('click', () => {
        const quality = btn.dataset.gfx as GraphicsQuality | undefined;
        if (quality !== 'classic' && quality !== 'ultra') return;
        this.setGraphicsQuality(quality);
        cb.onSelectGraphics?.(quality);
      });
    }
    this.hudGfxBtn.addEventListener('click', () => {
      const next: GraphicsQuality = this.currentGraphicsQuality === 'ultra' ? 'classic' : 'ultra';
      this.setGraphicsQuality(next);
      cb.onSelectGraphics?.(next);
    });
    this.hudLookBtn.addEventListener('click', () => {
      cb.onCycleLook?.();
    });
  }

  setBroadcastLook(filter: PhotoFilter): void {
    this.hudLookLabel.textContent = getBroadcastLookShortLabel(filter);
    this.hudLookBtn.classList.toggle('is-alt-look', filter !== 'dusk');
  }

  setJobForm(def: JobFormDef, tier: JobFormTier = 1, progressHint?: string): void {
    const subText =
      progressHint ??
      (def.id === 'stock' ? '3 TREES: TIMBER' : def.perkSummary);
    const key = `${def.id}:${tier}:${def.shortBadge}:${subText}`;
    if (key === this.prevJobFormKey) return;
    this.prevJobFormKey = key;
    this.jobBadgeEl.classList.remove('hidden');
    if (def.id === 'stock') {
      this.jobBadgeEl.style.setProperty('--job-color', '#4ade80');
      this.jobBadgeNameEl.textContent = 'RIG KITS';
      this.jobBadgePerkEl.textContent = subText;
    } else {
      this.jobBadgeEl.style.setProperty('--job-color', def.color);
      this.jobBadgeNameEl.textContent =
        tier === 2 ? `★ ${def.shortBadge} [J]` : `${def.shortBadge} [J]`;
      this.jobBadgePerkEl.textContent = subText;
    }
  }

  setTruckDamage(dmg: TruckDamageSnapshot): void {
    const order = ['FL', 'FR', 'RL1', 'RR1', 'RL2', 'RR2'] as const;
    const key = order.map((id) => (dmg.wheels[id] ? '1' : '0')).join('');
    if (key === this.prevWheelKey) return;
    this.prevWheelKey = key;
    this.prevBlownCount = dmg.blownCount;
    for (let i = 0; i < this.wheelPipEls.length; i++) {
      this.wheelPipEls[i].classList.toggle('is-blown', !dmg.wheels[order[i]]);
    }
    this.rimTagEl.textContent =
      dmg.blownCount >= 6
        ? 'ALL 6 BLOWN!'
        : dmg.blownCount > 0
          ? `${dmg.blownCount} BLOWN!`
          : 'TIRES OK';
  }

  setSelectedTruck(variant: TruckVariant): void {
    this.currentRig = variant;
    for (const btn of this.truckChoiceBtns) {
      const selected = btn.dataset.rig === variant;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    }
    this.activeHud.dataset.rig = variant;
    const flavor = getRigFlavor(variant);
    this.facecamHeaderLabel.textContent = flavor.facecamLabel;
    this.apologyMainEl.textContent = flavor.sorryBtnMain;
    this.prevFacecamStatus = '';
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.currentGraphicsQuality = quality;
    for (const btn of this.gfxChoiceBtns) {
      const selected = btn.dataset.gfx === quality;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    }
    this.hudGfxLabel.textContent = quality === 'ultra' ? '35MM' : 'TAPE';
    this.hudGfxBtn.classList.toggle('is-ultra', quality === 'ultra');
  }

  setPhotoHidden(hidden: boolean): void {
    this.activeHud.classList.toggle('photo-hidden', hidden);
    this.titleOverlay.classList.toggle('hidden', hidden || this.prevPhase !== 'title');
  }

  setMissionState(mission: MissionState): void {
    const key = `${mission.id}:${mission.progress}:${mission.target}:${mission.rewardDollars}:${mission.title}`;
    if (key !== this.prevMissionKey) {
      this.prevMissionKey = key;
      this.missionTitleEl.textContent = mission.title;
      this.missionProgressEl.textContent = `${mission.progress}/${mission.target}`;
      this.missionRewardEl.textContent = `$${Math.round(mission.rewardDollars / 1000)}K`;
      const pct = mission.target > 0 ? Math.min(100, Math.round((mission.progress / mission.target) * 100)) : 0;
      this.missionFillEl.style.width = `${pct}%`;
    }
    const flashing = mission.flashTimer > 0.01;
    if (flashing !== this.prevMissionFlash) {
      this.missionCardEl.classList.toggle('is-complete', flashing);
      this.prevMissionFlash = flashing;
    }
  }

  setCameraLabel(mode: string): void {
    this.camLabelEl.textContent = mode.toUpperCase();
  }

  bindMuteToggle(handler: () => void): void {
    this.muteHandler = handler;
  }

  setMuted(muted: boolean): void {
    const iconSvg = muted ? SPEAKER_OFF_SVG : SPEAKER_ON_SVG;
    const pressed = muted ? 'true' : 'false';

    this.muteBtn.classList.toggle('is-muted', muted);
    this.muteBtn.setAttribute('aria-pressed', pressed);
    this.muteBtnIcon.innerHTML = iconSvg;
    this.muteBtnLabel.textContent = muted ? 'MUTED' : 'RADIO';

    this.titleMuteBtn.classList.toggle('is-muted', muted);
    this.titleMuteBtn.setAttribute('aria-pressed', pressed);
    this.titleMuteBtnIcon.innerHTML = iconSvg;
    this.titleMuteBtnLabel.textContent = muted ? 'MUTED' : 'RADIO: ON';
  }

  getFacecamViewportEl(): HTMLElement | null {
    if (this.prevPhase === 'title' || this.prevPhase === '') return null;
    return this.facecamViewport;
  }

  setFacecamState(jawOpen01: number, isWincing: boolean, snap: GameSnapshot, timeSec: number): void {
    const critical = snap.health < 40 && snap.phase === 'playing';
    const busted = snap.phase === 'busted';
    if (isWincing !== this.prevWincing) {
      this.facecamFrame.classList.toggle('wincing', isWincing);
      this.prevWincing = isWincing;
    }
    if (critical !== this.prevCritical) {
      this.facecamFrame.classList.toggle('critical', critical);
      this.prevCritical = critical;
    }
    if (busted !== this.prevBustedCam) {
      this.facecamFrame.classList.toggle('busted', busted);
      this.prevBustedCam = busted;
    }

    const flavor = getRigFlavor(this.currentRig);
    let statusText = flavor.facecamIdle;
    if (busted) statusText = flavor.facecamBusted;
    else if (isWincing) statusText = flavor.facecamWince;
    else if (jawOpen01 > 0.25) statusText = flavor.facecamYell;
    else if (snap.vocalTier === 't4') statusText = flavor.facecamTiers[3];
    else if (snap.vocalTier === 't3') statusText = flavor.facecamTiers[2];
    else if (snap.vocalTier === 't2') statusText = flavor.facecamTiers[1];

    if (statusText !== this.prevFacecamStatus) {
      this.facecamStatusEl.textContent = statusText;
      this.prevFacecamStatus = statusText;
    }

    // Update waveform bars only every 2nd frame (~30Hz)
    if (this.frameCounter % 2 === 0) {
      const weights = [0.6, 0.95, 1.0, 0.85, 0.55];
      for (let i = 0; i < this.facecamBars.length; i++) {
        const wobble = 0.72 + 0.28 * Math.abs(Math.sin(timeSec * 24 + i * 1.9));
        const pct = Math.max(14, Math.min(100, Math.round(14 + jawOpen01 * 86 * weights[i] * wobble)));
        this.facecamBars[i].style.height = `${pct}%`;
      }
    }
  }

  update(
    snap: GameSnapshot,
    speedMps: number,
    playerPos: THREE.Vector3,
    playerForward: THREE.Vector3,
    policePositions: THREE.Vector3[],
    gasPositions: THREE.Vector3[],
    timeSec: number,
    repairPositions: THREE.Vector3[] = [],
    powerupRadarPoints: Array<{ pos: THREE.Vector3; color: string }> = [],
    activePowerups: ActivePowerupEntry[] = [],
  ): void {
    this.frameCounter++;

    if (snap.phase !== this.prevPhase) {
      const isPlaying = snap.phase === 'playing';
      this.cinemaTop.classList.toggle('cinema-open', isPlaying);
      this.cinemaBottom.classList.toggle('cinema-open', isPlaying);
      this.titleOverlay.classList.toggle('hidden', snap.phase !== 'title');
      this.activeHud.classList.toggle('hidden', snap.phase === 'title');
      this.activeHud.classList.toggle('busted-mode', snap.phase === 'busted');
      this.prevPhase = snap.phase;
    }

    if (snap.phase === 'title') {
      const safeSec = Math.max(0, timeSec);
      const mins = 14 + Math.floor(safeSec / 60);
      const secs = Math.floor(safeSec) % 60;
      const clock = `02:${String(mins % 60).padStart(2, '0')}:${String(secs).padStart(2, '0')} AM`;
      if (clock !== this.prevClock) {
        this.titleClockEl.textContent = clock;
        this.prevClock = clock;
      }
      return;
    }

    if (snap.apologiesOwed !== this.prevScore) {
      this.scoreEl.textContent = `$${snap.apologiesOwed.toLocaleString()}`;
      this.prevScore = snap.apologiesOwed;
    }

    const mph = Math.round(speedMps * 2.237);
    if (mph !== this.prevSpeed) {
      this.speedEl.textContent = `${mph} MPH`;
      this.prevSpeed = mph;
    }

    // Class-toggle cached star elements only when wantedStars or strobe flips
    const flash = Math.sin(timeSec * 11) > 0;
    if (snap.wantedStars !== this.prevStars || flash !== this.prevFlash) {
      for (let i = 0; i < 5; i++) {
        const el = this.starEls[i];
        const lit = i < snap.wantedStars;
        el.classList.toggle('lit-red', lit && flash);
        el.classList.toggle('lit-blue', lit && !flash);
      }
      this.prevStars = snap.wantedStars;
      this.prevFlash = flash;
    }

    const activeCombo = snap.combo > 1 && snap.comboTimer > 0 ? snap.combo : 0;
    if (activeCombo !== this.prevCombo) {
      this.comboEl.classList.toggle('hidden', activeCombo === 0);
      if (activeCombo > 0) this.comboEl.textContent = `x${activeCombo}`;
      this.prevCombo = activeCombo;
    }

    const healthPct = Math.round(Math.max(0, Math.min(100, snap.health)));
    if (healthPct !== this.prevHealthPct) {
      this.healthFill.style.width = `${healthPct}%`;
      this.healthFill.classList.toggle('danger', healthPct < 35);
      this.prevHealthPct = healthPct;
    }
    if (snap.bareRims !== this.prevBareRims) {
      this.healthFill.classList.toggle('bare', snap.bareRims);
      if (this.prevBlownCount === 0) {
        this.rimTagEl.textContent = snap.bareRims ? 'BARE RIMS!' : 'TIRES OK';
      }
      this.prevBareRims = snap.bareRims;
    }

    const calloutVis = Boolean(snap.lastCallout && snap.lastCalloutAge < 2.2);
    if (calloutVis !== this.prevCalloutVis || (calloutVis && snap.lastCallout !== this.prevCallout)) {
      if (calloutVis) this.calloutEl.textContent = snap.lastCallout;
      this.calloutEl.classList.toggle('visible', calloutVis);
      this.prevCalloutVis = calloutVis;
      this.prevCallout = snap.lastCallout;
    }

    const boxedPct = snap.boxedInProgress > 0.04 && snap.phase === 'playing'
      ? Math.round(snap.boxedInProgress * 100)
      : 0;
    if (boxedPct !== this.prevBoxedPct) {
      this.boxedBox.classList.toggle('hidden', boxedPct === 0);
      if (boxedPct > 0) this.boxedFill.style.width = `${boxedPct}%`;
      this.prevBoxedPct = boxedPct;
    }

    const cooldownText = snap.shockwaveCooldown > 0.05 ? `${snap.shockwaveCooldown.toFixed(1)}s` : 'SPACE';
    if (cooldownText !== this.prevCooldownText) {
      this.apologyBtn.classList.toggle('cooldown', cooldownText !== 'SPACE');
      this.apologySubEl.textContent = cooldownText;
      this.prevCooldownText = cooldownText;
    }

    // Compact active powerup buff tray (dirty-diff keyed by active types + rounded tenths)
    const trayVisible = snap.phase === 'playing' && activePowerups.length > 0;
    const pKey = trayVisible
      ? activePowerups.map((p) => `${p.type}:${Math.ceil(p.remainingSec * 10)}`).join('|')
      : '';
    if (pKey !== this.prevPowerupKey) {
      this.prevPowerupKey = pKey;
      this.powerupTrayEl.classList.toggle('hidden', !trayVisible);
      const alive = new Set<string>();
      for (const entry of activePowerups) {
        if (!trayVisible) break;
        alive.add(entry.type);
        let pill = this.powerupPillEls.get(entry.type);
        if (!pill) {
          const el = document.createElement('div');
          el.className = 'powerup-pill';
          el.style.setProperty('--buff-color', entry.color);
          const row = document.createElement('div');
          row.className = 'powerup-pill-row';
          const lbl = document.createElement('span');
          lbl.className = 'powerup-pill-label';
          lbl.textContent = `${entry.glyph} ${entry.shortLabel}`;
          const sec = document.createElement('span');
          sec.className = 'powerup-pill-sec';
          row.append(lbl, sec);
          const bar = document.createElement('div');
          bar.className = 'powerup-pill-bar';
          const fill = document.createElement('div');
          fill.className = 'powerup-pill-fill';
          fill.style.background = entry.color;
          bar.append(fill);
          el.append(row, bar);
          this.powerupTrayEl.append(el);
          pill = { el, fill, sec };
          this.powerupPillEls.set(entry.type, pill);
        }
        pill.sec.textContent = `${entry.remainingSec.toFixed(1)}s`;
        pill.fill.style.width = `${Math.max(0, Math.min(100, entry.progress * 100)).toFixed(1)}%`;
      }
      for (const [k, v] of this.powerupPillEls.entries()) {
        if (!alive.has(k)) {
          v.el.remove();
          this.powerupPillEls.delete(k);
        }
      }
    }

    // Throttle 2D canvas radar redraw to 20Hz (every 3rd frame)
    if (this.frameCounter % 3 === 0) {
      this.drawGlobeRadar(
        playerPos,
        playerForward,
        policePositions,
        gasPositions,
        repairPositions,
        powerupRadarPoints,
        timeSec,
      );
    }
  }

  private drawGlobeRadar(
    playerPos: THREE.Vector3,
    playerForward: THREE.Vector3,
    policePositions: THREE.Vector3[],
    gasPositions: THREE.Vector3[],
    repairPositions: THREE.Vector3[],
    powerupRadarPoints: Array<{ pos: THREE.Vector3; color: string }>,
    timeSec: number,
  ): void {
    const ctx = this.radarCtx;
    const size = this.radarCanvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 6;

    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 14, 18, 0.82)';
    ctx.fill();
    ctx.strokeStyle = '#111317';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(57, 255, 20, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.clip();

    ctx.strokeStyle = 'rgba(57, 255, 20, 0.2)';
    ctx.lineWidth = 1;
    for (const frac of [0.38, 0.72]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();

    const range = 135;
    const pulse = 0.7 + 0.3 * Math.sin(timeSec * 6);
    for (const gp of gasPositions) {
      const pt = localRadarCoords(playerPos, playerForward, gp, range);
      if (!pt) continue;
      const px = cx + pt.x * (r - 6);
      const py = cy - pt.y * (r - 6);
      ctx.fillStyle = `rgba(250, 204, 21, ${pulse.toFixed(2)})`;
      ctx.fillRect(px - 3, py - 3, 6, 6);
    }

    // Pulsing cyan-green + crosses for ready Tire Swap repair bays
    ctx.fillStyle = `rgba(45, 212, 191, ${pulse.toFixed(2)})`;
    for (const rp of repairPositions) {
      const pt = localRadarCoords(playerPos, playerForward, rp, range);
      if (!pt) continue;
      const px = cx + pt.x * (r - 6);
      const py = cy - pt.y * (r - 6);
      ctx.fillRect(px - 1.5, py - 5, 3, 10);
      ctx.fillRect(px - 5, py - 1.5, 10, 3);
    }

    // Glowing colored diamond markers for active roadside powerups
    for (const pp of powerupRadarPoints) {
      const pt = localRadarCoords(playerPos, playerForward, pp.pos, range);
      if (!pt) continue;
      const px = cx + pt.x * (r - 6);
      const py = cy - pt.y * (r - 6);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = pp.color;
      ctx.strokeStyle = '#111317';
      ctx.lineWidth = 1.2;
      ctx.fillRect(-3.1, -3.1, 6.2, 6.2);
      ctx.strokeRect(-3.1, -3.1, 6.2, 6.2);
      ctx.restore();
    }

    const strobe = Math.sin(timeSec * 14) > 0;
    for (let i = 0; i < policePositions.length; i++) {
      const pt = localRadarCoords(playerPos, playerForward, policePositions[i], range);
      if (!pt) continue;
      const px = cx + pt.x * (r - 6);
      const py = cy - pt.y * (r - 6);
      ctx.beginPath();
      ctx.arc(px, py, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = (i % 2 === 0 ? strobe : !strobe) ? '#ff2a3c' : '#2d8bff';
      ctx.fill();
    }

    ctx.fillStyle = '#39ff14';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx + 5, cy + 5);
    ctx.lineTo(cx, cy + 2);
    ctx.lineTo(cx - 5, cy + 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}
