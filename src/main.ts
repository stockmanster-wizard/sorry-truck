import './styles.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { SceneRenderer } from './render/SceneRenderer';
import { PlanarRoadReflector } from './render/PlanarRoadReflector';
import { FacecamRenderer } from './render/FacecamRenderer';
import { ParticleSystem } from './render/ParticleSystem';
import { SkidMarkRibbon } from './render/SkidMarkRibbon';
import { ChaseCamera } from './render/ChaseCamera';
import { DuskLightPools } from './render/DuskLightPools';
import { JuiceOverlay } from './render/JuiceOverlay';
import { buildSmallEarth, applyPlanetGraphicsQuality } from './world/PlanetBuilder';
import { HarborWater } from './world/HarborWater';
import {
  type GraphicsQuality,
  loadSavedGraphicsQuality,
  saveGraphicsQuality,
} from './core/GraphicsQuality';
import { PropPhysicsPool } from './world/PropPhysicsPool';
import { populateSmallEarth } from './world/DistrictSpawner';
import { CanopyCollapse } from './world/CanopyCollapse';
import {
  WATER_TOWER_FLOOD_PUSH_RADIUS_M,
  WATER_TOWER_FLOOD_WRECK_RADIUS_M,
  WaterTowerCollapse,
} from './world/WaterTowerCollapse';
import {
  BILLBOARD_CRUSH_OFFSET_M,
  BILLBOARD_CRUSH_RADIUS_M,
  BRIDGE_CRUSH_RADIUS_M,
  BRIDGE_HAZARD_RADIUS_M,
  BillboardDrop,
  BridgeGantryCollapse,
  CONTAINER_STACK_CRUSH_RADIUS_M,
  ContainerStackRamp,
  LIGHTHOUSE_CHOPPER_DAZZLE_S,
  LIGHTHOUSE_FLASH_BLIND_RADIUS_M,
  LIGHTHOUSE_FLASH_WRECK_RADIUS_M,
  LighthouseCollapse,
  SILO_DUST_RADIUS_M,
  SILO_STUN_DURATION_S,
  SiloDustBurst,
} from './world/WorldSetpieces';
import { surfaceTransformMatrix } from './world/PlanetMath';
import { sampleRoadAtUnit } from './world/RoadNetwork';
import { getRigFlavor } from './core/VariantFlavor';
import { evaluateDirectionalRamp, getCanopyRampDirection } from './world/RampPhysics';
import { PowerupSystem } from './world/PowerupSystem';
import { HighwayGuardrails } from './world/HighwayGuardrails';
import { BreakableDebrisPool } from './world/BreakableDebrisPool';
import {
  evaluateAirSlam,
  evaluateChopperSwat,
  evaluateRooftopShear,
} from './world/MidairCollisionSystem';
import type { BuildingDestructionEvent } from './world/BuildingArchitect';
import { BystanderCrowd } from './entities/BystanderCrowd';
import {
  SorryTruck,
  loadSavedTruckVariant,
  saveTruckVariant,
  type TruckVariant,
} from './entities/SorryTruck';
import { PoliceDirector, type CruiserWreckCause } from './entities/PoliceDirector';
import { RollingLogPool, LOG_HIT_RADIUS_M } from './entities/RollingLogPool';
import { LoggingTrailer } from './entities/LoggingTrailer';
import {
  CivilianTraffic,
  applyVehicleKitGraphicsQuality,
  createSharedVehicleKit,
  loadCivilianCarsIntoKit,
} from './entities/CivilianTraffic';
import { NewsChopper } from './entities/NewsChopper';
import { GameState } from './core/GameState';
import { JobFormManager } from './core/JobFormManager';
import { HighlightRecorder } from './core/HighlightRecorder';
import { TruckDamageModel } from './core/TruckDamageModel';
import { BUILD_ID, VersionWatcher } from './core/BuildVersion';
import { InputManager } from './core/InputManager';
import { MissionDirector, type MissionEventType } from './core/MissionDirector';
import { PowerupManager, type PowerupType } from './core/PowerupManager';
import { StuntTracker, triggerHaptic } from './core/StuntTracker';
import { AudioEngine } from './audio/AudioEngine';
import { HudOverlay } from './ui/HudOverlay';
import { NewsTicker } from './ui/NewsTicker';
import {
  PhotoMode,
  filterToIndex,
  getBroadcastLookLabel,
  loadSavedBroadcastLook,
  nextBroadcastLook,
  saveBroadcastLook,
  type PhotoFilter,
} from './ui/PhotoMode';
import { TouchControls } from './ui/TouchControls';
import { LeaderboardModal } from './ui/LeaderboardModal';
import { saveCitationPostcard } from './ui/TicketPostcard';
import { exportHighlightGifAsync } from './render/HighlightGifExporter';
import { SetpieceController } from './game/SetpieceController';
import { registerDebugBridge } from './game/DebugBridge';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const gameRoot = document.getElementById('game-root')!;
  const hudRoot = document.getElementById('hud-root')!;
  const touchRoot = document.getElementById('touch-root')!;

  // Initialize Rapier3D WASM & load civilian car GLB in parallel (zero double-geometry churn!)
  const sharedVehicleKit = createSharedVehicleKit();
  await Promise.all([RAPIER.init(), loadCivilianCarsIntoKit(sharedVehicleKit)]);
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });

  let renderer: SceneRenderer;
  try {
    renderer = new SceneRenderer(canvas);
  } catch (err) {
    gameRoot.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:24px;background:#0e1318;color:#f7f3e3;font-family:'Space Mono',monospace;text-align:center;">
        <div style="max-width:440px;border:3px solid #f7f3e3;padding:24px;box-shadow:6px 6px 0 #d91e26;">
          <h1 style="margin:0 0 12px;font-family:'Bungee',Impact,sans-serif;color:#facc15;font-size:1.6rem;">WEBGL UNAVAILABLE</h1>
          <p style="margin:0 0 10px;font-size:0.9rem;line-height:1.5;">This browser blocked or disabled WebGL 3D rendering.</p>
          <p style="margin:0;font-size:0.78rem;color:#9eb0c4;">Enable Graphics / Hardware Acceleration in browser settings, restart the browser, and reload.</p>
        </div>
      </div>
    `;
    console.error('Failed to initialize WebGLRenderer:', err);
    return;
  }
  const particles = new ParticleSystem(renderer.scene);
  const skidMarks = new SkidMarkRibbon(renderer.scene);
  const chaseCam = new ChaseCamera();
  const duskPools = new DuskLightPools(renderer.scene);

  // Build 110m Small Earth globe + 5 lived-in districts + bystanders + planar wet-road reflector
  const planetMesh = buildSmallEarth(renderer.scene, world, RAPIER);
  const harborWater = new HarborWater(renderer.scene);
  const tmpWaterSunDir = new THREE.Vector3(0.36, 0.42, -0.83).normalize();
  const props = new PropPhysicsPool(world, RAPIER);
  const worldHandle = populateSmallEarth(renderer.scene, world, RAPIER, props, sharedVehicleKit);
  duskPools.setStreetlampPositions(worldHandle.streetlampPositions);
  const buildings = worldHandle.buildings;
  const bystanders = new BystanderCrowd(renderer.scene);
  const roadReflector = new PlanarRoadReflector(
    renderer.scene,
    renderer.isMobile,
    () => {
      bystanders.group.visible = false;
      skidMarks.mesh.visible = false;
      worldHandle.setReflectorPass(true);
    },
    () => {
      bystanders.group.visible = true;
      skidMarks.mesh.visible = true;
      worldHandle.setReflectorPass(false);
    },
  );
  const facecam = new FacecamRenderer();
  const chopper = new NewsChopper(renderer.scene);
  const breakableDebris = new BreakableDebrisPool(renderer.scene);
  const highlightRecorder = new HighlightRecorder();
  const juice = new JuiceOverlay(gameRoot);
  const newsTicker = new NewsTicker(gameRoot);

  // Load bespoke Blender 5.3.1 hero truck, police SUV, SWAT van, news chopper & world props
  const truck = new SorryTruck(renderer.scene);
  const rollingLogs = new RollingLogPool(renderer.scene);
  const loggingTrailer = new LoggingTrailer(renderer.scene);
  const truckDamage = new TruckDamageModel();
  const jobForms = new JobFormManager();
  const police = new PoliceDirector(renderer.scene);
  const traffic = new CivilianTraffic(renderer.scene, sharedVehicleKit);
  let setpieces: SetpieceController | null = null;
  const stuntTracker = new StuntTracker();
  const powerupManager = new PowerupManager();
  const powerupSystem = new PowerupSystem(renderer.scene);
  const guardrails = new HighwayGuardrails(renderer.scene);
  await Promise.all([
    truck.load(world, RAPIER, loadSavedTruckVariant()),
    police.load(),
    chopper.load(),
    bystanders.load(),
    worldHandle.loadWorldProps(),
  ]);
  const rollingLogTpl = truck.getRollingLogTemplate();
  if (rollingLogTpl) {
    rollingLogs.setTemplate(rollingLogTpl.geometry, rollingLogTpl.material);
  }
  // Cull distant intact props & scenic objects before Frame 0 renders!
  props.updateVisibilityOnly(truck.getPosition());
  worldHandle.updateVisibility(truck.getPosition());
  // Pre-compile scene & police shaders during load to prevent 100-130ms mid-chase spawn hitches.
  try {
    police.prewarmShaders(renderer.renderer, renderer.scene, renderer.camera);
    renderer.renderer.compile(renderer.scene, renderer.camera);
  } catch {
    // Non-fatal fallback if a driver rejects pre-compile.
  }

  const state = new GameState();
  const versionWatcher = new VersionWatcher(BUILD_ID);
  versionWatcher.attachWindowListeners(() => state.getSnapshot().phase === 'title');
  const missions = new MissionDirector();
  const audio = new AudioEngine();

  let bustedReceiptTimeout: number | null = null;
  let impactFlash = 0;
  let bustedBlend = 0;
  let hitStopTimer = 0;
  let skidTimer = 0;
  let prevBareRims = false;
  let prevWantedStars = 0;
  let priorityHeadlineHoldTimer = 0;
  let initialBestScore = Number(localStorage.getItem('sorry_truck_pb') || '0') || 0;
  let newRecordAnnounced = false;
  let hornCooldown = 0;
  let airborneTimer = 0;
  let peakAirAlt = 0;
  let recentApologyBurstTimer = 0;
  const recentShearIds = new Set<number>();
  let runGeneration = 0;
  let lastJawOpen = 0;
  let lastNearbyPoliceCount = 0;
  let lastReplayGifBytes = 0;
  let isReplayEncoding = false;
  let activeSlowMoScale = 1.0;
  let lastDriftRoll = 0;
  let gasPumpsExploded = 0;
  let manualDamageOverride = false;
  let trailerSmokeTimer = 0;
  // Rolling frame-time stats declared before closures & initial graphics-quality apply (prevents TDZ on ultra boot)
  const frameSamples = new Float32Array(120);
  let frameSampleIdx = 0;
  let frameSampleCount = 0;
  let frameIndex = 0;
  let qualityGraceFrames = 0;
  let prevPhaseForFacecam = 'title';
  let lastMainDrawCalls = 0;
  let lastFacecamDrawCalls = 0;
  let lastTotalDrawCalls = 0;
  let lastTriangles = 0;
  const isTouchDevice =
    window.matchMedia('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    window.innerWidth <= 820;

  const triggerBusted = () => {
    lastDriftRoll = 0;
    const bustedGen = runGeneration;
    const highlightClip = highlightRecorder.getBestClip();
    photoMode.setActive(false);
    truck.setBustedDitchPose();
    police.arrangeBustedCircle(truck.getPosition(), truck.getForward());
    chaseCam.resetBusted();
    audio.updateChopperAudio(false, 999);
    audio.triggerBustedSequence();
    newsTicker.pushEvent('busted');
    touchControls.setVisible(false);
    void versionWatcher.checkForUpdate(false);

    if (bustedReceiptTimeout !== null) window.clearTimeout(bustedReceiptTimeout);
    // Let the turntable scratch -> bleak cooling engine silence -> defeated muttering play for 2.6s before stamping BUSTED!
    bustedReceiptTimeout = window.setTimeout(() => {
      if (runGeneration !== bustedGen) return;
      newsTicker.setVisible(false);
      const snap = state.getSnapshot();
      const missionsEl = document.getElementById('rcpt-missions');
      if (missionsEl) missionsEl.textContent = String(snap.missionsCompleted);
      modal.setReplayLoading();
      modal.openBustedReceipt(snap);

      window.requestAnimationFrame(() => {
        if (runGeneration !== bustedGen) return;
        if (highlightClip.frames.length === 0) {
          lastReplayGifBytes = 0;
          modal.setReplayUnavailable();
          return;
        }
        isReplayEncoding = true;
        void exportHighlightGifAsync({
          clip: highlightClip,
          renderer: renderer.renderer,
          scene: renderer.scene,
          truck,
          police,
          chopper,
          trailer: loggingTrailer,
          rollingLogs,
          chunkSize: 2,
          shouldCancel: () => runGeneration !== bustedGen,
          onProgress: (done, total) => {
            if (runGeneration === bustedGen) modal.setReplayProgress(done, total);
          },
          updateVisibility: (pos) => {
            worldHandle.updateVisibility(pos);
            props.updateVisibilityOnly(pos);
          },
          focusShadowsOn: (pos, refresh) => renderer.focusShadowsOn(pos, refresh),
          setReflectorVisible: (vis) => roadReflector.setVisible(vis),
          getLiveReflectorVisible: () => roadReflector.isVisible(),
        })
          .then((result) => {
            if (runGeneration !== bustedGen) return;
            if (result) {
              lastReplayGifBytes = result.bytes.byteLength;
              modal.setReplayGif(result.blob, result.label);
            } else {
              lastReplayGifBytes = 0;
              modal.setReplayUnavailable();
            }
          })
          .catch((err) => {
            if (runGeneration !== bustedGen) return;
            console.warn('HighlightGifExporter failed:', err);
            lastReplayGifBytes = 0;
            modal.setReplayUnavailable('REPLAY FAILED');
          })
          .finally(() => {
            if (runGeneration === bustedGen) {
              isReplayEncoding = false;
            }
          });
      });
    }, 2600);
  };

  const startNewRun = async () => {
    if (versionWatcher.reloadIfUpdatePending()) {
      return;
    }
    // Bump generation BEFORE any await so in-flight async GIF encoding cancels immediately
    runGeneration++;
    isReplayEncoding = false;
    if (bustedReceiptTimeout !== null) {
      window.clearTimeout(bustedReceiptTimeout);
      bustedReceiptTimeout = null;
    }
    photoMode.setActive(false);
    modal.clearReplay();
    modal.closeAll();
    await audio.unlock();
    props.resetAll();
    worldHandle.treeForest.resetAll();
    worldHandle.buildingArchitect.resetAll();
    setpieces?.reset();
    particles.clear();
    traffic.reset();
    bystanders.reset();
    stuntTracker.reset();
    powerupManager.reset();
    powerupSystem.reset();
    guardrails.reset();
    duskPools.reset();
    missions.reset();
    skidMarks.clear();
    rollingLogs.reset();
    loggingTrailer.reset();
    breakableDebris.reset();
    worldHandle.utilityPoles.reset();
    highlightRecorder.reset();
    truckDamage.reset();
    jobForms.reset();
    truck.reset();
    state.setComboWindowMultiplier(1.0);
    const resetJobState = jobForms.getState();
    hud.setJobForm(resetJobState.def, resetJobState.activeTier, resetJobState.progressHint);
    hud.setTruckDamage(truckDamage.getSnapshot());
    police.reset();
    chopper.reset();
    juice.clear();
    newsTicker.reset();
    newsTicker.setVisible(true);
    for (const bay of worldHandle.repairBays) bay.cooldown = 0;
    for (const r of worldHandle.ramps) r.cooldown = 0;
    chaseCam.resetBusted();
    chaseCam.snapNextFrame();
    frameSampleIdx = 0;
    frameSampleCount = 0;
    qualityGraceFrames = 20;
    renderer.setPerformanceTier('high');
    state.startRun(isTouchDevice);
    hud.setMissionState(missions.getCurrentMission());
    bustedBlend = 0;
    impactFlash = 0;
    hitStopTimer = 0;
    prevBareRims = false;
    prevWantedStars = 0;
    priorityHeadlineHoldTimer = 0;
    initialBestScore = Number(localStorage.getItem('sorry_truck_pb') || '0') || 0;
    newRecordAnnounced = false;
    hornCooldown = 0;
    airborneTimer = 0;
    peakAirAlt = 0;
    recentApologyBurstTimer = 0;
    recentShearIds.clear();
    lastJawOpen = 0;
    lastNearbyPoliceCount = 0;
    lastReplayGifBytes = 0;
    activeSlowMoScale = 1.0;
    lastDriftRoll = 0;
    gasPumpsExploded = 0;
    manualDamageOverride = false;
    trailerSmokeTimer = 0;
    touchControls.setVisible(true);
    audio.startRunAudio();
    // Kick off the chase with an iconic startled opening "I'm sorry!"
    audio.playApology('t1', true);
    truck.triggerApologyVisual();
    void versionWatcher.checkForUpdate(false);
  };

  const input = new InputManager(() => {
    void audio.unlock();
  });

  const modal = new LeaderboardModal(
    () => {
      void startNewRun();
    },
    (snap, truckerName, bestScore, isNewPb) =>
      saveCitationPostcard(
        canvas,
        {
          apologiesOwed: snap.apologiesOwed,
          apologiesYelled: snap.apologiesYelled,
          maxStars: snap.maxStars,
          survivalSec: snap.survivalSec,
          bestScore,
          isNewPb,
          propsSmashed: snap.propsSmashed,
          treesFelled: snap.treesFelled,
          buildingsSmashed: snap.buildingsSmashed,
          copsWrecked: snap.copsWrecked,
          distanceMeters: snap.distanceMeters,
          bigAirCount: snap.bigAirCount,
          missionsCompleted: snap.missionsCompleted,
          truckerName,
        },
        () => renderer.render(),
      ),
  );

  let activeBroadcastLook: PhotoFilter = loadSavedBroadcastLook();
  const applyBroadcastLook = (look: PhotoFilter, announce = false): void => {
    activeBroadcastLook = look;
    saveBroadcastLook(look);
    hud.setBroadcastLook(look);
    renderer.setFilterMode(filterToIndex(look));
    if (announce && state.getSnapshot().phase === 'playing') {
      state.showBanner(`LOOK: ${getBroadcastLookLabel(look)}`);
    }
  };

  const hud = new HudOverlay(hudRoot, {
    onStart: () => void startNewRun(),
    onOpenLeaderboard: () => void modal.openLeaderboard(),
    onApologizeClick: () => input.queueApologize(),
    onCycleCamera: () => {
      const m = chaseCam.cycleMode();
      hud.setCameraLabel(m);
    },
    onToggleMute: () => {
      handleToggleMute();
    },
    onTogglePhotoMode: () => input.queuePhotoToggle(),
    onOpenInfo: () => {
      if (state.getSnapshot().phase !== 'busted' && !photoMode.isActive()) {
        modal.toggleInfo();
      }
    },
    onSelectTruck: (variant: TruckVariant) => {
      truck.setVariant(variant);
      saveTruckVariant(variant);
      audio.setEngineProfile(variant === 'the-pack' ? 'vtwin' : 'diesel');
      truck.triggerHornBounce();
      truck.triggerApologyVisual();
    },
    onSelectGraphics: (quality: GraphicsQuality) => {
      applyGraphicsQuality(quality);
    },
    onCycleLook: () => {
      applyBroadcastLook(nextBroadcastLook(activeBroadcastLook), true);
    },
  });
  hud.setSelectedTruck(truck.getVariant());
  hud.setBroadcastLook(activeBroadcastLook);
  renderer.setFilterMode(filterToIndex(activeBroadcastLook));
  audio.setEngineProfile(truck.getVariant() === 'the-pack' ? 'vtwin' : 'diesel');

  let activeGraphicsQuality: GraphicsQuality = loadSavedGraphicsQuality();
  let appliedGraphicsQuality: GraphicsQuality = 'classic';
  const maxAnisotropy = Math.min(16, renderer.renderer.capabilities.getMaxAnisotropy());
  const applyGraphicsQuality = (quality: GraphicsQuality): void => {
    activeGraphicsQuality = quality;
    saveGraphicsQuality(quality);
    hud.setGraphicsQuality(quality);
    if (quality === appliedGraphicsQuality) return;
    appliedGraphicsQuality = quality;
    frameSampleIdx = 0;
    frameSampleCount = 0;
    qualityGraceFrames = 12;
    renderer.setPerformanceTier('high');
    renderer.setGraphicsQuality(quality);
    roadReflector.setGraphicsQuality(quality);
    duskPools.setGraphicsQuality(quality);
    truck.setGraphicsQuality(quality);
    police.setGraphicsQuality(quality);
    applyVehicleKitGraphicsQuality(sharedVehicleKit, quality);
    worldHandle.treeForest.setGraphicsQuality(quality);
    worldHandle.buildingArchitect.setGraphicsQuality(quality, maxAnisotropy);
    worldHandle.setGraphicsQuality(quality);
    applyPlanetGraphicsQuality(planetMesh, quality, maxAnisotropy);
    harborWater.setGraphicsQuality(quality);
  };
  hud.setGraphicsQuality(activeGraphicsQuality);
  const handleToggleMute = (): boolean => {
    const muted = audio.toggleMute();
    hud.setMuted(muted);
    return muted;
  };
  hud.bindMuteToggle(() => {
    handleToggleMute();
  });
  input.setOnToggleMute(() => {
    handleToggleMute();
  });
  hud.setMuted(audio.isMuted());

  const touchControls = new TouchControls(touchRoot, input);
  touchControls.setVisible(false);

  const photoMode = new PhotoMode({
    root: gameRoot,
    canvas,
    onActiveChange: (active) => {
      const playing = state.getSnapshot().phase === 'playing';
      hud.setPhotoHidden(active);
      newsTicker.setVisible(!active && playing);
      touchControls.setVisible(!active && playing);
      if (active) {
        juice.clear();
        audio.updateChopperAudio(false, 999);
      } else {
        renderer.setFilterMode(filterToIndex(activeBroadcastLook));
      }
    },
    onFilterChange: (filter) => {
      renderer.setFilterMode(filterToIndex(filter));
    },
    onSnap: () => {
      audio.playCameraShutter();
    },
    onBeforeCapture: () => {
      renderer.setFilterMode(photoMode.getFilterModeIndex());
      renderer.render();
    },
  });

  if (activeGraphicsQuality !== 'classic') {
    applyGraphicsQuality(activeGraphicsQuality);
  }

  const recordMissionEvent = (eventType: MissionEventType, amount = 1) => {
    const mc = missions.recordEvent(eventType, amount);
    if (!mc) return;
    const bonus = state.registerMissionComplete(mc.rewardDollars);
    const pPos = truck.getPosition();
    const pUp = pPos.clone().normalize();
    audio.playMissionComplete();
    triggerHaptic([30, 20, 45, 20, 70]);
    newsTicker.pushEvent('powerup', missions.getCompletedCount(), mc.headline);
    priorityHeadlineHoldTimer = 3.0;
    juice.spawnPopup(
      pPos.clone().addScaledVector(pUp, 5.2),
      `+$${bonus.toLocaleString()} ${mc.completedTitle}`,
      '#facc15',
    );
  };

  const triggerTrailerShatter = (upVec: THREE.Vector3) => {
    const shatterCenter = loggingTrailer.getCenterPosition(new THREE.Vector3());
    const shatterTail = loggingTrailer.getTailPosition(new THREE.Vector3());
    const shatterFwd = loggingTrailer.getForward(new THREE.Vector3());
    const trRight = new THREE.Vector3().crossVectors(shatterFwd, upVec);
    if (trRight.lengthSq() < 1e-4) trRight.set(1, 0, 0);
    else trRight.normalize();
    const truckVelNow = truck.getVelocity();

    particles.emitExplosion(shatterCenter.clone().addScaledVector(upVec, 1.0), upVec);
    particles.emitSparks(
      shatterTail.clone().addScaledVector(upVec, 1.0),
      shatterFwd.clone().negate(),
      upVec,
      22,
    );
    // Shed 3 heavy timber logs fanning outward across the highway
    rollingLogs.dropLogFromPoint(shatterTail, shatterFwd, truckVelNow, true, 1.25);
    rollingLogs.dropLogFromPoint(
      shatterCenter.clone().addScaledVector(trRight, -1.6),
      shatterFwd,
      truckVelNow,
      true,
      1.25,
    );
    rollingLogs.dropLogFromPoint(
      shatterCenter.clone().addScaledVector(trRight, 1.6),
      shatterFwd,
      truckVelNow,
      true,
      1.25,
    );

    audio.playBuildingCollapse();
    audio.playLogDrop();
    chaseCam.addShake(0.68);
    impactFlash = Math.max(impactFlash, 0.65);

    const treesNow = state.getSnapshot().treesFelled;
    const resetJf = jobForms.onTrailerDestroyed(treesNow);
    loggingTrailer.setAttached(false);
    truck.setJobForm(resetJf.activeForm, resetJf.activeTier);
    state.setComboWindowMultiplier(jobForms.getComboWindowMultiplier());
    hud.setJobForm(resetJf.def, resetJf.activeTier, resetJf.progressHint);
    state.showBanner('TRAILER WRECKED! FELL 20 TREES TO RE-HITCH!');
    newsTicker.pushEvent('tree', treesNow, 'TIMBER BOSS TRAILER SHATTERED! LOGS BLOCK HIGHWAY!');
    priorityHeadlineHoldTimer = 3.2;
  };

  const activatePowerup = (type: PowerupType) => {
    const def = powerupManager.activate(type);
    const pPos = truck.getPosition();
    const pUp = pPos.clone().normalize();
    audio.playPowerupPickup(type);
    triggerHaptic(type === 'instant_repair' ? [25, 20, 45] : [35, 20, 50]);
    if (type === 'instant_repair') {
      state.repairRig(def.instantHealPct > 0 ? def.instantHealPct : 15);
      truckDamage.startPitStopRepair(false);
      if (loggingTrailer.isAttached()) loggingTrailer.repairFull();
      audio.playPitStopWrench();
      particles.emitRepairBurst(pPos, pUp);
    }
    juice.spawnPopup(
      pPos.clone().addScaledVector(pUp, 4.6),
      powerupManager.getPickupPopup(type),
      def.color,
    );
    newsTicker.pushEvent('powerup', undefined, powerupManager.getPickupHeadline(type));
    recordMissionEvent('powerup_grab', 1);
  };

  const handleBuildingDestruction = (
    ev: BuildingDestructionEvent,
    impactSpeed: number,
    scoreMult: number,
  ) => {
    const { awarded, combo } = state.registerSmash(ev.dollars, ev.label, scoreMult);
    state.registerBuildingSmashed();
    const isCollapse = ev.demolished || ev.stage === 3;
    if (isCollapse) {
      audio.playBuildingCollapse();
      audio.notifyMusicCollision('demolition', combo);
      triggerHaptic([95, 40, 120, 40, 95]);
      // Massive multi-burst concrete dust plume + fireball embers + sparks
      particles.emitExplosion(ev.pos, ev.up);
      const refRight = new THREE.Vector3(0, 1, 0).cross(ev.up);
      if (refRight.lengthSq() < 0.01) refRight.set(1, 0, 0).cross(ev.up);
      refRight.normalize();
      const refFwd = ev.up.clone().cross(refRight).normalize();
      for (let bi = 0; bi < 6; bi++) {
        const ang = (bi / 6) * Math.PI * 2;
        const plumePos = ev.pos
          .clone()
          .addScaledVector(refRight, Math.cos(ang) * 3.8)
          .addScaledVector(refFwd, Math.sin(ang) * 3.8)
          .addScaledVector(ev.up, 1.2 + (bi % 2) * 1.4);
        particles.emitExhaustSmoke(plumePos, ev.up, false);
        particles.emitExhaustSmoke(plumePos, ev.up, true);
      }
      particles.emitExplosion(ev.pos.clone().addScaledVector(ev.up, 2.8), ev.up);
      particles.emitSparks(ev.pos, ev.up, ev.up, 18);
      bystanders.scatterFrom(ev.pos, 42);
      juice.spawnPopup(
        ev.pos.clone().addScaledVector(ev.up, 6.2),
        `+$${awarded.toLocaleString()} ${ev.label}`,
        '#ff5a12',
      );
      newsTicker.pushEvent('building', state.getSnapshot().buildingsSmashed, ev.headline);
      priorityHeadlineHoldTimer = 3.0;
      if (state.getSnapshot().buildingsSmashed >= 3 && state.getSnapshot().buildingsSmashed % 3 === 0) {
        state.showBanner('DEMOLITION STREAK!');
      }
      recordMissionEvent('demolish_buildings', 1);
      highlightRecorder.recordEvent('demolition', ev.label);
      chaseCam.addShake(1.75);
      impactFlash = 1.0;
      hitStopTimer = Math.max(hitStopTimer, 0.18);
      truck.triggerWince(1.0);
    } else {
      audio.playSmashSfx('building_smash');
      audio.notifyMusicCollision('heavy', combo);
      triggerHaptic([45, 25, 45]);
      particles.emitExhaustSmoke(ev.pos, ev.up, false);
      particles.emitSparks(ev.pos, ev.up, ev.up, 10);
      juice.spawnPopup(
        ev.pos.clone().addScaledVector(ev.up, 3.8),
        `+$${awarded.toLocaleString()} ${ev.label}`,
        '#facc15',
      );
      newsTicker.pushEvent('building', state.getSnapshot().buildingsSmashed, ev.headline);
      chaseCam.addShake(Math.min(1.15, 0.55 + impactSpeed / 26));
      impactFlash = Math.max(impactFlash, Math.min(1.0, 0.55 + impactSpeed / 28));
      hitStopTimer = Math.max(hitStopTimer, 0.032);
      truck.triggerWince(Math.min(1.0, 0.6 + impactSpeed / 22));
    }
  };

  const handleCruiserWreck = (
    wreck: { pos: THREE.Vector3; up: THREE.Vector3; label: string; dollars: number; cause: CruiserWreckCause },
    scoreMult: number,
  ) => {
    state.registerCopWrecked();
    const { awarded, combo } = state.registerSmash(wreck.dollars, wreck.label, scoreMult);
    audio.playSmashSfx('gas_pump');
    audio.notifyMusicCollision('heavy', combo);
    triggerHaptic(55);
    audio.playApology(state.getVocalTier(), false);
    const accentColor =
      wreck.cause === 'flood'
        ? '#38bdf8'
        : wreck.cause === 'beacon'
          ? '#fef08a'
          : wreck.cause === 'gantry' || wreck.cause === 'billboard'
            ? '#4ade80'
            : wreck.cause === 'airslam'
              ? '#facc15'
              : '#fb923c';
    juice.spawnPopup(
      wreck.pos.clone().addScaledVector(wreck.up, 3.4),
      `+$${awarded.toLocaleString()} ${wreck.label}`,
      accentColor,
    );
    const headline =
      wreck.cause === 'spike'
        ? 'DEPUTY RUNS OVER OWN SPIKE STRIP!'
        : wreck.cause === 'building'
          ? 'CRUISER WRAPPED AROUND BUILDING!'
          : wreck.cause === 'flood'
            ? 'SHERIFF FLEET WASHED DOWNTOWN!'
            : wreck.cause === 'gantry'
              ? 'CRUISER CRUSHED BY BIG OPE BRIDGE SIGN!'
              : wreck.cause === 'billboard'
                ? 'HIGHWAY BILLBOARD FLATTENS PURSUER!'
                : wreck.cause === 'beacon'
                  ? 'LIGHTHOUSE FRESNEL BLINDS SQUAD CAR!'
                  : wreck.cause === 'container'
                    ? 'WHARF CONTAINER DROPS ON CRUISER!'
                    : wreck.cause === 'log'
                      ? 'TIMBER HAULER LOGS SPIN OUT DEPUTY!'
                      : wreck.cause === 'airslam'
                        ? 'AIRBORNE SEMI SLAMS PURSUIT SQUAD!'
                        : 'SHERIFF CRUISER COMPLETELY TOTALED!';
    newsTicker.pushEvent('cruiser', undefined, headline);
    highlightRecorder.recordEvent('cop_wreck', wreck.label);
    priorityHeadlineHoldTimer = Math.max(priorityHeadlineHoldTimer, 2.6);
    chaseCam.addShake(0.95);
    impactFlash = Math.max(impactFlash, 0.75);
    hitStopTimer = Math.max(hitStopTimer, 0.045);
    truck.triggerWince(0.85);
  };

  const handleRampBackHit = (launchDir: THREE.Vector3, speed: number, upVec: THREE.Vector3): void => {
    truck.applyExternalShove(
      launchDir.clone().multiplyScalar(-Math.min(16, speed * 0.55)),
      speed,
    );
    particles.emitSparks(
      truck.getPosition().clone().addScaledVector(upVec, 0.9),
      launchDir.clone().negate(),
      upVec,
      8,
    );
    audio.playSmashSfx('traffic');
    truck.triggerWince(0.45);
    chaseCam.addShake(0.35);
  };

  const handleChopperSwat = (label: string, headline: string, dollars: number, scoreMult: number): void => {
    const chPos = chopper.getWorldPosition(new THREE.Vector3());
    const chUp = chPos.clone().normalize();
    chopper.swat(8.5);
    const { awarded, combo } = state.registerSmash(dollars, label, scoreMult);
    audio.playBuildingCollapse();
    audio.notifyMusicCollision('demolition', combo);
    particles.emitExplosion(chPos, chUp);
    particles.emitSparks(chPos, chUp, chUp, 20);
    breakableDebris.burst(chPos, chUp, 26, {
      palette: [0xf4f1e8, 0xd91e26, 0x1e2530, 0xfacc15],
      speedMin: 9,
      speedMax: 24,
      scaleMin: 0.35,
      scaleMax: 0.95,
    });
    highlightRecorder.recordEvent('chopper_swat', label);
    state.showBanner('CHOPPER SWATTED!');
    newsTicker.pushEvent('powerup', undefined, headline);
    priorityHeadlineHoldTimer = 3.2;
    juice.spawnPopup(
      chPos.clone().addScaledVector(chUp, 3.0),
      `+$${awarded.toLocaleString()} ${label}`,
      '#facc15',
    );
    chaseCam.addShake(1.65);
    impactFlash = 1.0;
    hitStopTimer = Math.max(hitStopTimer, 0.08);
    truck.triggerWince(1.0);
    triggerHaptic([85, 35, 110]);
  };

  const handleUtilityPoleSnap = (ev: { pos: THREE.Vector3; up: THREE.Vector3; dollars: number; label: string }, scoreMult: number): void => {
    const { awarded, combo } = state.registerSmash(ev.dollars, ev.label, scoreMult);
    audio.playGuardrailSplinter();
    audio.notifyMusicCollision('medium', combo);
    const arcOrigin = ev.pos.clone().addScaledVector(ev.up, 2.2);
    particles.emitSparks(arcOrigin, truck.getForward().negate(), ev.up, 12);
    particles.emitElectricArc(arcOrigin, ev.up, 16);
    duskPools.triggerLocalBlackout(ev.pos, 34, 3.8);
    breakableDebris.burst(ev.pos.clone().addScaledVector(ev.up, 2.6), ev.up, 12, {
      palette: [0x5f422b, 0x4f3623, 0x38bdf8, 0xfef08a],
      inheritVel: truck.getVelocity(),
    });
    highlightRecorder.recordEvent('pole_snap', ev.label);
    juice.spawnPopup(
      ev.pos.clone().addScaledVector(ev.up, 3.8),
      `+$${awarded.toLocaleString()} ${ev.label}`,
      '#38bdf8',
    );
    chaseCam.addShake(0.45);
    impactFlash = Math.max(impactFlash, 0.35);
    triggerHaptic(28);
  };

  const handlePropSmashEvent = (
    ev: import('./world/PropPhysicsPool').PropHitEvent,
    scoreMult: number,
  ): void => {
    const { awarded, combo } = state.registerSmash(ev.dollars, ev.label, scoreMult);
    audio.playSmashSfx(ev.kind);
    if (ev.dominoChain) {
      breakableDebris.burst(ev.position, ev.up, 6, {
        palette: [0xfacc15, 0xfb923c, 0x94a3b8],
        speedMin: 6,
        speedMax: 15,
      });
      highlightRecorder.recordEvent('domino', 'DOMINO CHAIN!');
      juice.spawnPopup(
        ev.position.clone().addScaledVector(ev.up, 3.0),
        `DOMINO! +$${awarded.toLocaleString()}`,
        '#facc15',
      );
      return;
    }
    if (ev.kind === 'sign' || ev.kind === 'bench' || ev.kind === 'stall' || ev.kind === 'mailbox') {
      breakableDebris.burst(ev.position, ev.up, ev.kind === 'sign' ? 10 : 5, {
        palette: ev.kind === 'sign' ? [0xfacc15, 0xd91e26, 0x64748b] : [0x7c5332, 0xf1ece1, 0x475569],
        inheritVel: truck.getVelocity(),
      });
    }
    if (ev.kind === 'gaspump') {
      gasPumpsExploded += 1;
      audio.notifyMusicCollision('heavy', combo);
      particles.emitExplosion(ev.position, ev.up);
      breakableDebris.burst(ev.position, ev.up, 14, {
        palette: [0xd92525, 0xfacc15, 0x1e293b],
      });
      highlightRecorder.recordEvent('gas_pump', 'GAS STATION BOOM!');
      juice.spawnPopup(
        ev.position.clone().addScaledVector(ev.up, 3.8),
        `BOOM! +$${awarded.toLocaleString()}`,
        '#ff5a12',
      );
      newsTicker.pushEvent('gaspump');
      chaseCam.addShake(1.25);
      impactFlash = 1.0;
      hitStopTimer = Math.max(hitStopTimer, 0.05);
      truck.triggerWince(1.0);
      triggerHaptic([70, 30, 70]);
      bystanders.scatterFrom(ev.position, 34);
      audio.playApology(state.getVocalTier(), false);

      setpieces?.notifyCanopyPumpExploded(ev.position, combo, scoreMult);
    } else if (ev.kind === 'hydrant') {
      audio.notifyMusicCollision('light', combo);
      particles.emitWaterGeyser(ev.position, ev.up);
      juice.spawnPopup(
        ev.position.clone().addScaledVector(ev.up, 2.8),
        `+$${awarded.toLocaleString()}`,
        '#38bdf8',
      );
      chaseCam.addShake(0.35);
      truck.triggerWince(0.45);
    } else {
      audio.notifyMusicCollision('light', combo);
      particles.emitSparks(ev.position, truck.getForward().negate(), ev.up, 5);
      juice.spawnPopup(
        ev.position.clone().addScaledVector(ev.up, 2.4),
        `+$${awarded.toLocaleString()}`,
        '#facc15',
      );
      chaseCam.addShake(0.2);
      impactFlash = Math.max(impactFlash, 0.22);
    }
  };

  setpieces = new SetpieceController({
    worldHandle,
    state,
    powerupManager,
    highlightRecorder,
    audio,
    newsTicker,
    juice,
    particles,
    chaseCam,
    truck,
    police,
    chopper,
    handleCruiserWreck,
    handleRampBackHit,
    setImpactFlash: (v) => {
      impactFlash = Math.max(impactFlash, v);
    },
    setHitStop: (v) => {
      hitStopTimer = Math.max(hitStopTimer, v);
    },
    holdPriorityHeadline: (sec) => {
      priorityHeadlineHoldTimer = Math.max(priorityHeadlineHoldTimer, sec);
    },
  });

  registerDebugBridge({
    state,
    renderer,
    roadReflector,
    chaseCam,
    duskPools,
    worldHandle,
    props,
    guardrails,
    bystanders,
    truck,
    police,
    chopper,
    rollingLogs,
    loggingTrailer,
    truckDamage,
    jobForms,
    highlightRecorder,
    missions,
    powerupManager,
    versionWatcher,
    input,
    audio,
    hud,
    modal,
    photoMode,
    setpieces,
    getGraphicsQuality: () => activeGraphicsQuality,
    applyGraphicsQuality,
    getBroadcastLook: () => activeBroadcastLook,
    applyBroadcastLook,
    setManualDamageOverride: (v) => {
      manualDamageOverride = v;
    },
    getPrevWantedStars: () => prevWantedStars,
    setPrevWantedStars: (v) => {
      prevWantedStars = v;
    },
    getPeakAirAlt: () => peakAirAlt,
    setPeakAirAlt: (v) => {
      peakAirAlt = v;
    },
    getLastReplayGifBytes: () => lastReplayGifBytes,
    setLastReplayGifBytes: (v) => {
      lastReplayGifBytes = v;
    },
    getReplayState: () => modal.getReplayState(),
    isReplayEncoding: () => isReplayEncoding,
    setImpactFlash: (v) => {
      impactFlash = Math.max(impactFlash, v);
    },
    triggerBusted,
    startNewRun,
    activatePowerup,
    handleToggleMute,
    handleChopperSwat,
    handleBuildingDestruction,
    handleTrailerDamage: (amount) => {
      if (!loggingTrailer.isAttached()) {
        return {
          shattered: false,
          hp: loggingTrailer.getHealth(),
          maxHp: loggingTrailer.getState().maxHp,
          attached: false,
        };
      }
      const shattered = loggingTrailer.applyDamage(amount);
      if (shattered) {
        triggerTrailerShatter(truck.getPosition().clone().normalize());
      } else {
        const jfState = jobForms.getState();
        const hintText =
          jobForms.isTimberBossActive() && loggingTrailer.isAttached()
            ? `TRAILER ${Math.round(loggingTrailer.getHealth())}% · WHIP`
            : jfState.progressHint;
        hud.setJobForm(jfState.def, jfState.activeTier, hintText);
      }
      const trSt = loggingTrailer.getState();
      return { shattered, hp: trSt.hp, maxHp: trSt.maxHp, attached: trSt.attached };
    },
    getPerfSnapshot: () => {
      const n = frameSampleCount;
      let sum = 0;
      const sorted: number[] = [];
      for (let k = 0; k < n; k++) {
        const v = frameSamples[k];
        sum += v;
        sorted.push(v);
      }
      sorted.sort((a, b) => a - b);
      const avg = n > 0 ? sum / n : 16.6;
      const p95 = n > 0 ? sorted[Math.min(n - 1, Math.floor(n * 0.95))] : 16.6;
      const info = renderer.renderer.info;
      return {
        fps: avg > 0 ? Math.round(1000 / avg) : 0,
        frameMsAvg: Number(avg.toFixed(2)),
        frameMsP95: Number(p95.toFixed(2)),
        drawCalls: lastTotalDrawCalls,
        mainDrawCalls: lastMainDrawCalls,
        facecamDrawCalls: lastFacecamDrawCalls,
        triangles: lastTriangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        policeCount: police.getActiveCount(),
        duskPoolDrawCalls: duskPools.getDrawCallCount(),
        perfTier: renderer.getPerformanceTier(),
      };
    },
  });

  // Fixed-timestep simulation + smooth 60fps render loop
  let prevMs = performance.now();
  let accumulator = 0;
  let elapsedSec = 0;
  const fixedDt = 1 / 60;
  const zeroVel = new THREE.Vector3();
  const tmpUpNow = new THREE.Vector3();
  const tmpRightNow = new THREE.Vector3();
  const tmpSkidPos = new THREE.Vector3();
  const tmpChopperPos = new THREE.Vector3();
  const tmpWheelPos = new THREE.Vector3();
  const tmpNegFwd = new THREE.Vector3();
  const tmpTrailerCenter = new THREE.Vector3();
  const tmpTrailerTail = new THREE.Vector3();
  const tmpTrailerFwd = new THREE.Vector3();
  const readyRepairPositions: THREE.Vector3[] = [];
  const noopTreeHit = () => {};

  const stepFixed = (dt: number) => {
    const snap = state.getSnapshot();

    if (input.consumePhotoToggle() && !modal.isAnyOpen() && snap.phase !== 'title') {
      photoMode.toggle();
    }
    if (photoMode.isActive()) {
      input.consumeApologize();
      input.consumeHorn();
      input.consumeCameraCycle();
      input.consumeRestart();
      input.consumeStartKey();
      return;
    }

    if (input.consumeCameraCycle()) {
      hud.setCameraLabel(chaseCam.cycleMode());
    }
    if (input.consumeMute()) {
      handleToggleMute();
    }
    if (input.consumeRestart() && snap.phase !== 'title' && !modal.isAnyOpen()) {
      void startNewRun();
      return;
    }

    if (snap.phase === 'title') {
      if (input.consumeStartKey() && !modal.isAnyOpen()) {
        input.consumeApologize();
        input.consumeHorn();
        void startNewRun();
        return;
      }
      input.consumeApologize();
      input.consumeHorn();
      newsTicker.setVisible(false);
      // Gently cruise the hero skull truck around the glowing Small Earth with 2 sheriff SUVs trailing behind!
      truck.update(dt, { throttle: 0.52, steer: 0.08, drift: false }, buildings, particles, 1.0);
      const titlePos = truck.getPosition();
      police.updateTitleDemo(dt, titlePos, truck.getForward());
      chopper.update(dt, titlePos, truck.getForward(), 0, false, elapsedSec);
      bystanders.update(dt, titlePos, elapsedSec);
      worldHandle.treeForest.update(dt, titlePos, zeroVel, truck.getAltitude(), noopTreeHit);
      worldHandle.buildingArchitect.update(dt, titlePos);
      props.updateVisibilityOnly(titlePos);
      worldHandle.updateAnimatedProps(elapsedSec);
      powerupSystem.update(dt, titlePos, 0);
      world.step();
      tmpUpNow.copy(titlePos).normalize();
      particles.updateSleet(dt, titlePos, tmpUpNow, truck.getForward());
      particles.update(dt, window.innerHeight * renderer.renderer.getPixelRatio());
      return;
    }

    const isBusted = snap.phase === 'busted';
    const drive = isBusted ? { throttle: 0, steer: 0, drift: false } : input.sampleDrive();
    if (hornCooldown > 0) hornCooldown = Math.max(0, hornCooldown - dt);
    if (!isBusted) {
      powerupManager.update(dt);
      missions.update(dt);
    }
    const scoreMult = powerupManager.getScoreMultiplier() * jobForms.getScoreMultiplier();
    const isInvincible = powerupManager.isInvincible();
    const apologyRadiusScale =
      powerupManager.getApologyRadiusScale() * jobForms.getApologyRadiusMultiplier();
    const fuelRunnerActive = jobForms.hasFuelFlameBoost();

    // Auto-pulse shockwave while MEGA APOLOGY!! is active
    if (!isBusted && powerupManager.consumeAutoPulse()) {
      const apPos = truck.getPosition();
      const apUp = apPos.clone().normalize();
      const blueAfterburner = jobForms.hasBlueAfterburner();
      const blastColor = blueAfterburner
        ? 0x38bdf8
        : fuelRunnerActive
          ? 0xff7a12
          : truck.getVariant() === 'pit-viper'
            ? 0xff2bd6
            : 0x39ff14;
      const blastRadius = 26 * apologyRadiusScale;
      truck.triggerApologyVisual(apologyRadiusScale, blastColor);
      particles.emitApologyWave(apPos, apUp, blastRadius, blastColor);
      audio.playShockwaveSfx();
      bystanders.scatterFrom(apPos, 32 * apologyRadiusScale);
      const secondaryOrigin = loggingTrailer.isAttached()
        ? loggingTrailer.getCenterPosition(tmpTrailerCenter)
        : undefined;
      const { pushed, spikeDisarmed } = police.applyApologyShockwave(
        apPos,
        blastRadius,
        fuelRunnerActive,
        secondaryOrigin,
        particles,
      );
      if (pushed > 0) {
        chaseCam.addShake(0.38);
        recordMissionEvent('apology_blast', pushed);
        highlightRecorder.recordEvent('apology_blast', 'SORRY BLAST!');
      }
      recentApologyBurstTimer = 0.45;
      for (let s = 0; s < spikeDisarmed; s++) {
        state.registerSpikeDisarmed(scoreMult);
      }
      juice.spawnPopup(apPos.clone().addScaledVector(apUp, 4.3), 'AUTO SORRY PULSE!', '#39ff14');
    }

    // Handle KeyH Air Horn / Chopper Rev + Wolf Howl
    if (!isBusted && input.consumeHorn() && hornCooldown <= 0) {
      hornCooldown = 0.55;
      const hornPos = truck.getPosition();
      const hornUp = hornPos.clone().normalize();
      const isPack = truck.getVariant() === 'the-pack';
      state.registerHorn();
      if (isPack) {
        audio.playChopperRevHowl();
        truck.triggerBackfire(particles);
      } else {
        audio.playAirHorn();
      }
      triggerHaptic(22);
      truck.triggerHornBounce();
      bystanders.scatterFrom(hornPos, 38);
      police.applyHornStartle(hornPos, 11);
      newsTicker.pushEvent('horn', state.getSnapshot().hornHonks);
      juice.spawnPopup(
        hornPos.clone().addScaledVector(hornUp, 4.0),
        isPack ? 'AROOOOO!!' : 'HONK!!',
        isPack ? '#ff8800' : '#facc15',
      );
    }

    // Handle KeyJ cycle unlocked Job Form rig kits
    if (!isBusted && input.consumeJobFormCycle()) {
      const prevForm = jobForms.getActiveForm();
      const nextSt = jobForms.cycleUnlockedForm();
      if (nextSt.activeForm !== prevForm) {
        truck.setJobForm(nextSt.activeForm, nextSt.activeTier);
        state.setComboWindowMultiplier(jobForms.getComboWindowMultiplier());
        loggingTrailer.setAttached(
          jobForms.hasLoggingTrailer(),
          truck.getPosition(),
          truck.getForward(),
          truck.getAltitude(),
        );
        const hintText =
          jobForms.isTimberBossActive() && loggingTrailer.isAttached()
            ? `TRAILER ${Math.round(loggingTrailer.getHealth())}% · WHIP`
            : nextSt.progressHint;
        hud.setJobForm(nextSt.def, nextSt.activeTier, hintText);
        audio.playModShopTransform();
        const fPos = truck.getPosition();
        const fUp = fPos.clone().normalize();
        particles.emitSparks(fPos.clone().addScaledVector(fUp, 1.8), fUp, fUp, 14);
        state.showBanner(`${nextSt.def.name}`);
      }
    }

    // Handle SPACE / Touch "I'M SORRRY!" button
    if (!isBusted && input.consumeApologize()) {
      const res = state.triggerApology(powerupManager.getApologyCooldownScale());
      const apPos = truck.getPosition();
      const apUp = apPos.clone().normalize();
      const blueAfterburner = jobForms.hasBlueAfterburner();
      const rigFlavor = getRigFlavor(truck.getVariant());
      audio.playApology(res.tier, true);
      if (res.politeBonus > 0) {
        juice.spawnPopup(
          apPos.clone().addScaledVector(apUp, 4.4),
          `+$${res.politeBonus.toLocaleString()} POLITE!`,
          '#4ade80',
        );
      } else {
        const pool = rigFlavor.sorryPopupPool;
        const text = pool[Math.floor(Math.random() * pool.length)] ?? "I'M SORRRY!";
        juice.spawnPopup(
          apPos.clone().addScaledVector(apUp, 4.2),
          text,
          truck.getVariant() === 'the-pack' ? '#ff9900' : '#f7f3e3',
        );
      }
      if (res.shockwaveFired) {
        const blastColor = blueAfterburner
          ? 0x38bdf8
          : fuelRunnerActive
            ? 0xff7a12
            : truck.getVariant() === 'pit-viper'
              ? 0xff2bd6
              : 0x39ff14;
        const blastRadius = 26 * apologyRadiusScale;
        truck.triggerApologyVisual(apologyRadiusScale, blastColor);
        truck.triggerBackfire(particles, fuelRunnerActive, blueAfterburner);
        particles.emitApologyWave(apPos, apUp, blastRadius, blastColor);
        juice.triggerBoostLines(1.0);
        audio.playShockwaveSfx();
        recentApologyBurstTimer = 0.45;
        if (blueAfterburner) {
          particles.emitElectricArc(apPos.clone().addScaledVector(apUp, 1.8), apUp, 24);
        }
        const witnesses = bystanders.reactToApology(apPos, 32 * apologyRadiusScale);
        if (witnesses > 0) {
          const witnessBonus = state.registerBonus(witnesses * 500, 'POLITE WITNESS');
          juice.spawnPopup(
            apPos.clone().addScaledVector(apUp, 5.4),
            `+$${witnessBonus.toLocaleString()} POLITE WITNESS!`,
            '#a3e635',
          );
        } else {
          bystanders.scatterFrom(apPos, 32 * apologyRadiusScale);
        }
        const secondaryOrigin = loggingTrailer.isAttached()
          ? loggingTrailer.getCenterPosition(tmpTrailerCenter)
          : undefined;
        const { pushed, spikeDisarmed } = police.applyApologyShockwave(
          apPos,
          blastRadius,
          fuelRunnerActive,
          secondaryOrigin,
          particles,
        );
        if (res.politeBonus > 0) {
          juice.spawnPopup(
            apPos.clone().addScaledVector(apUp, 4.4),
            `+$${res.politeBonus.toLocaleString()} POLITE!`,
            '#4ade80',
          );
        } else if (pushed > 0) {
          juice.spawnPopup(
            apPos.clone().addScaledVector(apUp, 4.2),
            `SORRY BLAST! x${pushed}`,
            blueAfterburner ? '#7dd3fc' : fuelRunnerActive ? '#fb923c' : '#f7f3e3',
          );
        } else {
          juice.spawnPopup(apPos.clone().addScaledVector(apUp, 4.2), "I'M SORRRY!", '#f7f3e3');
        }
        if (pushed > 0) {
          chaseCam.addShake(0.48);
          impactFlash = Math.max(impactFlash, 0.55);
          recordMissionEvent('apology_blast', pushed);
        }
        for (let s = 0; s < spikeDisarmed; s++) {
          state.registerSpikeDisarmed(scoreMult);
        }
      } else {
        // Cooldown yell only: honest visual feedback (no fake shockwave ring when pushback is recharging).
        truck.triggerHornBounce();
        if (res.politeBonus > 0) {
          juice.spawnPopup(
            apPos.clone().addScaledVector(apUp, 4.4),
            `+$${res.politeBonus.toLocaleString()} POLITE!`,
            '#4ade80',
          );
        } else {
          juice.spawnPopup(apPos.clone().addScaledVector(apUp, 4.0), 'SORRY! (RECHARGING)', '#cbd5e1');
        }
      }
    }

    if (recentApologyBurstTimer > 0) {
      recentApologyBurstTimer = Math.max(0, recentApologyBurstTimer - dt);
    }
    const prevAlt = truck.getAltitude();
    if (prevAlt > 0.25 && !isBusted) {
      airborneTimer += dt;
      peakAirAlt = Math.max(peakAirAlt, prevAlt);
    } else if (prevAlt <= 0.25) {
      airborneTimer = 0;
    }
    const stuntRes = isBusted
      ? { visualSpinYawRad: 0, landingTrick: null, spinRateRad: 0 }
      : stuntTracker.update(dt, {
          airborne: prevAlt > 0.25,
          steer: drive.steer,
          drift: drive.drift,
          airTime: airborneTimer,
        });

    const repairEvents = truckDamage.update(dt);
    if (repairEvents.poppedWheels.length > 0) {
      const wp = new THREE.Vector3();
      const curPos = truck.getPosition();
      const curUp = curPos.clone().normalize();
      for (const wid of repairEvents.poppedWheels) {
        if (truck.getWheelWorldPosition(wid, wp)) {
          particles.emitExhaustSmoke(wp, curUp, false);
        }
      }
    }
    if (repairEvents.snappedLens) {
      state.showBanner('FRESH RUBBER & SHADES!');
    }
    if (!manualDamageOverride) {
      truckDamage.syncFromHealth(snap.health / 100, isBusted);
    }
    const dmgSnapNow = truckDamage.getSnapshot();

    const prePos = truck.getPosition().normalize();
    const onGrass = !sampleRoadAtUnit(prePos.x, prePos.y, prePos.z).onRoad;
    const { isDrifting, bareRims, landedBigAir, wheelieCallout, clibbinsTriggered } = truck.update(
      dt,
      drive,
      buildings,
      particles,
      snap.health / 100,
      ({ collider, buildingId, hitPos, tangentPush, impactSpeed }) => {
        let destroyed = false;
        const boostedImpactSpeed = impactSpeed * jobForms.getBuildingImpactBoost();
        const hitDir = truck.getVelocity().lengthSq() > 4 ? truck.getVelocity() : tangentPush.clone().negate();
        const tPosNow = truck.getPosition();
        const tUpNow = tPosNow.clone().normalize();
        const tFwdNow = truck.getForward();
        const tRightNow = new THREE.Vector3().crossVectors(tFwdNow, tUpNow).normalize();
        const hitRel = hitPos.clone().sub(tPosNow);
        const dirRes = truckDamage.applyDirectionalImpact(
          hitRel.dot(tRightNow),
          hitRel.dot(tFwdNow),
          Math.min(1, impactSpeed / 22),
          state.getSnapshot().health / 100,
        );
        if (dirRes.newlyBlownWheels.length > 0) {
          audio.playTireBlowout();
          const wp = new THREE.Vector3();
          for (const wid of dirRes.newlyBlownWheels) {
            if (truck.getWheelWorldPosition(wid, wp)) {
              particles.emitSparks(wp, tFwdNow.clone().negate(), tUpNow, 10);
            }
          }
        }
        if (dirRes.callout) {
          state.showBanner(dirRes.callout);
        }
        if (collider.landmarkKind === 'water_tower') {
          destroyed = setpieces?.triggerWaterTowerImpact(boostedImpactSpeed, hitDir, scoreMult, isInvincible) ?? false;
        } else if (collider.landmarkKind === 'bridge_pier') {
          destroyed = setpieces?.triggerBridgeGantryImpact(
            collider.landmarkId ?? 0,
            boostedImpactSpeed,
            hitDir,
            scoreMult,
            isInvincible,
          ) ?? false;
        } else if (collider.landmarkKind === 'lighthouse') {
          destroyed = setpieces?.triggerLighthouseImpact(boostedImpactSpeed, hitDir, scoreMult, isInvincible) ?? false;
        } else if (collider.landmarkKind === 'silo') {
          destroyed = setpieces?.triggerSiloImpact(
            collider.landmarkId ?? 0,
            boostedImpactSpeed,
            hitDir,
            scoreMult,
            isInvincible,
          ) ?? false;
        } else if (collider.landmarkKind === 'billboard') {
          destroyed = setpieces?.triggerBillboardImpact(
            collider.landmarkId ?? 0,
            boostedImpactSpeed,
            hitDir,
            scoreMult,
            isInvincible,
          ) ?? false;
        } else if (collider.landmarkKind === 'container_stack') {
          destroyed = setpieces?.triggerContainerStackImpact(
            collider.landmarkId ?? 0,
            boostedImpactSpeed,
            hitDir,
            scoreMult,
            isInvincible,
          ) ?? false;
        } else if (buildingId !== undefined) {
          const ev = worldHandle.buildingArchitect.registerImpact(
            buildingId,
            hitPos,
            tangentPush,
            boostedImpactSpeed,
          );
          if (ev) {
            destroyed = true;
            handleBuildingDestruction(ev, boostedImpactSpeed, scoreMult);
          }
        }
        if (!destroyed) {
          chaseCam.addShake(Math.min(1.0, impactSpeed / 22) * jobForms.getBuildingRecoilScale());
          impactFlash = Math.max(impactFlash, Math.min(1.0, impactSpeed / 24));
          truck.triggerWince(Math.min(1.0, impactSpeed / 18));
          audio.playSmashSfx('building');
          triggerHaptic(28);
        }
        if (!isInvincible) {
          const bustedNow = state.applyDamage(
            impactSpeed * 0.45 * jobForms.getBuildingDamageTakenScale(),
          );
          if (bustedNow) triggerBusted();
        }
      },
      stuntRes.visualSpinYawRad,
      {
        speedMultiplier: powerupManager.getSpeedMultiplier(),
        turboEspresso: powerupManager.hasTurboEspresso(),
        chromeInvincible: isInvincible,
        damageState: dmgSnapNow,
      },
      onGrass,
    );

    const truckPos = truck.getPosition();
    const truckFwd = truck.getForward();
    const truckVel = truck.getVelocity();
    const truckAlt = truck.getAltitude();
    const upNow = tmpUpNow.copy(truckPos).normalize();

    if (!isBusted && wheelieCallout) {
      const flavor = getRigFlavor(truck.getVariant());
      juice.spawnPopup(truckPos.clone().addScaledVector(upNow, 4.4), flavor.wheeliePopup, '#ff9900');
    }
    if (!isBusted && clibbinsTriggered) {
      const flavor = getRigFlavor(truck.getVariant());
      const clibText =
        flavor.clibbinsPopupPool[Math.floor(Math.random() * flavor.clibbinsPopupPool.length)] ??
        'GRASS CLIBBINS!!';
      juice.spawnPopup(truckPos.clone().addScaledVector(upNow, 4.2), clibText, '#84cc16');
    }

    if (!isBusted && bareRims && !prevBareRims) {
      audio.playTireBlowout();
      audio.notifyMusicCollision('heavy', state.getSnapshot().combo);
      highlightRecorder.recordEvent('blowout', 'TIRE BLOWOUT!');
      juice.spawnPopup(truckPos.clone().addScaledVector(upNow, 3.8), 'BLOWOUT!!', '#ef4444');
    }
    prevBareRims = bareRims;

    if (!isBusted) {
      // Pillar 3A: Midair chopper low swoop, direct/shockwave swat, and rooftop shearing!
      if (truckAlt >= 1.5) {
        chopper.notifyPlayerAirborne(truckAlt);
        const swatRes = evaluateChopperSwat({
          truckPos,
          truckAlt,
          chopperPos: chopper.getWorldPosition(tmpChopperPos),
          chopperActive: chopper.isActive(),
          chopperSwatted: chopper.isSwatted(),
          apologyBurstActive: recentApologyBurstTimer > 0,
        });
        if (swatRes.swatted) {
          handleChopperSwat(swatRes.label, swatRes.headline, swatRes.dollars, scoreMult);
        }
      }
      if (truckAlt >= 2.2) {
        const shearHit = evaluateRooftopShear({
          truckPos,
          truckForward: truckFwd,
          truckAlt,
          buildings,
          recentShearIds,
        });
        if (shearHit) {
          recentShearIds.add(shearHit.buildingId);
          const ev = worldHandle.buildingArchitect.registerImpact(
            shearHit.buildingId,
            shearHit.hitPos,
            shearHit.tangentPush,
            26,
          );
          if (ev) {
            handleBuildingDestruction(ev, 26, scoreMult);
          }
          const bonus = state.registerBonus(shearHit.dollars * scoreMult, shearHit.label);
          // Distinct galvanized HVAC box panels + brushed dish/copper/warning vent hardware bursts
          breakableDebris.burst(shearHit.hitPos, upNow, 10, {
            palette: [0x94a3b8, 0xb8c4d0, 0x64748b, 0x334155],
            speedMin: 7,
            speedMax: 16,
            scaleMin: 0.38,
            scaleMax: 0.88,
            lifeMin: 1.7,
            lifeMax: 2.6,
            inheritVel: truckVel,
          });
          breakableDebris.burst(shearHit.hitPos, upNow, 10, {
            palette: [0xe2e8f0, 0xc87533, 0xd97706, 0xfacc15],
            speedMin: 12,
            speedMax: 25,
            scaleMin: 0.20,
            scaleMax: 0.54,
            lifeMin: 1.4,
            lifeMax: 2.2,
            inheritVel: truckVel,
          });
          particles.emitSparks(shearHit.hitPos, truckFwd.clone().negate(), upNow, 16);
          impactFlash = Math.max(impactFlash, 0.58);
          highlightRecorder.recordEvent('rooftop_shear', shearHit.label);
          juice.spawnPopup(
            shearHit.hitPos.clone().addScaledVector(upNow, 2.5),
            `+$${bonus.toLocaleString()} ${shearHit.label}`,
            '#facc15',
          );
          chaseCam.addShake(0.65);
        }
      }
      // Drift rear tire wear + TIMBER HAULER rolling log drops!
      const driftBlown = truckDamage.updateDriftWear(
        dt,
        isDrifting,
        truck.getSpeed(),
        state.getSnapshot().health / 100,
      );
      if (driftBlown.length > 0) {
        audio.playTireBlowout();
        tmpNegFwd.copy(truckFwd).negate();
        for (const wid of driftBlown) {
          if (truck.getWheelWorldPosition(wid, tmpWheelPos)) {
            particles.emitSparks(tmpWheelPos, tmpNegFwd, upNow, 12);
          }
        }
        state.showBanner('REAR TIRE SHREDDED!');
      }
      if (
        isDrifting &&
        jobForms.hasLogDropPerk() &&
        !loggingTrailer.isAttached() &&
        truck.getSpeed() > 11.0 &&
        truckAlt < 0.8
      ) {
        if (rollingLogs.dropLog(truckPos, truckFwd, truckVel)) {
          audio.playLogDrop();
          juice.spawnPopup(
            truckPos.clone().addScaledVector(upNow, 3.6),
            'LOG OUT!!',
            '#4ade80',
          );
        }
      }

      // Roadside glowing 3D powerups
      const pickedPowerups = powerupSystem.update(
        dt,
        truckPos,
        3.2 * powerupManager.getPickupRadiusMultiplier(),
      );
      for (const pType of pickedPowerups) {
        activatePowerup(pType);
      }

      let airStuntRecorded = false;
      if (stuntRes.landingTrick) {
        const tr = stuntRes.landingTrick;
        const awarded = state.registerBonus(tr.dollars * scoreMult, tr.label);
        audio.notifyMusicCollision('landing', state.getSnapshot().combo);
        highlightRecorder.recordEvent('stunt', tr.label);
        juice.spawnPopup(
          truckPos.clone().addScaledVector(upNow, 4.5),
          `${tr.label} +$${awarded.toLocaleString()}`,
          '#39ff14',
        );
        newsTicker.pushEvent('stunt', undefined, `${tr.label} LANDED!`);
        triggerHaptic([40, 25, 65]);
        recordMissionEvent('air_stunt', 1);
        airStuntRecorded = true;
      }
      if (landedBigAir || (prevAlt > 0.25 && truckAlt <= 0.05 && peakAirAlt >= 2.8)) {
        const slamRes = evaluateAirSlam({ landedBigAir, peakAirAlt });
        if (slamRes.triggered) {
          const slamPolice = police.applyAirSlam(
            truckPos,
            slamRes.radiusM * 0.72,
            slamRes.radiusM,
            particles,
          );
          for (const wreck of slamPolice.wrecked) {
            handleCruiserWreck(wreck, scoreMult);
          }
          for (let s = 0; s < slamPolice.spikeDisarmed; s++) {
            state.registerSpikeDisarmed(scoreMult);
          }
          props.triggerBlast(truckPos, slamRes.radiusM, 24, (ev) =>
            handlePropSmashEvent(ev, scoreMult),
          );
          worldHandle.utilityPoles.triggerBlast(truckPos, slamRes.radiusM, (ev) =>
            handleUtilityPoleSnap(ev, scoreMult),
          );
          breakableDebris.burst(truckPos, upNow, 18, {
            palette: [0x94a3b8, 0xfacc15, 0xd9d2c5, 0x334155],
            speedMin: 10,
            speedMax: 24,
          });
          highlightRecorder.recordEvent('air_slam', slamRes.label);
          juice.spawnPopup(
            truckPos.clone().addScaledVector(upNow, 5.2),
            slamRes.label,
            '#fb923c',
          );
          chaseCam.addShake(1.25);
          impactFlash = Math.max(impactFlash, 0.75);
        }
        peakAirAlt = 0;
      }
      if (landedBigAir) {
        const airBonus = state.registerBigAir(scoreMult);
        chaseCam.addShake(0.5);
        audio.playSmashSfx('traffic');
        if (!airStuntRecorded) audio.notifyMusicCollision('landing', state.getSnapshot().combo);
        highlightRecorder.recordEvent('big_air', 'BIG AIR!!');
        triggerHaptic(30);
        juice.spawnPopup(truckPos.clone().addScaledVector(upNow, 3.8), `BIG AIR! +$${airBonus.toLocaleString()}`, '#facc15');
        newsTicker.pushEvent('bigair', state.getSnapshot().bigAirCount);
        particles.emitSparks(truckPos.clone(), truckFwd.clone().negate(), upNow, 10);
        if (!airStuntRecorded) recordMissionEvent('air_stunt', 1);
      }

      // Stamp dual rubber/ember skid marks while drifting or riding bare steel rims on the ground
      if (truckAlt < 0.25 && (isDrifting || bareRims) && truck.getSpeed() > 8.0) {
        skidTimer += dt;
        if (skidTimer >= 0.045) {
          skidTimer = 0;
          tmpRightNow.crossVectors(truckFwd, upNow).normalize();
          tmpSkidPos.copy(truckPos).addScaledVector(tmpRightNow, -1.05);
          skidMarks.stamp(tmpSkidPos, truckFwd, bareRims);
          tmpSkidPos.copy(truckPos).addScaledVector(tmpRightNow, 1.05);
          skidMarks.stamp(tmpSkidPos, truckFwd, bareRims);
        }
      }

      // Drive-thru Tire Swap / Repair Bays (+35% health & fresh rubber!)
      for (const bay of worldHandle.repairBays) {
        if (bay.cooldown > 0) {
          bay.cooldown = Math.max(0, bay.cooldown - dt);
        } else if (truckAlt < 2.2 && bay.pos.distanceToSquared(truckPos) < 5.0 * 5.0) {
          bay.cooldown = 55.0;
          manualDamageOverride = false;
          state.repairRig(20);
          truckDamage.startPitStopRepair(true);
          if (loggingTrailer.isAttached()) loggingTrailer.repairFull();
          particles.emitRepairBurst(bay.pos, bay.pos.clone().normalize());
          audio.playPitStopWrench();
          audio.playRepairChime();
          juice.spawnPopup(
            bay.pos.clone().addScaledVector(bay.pos.clone().normalize(), 3.4),
            'FRESH RUBBER!',
            '#2dd4bf',
          );
          newsTicker.pushEvent('repair');
        }
      }

      // Directional one-way Stunt Jump Ramps (launch from low lip, solid bounce from high back wall)
      for (const ramp of worldHandle.ramps) {
        if (ramp.cooldown > 0) {
          ramp.cooldown = Math.max(0, ramp.cooldown - dt);
          continue;
        }
        const evalRes = evaluateDirectionalRamp({
          truckPos,
          truckVel,
          truckAlt,
          rampPos: ramp.pos,
          rampForward: ramp.forward,
          rampRight: ramp.right,
          halfWidth: 2.8,
          halfLength: 4.1,
          minSpeed: 13.0,
          maxAlt: 1.3,
        });
        if (evalRes.kind === 'launch') {
          ramp.cooldown = 2.0;
          truck.launchJump(Math.min(16, evalRes.speed * 0.48));
          audio.playShockwaveSfx();
          juice.triggerBoostLines(0.75);
        } else if (evalRes.kind === 'back_hit') {
          ramp.cooldown = 0.6;
          handleRampBackHit(ramp.forward, evalRes.speed, upNow);
        }
      }

      setpieces?.updateRamps(dt, truckPos, truckVel, truckAlt, upNow, scoreMult);

      // 1. Destructible props (with domino chains) + smashable wooden utility poles
      props.update(dt, truckPos, truckVel, 2.75 * powerupManager.getPickupRadiusMultiplier(), (ev) =>
        handlePropSmashEvent(ev, scoreMult),
      );
      worldHandle.utilityPoles.update(dt, truckPos, truckVel, truckAlt, (ev) =>
        handleUtilityPoleSnap(ev, scoreMult),
      );

      // 2. Civilian traffic collisions
      const trafficHits = traffic.update(dt, truckPos, truckVel, particles);
      for (const th of trafficHits) {
        const { awarded, combo } = state.registerSmash(th.dollars, th.label, scoreMult);
        audio.playSmashSfx('traffic');
        audio.notifyMusicCollision('medium', combo);
        audio.playApology(state.getVocalTier(), false);
        juice.spawnPopup(
          th.pos.clone().addScaledVector(th.up, 2.8),
          `+$${awarded.toLocaleString()}`,
          '#facc15',
        );
        chaseCam.addShake(0.65);
        impactFlash = Math.max(impactFlash, 0.55);
        truck.triggerWince(0.65);
        recordMissionEvent('smash_cars', 1);
      }

      // 2b. Splintering wooden/steel highway guardrails
      const guardrailHits = guardrails.update(dt, truckPos, truck.getSpeed());
      for (const gh of guardrailHits) {
        const { awarded, combo } = state.registerSmash(gh.dollars, gh.label, scoreMult);
        audio.playGuardrailSplinter();
        audio.notifyMusicCollision('light', combo);
        particles.emitSparks(gh.pos, truckFwd.clone().negate(), gh.up, 6);
        particles.emitExhaustSmoke(gh.pos, gh.up, false);
        juice.spawnPopup(
          gh.pos.clone().addScaledVector(gh.up, 2.5),
          `+$${awarded.toLocaleString()} ${gh.label}`,
          '#facc15',
        );
        chaseCam.addShake(0.24);
        triggerHaptic(18);
        recordMissionEvent('shred_guardrails', 1);
      }

      // 2c. Smashable 3-species Tree Forest (TIMBER felling + low-speed trunk bump)
      const treeRes = worldHandle.treeForest.update(dt, truckPos, truckVel, truckAlt, (ev) => {
        if (ev.felled) {
          const { awarded, combo } = state.registerSmash(ev.dollars, ev.label, scoreMult);
          state.registerTreeFelled();
          audio.playSmashSfx('tree');
          audio.notifyMusicCollision('medium', combo);
          triggerHaptic(20);
          juice.spawnPopup(
            ev.pos.clone().addScaledVector(ev.up, 3.2),
            `TIMBER!! +$${awarded.toLocaleString()}`,
            '#4ade80',
          );
          newsTicker.pushEvent('tree', state.getSnapshot().treesFelled);
          recordMissionEvent('fell_trees', 1);
          truck.triggerWince(0.62);
          chaseCam.addShake(0.45);
          impactFlash = Math.max(impactFlash, 0.35);
        } else {
          truck.triggerWince(0.35);
          chaseCam.addShake(0.18);
        }
      });
      if (treeRes.pushOut) {
        truck.applyTreePush(treeRes.pushOut, treeRes.slowImpactSpeed);
      }
    } else {
      guardrails.update(dt, truckPos, 0);
      worldHandle.treeForest.update(dt, truckPos, zeroVel, truckAlt, noopTreeHit);
    }

    // Tick building cooldowns, rubble debris physics & visibility culling every step
    worldHandle.buildingArchitect.update(dt, truckPos);

    // 3. 1-to-5-star Police Director + Spike Strips + Near-Miss + CH.04 News Chopper
    const policeRes = police.update(
      dt,
      truckPos,
      truckFwd,
      truckVel,
      state.getWantedStars(),
      isBusted,
      particles,
      truckAlt,
      isInvincible,
      buildings,
    );

    if (!isBusted) {
      if (policeRes.spikeStripHit) {
        const spRes = truckDamage.applySpikeStripHit(state.getSnapshot().health / 100);
        audio.playTireBlowout();
        const wp = new THREE.Vector3();
        for (const wid of spRes.newlyBlownWheels) {
          if (truck.getWheelWorldPosition(wid, wp)) {
            particles.emitSparks(wp, truckFwd.clone().negate(), upNow, 14);
          }
        }
        if (spRes.callout) state.showBanner(spRes.callout);
        truck.triggerWince(1.0);
        chaseCam.addShake(0.95);
        impactFlash = 0.9;
        audio.playSmashSfx('building');
      }
      for (let sc = 0; sc < policeRes.spikeStripsCrushed; sc++) {
        const crushedBonus = state.registerBonus(2500 * scoreMult, 'SPIKE CRUSHED!');
        chaseCam.addShake(0.4);
        audio.playSmashSfx('traffic');
        triggerHaptic(32);
        juice.spawnPopup(
          truckPos.clone().addScaledVector(upNow, 3.6),
          `+$${crushedBonus.toLocaleString()} SPIKE CRUSHED!`,
          '#facc15',
        );
      }
      for (let m = 0; m < policeRes.nearMissCount; m++) {
        const nmBonus = state.registerNearMiss(scoreMult);
        audio.playNearMissWhoosh();
        juice.spawnPopup(truckPos.clone().addScaledVector(upNow, 3.2), `NEAR MISS! +$${nmBonus.toLocaleString()}`, '#38bdf8');
      }
      for (const hit of policeRes.cruisersSmashed) {
        const { awarded, combo } = state.registerSmash(hit.dollars, hit.label, scoreMult);
        audio.playSmashSfx('cruiser');
        audio.notifyMusicCollision('medium', combo);
        triggerHaptic(40);
        audio.playApology(state.getVocalTier(), false);
        juice.spawnPopup(
          hit.pos.clone().addScaledVector(hit.up, 3.0),
          `+$${awarded.toLocaleString()}`,
          '#38bdf8',
        );
        newsTicker.pushEvent('cruiser');
        chaseCam.addShake(0.8);
        impactFlash = Math.max(impactFlash, 0.7);
        hitStopTimer = Math.max(hitStopTimer, 0.038);
        truck.triggerWince(0.8);
      }
      for (const wreck of policeRes.cruisersDestroyed) {
        handleCruiserWreck(wreck, scoreMult);
      }
      if (policeRes.shoveToPlayer.lengthSq() > 0.01) {
        truck.applyExternalShove(policeRes.shoveToPlayer, policeRes.shoveToPlayer.length());
      }
      let bustedNow = false;
      if (!isInvincible && policeRes.damageToPlayer > 0) {
        truck.triggerWince(Math.min(1, policeRes.damageToPlayer / 8));
        bustedNow = state.applyDamage(policeRes.damageToPlayer);
      }
      if (!bustedNow) {
        bustedNow = state.update(dt, truck.getSpeed(), policeRes.nearbyWithin11m);
      }
      if (bustedNow) {
        triggerBusted();
      }
    }

    if (priorityHeadlineHoldTimer > 0) {
      priorityHeadlineHoldTimer = Math.max(0, priorityHeadlineHoldTimer - dt);
    }
    const starsNow = state.getWantedStars();
    if (!isBusted && starsNow > prevWantedStars) {
      audio.playRadioSquelch();
      if (starsNow === 5) {
        state.showBanner('5-STAR PURSUIT!');
      }
      if (priorityHeadlineHoldTimer <= 0) {
        newsTicker.pushEvent('star', starsNow);
      }
      juice.spawnPopup(
        truckPos.clone().addScaledVector(upNow, 4.9),
        `${'★'.repeat(starsNow)} WANTED!`,
        '#ff2d43',
      );
    }
    prevWantedStars = starsNow;

    if (!isBusted && !newRecordAnnounced && initialBestScore > 0) {
      if (state.getSnapshot().apologiesOwed > initialBestScore) {
        newRecordAnnounced = true;
        state.showBanner('NEW RECORD!');
        audio.playMissionComplete();
      }
    }

    chopper.update(dt, truckPos, truckFwd, starsNow, isBusted, elapsedSec);

    // Step articulated TIMBER BOSS logging trailer, solid shield hits, drift whip wrecks & heavy log shedding
    if (loggingTrailer.isAttached() && !isBusted) {
      const trState = loggingTrailer.update(
        dt,
        truckPos,
        truckFwd,
        truckVel,
        truckAlt,
        isDrifting,
        drive.steer,
      );
      loggingTrailer.getCenterPosition(tmpTrailerCenter);
      loggingTrailer.getTailPosition(tmpTrailerTail);
      const { wrecked: whipWrecks, trailerDamage } = police.resolveTrailerContact(
        tmpTrailerCenter,
        tmpTrailerTail,
        trState.whipIntensity01,
        isInvincible,
        particles,
      );
      for (const wreck of whipWrecks) {
        highlightRecorder.recordEvent('trailer_whip', wreck.label);
        handleCruiserWreck(wreck, scoreMult);
      }
      if (trailerDamage > 0) {
        const shattered = loggingTrailer.applyDamage(trailerDamage);
        if (shattered) {
          triggerTrailerShatter(upNow);
        } else {
          chaseCam.addShake(0.18);
        }
      }
      if (loggingTrailer.isAttached() && loggingTrailer.getHealth01() < 0.5) {
        trailerSmokeTimer += dt;
        if (trailerSmokeTimer >= 0.35) {
          trailerSmokeTimer = 0;
          particles.emitExhaustSmoke(tmpTrailerCenter.clone().addScaledVector(upNow, 1.4), upNow, true);
        }
      } else {
        trailerSmokeTimer = 0;
      }
      if (
        loggingTrailer.isAttached() &&
        trState.whipIntensity01 >= 0.25 &&
        isDrifting &&
        truck.getSpeed() > 12.0 &&
        truckAlt < 0.8
      ) {
        loggingTrailer.getForward(tmpTrailerFwd);
        if (rollingLogs.dropLogFromPoint(tmpTrailerTail, tmpTrailerFwd, truckVel, false, 1.22)) {
          audio.playLogDrop();
          juice.spawnPopup(
            tmpTrailerTail.clone().addScaledVector(upNow, 3.2),
            'TIMBER WHIP!!',
            '#ef4444',
          );
        }
      }
    }

    // Step rolling timber logs dropped by TIMBER HAULER / TIMBER BOSS & wreck struck cruisers!
    rollingLogs.update(dt, (logPos) => {
      const logWrecks = police.applyLogImpact(logPos, LOG_HIT_RADIUS_M, particles);
      for (const wreck of logWrecks) {
        handleCruiserWreck(wreck, scoreMult);
      }
      return logWrecks.length > 0;
    });

    // Evaluate activity-driven mid-run Job Form unlocks & Tier-2 evolutions
    if (!isBusted) {
      const snapCheck = state.getSnapshot();
      const canopyCollapsedNow = Boolean(setpieces?.canopyCollapse.getState().phase === 'collapsed');
      const unlockEv = jobForms.evaluateUnlocks({
        treesFelled: snapCheck.treesFelled,
        buildingsSmashed: snapCheck.buildingsSmashed,
        canopyCollapsed: canopyCollapsedNow,
        canopiesCollapsed: canopyCollapsedNow ? 1 : 0,
        gasPumpsExploded,
        chopperDazzled: chopper.isDazzled() || chopper.isSwatted(),
        chopperSwatted: chopper.isSwatted(),
        wantedStars: snapCheck.wantedStars,
        copsWrecked: snapCheck.copsWrecked,
      });
      if (unlockEv) {
        if (unlockEv.autoEquipped) {
          truck.setJobForm(unlockEv.form, unlockEv.tier);
          state.setComboWindowMultiplier(jobForms.getComboWindowMultiplier());
          loggingTrailer.setAttached(
            jobForms.hasLoggingTrailer(),
            truckPos,
            truckFwd,
            truckAlt,
          );
          const jfState = jobForms.getState();
          const hintText =
            jobForms.isTimberBossActive() && loggingTrailer.isAttached()
              ? `TRAILER ${Math.round(loggingTrailer.getHealth())}% · WHIP`
              : jfState.progressHint;
          hud.setJobForm(jfState.def, jfState.activeTier, hintText);
          audio.playModShopTransform();
          particles.emitSparks(truckPos.clone().addScaledVector(upNow, 2.0), upNow, upNow, 20);
          particles.emitExhaustSmoke(truckPos.clone().addScaledVector(upNow, 1.5), upNow, false);
          highlightRecorder.recordEvent('job_form', unlockEv.def.name);
          state.showBanner(unlockEv.def.banner);
          newsTicker.pushEvent('powerup', undefined, unlockEv.def.banner);
          priorityHeadlineHoldTimer = 3.0;
          juice.spawnPopup(
            truckPos.clone().addScaledVector(upNow, 5.2),
            unlockEv.tier === 2 ? `TIER 2: ${unlockEv.def.name}!` : `MOD SHOP: ${unlockEv.def.name}!`,
            unlockEv.def.color,
          );
        } else {
          // Do not silently steal an active Tier-2 kit/trailer when a Tier-1 kit unlocks mid-chase.
          audio.playModShopTransform();
          juice.spawnPopup(
            truckPos.clone().addScaledVector(upNow, 5.2),
            `KIT UNLOCKED: ${unlockEv.def.shortBadge} [J]`,
            unlockEv.def.color,
          );
        }
      } else {
        const jfState = jobForms.getState();
        const hintText =
          jobForms.isTimberBossActive() && loggingTrailer.isAttached()
            ? `TRAILER ${Math.round(loggingTrailer.getHealth())}% · WHIP`
            : jfState.progressHint;
        hud.setJobForm(jfState.def, jfState.activeTier, hintText);
      }
    }

    // Step Rapier3D dynamic flying debris world, breakable chunks & lively crowd
    world.step();
    breakableDebris.update(dt);
    particles.updateSleet(dt, truckPos, upNow, truckFwd);
    particles.update(dt, window.innerHeight * renderer.renderer.getPixelRatio());
    bystanders.update(dt, truckPos, elapsedSec, truck.getVelocity());
    worldHandle.updateAnimatedProps(elapsedSec);
    impactFlash = Math.max(0, impactFlash - dt * 2.8);
    bustedBlend += ((isBusted ? 1 : 0) - bustedBlend) * (1 - Math.exp(-3.0 * dt));

    lastNearbyPoliceCount = policeRes.nearbyWithin11m;
    if (!isBusted) {
      highlightRecorder.sampleLazy(dt, impactFlash, () => {
        const snapForRec = state.getSnapshot();
        return {
          timeSec: elapsedSec,
          combo: snapForRec.combo,
          dollarsOwed: snapForRec.apologiesOwed,
          nearbyPoliceCount: lastNearbyPoliceCount,
          impactFlash,
          truck: truck.captureReplayPose(lastJawOpen, truckDamage.getSnapshot()),
          police: police.sampleNearestPoses(truckPos, 6),
          chopper: chopper.captureReplayPose(),
          trailer: loggingTrailer.isAttached() ? loggingTrailer.captureReplayPose() : undefined,
        };
      });
    }

    // Update continuous reactive music / engine / rim-scrape / siren audio
    const snapNow = state.getSnapshot();
    if (snapNow.phase === 'playing') {
      audio.updateMusicState(dt, {
        combo: snapNow.combo,
        wantedStars: snapNow.wantedStars,
        airborne: truck.getAltitude() > 0.25,
        bareRims: bareRims || snapNow.bareRims,
        health01: Math.max(0, Math.min(1, snapNow.health / 100)),
        turboActive: powerupManager.hasTurboEspresso(),
        chromeActive: isInvincible,
      });
    }
    lastDriftRoll = !isBusted && isDrifting ? drive.steer : 0;
    audio.updateDriving(
      Math.min(1, truck.getSpeed() / 34),
      isDrifting || bareRims,
      state.getWantedStars(),
      isBusted,
    );
  };

  const frame = (nowMs: number) => {
    const rawDtMs = nowMs - prevMs;
    const dt = Math.min(0.05, rawDtMs / 1000);
    prevMs = nowMs;
    if (qualityGraceFrames > 0) {
      qualityGraceFrames--;
    } else {
      frameSamples[frameSampleIdx] = rawDtMs;
      frameSampleIdx = (frameSampleIdx + 1) % frameSamples.length;
      frameSampleCount = Math.min(frameSamples.length, frameSampleCount + 1);
    }
    frameIndex++;

    elapsedSec += dt;
    if (input.consumeInfoToggle() && !photoMode.isActive() && state.getSnapshot().phase !== 'busted') {
      modal.toggleInfo();
    }
    if (input.consumeFilterCycle() && !modal.isAnyOpen()) {
      const next = nextBroadcastLook(activeBroadcastLook);
      if (photoMode.isActive()) {
        photoMode.setFilter(next);
        activeBroadcastLook = next;
        saveBroadcastLook(next);
        hud.setBroadcastLook(next);
      } else {
        applyBroadcastLook(next, true);
      }
    }
    if (input.consumePhotoToggle() && !modal.isAnyOpen() && state.getSnapshot().phase !== 'title') {
      if (!photoMode.isActive()) {
        photoMode.setActive(true, activeBroadcastLook);
      } else {
        photoMode.setActive(false);
      }
    }
    const isPhoto = photoMode.isActive();
    const isModalPaused =
      !isPhoto &&
      state.getSnapshot().phase === 'playing' &&
      (modal.isInfoOpen() || modal.isLeaderboardOpen());
    if (isModalPaused) {
      input.consumeApologize();
      input.consumeHorn();
      input.consumeCameraCycle();
      input.consumeRestart();
      input.consumeStartKey();
    }

    if (!isPhoto && !isModalPaused) {
      activeSlowMoScale = setpieces ? setpieces.updateAnimations(dt) : 1.0;
      if (hitStopTimer > 0) {
        hitStopTimer = Math.max(0, hitStopTimer - dt);
        accumulator = 0;
      } else {
        // Variable-refresh friendly stepping (smooth 120Hz motion with zero alternating freeze/jump frames!)
        const effectiveDt = dt * activeSlowMoScale;
        if (effectiveDt > 0.0001) {
          const steps = Math.max(1, Math.min(3, Math.ceil(effectiveDt / 0.02)));
          const subDt = effectiveDt / steps;
          for (let s = 0; s < steps; s++) {
            stepFixed(subDt);
          }
        }
        void accumulator;
        void fixedDt;
      }
    }

    const snap = state.getSnapshot();
    const isBusted = snap.phase === 'busted';
    if (snap.phase !== prevPhaseForFacecam) {
      facecam.invalidateRect();
      prevPhaseForFacecam = snap.phase;
    }

    const jawOpen = isPhoto ? 0 : audio.getJawOpen01(dt, isBusted);
    lastJawOpen = jawOpen;
    if (!isPhoto) truck.setJawOpen(jawOpen);

    const truckPos = truck.getPosition();
    const truckFwd = truck.getForward();
    const policePositions = police.getPositions();
    const activePowerups = powerupManager.getActivePowerups();
    const activePowerupColorHex = activePowerups.length > 0 ? activePowerups[0].color : null;

    duskPools.update(
      isPhoto ? 0 : dt,
      truckPos,
      truckFwd,
      truck.isHeadlightsIntact(),
      activePowerupColorHex,
      policePositions,
    );

    const chopperAudible = !isPhoto && snap.phase === 'playing' && chopper.group.visible;
    audio.updateChopperAudio(
      chopperAudible,
      chopperAudible ? chopper.group.position.distanceTo(truckPos) : 999,
    );

    worldHandle.updateVisibility(truckPos);

    // Zero-reallocation adaptive quality tiers driven by rolling frame times (checked every 30 frames)
    if (frameSampleCount >= 30 && frameIndex % 30 === 0) {
      let sumMs = 0;
      for (let i = 0; i < frameSampleCount; i++) sumMs += frameSamples[i];
      const avgMs = sumMs / frameSampleCount;
      const curTier = renderer.getPerformanceTier();
      if (curTier === 'high' && avgMs > 28) renderer.setPerformanceTier('medium');
      else if (curTier === 'medium' && avgMs > 38) renderer.setPerformanceTier('low');
      else if (curTier === 'low' && avgMs < 24) renderer.setPerformanceTier('medium');
      else if (curTier === 'medium' && avgMs < 18) renderer.setPerformanceTier('high');
    }
    const perfTier = renderer.getPerformanceTier();

    // Alternate heavy offscreen passes (30Hz Ultra / 20Hz Classic puddle reflection on high tier, skipped on medium/low)
    const showReflector = (perfTier === 'high' && chaseCam.mode !== 'chopper') || isPhoto;
    roadReflector.setVisible(showReflector);
    if (showReflector) {
      const reflectCadence = activeGraphicsQuality === 'ultra' ? 2 : 3;
      roadReflector.update(truckPos, truckFwd, isPhoto || frameIndex % reflectCadence === 1);
    }

    renderer.setGradingState(
      elapsedSec,
      Math.min(1, truck.getSpeed() / 34),
      impactFlash,
      bustedBlend,
      isPhoto ? photoMode.getFilterModeIndex() : filterToIndex(activeBroadcastLook),
    );
    if (isPhoto) {
      photoMode.applyCamera(renderer.camera, truckPos, truckFwd, dt, input.getHeldKeys());
    } else {
      chaseCam.update(
        renderer.camera,
        dt,
        truckPos,
        truckFwd,
        truck.getSpeed(),
        snap.phase,
        truck.getAltitude(),
        snap.phase === 'playing' ? lastDriftRoll : 0,
        snap.phase === 'playing' && powerupManager.hasTurboEspresso(),
      );
    }
    const shadowInterval = perfTier === 'low' ? 6 : perfTier === 'medium' ? 4 : 2;
    renderer.focusShadowsOn(truckPos, isPhoto || frameIndex % shadowInterval === 0);
    const sunDir = renderer.getSunDir(tmpWaterSunDir);
    harborWater.update(elapsedSec, sunDir);
    worldHandle.treeForest.updateGraphicsVisuals(elapsedSec, sunDir);
    renderer.renderer.info.reset();
    renderer.render();
    lastMainDrawCalls = renderer.renderer.info.render.calls;
    lastTriangles = renderer.renderer.info.render.triangles;

    juice.render(
      dt,
      renderer.camera,
      Math.min(1, truck.getSpeed() / 34),
      snap.phase === 'playing' && !isPhoto,
    );

    readyRepairPositions.length = 0;
    for (let i = 0; i < worldHandle.repairBays.length; i++) {
      const b = worldHandle.repairBays[i];
      if (b.cooldown <= 0) readyRepairPositions.push(b.pos);
    }
    hud.update(
      snap,
      truck.getSpeed(),
      truckPos,
      truckFwd,
      policePositions,
      props.getGasPumpPositions(),
      elapsedSec,
      readyRepairPositions,
      powerupSystem.getActiveRadarPoints(),
      activePowerups,
    );
    touchControls.setSorryCooldown(snap.shockwaveCooldown);
    hud.setMissionState(missions.getCurrentMission());
    hud.setTruckDamage(truckDamage.getSnapshot());
    hud.setFacecamState(jawOpen, truck.isWincing(), snap, elapsedSec);

    if (snap.phase !== 'title' && !isPhoto) {
      facecam.render(
        renderer.renderer,
        renderer.scene,
        hud.getFacecamViewportEl(),
        (outPos, outLook, outUp) => truck.getFacecamTransform(outPos, outLook, outUp),
        jawOpen,
      );
      lastTotalDrawCalls = renderer.renderer.info.render.calls;
      lastFacecamDrawCalls = lastTotalDrawCalls - lastMainDrawCalls;
      lastTriangles = renderer.renderer.info.render.triangles;
    } else {
      lastTotalDrawCalls = lastMainDrawCalls;
      lastFacecamDrawCalls = 0;
    }

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

void bootstrap();
