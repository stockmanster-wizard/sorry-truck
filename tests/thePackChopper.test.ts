import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildThePackChopperModel } from '../src/entities/ThePackChopperModel';
import { isValidTruckVariant } from '../src/entities/SorryTruck';

function countVisibleMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (!cur.visible) return;
      cur = cur.parent;
    }
    count++;
  });
  return count;
}

describe('THE_PACK Skeleton Chopper procedural model', () => {
  it('registers the-pack as a valid TruckVariant', () => {
    expect(isValidTruckVariant('the-pack')).toBe(true);
    expect(isValidTruckVariant('pit-viper')).toBe(true);
    expect(isValidTruckVariant('skull')).toBe(true);
    expect(isValidTruckVariant('unknown-rig')).toBe(false);
  });

  it('exposes every required SorryTruck & HOG CAM named node', () => {
    const model = buildThePackChopperModel();
    const requiredNodes = [
      'JawPivot',
      'SunglassesRoot',
      'DamageStage1',
      'DamageStage2',
      'TireFL',
      'TireFR',
      'RimFL',
      'RimFR',
      'WheelPivotFL',
      'WheelPivotFR',
      'WheelFL',
      'WheelFR',
      'HeadlightsIntact',
      'HeadlightsBroken',
      'StackTipL',
      'StackTipR',
    ];
    for (const name of requiredNodes) {
      expect(model.getObjectByName(name), `missing ${name}`).toBeTruthy();
    }
  });

  it('fits strictly within Josh draw-call budget (<= 34 intact, <= 38 max damaged)', () => {
    const model = buildThePackChopperModel();
    const intactDrawCalls = countVisibleMeshes(model);
    expect(intactDrawCalls).toBeGreaterThan(8);
    expect(intactDrawCalls).toBeLessThanOrEqual(34);

    // Enable both damage stages and verify worst-case draw calls stay well under <= 38 Facecam cap
    const dmg1 = model.getObjectByName('DamageStage1');
    const dmg2 = model.getObjectByName('DamageStage2');
    if (dmg1) dmg1.visible = true;
    if (dmg2) dmg2.visible = true;
    const damagedDrawCalls = countVisibleMeshes(model);
    expect(damagedDrawCalls).toBeLessThanOrEqual(38);
  });
});
