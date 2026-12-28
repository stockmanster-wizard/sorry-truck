import * as THREE from 'three';

export function createRigCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  srgb = true,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Merges multiple non-indexed geometries into one BufferGeometry for single-draw-call batching. */
export function mergeRigGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  let totalVerts = 0;

  for (const raw of geos) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    totalVerts += g.getAttribute('position').count;
    normalized.push(g);
    raw.dispose();
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of normalized) {
    const pAttr = g.getAttribute('position') as THREE.BufferAttribute;
    const nAttr = g.getAttribute('normal') as THREE.BufferAttribute;
    const uAttr = g.getAttribute('uv') as THREE.BufferAttribute;
    const count = pAttr.count;
    for (let i = 0; i < count; i++) {
      const o3 = (offset + i) * 3;
      const o2 = (offset + i) * 2;
      pos[o3] = pAttr.getX(i);
      pos[o3 + 1] = pAttr.getY(i);
      pos[o3 + 2] = pAttr.getZ(i);
      norm[o3] = nAttr.getX(i);
      norm[o3 + 1] = nAttr.getY(i);
      norm[o3 + 2] = nAttr.getZ(i);
      uv[o2] = uAttr.getX(i);
      uv[o2 + 1] = uAttr.getY(i);
    }
    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return merged;
}

export class RigGeometryBatcher {
  private readonly buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();

  add(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
  ): void {
    this.tmpPos.set(pos[0], pos[1], pos[2]);
    this.tmpEuler.set(rot[0], rot[1], rot[2]);
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpScale.set(scale[0], scale[1], scale[2]);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    geo.applyMatrix4(this.tmpMat);
    const list = this.buckets.get(mat) ?? [];
    list.push(geo);
    this.buckets.set(mat, list);
  }

  flush(parent: THREE.Object3D, prefix: string): void {
    let idx = 0;
    for (const [mat, parts] of this.buckets) {
      const merged = mergeRigGeometries(parts);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${prefix}_${mat.name || idx}`;
      parent.add(mesh);
      idx++;
    }
    this.buckets.clear();
  }
}
