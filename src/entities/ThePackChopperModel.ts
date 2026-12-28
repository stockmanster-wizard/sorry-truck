import * as THREE from 'three';
import { createRigCanvasTexture, RigGeometryBatcher } from './ProceduralRigUtils';

/** Airbrushed obsidian-black tank with blazing orange/gold heavy-metal flames. */
function makeFlameTankTexture(): THREE.CanvasTexture | null {
  return createRigCanvasTexture(512, 256, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1c181e');
    bg.addColorStop(0.55, '#0f0c11');
    bg.addColorStop(1, '#261410');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Sweeping airbrush flame tongues licking from front to back
    for (let i = 0; i < 6; i++) {
      const y = 32 + i * 38;
      const g = ctx.createLinearGradient(0, y, w * 0.88, y);
      g.addColorStop(0, '#fff275');
      g.addColorStop(0.28, '#ff7b00');
      g.addColorStop(0.65, '#d91e00');
      g.addColorStop(1, 'rgba(180, 15, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, y - 16);
      ctx.bezierCurveTo(w * 0.25, y - 26, w * 0.55, y + 12, w * 0.88, y - 4);
      ctx.bezierCurveTo(w * 0.55, y + 24, w * 0.28, y + 8, 0, y + 18);
      ctx.closePath();
      ctx.fill();
    }

    // Chrome pinstripe accent along tank waist
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(16, h * 0.5);
    ctx.lineTo(w - 20, h * 0.5);
    ctx.stroke();
  });
}

/** Leather kutte back-patch texture: "THE PACK" rocker + flaming skull emblem. */
function makeKutteVestTexture(): THREE.CanvasTexture | null {
  return createRigCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#151216';
    ctx.fillRect(0, 0, w, h);

    // Subtle leather grain + stitched seam border
    ctx.strokeStyle = '#332c35';
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.setLineDash([]);

    // Top rocker: THE PACK
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 38px Impact, "Arial Black", sans-serif';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#000000';
    const topGrad = ctx.createLinearGradient(0, 26, 0, 68);
    topGrad.addColorStop(0, '#ffe866');
    topGrad.addColorStop(0.55, '#ff6a00');
    topGrad.addColorStop(1, '#d91e00');
    ctx.strokeText('THE PACK', w * 0.5, 48);
    ctx.fillStyle = topGrad;
    ctx.fillText('THE PACK', w * 0.5, 48);

    // Center flaming skull badge
    const fire = ctx.createRadialGradient(w * 0.5, 134, 10, w * 0.5, 134, 54);
    fire.addColorStop(0, '#fff275');
    fire.addColorStop(0.45, '#ff6a00');
    fire.addColorStop(1, 'rgba(200, 20, 0, 0)');
    ctx.fillStyle = fire;
    ctx.beginPath();
    ctx.arc(w * 0.5, 134, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ece6d8';
    ctx.beginPath();
    ctx.arc(w * 0.5, 128, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(w * 0.5 - 15, 146, 30, 16);
    ctx.fillStyle = '#140c0c';
    ctx.beginPath();
    ctx.arc(w * 0.5 - 10, 126, 6, 0, Math.PI * 2);
    ctx.arc(w * 0.5 + 10, 126, 6, 0, Math.PI * 2);
    ctx.fill();

    // Bottom rocker: AROOOOO!
    ctx.font = '900 32px Impact, "Arial Black", sans-serif';
    const botGrad = ctx.createLinearGradient(0, 192, 0, 224);
    botGrad.addColorStop(0, '#ffffff');
    botGrad.addColorStop(0.5, '#cbd5e1');
    botGrad.addColorStop(1, '#64748b');
    ctx.strokeText('AROOOOO!', w * 0.5, 208);
    ctx.fillStyle = botGrad;
    ctx.fillText('AROOOOO!', w * 0.5, 208);
  });
}

/** Chrome-flame mirrored aviator visor texture. */
function makeFlameVisorTexture(): THREE.CanvasTexture | null {
  return createRigCanvasTexture(256, 128, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#fff3a1');
    g.addColorStop(0.32, '#ff8800');
    g.addColorStop(0.62, '#d62828');
    g.addColorStop(1, '#2b0a0a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Specular chrome horizon band
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(0, h * 0.16, w, h * 0.12);
  });
}

/** Rear sissy-bar license plate texture: "SORRRY!" in heavy chrome/flame WordArt. */
function makeChopperPlateTexture(): THREE.CanvasTexture | null {
  return createRigCanvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#120f14';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ff6a00';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, w - 12, h - 12);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 50px Impact, "Arial Black", sans-serif';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#000000';
    const grad = ctx.createLinearGradient(0, 28, 0, 96);
    grad.addColorStop(0, '#fff275');
    grad.addColorStop(0.5, '#ff6a00');
    grad.addColorStop(1, '#e11d00');
    ctx.strokeText('SORRRY!', w * 0.5, h * 0.54);
    ctx.fillStyle = grad;
    ctx.fillText('SORRRY!', w * 0.5, h * 0.54);
  });
}

/**
 * Builds the procedural 3D THE_PACK Flaming Skeleton Chopper matching the exact
 * coordinate frame and node naming contract of `sorry_truck.glb`:
 * - Forward = -Z, Up = +Y, Right = +X, ground at Y = 0
 * - Named nodes: JawPivot, SunglassesRoot, DamageStage1, DamageStage2,
 *   TireFL/FR, RimFL/FR, WheelPivotFL/FR, WheelFL/FR, HeadlightsIntact/Broken, StackTipL/R
 * - Strictly material-batched (~22 intact / ~25 max damaged draw calls, well under <= 38 cap).
 */
export function buildThePackChopperModel(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'ThePackChopperRoot';

  const tankTex = makeFlameTankTexture();
  const vestTex = makeKutteVestTexture();
  const visorTex = makeFlameVisorTexture();
  const plateTex = makeChopperPlateTexture();

  // Shared PBR materials (kept minimal for strict draw-call batching)
  const matChrome = new THREE.MeshStandardMaterial({
    name: 'PackChrome',
    color: 0xeaf1fa,
    metalness: 0.95,
    roughness: 0.12,
  });
  const matDarkIron = new THREE.MeshStandardMaterial({
    name: 'PackDarkIron',
    color: 0x1b1920,
    metalness: 0.62,
    roughness: 0.44,
  });
  const matBone = new THREE.MeshStandardMaterial({
    name: 'PackBoneIvory',
    color: 0xece4d0,
    metalness: 0.06,
    roughness: 0.62,
  });
  const matLeatherVest = new THREE.MeshStandardMaterial({
    name: 'PackLeatherVest',
    color: 0xffffff,
    map: vestTex,
    metalness: 0.1,
    roughness: 0.78,
  });
  const matFlameTank = new THREE.MeshStandardMaterial({
    name: 'PackFlameTank',
    color: 0xffffff,
    map: tankTex,
    metalness: 0.55,
    roughness: 0.24,
  });
  const matTailLight = new THREE.MeshStandardMaterial({
    name: 'PackTailLight',
    color: 0xff2200,
    emissive: 0xff2200,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const matPlate = new THREE.MeshStandardMaterial({
    name: 'PackLicensePlate',
    color: 0xffffff,
    map: plateTex,
    emissive: 0xff5500,
    emissiveMap: plateTex,
    emissiveIntensity: 0.65,
    roughness: 0.35,
  });
  const matFlameCore = new THREE.MeshStandardMaterial({
    name: 'PackFlameCore',
    color: 0xfff08a,
    emissive: 0xffaa00,
    emissiveIntensity: 2.8,
    roughness: 0.25,
  });
  const matFlameOuter = new THREE.MeshStandardMaterial({
    name: 'PackFlameOuter',
    color: 0xff4d00,
    emissive: 0xff3300,
    emissiveIntensity: 2.0,
    roughness: 0.35,
  });
  const matEyePupil = new THREE.MeshStandardMaterial({
    name: 'GlowingEyePupil',
    color: 0xffc83d,
    emissive: 0xff6a00,
    emissiveIntensity: 3.4,
    roughness: 0.15,
  });
  const matVisor = new THREE.MeshStandardMaterial({
    name: 'SunglassesLens',
    color: 0xffffff,
    map: visorTex,
    emissive: 0xff6a00,
    emissiveMap: visorTex,
    emissiveIntensity: 0.85,
    metalness: 0.82,
    roughness: 0.14,
  });
  const matHeadlight = new THREE.MeshStandardMaterial({
    name: 'PackHeadlight',
    color: 0xfff6dd,
    emissive: 0xffe4a0,
    emissiveIntensity: 2.8,
    roughness: 0.12,
  });
  const matHeadlightBroken = new THREE.MeshStandardMaterial({
    name: 'PackHeadlightBroken',
    color: 0x262228,
    roughness: 0.82,
  });
  const matTire = new THREE.MeshStandardMaterial({
    name: 'PackTire',
    color: 0x16161a,
    roughness: 0.88,
    metalness: 0.05,
  });
  const matRim = new THREE.MeshStandardMaterial({
    name: 'PackRim',
    color: 0xe6edf5,
    metalness: 0.94,
    roughness: 0.16,
  });
  const matScorch = new THREE.MeshStandardMaterial({
    name: 'PackDamageScorch',
    color: 0x18100d,
    emissive: 0xff3d00,
    emissiveIntensity: 0.55,
    roughness: 0.9,
  });
  const matCrack = new THREE.MeshStandardMaterial({
    name: 'PackLensCrack',
    color: 0xffe066,
    emissive: 0xff5500,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });

  // =========================================================================
  // 1. STATIC CHOPPER FRAME + ENGINE + PIPES + SKELETON TORSO/LIMBS (7 draw calls)
  // =========================================================================
  const bodyBatch = new RigGeometryBatcher();

  // Lower twin-cradle frame rails + backbone tube
  bodyBatch.add(new THREE.CylinderGeometry(0.08, 0.08, 2.9, 8), matDarkIron, [-0.28, 0.54, 0.25], [Math.PI / 2, 0, 0]);
  bodyBatch.add(new THREE.CylinderGeometry(0.08, 0.08, 2.9, 8), matDarkIron, [0.28, 0.54, 0.25], [Math.PI / 2, 0, 0]);
  bodyBatch.add(new THREE.CylinderGeometry(0.09, 0.09, 2.35, 8), matDarkIron, [0, 1.38, -0.35], [Math.PI / 2 - 0.36, 0, 0]);
  // Steering neck headtube
  bodyBatch.add(new THREE.CylinderGeometry(0.14, 0.14, 0.56, 10), matChrome, [0, 1.78, -1.32], [0.64, 0, 0]);

  // Teardrop flame fuel tank
  bodyBatch.add(new THREE.SphereGeometry(0.56, 14, 10), matFlameTank, [0, 1.56, -0.45], [0.22, 0, 0], [0.76, 0.64, 1.55]);
  // Chrome gas cap
  bodyBatch.add(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), matChrome, [0, 1.92, -0.52]);

  // Exposed V-Twin engine block + 2 angled finned cylinders + chrome air cleaner
  bodyBatch.add(new THREE.BoxGeometry(0.74, 0.52, 0.96), matDarkIron, [0, 0.78, -0.18]);
  bodyBatch.add(new THREE.CylinderGeometry(0.24, 0.22, 0.72, 10), matDarkIron, [0, 1.15, -0.42], [-0.42, 0, 0]);
  bodyBatch.add(new THREE.CylinderGeometry(0.24, 0.22, 0.72, 10), matDarkIron, [0, 1.15, 0.06], [0.42, 0, 0]);
  bodyBatch.add(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 10), matChrome, [0, 1.44, -0.54], [-0.42, 0, 0]);
  bodyBatch.add(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 10), matChrome, [0, 1.44, 0.18], [0.42, 0, 0]);
  bodyBatch.add(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 12), matChrome, [0.42, 1.14, -0.18], [0, 0, Math.PI / 2]);

  // Twin upswept chrome shotgun exhaust pipes (left & right)
  for (const side of [-1, 1] as const) {
    bodyBatch.add(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 8), matChrome, [side * 0.58, 0.76, 0.85], [Math.PI / 2, 0, 0]);
    bodyBatch.add(new THREE.CylinderGeometry(0.095, 0.08, 0.92, 8), matChrome, [side * 0.64, 1.02, 2.08], [Math.PI / 2 - 0.56, 0, 0]);
  }

  // Rear swingarm + bobbed rear fender + chrome sissy bar + glowing tail light + plate
  bodyBatch.add(new THREE.BoxGeometry(0.92, 0.16, 1.25), matDarkIron, [0, 0.66, 1.35]);
  bodyBatch.add(new THREE.CylinderGeometry(0.76, 0.76, 0.92, 12, 1, true, -Math.PI * 0.35, Math.PI * 0.72), matFlameTank, [0, 0.70, 1.65], [0, 0, Math.PI / 2]);
  // Tall chrome sissy bar uprights + pointed arch
  bodyBatch.add(new THREE.CylinderGeometry(0.055, 0.055, 1.95, 8), matChrome, [-0.32, 1.98, 2.02], [0.16, 0, 0]);
  bodyBatch.add(new THREE.CylinderGeometry(0.055, 0.055, 1.95, 8), matChrome, [0.32, 1.98, 2.02], [0.16, 0, 0]);
  bodyBatch.add(new THREE.CylinderGeometry(0.055, 0.055, 0.68, 8), matChrome, [0, 2.92, 2.17], [0, 0, Math.PI / 2]);
  // Tail light & license plate on rear fender/sissy bar
  bodyBatch.add(new THREE.BoxGeometry(0.36, 0.18, 0.14), matTailLight, [0, 1.28, 2.38]);
  bodyBatch.add(new THREE.BoxGeometry(0.62, 0.32, 0.05), matPlate, [0, 1.66, 2.12], [0.16, 0, 0]);

  // Low leather saddle
  bodyBatch.add(new THREE.BoxGeometry(0.66, 0.22, 0.96), matDarkIron, [0, 1.18, 0.68], [-0.14, 0, 0]);

  // Skeleton Rider: leather kutte torso + bony spine/ribcage + pelvis + legs + raised arms gripping ape-hangers
  // Kutte vest torso (faces backward too so "THE PACK" back patch shines in chase cam!)
  bodyBatch.add(new THREE.BoxGeometry(0.86, 0.98, 0.48), matLeatherVest, [0, 1.88, 0.56], [-0.16, 0, 0]);
  // Exposed rib bars on front chest
  for (let r = 0; r < 3; r++) {
    bodyBatch.add(new THREE.BoxGeometry(0.54, 0.08, 0.14), matBone, [0, 1.66 + r * 0.18, 0.30], [-0.16, 0, 0]);
  }
  // Neck vertebrae + shoulders
  bodyBatch.add(new THREE.CylinderGeometry(0.11, 0.13, 0.28, 8), matBone, [0, 2.44, 0.44]);
  // Raised skeleton arms reaching forward & up to ape-hanger grips
  for (const side of [-1, 1] as const) {
    // Upper arm
    bodyBatch.add(new THREE.CylinderGeometry(0.085, 0.075, 0.82, 8), matBone, [side * 0.62, 2.22, 0.10], [1.18, side * 0.25, 0]);
    // Forearm reaching grips
    bodyBatch.add(new THREE.CylinderGeometry(0.075, 0.065, 0.84, 8), matBone, [side * 0.84, 2.34, -0.58], [1.46, -side * 0.12, 0]);
    // Bony fist on grip
    bodyBatch.add(new THREE.SphereGeometry(0.12, 8, 6), matBone, [side * 0.92, 2.38, -0.98]);
    // Thighs & shins planted forward on highway pegs
    bodyBatch.add(new THREE.CylinderGeometry(0.10, 0.09, 0.86, 8), matDarkIron, [side * 0.44, 1.12, 0.14], [1.38, side * 0.18, 0]);
    bodyBatch.add(new THREE.CylinderGeometry(0.09, 0.08, 0.72, 8), matDarkIron, [side * 0.56, 0.82, -0.44], [0.58, 0, 0]);
    // Heavy biker boot on highway peg
    bodyBatch.add(new THREE.BoxGeometry(0.22, 0.20, 0.44), matDarkIron, [side * 0.58, 0.62, -0.78]);
    bodyBatch.add(new THREE.CylinderGeometry(0.045, 0.045, 0.36, 6), matChrome, [side * 0.56, 0.52, -0.68], [0, 0, Math.PI / 2]);
  }

  bodyBatch.flush(root, 'PackBody');

  // =========================================================================
  // 2. FLAMING SKELETON SKULL HEAD (4 draw calls)
  // =========================================================================
  const skullGroup = new THREE.Group();
  skullGroup.name = 'PackSkull';
  skullGroup.position.set(0, 2.74, 0.38);
  root.add(skullGroup);

  const skullBatch = new RigGeometryBatcher();
  // Stylized oversized cranium & cheekbones (reads crisp in chase cam & 88px mobile Facecam!)
  skullBatch.add(new THREE.SphereGeometry(0.39, 14, 10), matBone, [0, 0.08, 0], [0, 0, 0], [0.95, 1.05, 1.05]);
  skullBatch.add(new THREE.BoxGeometry(0.56, 0.24, 0.48), matBone, [0, -0.14, -0.12]);
  // Upper teeth row
  for (let t = -2; t <= 2; t++) {
    skullBatch.add(new THREE.BoxGeometry(0.07, 0.11, 0.07), matBone, [t * 0.095, -0.28, -0.34]);
  }
  // Glowing molten eye pupils recessed behind the visor
  skullBatch.add(new THREE.SphereGeometry(0.085, 8, 6), matEyePupil, [-0.15, 0.04, -0.34]);
  skullBatch.add(new THREE.SphereGeometry(0.085, 8, 6), matEyePupil, [0.15, 0.04, -0.34]);

  // Layered low-poly flaming skull crown (inner bright gold core + outer molten orange tips)
  const flameOffsets: Array<[number, number, number, number, number]> = [
    [0, 0.52, -0.02, 0.22, 0.68],
    [-0.22, 0.44, 0.05, 0.16, 0.52],
    [0.22, 0.44, 0.05, 0.16, 0.52],
    [0, 0.46, 0.22, 0.18, 0.56],
    [-0.16, 0.36, -0.18, 0.13, 0.40],
    [0.16, 0.36, -0.18, 0.13, 0.40],
  ];
  for (const [fx, fy, fz, rad, h] of flameOffsets) {
    skullBatch.add(new THREE.ConeGeometry(rad, h, 7), matFlameOuter, [fx, fy, fz], [0.24, 0, -fx * 0.45]);
    skullBatch.add(new THREE.ConeGeometry(rad * 0.56, h * 0.66, 6), matFlameCore, [fx * 0.85, fy - 0.06, fz - 0.02], [0.18, 0, -fx * 0.3]);
  }
  skullBatch.flush(skullGroup, 'PackSkull');

  // =========================================================================
  // 3. ARTICULATED JAW PIVOT (2 draw calls — opens on "AROOO! SORRY!!" scream)
  // =========================================================================
  const jawPivot = new THREE.Group();
  jawPivot.name = 'JawPivot';
  jawPivot.position.set(0, 2.48, 0.24);
  root.add(jawPivot);

  const jawBatch = new RigGeometryBatcher();
  jawBatch.add(new THREE.BoxGeometry(0.46, 0.16, 0.44), matBone, [0, -0.06, -0.12]);
  for (let t = -2; t <= 2; t++) {
    jawBatch.add(new THREE.BoxGeometry(0.065, 0.09, 0.065), matBone, [t * 0.09, 0.04, -0.30]);
  }
  // Glowing molten vocalizer core inside mouth
  jawBatch.add(new THREE.SphereGeometry(0.14, 8, 6), matFlameCore, [0, 0.01, -0.14], [0, 0, 0], [1.2, 0.7, 1.0]);
  jawBatch.flush(jawPivot, 'PackJaw');

  // =========================================================================
  // 4. SUNGLASSES ROOT (2 draw calls — chrome-flame biker visor)
  // =========================================================================
  const sunglassesRoot = new THREE.Group();
  sunglassesRoot.name = 'SunglassesRoot';
  sunglassesRoot.position.set(0, 2.80, 0.02);
  root.add(sunglassesRoot);

  const visorBatch = new RigGeometryBatcher();
  // Curved wraparound biker visor lens
  visorBatch.add(
    new THREE.CylinderGeometry(0.42, 0.42, 0.22, 14, 1, true, Math.PI * 0.64, Math.PI * 0.72),
    matVisor,
    [0, 0, 0.24],
  );
  // Chrome top brow frame + temple arms
  visorBatch.add(new THREE.BoxGeometry(0.68, 0.05, 0.08), matChrome, [0, 0.12, -0.14]);
  visorBatch.add(new THREE.BoxGeometry(0.05, 0.06, 0.46), matChrome, [-0.36, 0.05, 0.08]);
  visorBatch.add(new THREE.BoxGeometry(0.05, 0.06, 0.46), matChrome, [0.36, 0.05, 0.08]);
  visorBatch.flush(sunglassesRoot, 'PackVisor');

  // =========================================================================
  // 5. HEADLIGHTS INTACT & BROKEN (1 draw call intact)
  // =========================================================================
  const headlightsIntact = new THREE.Group();
  headlightsIntact.name = 'HeadlightsIntact';
  const hlMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.22, 0.16, 12), matHeadlight);
  hlMesh.rotation.x = Math.PI / 2;
  hlMesh.position.set(0, 1.56, -1.68);
  headlightsIntact.add(hlMesh);
  root.add(headlightsIntact);

  const headlightsBroken = new THREE.Group();
  headlightsBroken.name = 'HeadlightsBroken';
  headlightsBroken.visible = false;
  const hlBrokenMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.14, 10), matHeadlightBroken);
  hlBrokenMesh.rotation.x = Math.PI / 2;
  hlBrokenMesh.position.set(0, 1.56, -1.68);
  headlightsBroken.add(hlBrokenMesh);
  root.add(headlightsBroken);

  // =========================================================================
  // 6. FRONT STEERING FORK + APE-HANGERS + FRONT WHEEL (WheelPivotFL: 4 draw calls)
  // =========================================================================
  const wheelPivotFL = new THREE.Group();
  wheelPivotFL.name = 'WheelPivotFL';
  wheelPivotFL.position.set(0, 0.68, -2.02);
  root.add(wheelPivotFL);

  const forkBatch = new RigGeometryBatcher();
  // Twin 38-degree raked chrome springer fork tubes reaching from axle up to steering neck
  for (const side of [-1, 1] as const) {
    forkBatch.add(new THREE.CylinderGeometry(0.065, 0.06, 1.75, 8), matChrome, [side * 0.24, 0.66, 0.48], [-0.62, 0, 0]);
    // Tall ape-hanger upright risers + grips
    forkBatch.add(new THREE.CylinderGeometry(0.045, 0.045, 0.88, 8), matChrome, [side * 0.66, 1.52, 0.86], [0.22, 0, -side * 0.42]);
    forkBatch.add(new THREE.CylinderGeometry(0.06, 0.06, 0.34, 8), matDarkIron, [side * 0.94, 1.70, 1.04], [0, 0, Math.PI / 2]);
  }
  // Triple-tree chrome clamps + bullet headlamp housing bucket
  forkBatch.add(new THREE.BoxGeometry(0.62, 0.10, 0.22), matChrome, [0, 1.18, 0.72]);
  forkBatch.add(new THREE.CylinderGeometry(0.22, 0.14, 0.34, 10), matChrome, [0, 0.88, 0.42], [Math.PI / 2, 0, 0]);
  forkBatch.flush(wheelPivotFL, 'PackFork');

  // Spinning skinny 21" front chopper wheel (TireFL + RimFL)
  const wheelFL = new THREE.Group();
  wheelFL.name = 'WheelFL';
  wheelPivotFL.add(wheelFL);

  const tireFL = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.14, 10, 20), matTire);
  tireFL.name = 'TireFL';
  tireFL.rotation.y = Math.PI / 2;
  wheelFL.add(tireFL);

  const rimFL = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.16, 14), matRim);
  rimFL.name = 'RimFL';
  rimFL.rotation.z = Math.PI / 2;
  wheelFL.add(rimFL);

  // =========================================================================
  // 7. MASSIVE REAR DRAG WHEEL (WheelFR: 2 draw calls) + Empty WheelPivotFR
  // =========================================================================
  const wheelPivotFR = new THREE.Group();
  wheelPivotFR.name = 'WheelPivotFR';
  wheelPivotFR.position.set(0, 0.64, 1.65);
  root.add(wheelPivotFR);

  const wheelFR = new THREE.Group();
  wheelFR.name = 'WheelFR';
  wheelPivotFR.add(wheelFR);

  const tireFR = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.82, 18), matTire);
  tireFR.name = 'TireFR';
  tireFR.rotation.z = Math.PI / 2;
  wheelFR.add(tireFR);

  const rimFR = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.86, 14), matRim);
  rimFR.name = 'RimFR';
  rimFR.rotation.z = Math.PI / 2;
  wheelFR.add(rimFR);

  // =========================================================================
  // 8. PROGRESSIVE DAMAGE STAGES (hidden at 100% HP; +3 draw calls max damaged)
  // =========================================================================
  const dmg1 = new THREE.Group();
  dmg1.name = 'DamageStage1';
  dmg1.visible = false;
  const dmg1Batch = new RigGeometryBatcher();
  dmg1Batch.add(new THREE.BoxGeometry(0.52, 0.18, 0.65), matScorch, [0.18, 1.68, -0.35], [0.22, 0.18, 0]);
  dmg1Batch.add(new THREE.BoxGeometry(0.28, 0.14, 0.46), matScorch, [-0.62, 0.92, 1.72], [0.42, 0, 0]);
  dmg1Batch.flush(dmg1, 'PackDmg1');
  root.add(dmg1);

  const dmg2 = new THREE.Group();
  dmg2.name = 'DamageStage2';
  dmg2.visible = false;
  const dmg2Batch = new RigGeometryBatcher();
  // Glowing molten skull/visor fracture + engine scorch
  dmg2Batch.add(new THREE.BoxGeometry(0.58, 0.05, 0.06), matCrack, [0, 2.82, -0.14], [0, 0, 0.28]);
  dmg2Batch.add(new THREE.BoxGeometry(0.76, 0.26, 0.54), matScorch, [0, 1.24, -0.16], [0.1, 0.2, 0]);
  dmg2Batch.flush(dmg2, 'PackDmg2');
  root.add(dmg2);

  // =========================================================================
  // 9. EXHAUST STACK TIPS (Twin shotgun pipe backfire & smoke anchors)
  // =========================================================================
  const stackTipL = new THREE.Object3D();
  stackTipL.name = 'StackTipL';
  stackTipL.position.set(-0.64, 1.26, 2.48);
  root.add(stackTipL);

  const stackTipR = new THREE.Object3D();
  stackTipR.name = 'StackTipR';
  stackTipR.position.set(0.64, 1.26, 2.48);
  root.add(stackTipR);

  // Shadow & Layer 1 Facecam parity
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return root;
}
