import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { versionedAssetUrl } from '../core/BuildVersion';
import type { GraphicsQuality } from '../core/GraphicsQuality';
import type { JobFormId, JobFormTier } from '../core/JobFormManager';
import {
  ALL_WHEEL_IDS,
  type TruckDamageSnapshot,
  type WheelId,
} from '../core/TruckDamageModel';
import type { HighlightTruckPose } from '../core/HighlightRecorder';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  PLANET_RADIUS,
  parallelTransportForward,
  surfaceBasis,
  surfacePoint,
} from '../world/PlanetMath';
import type { StaticBuildingCollider } from '../world/DistrictSpawner';
import { computeWallSlideResponse, resolveTruckCapsuleBuilding } from '../world/CollisionMath';
import type { ParticleSystem } from '../render/ParticleSystem';
import { buildPitViperTruckModel } from './PitViperTruckModel';
import { buildThePackChopperModel } from './ThePackChopperModel';
import { ChopperMechanic } from '../core/ChopperMechanic';
import { getRigFlavor } from '../core/VariantFlavor';

export type TruckVariant = 'skull' | 'pit-viper' | 'the-pack';

export const TRUCK_VARIANT_STORAGE_KEY = 'sorry_truck_rig';

export function isValidTruckVariant(value: unknown): value is TruckVariant {
  return value === 'skull' || value === 'pit-viper' || value === 'the-pack';
}

export function loadSavedTruckVariant(): TruckVariant {
  try {
    const raw = localStorage.getItem(TRUCK_VARIANT_STORAGE_KEY);
    return isValidTruckVariant(raw) ? raw : 'skull';
  } catch {
    return 'skull';
  }
}

export function saveTruckVariant(variant: TruckVariant): void {
  try {
    localStorage.setItem(TRUCK_VARIANT_STORAGE_KEY, variant);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export interface DriveInput {
  throttle: number; // -1..1
  steer: number; // -1..1 (positive = right)
  drift: boolean;
}

export interface TruckPowerupState {
  speedMultiplier?: number;
  turboEspresso?: boolean;
  chromeInvincible?: boolean;
  damageState?: TruckDamageSnapshot;
}

export interface TruckSavedReplayState {
  pos: THREE.Vector3;
  forward: THREE.Vector3;
  altitude: number;
  altVel: number;
  bodyRoll: number;
  extraSpinYawRad: number;
  wheelSpin: number;
  steerVisualAngle: number;
  winceTimer: number;
  winceSeverity: number;
  currentHealth01: number;
  activeJobForm: JobFormId;
  activeJobTier: JobFormTier;
  bustedPoseActive: boolean;
  jawRotX: number;
  rightLensVisible: boolean;
  bumperRotZ: number;
  stackRotZ: number;
  tireVis: Partial<Record<WheelId, boolean>>;
  rimEmissive: Partial<Record<WheelId, { color: number; intensity: number }>>;
}
export interface BuildingBounceInfo {
  collider: StaticBuildingCollider;
  buildingId?: number;
  hitPos: THREE.Vector3;
  tangentPush: THREE.Vector3;
  impactSpeed: number;
}

export class SorryTruck {
  readonly group = new THREE.Group();
  private jawPivot: THREE.Object3D | null = null;
  private sunglassesRoot: THREE.Object3D | null = null;
  private damageStage1: THREE.Object3D | null = null;
  private damageStage2: THREE.Object3D | null = null;
  private tireFL: THREE.Object3D | null = null;
  private tireFR: THREE.Object3D | null = null;
  private rimFL: THREE.Object3D | null = null;
  private rimFR: THREE.Object3D | null = null;
  private wheelPivotFL: THREE.Object3D | null = null;
  private wheelPivotFR: THREE.Object3D | null = null;
  private headlightsIntact: THREE.Object3D | null = null;
  private headlightsBroken: THREE.Object3D | null = null;
  private headlightIntactL: THREE.Object3D | null = null;
  private headlightIntactR: THREE.Object3D | null = null;
  private headlightBrokenL: THREE.Object3D | null = null;
  private headlightBrokenR: THREE.Object3D | null = null;
  private headlightMats: THREE.MeshStandardMaterial[] = [];
  private rightLensSocket: THREE.Object3D | null = null;
  private frontBumperPivot: THREE.Object3D | null = null;
  private stackRightPivot: THREE.Object3D | null = null;
  private wheelSlots: Partial<
    Record<
      WheelId,
      {
        tire: THREE.Object3D | null;
        rimMat: THREE.MeshStandardMaterial | null;
        node: THREE.Object3D;
      }
    >
  > = {};
  private wheelNodes: THREE.Object3D[] = [];
  private glowMats: Array<{
    mat: THREE.MeshStandardMaterial;
    origColor: THREE.Color;
    origEmissive: THREE.Color;
  }> = [];
  private stackTipL: THREE.Object3D | null = null;
  private stackTipR: THREE.Object3D | null = null;
  private jobKitsGroup = new THREE.Group();
  private jobKitNodes = new Map<JobFormId, THREE.Object3D>();
  private jobKitT2Nodes = new Map<JobFormId, THREE.Object3D>();
  private broadcastDishPivot: THREE.Object3D | null = null;
  private broadcastDishPivot2: THREE.Object3D | null = null;
  private rollingLogTemplate: { geometry: THREE.BufferGeometry; material: THREE.Material } | null = null;
  private activeJobForm: JobFormId = 'stock';
  private activeJobTier: JobFormTier = 1;
  private flannelTex: THREE.CanvasTexture | null = null;
  private flannelMatOriginals = new Map<
    THREE.MeshStandardMaterial,
    { map: THREE.Texture | null; color: THREE.Color; roughness: number; metalness: number }
  >();
  private flannelApplied = false;
  private readonly variantModels = new Map<TruckVariant, THREE.Object3D>();
  private activeVariant: TruckVariant = 'skull';
  private graphicsQuality: GraphicsQuality = 'classic';
  private pitViperGlbRequested = false;
  private steamTimer = 0;

  // Star Fox / Doom Facecam wince & impact state
  private winceTimer = 0;
  private winceSeverity = 0;
  private currentHealth01 = 1;
  private simTime = 0;

  // Vertical stunt-ramp jump physics
  private altitude = 0;
  private altVel = 0;
  private airborneTime = 0;

  // Layered comic sonic-boom shockwave triggered on ready SPACE blast (Layer 0 only)
  private readonly shockwaveRing: THREE.Mesh;
  private readonly shockwaveRingMat: THREE.ShaderMaterial;
  private readonly shockwaveEcho: THREE.Mesh;
  private readonly shockwaveEchoMat: THREE.ShaderMaterial;
  private shockwaveAge = 99;
  private shockwaveRadiusScale = 1.0;

  // Spherical arcade physics state (rock-solid over poles, zero upside-down softlocks!)
  private pos = surfacePoint(0, 0, 0);
  private forward = new THREE.Vector3(0, 0, 1); // Starts heading East along Equatorial Highway!
  private velocity = new THREE.Vector3();
  private speed = 0;
  private bodyRoll = 0;
  private wheelSpin = 0;
  private steerVisualAngle = 0;
  private extraSpinYawRad = 0;
  private smokeTimer = 0;
  private sparkTimer = 0;
  private wallSparkTimer = 0;
  private backfireTimer = 0;
  private hornBounceTimer = 0;
  private bustedPoseActive = false;
  private chromeInvincibleActive = false;
  private headlightsIntactState = true;
  private readonly chopperMechanic = new ChopperMechanic();
  private wheeliePitchRad = 0;
  private clibbinsWobble = 0;

  // Kinematic Rapier collider so dynamic props & police cars feel physical truck mass
  private body: RAPIER.RigidBody | null = null;

  constructor(scene: THREE.Scene) {
    this.group.name = 'SorryTruckPlayer';
    scene.add(this.group);

    // Layered comic supersonic soundwave blast (ground shock wave + vertical pressure collar, Layer 0 only)
    const ringGeo = new THREE.RingGeometry(0.16, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.shockwaveRingMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0x39ff14) },
        uProgress: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uProgress;
        uniform float uOpacity;
        varying vec3 vPos;
        void main() {
          float r = length(vPos.xz);
          float ang = atan(vPos.z, vPos.x);
          float leading = smoothstep(0.84, 0.96, r) * (1.0 - smoothstep(0.965, 1.0, r));
          float body = smoothstep(0.32, 0.88, r) * (1.0 - smoothstep(0.95, 1.0, r));
          float s = max(0.0, 0.5 + 0.5 * sin(ang * 24.0 + uProgress * 6.0));
          float spokes = 0.55 + 0.45 * (s * s * s);
          float band = body * spokes * 0.65 + leading * 1.15;
          float alpha = clamp(band * uOpacity, 0.0, 1.0);
          if (alpha <= 0.008) discard;
          vec3 col = mix(uColor, vec3(1.0, 1.0, 1.0), clamp(leading * 0.92, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.shockwaveRing = new THREE.Mesh(ringGeo, this.shockwaveRingMat);
    this.shockwaveRing.position.y = 0.55;
    this.shockwaveRing.visible = false;
    this.group.add(this.shockwaveRing);

    const echoGeo = new THREE.CylinderGeometry(0.96, 1.0, 0.85, 40, 1, true);
    this.shockwaveEchoMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0x39ff14) },
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float rim = pow(max(1e-4, 1.0 - abs(vUv.y - 0.5) * 2.0), 1.35);
          float crest = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y));
          float alpha = clamp((rim * 0.55 + crest * 0.28) * uOpacity, 0.0, 1.0);
          if (alpha <= 0.008) discard;
          vec3 col = mix(uColor, vec3(1.0), rim * 0.55);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.shockwaveEcho = new THREE.Mesh(echoGeo, this.shockwaveEchoMat);
    this.shockwaveEcho.position.y = 1.05;
    this.shockwaveEcho.visible = false;
    this.group.add(this.shockwaveEcho);

    this.jobKitsGroup.name = 'JobFormKits';
    this.jobKitsGroup.scale.setScalar(0.95);
    this.group.add(this.jobKitsGroup);
  }

  private static readonly FACECAM_SKIP_NAMES = new Set([
    'WheelRL1',
    'WheelRR1',
    'WheelRL2',
    'WheelRR2',
    'WheelRL3',
    'WheelRR3',
    'StackRightPivot',
    'Kit_Logging',
    'Kit_Logging_T2',
    'Kit_Tanker',
    'Kit_Tanker_T2',
    'Kit_Broadcast',
    'Kit_Broadcast_T2',
    'RollingLog_Prop',
  ]);

  private prepareModel(model: THREE.Object3D): void {
    model.scale.setScalar(0.95);
    const walk = (obj: THREE.Object3D, skipFacecam: boolean) => {
      const skipHere = skipFacecam || SorryTruck.FACECAM_SKIP_NAMES.has(obj.name);
      if (!skipHere) {
        obj.layers.enable(1);
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
      for (const child of obj.children) {
        walk(child, skipHere);
      }
    };
    walk(model, false);
  }

  private bindActiveModelNodes(model: THREE.Object3D): void {
    this.jawPivot = null;
    this.sunglassesRoot = null;
    this.damageStage1 = null;
    this.damageStage2 = null;
    this.tireFL = null;
    this.tireFR = null;
    this.rimFL = null;
    this.rimFR = null;
    this.wheelPivotFL = null;
    this.wheelPivotFR = null;
    this.headlightsIntact = null;
    this.headlightsBroken = null;
    this.headlightIntactL = null;
    this.headlightIntactR = null;
    this.headlightBrokenL = null;
    this.headlightBrokenR = null;
    this.headlightMats = [];
    this.rightLensSocket = null;
    this.frontBumperPivot = null;
    this.stackRightPivot = null;
    this.wheelSlots = {};
    this.stackTipL = null;
    this.stackTipR = null;
    this.wheelNodes = [];
    this.glowMats = [];

    const cloneRimMat = (obj: THREE.Object3D | null): THREE.MeshStandardMaterial | null => {
      if (!obj) return null;
      let found: THREE.MeshStandardMaterial | null = null;
      obj.traverse((c) => {
        if (found || !(c as THREE.Mesh).isMesh) return;
        const m = c as THREE.Mesh;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat && mat.isMeshStandardMaterial) {
          const cloned = mat.clone();
          m.material = cloned;
          found = cloned;
        }
      });
      return found;
    };

    model.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const rawMat of materials) {
          const mat = rawMat as THREE.MeshStandardMaterial;
          if (!mat) continue;
          if (mat.name === 'SunglassesLens' || mat.name === 'GlowingEyePupil') {
            if (!this.glowMats.some((entry) => entry.mat === mat)) {
              this.glowMats.push({
                mat,
                origColor: mat.color.clone(),
                origEmissive: mat.emissive.clone(),
              });
            }
          } else if (mat.name === 'Headlight' && mat.isMeshStandardMaterial) {
            if (!this.headlightMats.includes(mat)) {
              this.headlightMats.push(mat);
            }
          }
        }
      }
      if (obj.name === 'JawPivot') this.jawPivot = obj;
      if (obj.name === 'SunglassesRoot') this.sunglassesRoot = obj;
      if (obj.name === 'RightLensSocket' || obj.name === 'SunglassesLensR') {
        if (!this.rightLensSocket || obj.name === 'RightLensSocket') {
          this.rightLensSocket = obj;
        }
      }
      if (obj.name === 'FrontBumperPivot') this.frontBumperPivot = obj;
      if (obj.name === 'StackRightPivot') this.stackRightPivot = obj;
      if (obj.name === 'DamageStage1') this.damageStage1 = obj;
      if (obj.name === 'DamageStage2') this.damageStage2 = obj;
      if (obj.name === 'TireFL') this.tireFL = obj;
      if (obj.name === 'TireFR') this.tireFR = obj;
      if (obj.name === 'RimFL') this.rimFL = obj;
      if (obj.name === 'RimFR') this.rimFR = obj;
      if (obj.name === 'WheelPivotFL') this.wheelPivotFL = obj;
      if (obj.name === 'WheelPivotFR') this.wheelPivotFR = obj;
      if (obj.name === 'HeadlightsIntact') this.headlightsIntact = obj;
      if (obj.name === 'HeadlightsBroken') this.headlightsBroken = obj;
      if (obj.name === 'HeadlightIntactL') this.headlightIntactL = obj;
      if (obj.name === 'HeadlightIntactR') this.headlightIntactR = obj;
      if (obj.name === 'HeadlightBrokenL') this.headlightBrokenL = obj;
      if (obj.name === 'HeadlightBrokenR') this.headlightBrokenR = obj;
      if (obj.name === 'StackTipL') this.stackTipL = obj;
      if (obj.name === 'StackTipR') this.stackTipR = obj;
      if (obj.name.startsWith('Wheel') && !obj.name.startsWith('WheelPivot')) {
        this.wheelNodes.push(obj);
      }
    });

    // Bind independent 6-wheel tire/rim slots across Skull Rig and Pit Viper
    if (this.rimFL || this.tireFL) {
      this.wheelSlots.FL = {
        tire: this.tireFL,
        rimMat: cloneRimMat(this.rimFL),
        node: this.wheelPivotFL ?? this.rimFL ?? this.tireFL!,
      };
    }
    if (this.rimFR || this.tireFR) {
      this.wheelSlots.FR = {
        tire: this.tireFR,
        rimMat: cloneRimMat(this.rimFR),
        node: this.wheelPivotFR ?? this.rimFR ?? this.tireFR!,
      };
    }
    for (const wid of ['RL1', 'RR1', 'RL2', 'RR2'] as const) {
      const grp = model.getObjectByName(`Wheel${wid}`);
      if (!grp) continue;
      let tire: THREE.Object3D | null = null;
      let rim: THREE.Object3D | null = null;
      grp.traverse((c) => {
        if (!(c as THREE.Mesh).isMesh) return;
        if (c.name.includes('Tire')) tire = c;
        else if (c.name.includes('Rim') || c.name.includes('Chrome')) rim = c;
      });
      this.wheelSlots[wid] = {
        tire,
        rimMat: cloneRimMat(rim),
        node: grp,
      };
    }
  }

  private applyModelGraphicsQuality(model: THREE.Object3D): void {
    const isUltra = this.graphicsQuality === 'ultra';
    model.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const raw = (obj as THREE.Mesh).material;
      for (const m of Array.isArray(raw) ? raw : [raw]) {
        const mat = m as THREE.MeshStandardMaterial;
        if (!mat || !mat.isMeshStandardMaterial) continue;
        const nm = mat.name;
        if (nm === 'TireRubber' || nm === 'MouthCavity' || nm === 'DamageScorch') continue;
        if (isUltra) {
          mat.envMapIntensity =
            nm.includes('Chrome') || nm.includes('Brushed') || nm.includes('Aluminum') || nm === 'SteelRim' || nm === 'SteelRimFL' || nm === 'SteelRimFR'
              ? 2.25
              : nm === 'TruckBlue' || nm === 'SunglassesLens' || nm === 'AeroBlueStripe' || nm === 'AeroOrangeAccent'
                ? 2.0
                : 1.45;
          const nextRough = nm === 'TruckBlue' ? 0.16 : nm === 'Chrome' || nm === 'AeroChrome' ? 0.08 : null;
          if (nextRough !== null) {
            const orig = this.flannelMatOriginals.get(mat);
            if (this.flannelApplied && orig) orig.roughness = nextRough;
            else mat.roughness = nextRough;
          }
        } else {
          mat.envMapIntensity = 1.0;
          const nextRough = nm === 'TruckBlue' ? 0.24 : nm === 'Chrome' || nm === 'AeroChrome' ? 0.10 : null;
          if (nextRough !== null) {
            const orig = this.flannelMatOriginals.get(mat);
            if (this.flannelApplied && orig) orig.roughness = nextRough;
            else mat.roughness = nextRough;
          }
        }
      }
    });
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    for (const model of this.variantModels.values()) {
      this.applyModelGraphicsQuality(model);
    }
    this.applyModelGraphicsQuality(this.jobKitsGroup);
  }

  private ensureVariantModel(variant: TruckVariant): THREE.Object3D | undefined {
    const existing = this.variantModels.get(variant);
    if (existing) return existing;
    if (variant === 'pit-viper') {
      const pitViperModel = buildPitViperTruckModel();
      this.prepareModel(pitViperModel);
      this.applyModelGraphicsQuality(pitViperModel);
      this.variantModels.set('pit-viper', pitViperModel);
      this.group.add(pitViperModel);
      if (!this.pitViperGlbRequested && typeof window !== 'undefined') {
        this.pitViperGlbRequested = true;
        const loader = new GLTFLoader();
        loader
          .loadAsync(versionedAssetUrl('/assets/models/pit_viper_truck.glb'))
          .then((gltf) => {
            const sculpted = gltf.scene;
            this.prepareModel(sculpted);
            this.applyModelGraphicsQuality(sculpted);
            const old = this.variantModels.get('pit-viper');
            if (old) this.group.remove(old);
            this.variantModels.set('pit-viper', sculpted);
            sculpted.visible = this.activeVariant === 'pit-viper';
            this.group.add(sculpted);
            if (this.activeVariant === 'pit-viper') {
              this.setVariant('pit-viper');
            }
          })
          .catch(() => {
            // Keep procedural fallback if GLB is unavailable
          });
      }
      return pitViperModel;
    }
    if (variant === 'the-pack') {
      const packModel = buildThePackChopperModel();
      this.prepareModel(packModel);
      this.variantModels.set('the-pack', packModel);
      this.group.add(packModel);
      return packModel;
    }
    return undefined;
  }

  async load(
    world: RAPIER.World,
    rapier: typeof RAPIER,
    initialVariant: TruckVariant = loadSavedTruckVariant(),
  ): Promise<void> {
    const loader = new GLTFLoader();
    const [gltf, kitsGltf] = await Promise.all([
      loader.loadAsync(versionedAssetUrl('/assets/models/sorry_truck.glb')),
      loader.loadAsync(versionedAssetUrl('/assets/models/truck_kits.glb')).catch(() => null),
    ]);
    const skullModel = gltf.scene;
    this.prepareModel(skullModel);
    this.applyModelGraphicsQuality(skullModel);
    this.variantModels.set('skull', skullModel);
    this.group.add(skullModel);

    if (kitsGltf) {
      const kitsRoot = kitsGltf.scene;
      this.jobKitNodes.clear();
      this.jobKitT2Nodes.clear();
      const map: ReadonlyArray<[JobFormId, string, boolean]> = [
        ['logging', 'Kit_Logging', false],
        ['dozer', 'Kit_Dozer', true],
        ['tanker', 'Kit_Tanker', false],
        ['broadcast', 'Kit_Broadcast', false],
      ];
      for (const [id, nodeName, enableFacecam] of map) {
        const node = kitsRoot.getObjectByName(nodeName);
        if (!node) continue;
        node.visible = false;
        node.traverse((c) => {
          if (enableFacecam) c.layers.enable(1);
          if ((c as THREE.Mesh).isMesh) {
            const m = c as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
          }
        });
        this.jobKitNodes.set(id, node);
      }
      const mapT2: ReadonlyArray<[JobFormId, string, boolean]> = [
        ['logging', 'Kit_Logging_T2', false],
        ['dozer', 'Kit_Dozer_T2', true],
        ['tanker', 'Kit_Tanker_T2', false],
        ['broadcast', 'Kit_Broadcast_T2', false],
      ];
      for (const [id, nodeName, enableFacecam] of mapT2) {
        const node = kitsRoot.getObjectByName(nodeName);
        if (!node) continue;
        node.visible = false;
        node.traverse((c) => {
          if (enableFacecam) c.layers.enable(1);
          if ((c as THREE.Mesh).isMesh) {
            const m = c as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
          }
        });
        this.jobKitT2Nodes.set(id, node);
      }
      this.broadcastDishPivot = kitsRoot.getObjectByName('Broadcast_DishPivot') ?? null;
      this.broadcastDishPivot2 = kitsRoot.getObjectByName('Broadcast_DishPivot2') ?? null;
      const logMesh = kitsRoot.getObjectByName('RollingLog_Prop') as THREE.Mesh | undefined;
      if (logMesh && (logMesh as THREE.Mesh).isMesh) {
        this.rollingLogTemplate = {
          geometry: logMesh.geometry.clone(),
          material: Array.isArray(logMesh.material)
            ? logMesh.material[0].clone()
            : logMesh.material.clone(),
        };
        logMesh.visible = false;
      }
      this.applyModelGraphicsQuality(kitsRoot);
      this.jobKitsGroup.add(kitsRoot);
    }

    this.setVariant(initialVariant);
    this.setJobForm('stock');

    // Create kinematic Rapier rigid body synced every step
    this.body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased());
    world.createCollider(rapier.ColliderDesc.cuboid(1.45, 1.85, 3.1), this.body);

    this.reset();
  }

  private getFlannelTexture(): THREE.CanvasTexture | null {
    if (this.flannelTex) return this.flannelTex;
    if (typeof document === 'undefined') return null;
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Bold PNW red & black lumberjack buffalo plaid livery
    const cell = 32;
    for (let y = 0; y < size; y += cell) {
      const by = ((y / cell) | 0) % 2 === 0;
      for (let x = 0; x < size; x += cell) {
        const bx = ((x / cell) | 0) % 2 === 0;
        if (bx && by) ctx.fillStyle = '#d41f26';
        else if (bx || by) ctx.fillStyle = '#681217';
        else ctx.fillStyle = '#121014';
        ctx.fillRect(x, y, cell, cell);
      }
    }
    // Subtle twill weave cross-threads for tactile flannel craft
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < size; i += 4) {
      ctx.fillRect(0, i, size, 1);
      ctx.fillRect(i, 0, 1, size);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2.2, 2.2);
    tex.needsUpdate = true;
    this.flannelTex = tex;
    return tex;
  }

  private applyFlannelWrap(enabled: boolean): void {
    const targetNames = new Set([
      'TruckBlue',
      'AeroBrushedNose',
      'AeroBrushedSide',
      'AeroAluminum',
      'AeroBlueStripe',
    ]);
    if (!enabled) {
      if (!this.flannelApplied && this.flannelMatOriginals.size === 0) return;
      for (const [mat, orig] of this.flannelMatOriginals) {
        mat.map = orig.map;
        mat.color.copy(orig.color);
        mat.roughness = orig.roughness;
        mat.metalness = orig.metalness;
        mat.needsUpdate = true;
      }
      this.flannelApplied = false;
      return;
    }

    const tex = this.getFlannelTexture();
    if (!tex) return;
    for (const model of this.variantModels.values()) {
      model.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const raw = (obj as THREE.Mesh).material;
        for (const m of Array.isArray(raw) ? raw : [raw]) {
          const mat = m as THREE.MeshStandardMaterial;
          if (!mat || !mat.isMeshStandardMaterial || !targetNames.has(mat.name)) continue;
          if (!this.flannelMatOriginals.has(mat)) {
            this.flannelMatOriginals.set(mat, {
              map: mat.map,
              color: mat.color.clone(),
              roughness: mat.roughness,
              metalness: mat.metalness,
            });
          }
          mat.map = tex;
          mat.color.setHex(0xffffff);
          mat.roughness = 0.72;
          mat.metalness = 0.08;
          mat.needsUpdate = true;
        }
      });
    }
    this.flannelApplied = true;
  }

  setJobForm(form: JobFormId, tier: JobFormTier = 1): void {
    this.activeJobForm = form;
    this.activeJobTier = form === 'stock' ? 1 : tier;
    const isTimberBoss = form === 'logging' && this.activeJobTier === 2;
    for (const [id, node] of this.jobKitNodes) {
      node.visible = id === form;
      if (id === 'logging') {
        // Tier-2 Timber Boss moves the cargo onto the real articulated tandem-axle trailer,
        // keeping only the cab-mounted steel headache rack + Tier-2 cross-bracing/beacons/pennant.
        const cabLogs = node.getObjectByName('Logging_Logs');
        if (cabLogs) cabLogs.visible = !isTimberBoss;
      }
    }
    for (const [id, node] of this.jobKitT2Nodes) {
      node.visible = id === form && this.activeJobTier === 2;
    }
    this.applyFlannelWrap(isTimberBoss);
  }

  getJobForm(): JobFormId {
    return this.activeJobForm;
  }

  getJobTier(): JobFormTier {
    return this.activeJobTier;
  }

  getRollingLogTemplate(): { geometry: THREE.BufferGeometry; material: THREE.Material } | null {
    return this.rollingLogTemplate;
  }

  getWheelWorldPosition(id: WheelId, out: THREE.Vector3): boolean {
    const slot = this.wheelSlots[id];
    if (!slot) return false;
    slot.node.getWorldPosition(out);
    return true;
  }

  getVariant(): TruckVariant {
    return this.activeVariant;
  }

  setVariant(variant: TruckVariant): void {
    this.activeVariant = variant;
    const activeModel = this.ensureVariantModel(variant);
    for (const [id, model] of this.variantModels) {
      model.visible = id === variant;
    }
    if (activeModel) {
      this.bindActiveModelNodes(activeModel);
    }
    const defaultBlastHex = variant === 'pit-viper' ? 0xff2bd6 : variant === 'the-pack' ? 0xff9900 : 0x39ff14;
    if (this.shockwaveRingMat?.uniforms?.uColor) {
      this.shockwaveRingMat.uniforms.uColor.value.setHex(defaultBlastHex);
    }
    if (this.shockwaveEchoMat?.uniforms?.uColor) {
      this.shockwaveEchoMat.uniforms.uColor.value.setHex(defaultBlastHex);
    }
    const ringMat = this.shockwaveRing?.material as THREE.MeshBasicMaterial;
    if (ringMat && ringMat.color) {
      ringMat.color.setHex(getRigFlavor(variant).shockwaveHex);
    }
    this.chopperMechanic.reset();
    this.wheeliePitchRad = 0;
    this.clibbinsWobble = 0;

    // Sync current visual state onto the newly active rig
    if (this.damageStage1) this.damageStage1.visible = this.currentHealth01 < 0.70 || this.bustedPoseActive;
    if (this.damageStage2) this.damageStage2.visible = this.currentHealth01 < 0.40 || this.bustedPoseActive;
    if (this.headlightsIntact) this.headlightsIntact.visible = this.headlightsIntactState;
    if (this.headlightsBroken) this.headlightsBroken.visible = !this.headlightsIntactState;
    this.setBareRims(this.currentHealth01 < 0.55 || this.bustedPoseActive);
    this.setSunglassesHealth(this.bustedPoseActive ? 0.10 : this.currentHealth01);
    if (this.activeJobForm === 'logging' && this.activeJobTier === 2) {
      this.applyFlannelWrap(true);
    }
  }

  teleportTo(lat: number, lon: number, headingRad = 0): void {
    this.pos.copy(surfacePoint(lat, lon, 0));
    const up = this.pos.clone().normalize();
    const refDir = new THREE.Vector3(Math.sin(headingRad), 0, Math.cos(headingRad));
    this.forward.copy(parallelTransportForward(refDir, up));
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.altitude = 0;
    this.altVel = 0;
    this.syncTransform();
  }

  teleportFacing(lat: number, lon: number, targetLat: number, targetLon: number): void {
    this.pos.copy(surfacePoint(lat, lon, 0));
    const up = this.pos.clone().normalize();
    const target = surfacePoint(targetLat, targetLon, 0);
    const toTarget = target.sub(this.pos);
    toTarget.addScaledVector(up, -toTarget.dot(up));
    if (toTarget.lengthSq() > 1e-6) {
      this.forward.copy(toTarget.normalize());
    } else {
      this.forward.copy(parallelTransportForward(new THREE.Vector3(0, 0, 1), up));
    }
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.altitude = 0;
    this.altVel = 0;
    this.syncTransform();
  }

  reset(): void {
    this.bustedPoseActive = false;
    this.pos.copy(surfacePoint(0, 0, 0));
    const up = this.pos.clone().normalize();
    // Face +lon (East) along the 4-lane Equatorial Highway toward Gas Station Corner!
    this.forward.copy(parallelTransportForward(new THREE.Vector3(0, 0, 1), up));
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.bodyRoll = 0;
    this.steerVisualAngle = 0;
    this.extraSpinYawRad = 0;
    this.shockwaveAge = 99;
    this.shockwaveRadiusScale = 1.0;
    this.shockwaveRing.visible = false;
    this.shockwaveEcho.visible = false;
    this.shockwaveRingMat.uniforms.uOpacity.value = 0;
    this.shockwaveEchoMat.uniforms.uOpacity.value = 0;
    this.winceTimer = 0;
    this.winceSeverity = 0;
    this.backfireTimer = 0;
    this.hornBounceTimer = 0;
    this.chromeInvincibleActive = false;
    this.headlightsIntactState = true;
    this.currentHealth01 = 1;
    this.altitude = 0;
    this.altVel = 0;
    this.airborneTime = 0;
    this.chopperMechanic.reset();
    this.wheeliePitchRad = 0;
    this.clibbinsWobble = 0;
    if (this.damageStage1) this.damageStage1.visible = false;
    if (this.damageStage2) this.damageStage2.visible = false;
    if (this.headlightsIntact) this.headlightsIntact.visible = true;
    if (this.headlightsBroken) this.headlightsBroken.visible = false;
    if (this.headlightIntactL) this.headlightIntactL.visible = true;
    if (this.headlightIntactR) this.headlightIntactR.visible = true;
    if (this.headlightBrokenL) this.headlightBrokenL.visible = false;
    if (this.headlightBrokenR) this.headlightBrokenR.visible = false;
    if (this.rightLensSocket) this.rightLensSocket.visible = true;
    if (this.frontBumperPivot) this.frontBumperPivot.rotation.set(0, 0, 0);
    if (this.stackRightPivot) this.stackRightPivot.rotation.set(0, 0, 0);
    if (this.wheelPivotFL) this.wheelPivotFL.rotation.y = 0;
    if (this.wheelPivotFR) this.wheelPivotFR.rotation.y = 0;
    if (this.sunglassesRoot) this.sunglassesRoot.rotation.set(0, 0, 0);
    this.setJobForm('stock', 1);
    this.setBareRims(false);
    this.setSunglassesHealth(1);
    this.syncTransform();
  }

  triggerApologyVisual(radiusScale = 1.0, colorHex?: number): void {
    this.shockwaveAge = 0;
    this.shockwaveRadiusScale = THREE.MathUtils.clamp(radiusScale, 0.7, 2.2);
    const hex = colorHex ?? (this.activeVariant === 'pit-viper' ? 0xff2bd6 : 0x39ff14);
    this.shockwaveRingMat.uniforms.uColor.value.setHex(hex);
    this.shockwaveEchoMat.uniforms.uColor.value.setHex(hex);
    this.shockwaveRingMat.uniforms.uProgress.value = 0;
    this.shockwaveRingMat.uniforms.uOpacity.value = 0.95;
    this.shockwaveEchoMat.uniforms.uOpacity.value = 0;
    this.shockwaveRing.scale.set(2.2, 1, 2.2);
    this.shockwaveRing.visible = true;
    this.shockwaveEcho.visible = false;
    // Tiny comedic adrenaline burst forward!
    if (!this.bustedPoseActive && this.speed > 4) {
      this.velocity.addScaledVector(this.forward, 3.5);
    }
  }

  isShockwaveActive(): boolean {
    return this.shockwaveRing.visible || this.shockwaveEcho.visible;
  }

  /** Burst bright orange/yellow (or Tier-2 cyan-blue afterburner) flames + sparks out of both chrome stacks! */
  triggerBackfire(particles: ParticleSystem, fuelBoost = false, blueAfterburner = false): void {
    if (this.bustedPoseActive) return;
    const up = this.pos.clone().normalize();
    const blastDir = up.clone().multiplyScalar(0.85).addScaledVector(this.forward, -0.35).normalize();
    const worldTip = new THREE.Vector3();
    const flameCount = blueAfterburner ? 5 : fuelBoost ? 4 : 2;
    for (const tip of [this.stackTipL, this.stackTipR]) {
      if (tip) {
        tip.getWorldPosition(worldTip);
        for (let i = 0; i < flameCount; i++) {
          if (blueAfterburner) {
            particles.emitBlueAfterburner(worldTip, blastDir, up);
          } else {
            particles.emitFlame(worldTip, blastDir, up);
          }
        }
        particles.emitSparks(worldTip, blastDir, up, blueAfterburner ? 8 : fuelBoost ? 6 : 3);
      }
    }
  }

  /** Funny springy cab roll & pitch hop when honking the air horn (KeyH). */
  triggerHornBounce(): void {
    if (this.bustedPoseActive) return;
    this.hornBounceTimer = 0.45;
  }

  /** Trigger a dramatic skull wince (shades tilt, recoil jitter, eye flash) on collisions & damage. */
  triggerWince(severity = 0.7): void {
    this.winceSeverity = Math.max(this.winceSeverity, THREE.MathUtils.clamp(severity, 0.35, 1.0));
    this.winceTimer = Math.max(this.winceTimer, 0.42);
  }

  isWincing(): boolean {
    return this.winceTimer > 0.02;
  }

  getWince01(): number {
    return this.winceTimer > 0 ? Math.min(1, this.winceTimer / 0.42) * this.winceSeverity : 0;
  }

  /** Compute a tight front-3/4 close-up camera locked onto the skull cab's face for the Doom/Star Fox Facecam. */
  getFacecamTransform(outPos: THREE.Vector3, outLook: THREE.Vector3, outUp: THREE.Vector3): void {
    const up = this.pos.clone().normalize();
    const fwd = parallelTransportForward(this.forward, up);
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const wince = this.getWince01();
    const jitterX = wince > 0.01 ? (Math.random() - 0.5) * 0.24 * wince : 0;
    const jitterY = wince > 0.01 ? (Math.random() - 0.5) * 0.20 * wince : 0;

    if (this.activeVariant === 'the-pack') {
      outPos
        .copy(this.pos)
        .addScaledVector(fwd, 2.75)
        .addScaledVector(right, 0.72 + jitterX * 0.65)
        .addScaledVector(up, 2.86 + jitterY * 0.65);
      outLook
        .copy(this.pos)
        .addScaledVector(fwd, -0.35)
        .addScaledVector(up, 2.66);
      outUp.copy(up);
      return;
    }

    outPos
      .copy(this.pos)
      .addScaledVector(fwd, 5.75)
      .addScaledVector(right, 1.48 + jitterX)
      .addScaledVector(up, 2.08 + jitterY);
    outLook
      .copy(this.pos)
      .addScaledVector(fwd, 1.65)
      .addScaledVector(up, 1.72);
    outUp.copy(up);
  }

  applyExternalShove(impulseDir: THREE.Vector3, strength: number): void {
    if (this.bustedPoseActive) return;
    const up = this.pos.clone().normalize();
    const tangent = impulseDir.clone().addScaledVector(up, -impulseDir.dot(up));
    if (tangent.lengthSq() > 1e-5) {
      this.velocity.addScaledVector(tangent.normalize(), strength);
    }
  }

  /** Soft trunk bounce when bumping a tree below felling speed. */
  applyTreePush(pushOut: THREE.Vector3, slowImpactSpeed: number): void {
    if (this.bustedPoseActive || pushOut.lengthSq() < 1e-6) return;
    const up = this.pos.clone().normalize();
    const tangent = pushOut.clone().addScaledVector(up, -pushOut.dot(up));
    if (tangent.lengthSq() < 1e-6) return;
    tangent.normalize();
    const nudge = Math.min(0.65, Math.max(0.28, slowImpactSpeed * 0.06));
    this.pos.addScaledVector(tangent, nudge).normalize().multiplyScalar(PLANET_RADIUS + this.altitude);
    const radial = this.velocity.dot(tangent);
    if (radial < 0) {
      this.velocity.addScaledVector(tangent, -1.45 * radial);
    } else {
      this.velocity.addScaledVector(tangent, Math.max(2.2, slowImpactSpeed * 0.55));
    }
    this.velocity.multiplyScalar(0.72);
    this.speed = this.velocity.length();
    this.triggerWince(Math.min(0.6, Math.max(0.35, slowImpactSpeed / 14)));
    this.syncTransform();
  }

  setBustedDitchPose(): void {
    this.bustedPoseActive = true;
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.setBareRims(true);
    this.setSunglassesHealth(0.08);
    // Tilt crookedly into the roadside ditch!
    this.bodyRoll = 0.24;
    this.syncTransform(true);
  }

  setBareRims(bare: boolean): void {
    for (const wid of ALL_WHEEL_IDS) {
      const slot = this.wheelSlots[wid];
      if (!slot) continue;
      const isFront = wid === 'FL' || wid === 'FR';
      const showBlown = bare && isFront;
      if (slot.tire) slot.tire.visible = !showBlown;
      if (slot.rimMat) {
        slot.rimMat.emissive.setHex(showBlown ? 0xff4500 : 0x000000);
        slot.rimMat.emissiveIntensity = showBlown ? 2.4 : 0;
      }
    }
    if (!this.wheelSlots.FL && this.tireFL) this.tireFL.visible = !bare;
    if (!this.wheelSlots.FR && this.tireFR) this.tireFR.visible = !bare;
  }

  private applyGranularDamageVisuals(dmg: TruckDamageSnapshot, dt: number): void {
    for (const wid of ALL_WHEEL_IDS) {
      const slot = this.wheelSlots[wid];
      if (!slot) continue;
      const intact = dmg.wheels[wid];
      if (slot.tire) slot.tire.visible = intact;
      if (slot.rimMat) {
        slot.rimMat.emissive.setHex(intact ? 0x000000 : 0xff4500);
        slot.rimMat.emissiveIntensity = intact ? 0 : 2.4;
      }
    }

    const evalLight = (st: TruckDamageSnapshot['headlightL'], phaseOffset: number): boolean => {
      if (this.bustedPoseActive || st === 'broken') return false;
      if (st === 'flicker') {
        return Math.sin(this.simTime * 38 + phaseOffset) > -0.15;
      }
      return true;
    };
    const lOn = evalLight(dmg.headlightL, 0);
    const rOn = evalLight(dmg.headlightR, 1.7);
    this.headlightsIntactState = lOn || rOn;
    if (this.headlightIntactL) this.headlightIntactL.visible = lOn;
    if (this.headlightBrokenL) this.headlightBrokenL.visible = !lOn;
    if (this.headlightIntactR) this.headlightIntactR.visible = rOn;
    if (this.headlightBrokenR) this.headlightBrokenR.visible = !rOn;
    if (this.headlightsIntact) this.headlightsIntact.visible = lOn || rOn;
    if (this.headlightsBroken) this.headlightsBroken.visible = !(lOn || rOn);

    for (const hm of this.headlightMats) {
      hm.emissiveIntensity = 3.2 + dmg.headlightFlash01 * 9.5;
    }

    if (this.rightLensSocket) {
      this.rightLensSocket.visible = !dmg.rightLensMissing;
    }

    const lerpA = 1 - Math.exp(-10 * Math.max(0.001, dt));
    if (this.frontBumperPivot) {
      const targetZ = -0.17 * dmg.bumperCrooked01;
      this.frontBumperPivot.rotation.z = THREE.MathUtils.lerp(
        this.frontBumperPivot.rotation.z,
        targetZ,
        lerpA,
      );
    }
    if (this.stackRightPivot) {
      const targetZ = -0.34 * dmg.stackRightBent01;
      this.stackRightPivot.rotation.z = THREE.MathUtils.lerp(
        this.stackRightPivot.rotation.z,
        targetZ,
        lerpA,
      );
    }
  }

  setSunglassesHealth(health01: number): void {
    const h = THREE.MathUtils.clamp(health01, 0.06, 1.0);
    const wince = this.getWince01();
    for (const entry of this.glowMats) {
      const { mat, origColor, origEmissive } = entry;
      const base =
        mat.name === 'GlowingEyePupil'
          ? 9.5
          : this.activeVariant === 'pit-viper'
            ? 0.58
            : 1.3;
      if (this.chromeInvincibleActive && !this.bustedPoseActive) {
        // Golden molten invincible shimmer tuned to preserve skull & headlight contrast
        const pulse = 1.0 + 0.18 * Math.sin(this.simTime * 16);
        mat.color.setHex(0xfacc15);
        mat.emissive.setHex(0xd97706);
        mat.emissiveIntensity = base * pulse * (mat.name === 'GlowingEyePupil' ? 0.95 : 1.25);
      } else if (wince > 0.05 && mat.name === 'GlowingEyePupil') {
        // Brief white-amber shock flash when slammed!
        mat.color.setHex(0xffe066);
        mat.emissive.setHex(0xffae00);
        mat.emissiveIntensity = base * 1.6;
      } else if (mat.name === 'GlowingEyePupil') {
        const eyeHex = this.activeVariant === 'the-pack' ? 0xff7b00 : 0x47ff26;
        mat.color.setHex(eyeHex);
        mat.emissive.setHex(eyeHex);
        mat.emissiveIntensity = base * h;
      } else {
        mat.color.copy(origColor);
        mat.emissive.copy(origEmissive);
        mat.emissiveIntensity = base * h;
      }
    }
  }

  /** Drive the articulated Blender JawPivot open (0 = closed grin, 1 = wide screaming mouth showing pink tongue!). */
  setJawOpen(open01: number): void {
    if (!this.jawPivot) return;
    const clamped = THREE.MathUtils.clamp(open01, 0, 1);
    // Negative X rotation swings the lower mandible downward cleanly in glTF Y-up space
    this.jawPivot.rotation.x = -clamped * 0.62;
  }

  launchJump(upSpeed: number): void {
    if (this.bustedPoseActive || this.altitude > 0.4) return;
    this.altVel = upSpeed;
    this.altitude = 0.25;
    this.airborneTime = 0;
  }

  getAltitude(): number {
    return this.altitude;
  }

  update(
    dt: number,
    input: DriveInput,
    buildings: StaticBuildingCollider[],
    particles: ParticleSystem,
    health01: number,
    onBuildingBounce?: (info: BuildingBounceInfo) => void,
    extraSpinYawRad = 0,
    buffs?: TruckPowerupState,
    onGrass = false,
  ): {
    isDrifting: boolean;
    bareRims: boolean;
    landedBigAir: boolean;
    wheelieCallout: boolean;
    clibbinsTriggered: boolean;
  } {
    this.simTime += dt;
    this.extraSpinYawRad = extraSpinYawRad;
    const speedMult = Math.max(1.0, buffs?.speedMultiplier ?? 1.0);
    const turboEspresso = Boolean(buffs?.turboEspresso);
    const damageState = buffs?.damageState;
    this.chromeInvincibleActive = Boolean(buffs?.chromeInvincible);
    const bareRims = damageState ? damageState.anyFrontBlown : health01 < 0.55;
    this.currentHealth01 = health01;
    if (this.broadcastDishPivot && this.activeJobForm === 'broadcast') {
      this.broadcastDishPivot.rotation.y += dt * 2.4;
    }
    if (this.broadcastDishPivot2 && this.activeJobForm === 'broadcast' && this.activeJobTier === 2) {
      this.broadcastDishPivot2.rotation.y -= dt * 3.1;
    }
    if (this.winceTimer > 0) {
      this.winceTimer = Math.max(0, this.winceTimer - dt);
    }
    if (this.hornBounceTimer > 0) {
      this.hornBounceTimer = Math.max(0, this.hornBounceTimer - dt);
    }
    if (this.backfireTimer > 0) {
      this.backfireTimer = Math.max(0, this.backfireTimer - dt);
    }
    if (this.damageStage1) this.damageStage1.visible = health01 < 0.70 || this.bustedPoseActive;
    if (this.damageStage2) this.damageStage2.visible = health01 < 0.40 || this.bustedPoseActive;

    if (damageState) {
      this.applyGranularDamageVisuals(damageState, dt);
    } else {
      const lightsBroken =
        this.bustedPoseActive ||
        health01 < 0.35 ||
        (health01 <= 0.45 && Math.sin(this.simTime * 38) <= (health01 < 0.40 ? 0.35 : -0.35));
      this.headlightsIntactState = !lightsBroken;
      if (this.headlightsIntact) this.headlightsIntact.visible = !lightsBroken;
      if (this.headlightsBroken) this.headlightsBroken.visible = lightsBroken;
      if (this.headlightIntactL) this.headlightIntactL.visible = !lightsBroken;
      if (this.headlightBrokenL) this.headlightBrokenL.visible = lightsBroken;
      if (this.headlightIntactR) this.headlightIntactR.visible = !lightsBroken;
      if (this.headlightBrokenR) this.headlightBrokenR.visible = lightsBroken;
      this.setBareRims(bareRims);
    }

    // Deterministic accumulated simTime wince tilt (no performance.now() drift!)
    if (this.sunglassesRoot) {
      const crookedRest =
        (damageState ? damageState.bumperCrooked01 * -0.14 : health01 < 0.40 ? -0.14 : 0.0) +
        (this.bustedPoseActive ? -0.06 : 0.0);
      const winceTilt = this.getWince01() * 0.28 * (Math.sin(this.simTime * 50) >= 0 ? 1 : -1);
      this.sunglassesRoot.rotation.z = crookedRest + winceTilt;
      this.sunglassesRoot.rotation.x = this.getWince01() * 0.10;
    }

    this.setSunglassesHealth(this.bustedPoseActive ? 0.10 : this.currentHealth01);

    // Animate layered comic sonic-boom apology shockwave (matches real blast reach!)
    if (this.shockwaveAge < 0.68) {
      this.shockwaveAge += dt;
      const targetR = 24.0 * this.shockwaveRadiusScale;
      const t = Math.min(1, this.shockwaveAge / 0.58);
      if (t < 1) {
        const ease = 1 - Math.pow(1 - t, 3);
        const radius = 2.2 + ease * (targetR - 2.2);
        this.shockwaveRing.visible = true;
        this.shockwaveRing.scale.set(radius, 1, radius);
        this.shockwaveRingMat.uniforms.uProgress.value = t;
        this.shockwaveRingMat.uniforms.uOpacity.value = (1 - t * t) * 0.95;
      } else {
        this.shockwaveRing.visible = false;
        this.shockwaveRingMat.uniforms.uOpacity.value = 0;
      }

      const echoAge = this.shockwaveAge - 0.07;
      if (echoAge >= 0 && echoAge < 0.58) {
        const te = Math.min(1, echoAge / 0.58);
        const easeE = 1 - Math.pow(1 - te, 2.6);
        const echoR = 2.0 + easeE * (targetR * 0.88 - 2.0);
        this.shockwaveEcho.visible = true;
        this.shockwaveEcho.scale.set(echoR, 1 + (1 - te) * 1.4, echoR);
        this.shockwaveEchoMat.uniforms.uOpacity.value = (1 - te) * 0.72;
      } else {
        this.shockwaveEcho.visible = false;
        this.shockwaveEchoMat.uniforms.uOpacity.value = 0;
      }
    } else {
      this.shockwaveRing.visible = false;
      this.shockwaveEcho.visible = false;
      this.shockwaveRingMat.uniforms.uOpacity.value = 0;
      this.shockwaveEchoMat.uniforms.uOpacity.value = 0;
    }

    const up = this.pos.clone().normalize();

    if (this.bustedPoseActive) {
      // Gentle white radiator steam rising from the crooked busted hood!
      this.smokeTimer += dt;
      if (this.smokeTimer > 0.14) {
        this.smokeTimer = 0;
        const hoodPos = this.pos.clone().addScaledVector(this.forward, 2.2).addScaledVector(up, 2.0);
        particles.emitExhaustSmoke(hoodPos, up, false);
      }
      this.wheeliePitchRad = 0;
      this.clibbinsWobble = 0;
      if (this.activeVariant === 'the-pack') {
        this.bodyRoll = THREE.MathUtils.lerp(this.bodyRoll, 0.88, 1 - Math.exp(-6 * dt));
        this.syncTransform(true);
      }
      return { isDrifting: false, bareRims: true, landedBigAir: false, wheelieCallout: false, clibbinsTriggered: false };
    }

    // 1. Arcade steering around local planet normal
    const right = new THREE.Vector3().crossVectors(this.forward, up).normalize();
    const fwdSpeed = this.velocity.dot(this.forward);
    const latSpeed = this.velocity.dot(right);
    const isDrifting = input.drift && Math.abs(fwdSpeed) > 8.0;

    const maxSpeed = 35.0 * speedMult;
    const accel = (input.throttle >= 0 ? 28.0 : 22.0) * speedMult;
    const nextFwdSpeed = THREE.MathUtils.clamp(
      fwdSpeed + input.throttle * accel * dt,
      -14.0,
      maxSpeed,
    );

    // Steering responsiveness scales cleanly with motion (supports tight drift whip + blown tire pull!)
    const steerScale = Math.min(1.0, Math.abs(fwdSpeed) / 5.5 + 0.15);
    const turnRate = (isDrifting ? 2.55 : 1.75) * steerScale;
    const reverseSign = fwdSpeed < -0.8 ? -1 : 1;
    const effectiveSteer = input.steer + (damageState?.steeringPull ?? 0);
    const yawDelta = -effectiveSteer * turnRate * reverseSign * dt;
    this.forward.applyAxisAngle(up, yawDelta);
    this.forward = parallelTransportForward(this.forward, up);

    const newRight = new THREE.Vector3().crossVectors(this.forward, up).normalize();
    // Lateral grip (snappy normally, slidey when handbrake drifting or on blown rear/front tires!)
    const grip = (isDrifting ? 2.1 : bareRims ? 4.4 : 7.2) * (damageState?.rearGripScale ?? 1.0);
    const nextLatSpeed = latSpeed * Math.exp(-grip * dt);
    const drag = Math.abs(input.throttle) < 0.05 ? 1.15 : 0.25;
    const dampedFwd = nextFwdSpeed * Math.exp(-drag * dt);

    this.velocity
      .copy(this.forward)
      .multiplyScalar(dampedFwd)
      .addScaledVector(newRight, nextLatSpeed);

    // 2. Advance along Small Earth sphere, step vertical jump physics, & parallel-transport forward vector
    let landedBigAir = false;
    if (this.altitude > 0 || this.altVel > 0) {
      this.airborneTime += dt;
      this.altVel -= 24.0 * dt;
      this.altitude += this.altVel * dt;
      if (this.altitude <= 0) {
        this.altitude = 0;
        this.altVel = 0;
        if (this.airborneTime > 0.55) {
          landedBigAir = true;
        }
        this.airborneTime = 0;
      }
    }

    this.pos.addScaledVector(this.velocity, dt);
    this.pos.normalize().multiplyScalar(PLANET_RADIUS + this.altitude);
    const nextUp = this.pos.clone().normalize();
    this.forward = parallelTransportForward(this.forward, nextUp);

    // Keep velocity strictly tangent to the sphere surface
    this.velocity.addScaledVector(nextUp, -this.velocity.dot(nextUp));

    if (this.wallSparkTimer > 0) this.wallSparkTimer = Math.max(0, this.wallSparkTimer - dt);

    // 3. 2-sphere capsule vs tangent-plane OBB building collision with smooth wall-scrape slide
    for (const b of buildings) {
      const hit = resolveTruckCapsuleBuilding(this.pos, this.forward, this.altitude, b);
      if (!hit) continue;

      const resp = computeWallSlideResponse(this.velocity, hit.tangentPush);
      if ((resp.impactSpeed > 6.5 || (Boolean(b.landmarkKind) && resp.impactSpeed > 5.0)) && onBuildingBounce) {
        onBuildingBounce({
          collider: b,
          buildingId: b.buildingId,
          hitPos: hit.hitPos,
          tangentPush: hit.tangentPush,
          impactSpeed: resp.impactSpeed,
        });
      }
      if (b.demolished) {
        // Building just collapsed on this blow: plow straight through the rubble!
        this.velocity.multiplyScalar(0.86);
        continue;
      }

      this.pos.addScaledVector(hit.tangentPush, hit.pen + 0.06);
      this.pos.normalize().multiplyScalar(PLANET_RADIUS + this.altitude);
      this.velocity.copy(resp.velocity);
      this.velocity.addScaledVector(nextUp, -this.velocity.dot(nextUp));

      // Corner nose deflection yaw on glancing front-bumper scrapes (time-scaled to avoid chatter!)
      if (hit.lever > 0 && !resp.isHardSlam && this.velocity.length() > 8) {
        const side = Math.sign(newRight.dot(hit.tangentPush));
        if (side !== 0) {
          this.forward.applyAxisAngle(nextUp, -side * Math.min(0.018, 0.9 * dt));
          this.forward = parallelTransportForward(this.forward, nextUp);
        }
      }

      if (!resp.isHardSlam && this.velocity.length() > 7 && this.wallSparkTimer <= 0) {
        this.wallSparkTimer = 0.05;
        particles.emitSparks(hit.hitPos, this.forward.clone().negate(), nextUp, 2);
      }
    }

    this.speed = this.velocity.length();
    this.wheelSpin += fwdSpeed * dt * 1.9;
    const isChopper = this.activeVariant === 'the-pack';
    let wheelieCallout = false;
    let clibbinsTriggered = false;
    if (isChopper) {
      const frame = this.chopperMechanic.step({
        dt,
        speed: this.speed,
        steer: input.steer,
        driftHeld: input.drift,
        airborne: this.altitude > 0.15,
        onGrass,
      });
      this.wheeliePitchRad = frame.wheeliePitchRad;
      this.clibbinsWobble = frame.clibbinsWobble;
      wheelieCallout = frame.wheelieCalloutTriggered;
      clibbinsTriggered = frame.clibbinsTriggered;
    } else {
      this.wheeliePitchRad = 0;
      this.clibbinsWobble = 0;
    }

    const targetSteerAngle = THREE.MathUtils.clamp(-input.steer * 0.48, -0.52, 0.52);
    this.steerVisualAngle = THREE.MathUtils.lerp(
      this.steerVisualAngle,
      targetSteerAngle,
      1 - Math.exp(-12 * dt),
    );
    const targetRoll = isChopper
      ? THREE.MathUtils.clamp(
          input.steer * (isDrifting ? 0.44 : 0.34) * Math.min(1, this.speed / 18) +
            this.clibbinsWobble * 0.24,
          -0.48,
          0.48,
        )
      : THREE.MathUtils.clamp(-input.steer * (isDrifting ? 0.19 : 0.09) * (this.speed / 24), -0.22, 0.22);
    this.bodyRoll = THREE.MathUtils.lerp(this.bodyRoll, targetRoll, 1 - Math.exp(-(isChopper ? 10 : 8) * dt));

    this.syncTransform();

    // Steer front WheelPivots on Y-axis & roll child Wheel* meshes on X-axis
    if (this.wheelPivotFL) this.wheelPivotFL.rotation.y = this.steerVisualAngle;
    if (this.wheelPivotFR && !isChopper) this.wheelPivotFR.rotation.y = this.steerVisualAngle;
    for (const w of this.wheelNodes) {
      w.rotation.x = -this.wheelSpin;
    }

    // 4. Emit glowing orange rim sparks & flames at EACH blown wheel's exact world position!
    const backDir = this.forward.clone().negate();
    this.sparkTimer += dt;
<<<<<<< HEAD
    const anyBlownWheel = damageState ? damageState.blownCount > 0 : bareRims;
    if ((anyBlownWheel && this.speed > 5) || (isDrifting && this.speed > 10)) {
      const interval = anyBlownWheel ? 0.032 : 0.045;
      if (this.sparkTimer >= interval) {
        this.sparkTimer = 0;
        const wPos = new THREE.Vector3();
        if (damageState && damageState.blownCount > 0) {
          for (const wid of ALL_WHEEL_IDS) {
            if (!damageState.wheels[wid]) {
              if (this.getWheelWorldPosition(wid, wPos)) {
                wPos.addScaledVector(nextUp, -0.25);
                particles.emitSparks(wPos, backDir, nextUp, 2);
                if (this.speed > 16) particles.emitFlame(wPos, backDir, nextUp);
              }
            }
=======
    const chopperWheelie = isChopper && this.wheeliePitchRad > 0.12;
    if ((bareRims && this.speed > 6) || (isDrifting && this.speed > 10) || chopperWheelie) {
      const interval = bareRims || chopperWheelie ? 0.028 : 0.045;
      if (this.sparkTimer >= interval) {
        this.sparkTimer = 0;
        if (isChopper) {
          const rearWheel = this.pos
            .clone()
            .addScaledVector(this.forward, -1.65)
            .addScaledVector(nextUp, 0.22);
          particles.emitSparks(rearWheel, backDir, nextUp, bareRims || chopperWheelie ? 4 : 2);
          if ((bareRims && this.speed > 14) || chopperWheelie || isDrifting) {
            particles.emitFlame(rearWheel, backDir, nextUp);
>>>>>>> a7048b0 (feat: add selectable THE_PACK flaming skeleton chopper rig)
          }
        } else {
          const fl = this.pos
            .clone()
            .addScaledVector(this.forward, 1.45)
            .addScaledVector(newRight, -1.15)
            .addScaledVector(nextUp, 0.22);
          const fr = this.pos
            .clone()
            .addScaledVector(this.forward, 1.45)
            .addScaledVector(newRight, 1.15)
            .addScaledVector(nextUp, 0.22);
          const sparkCount = bareRims ? 3 : 2;
          particles.emitSparks(fl, backDir, nextUp, sparkCount);
          particles.emitSparks(fr, backDir, nextUp, sparkCount);
          if (bareRims && this.speed > 16) {
            particles.emitFlame(fl, backDir, nextUp);
            particles.emitFlame(fr, backDir, nextUp);
          }
        }
      }
    }

    if (damageState?.radiatorSteam) {
      this.steamTimer += dt;
      if (this.steamTimer >= 0.14) {
        this.steamTimer = 0;
        const hoodPos = this.pos
          .clone()
          .addScaledVector(this.forward, 2.2)
          .addScaledVector(nextUp, 2.0);
        particles.emitExhaustSmoke(hoodPos, nextUp, false);
      }
    }

    this.smokeTimer += dt;
    if (this.smokeTimer > (this.speed > 10 ? 0.07 : 0.22)) {
      this.smokeTimer = 0;
      const worldTip = new THREE.Vector3();
      for (const tip of [this.stackTipL, this.stackTipR]) {
        if (tip) {
          tip.getWorldPosition(worldTip);
          particles.emitExhaustSmoke(worldTip, nextUp, true);
        }
      }
    }

    if ((turboEspresso && this.backfireTimer <= 0) || (this.speed > 31.5 && input.throttle > 0.5 && this.backfireTimer <= 0)) {
      this.backfireTimer = turboEspresso ? 0.09 : 0.36;
      this.triggerBackfire(
        particles,
        this.activeJobForm === 'tanker',
        this.activeJobForm === 'tanker' && this.activeJobTier === 2,
      );
    }

    return { isDrifting, bareRims, landedBigAir, wheelieCallout, clibbinsTriggered };
  }

  private syncTransform(ditchTilt = false): void {
    const basis = surfaceBasis(this.pos, this.forward);
    this.group.position.copy(this.pos);
    this.group.quaternion.copy(basis.quaternion);
    if (!ditchTilt && Math.abs(this.extraSpinYawRad) > 0.0005) {
      const spinQ = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        this.extraSpinYawRad,
      );
      this.group.quaternion.multiply(spinQ);
    }
    const hornEnv = !ditchTilt && this.hornBounceTimer > 0 ? this.hornBounceTimer / 0.45 : 0;
    const hornBounce = hornEnv > 0 ? Math.sin((1 - hornEnv) * Math.PI * 5) * hornEnv : 0;
    const displayRoll = this.bodyRoll + hornBounce * 0.14;
    if (Math.abs(displayRoll) > 0.001) {
      const rollQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), displayRoll);
      this.group.quaternion.multiply(rollQ);
    }
    if (!ditchTilt && (this.altitude > 0.05 || hornEnv > 0 || this.wheeliePitchRad > 0.002)) {
      const pitchAmt =
        (this.altitude > 0.05 ? THREE.MathUtils.clamp(this.altVel * 0.026, -0.22, 0.34) : 0) +
        Math.abs(hornBounce) * 0.09 +
        this.wheeliePitchRad;
      const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchAmt);
      this.group.quaternion.multiply(pitchQ);
    }
    if (ditchTilt) {
      // Slight nose-down dip into the highway ditch!
      const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.14);
      this.group.quaternion.multiply(pitchQ);
    }
    if (this.body) {
      this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y, z: this.pos.z });
      const q = this.group.quaternion;
      this.body.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    }
  }

  getPosition(): THREE.Vector3 {
    return this.pos.clone();
  }

  getForward(): THREE.Vector3 {
    return this.forward.clone();
  }

  getVelocity(): THREE.Vector3 {
    return this.velocity.clone();
  }

  getSpeed(): number {
    return this.speed;
  }

  isHeadlightsIntact(): boolean {
    return this.headlightsIntactState;
  }

  captureReplayPose(jawOpen: number, damage: TruckDamageSnapshot): HighlightTruckPose {
    let blownWheelMask = 0;
    for (let i = 0; i < ALL_WHEEL_IDS.length; i++) {
      if (!damage.wheels[ALL_WHEEL_IDS[i]]) blownWheelMask |= 1 << i;
    }
    return {
      pos: [this.pos.x, this.pos.y, this.pos.z],
      forward: [this.forward.x, this.forward.y, this.forward.z],
      altitude: this.altitude,
      altVel: this.altVel,
      bodyRoll: this.bodyRoll,
      extraSpinYawRad: this.extraSpinYawRad,
      wheelSpin: this.wheelSpin,
      steerVisualAngle: this.steerVisualAngle,
      jawOpen,
      wince01: this.getWince01(),
      health01: this.currentHealth01,
      jobForm: this.activeJobForm,
      jobTier: this.activeJobTier,
      blownWheelMask,
      rightLensMissing: damage.rightLensMissing,
      bumperCrooked01: damage.bumperCrooked01,
      stackRightBent01: damage.stackRightBent01,
    };
  }

  saveReplayState(): TruckSavedReplayState {
    const tireVis: Partial<Record<WheelId, boolean>> = {};
    const rimEmissive: Partial<Record<WheelId, { color: number; intensity: number }>> = {};
    for (const wid of ALL_WHEEL_IDS) {
      const slot = this.wheelSlots[wid];
      if (!slot) continue;
      if (slot.tire) tireVis[wid] = slot.tire.visible;
      if (slot.rimMat) {
        rimEmissive[wid] = {
          color: slot.rimMat.emissive.getHex(),
          intensity: slot.rimMat.emissiveIntensity,
        };
      }
    }
    return {
      pos: this.pos.clone(),
      forward: this.forward.clone(),
      altitude: this.altitude,
      altVel: this.altVel,
      bodyRoll: this.bodyRoll,
      extraSpinYawRad: this.extraSpinYawRad,
      wheelSpin: this.wheelSpin,
      steerVisualAngle: this.steerVisualAngle,
      winceTimer: this.winceTimer,
      winceSeverity: this.winceSeverity,
      currentHealth01: this.currentHealth01,
      activeJobForm: this.activeJobForm,
      activeJobTier: this.activeJobTier,
      bustedPoseActive: this.bustedPoseActive,
      jawRotX: this.jawPivot?.rotation.x ?? 0,
      rightLensVisible: this.rightLensSocket?.visible ?? true,
      bumperRotZ: this.frontBumperPivot?.rotation.z ?? 0,
      stackRotZ: this.stackRightPivot?.rotation.z ?? 0,
      tireVis,
      rimEmissive,
    };
  }

  applyReplayPose(pose: HighlightTruckPose): void {
    this.bustedPoseActive = false;
    this.pos.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    this.forward.set(pose.forward[0], pose.forward[1], pose.forward[2]);
    const up = this.pos.clone().normalize();
    this.forward = parallelTransportForward(this.forward, up);
    this.altitude = pose.altitude;
    this.altVel = pose.altVel;
    this.bodyRoll = pose.bodyRoll;
    this.extraSpinYawRad = pose.extraSpinYawRad;
    this.wheelSpin = pose.wheelSpin;
    this.steerVisualAngle = pose.steerVisualAngle;
    this.winceTimer = pose.wince01 > 0.05 ? 0.35 : 0;
    this.winceSeverity = pose.wince01;
    this.currentHealth01 = pose.health01;

    const poseTier: JobFormTier = pose.jobTier === 2 ? 2 : 1;
    if (this.activeJobForm !== pose.jobForm || this.activeJobTier !== poseTier) {
      this.setJobForm(pose.jobForm, poseTier);
    }

    for (let i = 0; i < ALL_WHEEL_IDS.length; i++) {
      const wid = ALL_WHEEL_IDS[i];
      const slot = this.wheelSlots[wid];
      if (!slot) continue;
      const intact = (pose.blownWheelMask & (1 << i)) === 0;
      if (slot.tire) slot.tire.visible = intact;
      if (slot.rimMat) {
        slot.rimMat.emissive.setHex(intact ? 0x000000 : 0xff4500);
        slot.rimMat.emissiveIntensity = intact ? 0 : 2.4;
      }
    }
    if (this.rightLensSocket) this.rightLensSocket.visible = !pose.rightLensMissing;
    if (this.frontBumperPivot) this.frontBumperPivot.rotation.z = -0.17 * pose.bumperCrooked01;
    if (this.stackRightPivot) this.stackRightPivot.rotation.z = -0.34 * pose.stackRightBent01;

    if (this.wheelPivotFL) this.wheelPivotFL.rotation.y = this.steerVisualAngle;
    if (this.wheelPivotFR) this.wheelPivotFR.rotation.y = this.steerVisualAngle;
    for (const w of this.wheelNodes) w.rotation.x = -this.wheelSpin;

    this.shockwaveRing.visible = false;
    this.shockwaveEcho.visible = false;
    this.setJawOpen(pose.jawOpen);
    this.setSunglassesHealth(pose.health01);
    this.syncTransform(false);
  }

  restoreReplayState(saved: TruckSavedReplayState): void {
    this.pos.copy(saved.pos);
    this.forward.copy(saved.forward);
    this.altitude = saved.altitude;
    this.altVel = saved.altVel;
    this.bodyRoll = saved.bodyRoll;
    this.extraSpinYawRad = saved.extraSpinYawRad;
    this.wheelSpin = saved.wheelSpin;
    this.steerVisualAngle = saved.steerVisualAngle;
    this.winceTimer = saved.winceTimer;
    this.winceSeverity = saved.winceSeverity;
    this.currentHealth01 = saved.currentHealth01;
    this.bustedPoseActive = saved.bustedPoseActive;

    if (this.activeJobForm !== saved.activeJobForm || this.activeJobTier !== saved.activeJobTier) {
      this.setJobForm(saved.activeJobForm, saved.activeJobTier);
    }
    for (const wid of ALL_WHEEL_IDS) {
      const slot = this.wheelSlots[wid];
      if (!slot) continue;
      if (slot.tire && saved.tireVis[wid] !== undefined) slot.tire.visible = saved.tireVis[wid]!;
      const re = saved.rimEmissive[wid];
      if (slot.rimMat && re) {
        slot.rimMat.emissive.setHex(re.color);
        slot.rimMat.emissiveIntensity = re.intensity;
      }
    }
    if (this.jawPivot) this.jawPivot.rotation.x = saved.jawRotX;
    if (this.rightLensSocket) this.rightLensSocket.visible = saved.rightLensVisible;
    if (this.frontBumperPivot) this.frontBumperPivot.rotation.z = saved.bumperRotZ;
    if (this.stackRightPivot) this.stackRightPivot.rotation.z = saved.stackRotZ;
    if (this.wheelPivotFL) this.wheelPivotFL.rotation.y = this.steerVisualAngle;
    if (this.wheelPivotFR) this.wheelPivotFR.rotation.y = this.steerVisualAngle;
    for (const w of this.wheelNodes) w.rotation.x = -this.wheelSpin;

    this.setSunglassesHealth(saved.bustedPoseActive ? 0.1 : saved.currentHealth01);
    this.shockwaveRing.visible = !saved.bustedPoseActive && this.shockwaveAge < 0.58;
    const echoAge = this.shockwaveAge - 0.07;
    this.shockwaveEcho.visible = !saved.bustedPoseActive && echoAge >= 0 && echoAge < 0.58;
    this.syncTransform(saved.bustedPoseActive);
  }
}
