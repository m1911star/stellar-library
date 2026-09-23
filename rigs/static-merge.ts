import * as THREE from 'three';

type Drawable = THREE.Mesh | THREE.Line;
type Bucket = { lines: boolean; material: THREE.Material; occluder: boolean; parts: THREE.BufferGeometry[]; sources: Drawable[] };

const inverse = new THREE.Matrix4(), relative = new THREE.Matrix4();

/** Parts are non-indexed with plain float attributes, so merging is an array concatenation. */
function concatenate(parts: THREE.BufferGeometry[]) {
  const geometry = new THREE.BufferGeometry();
  const first = parts[0].attributes as Record<string, THREE.BufferAttribute>;
  for (const [name, { itemSize }] of Object.entries(first)) {
    if (!parts.every(part => (part.attributes[name] as THREE.BufferAttribute | undefined)?.itemSize === itemSize)) continue;
    const array = new Float32Array(parts.reduce((sum, part) => sum + part.attributes[name].count * itemSize, 0));
    let offset = 0;
    for (const part of parts) { array.set((part.attributes[name] as THREE.BufferAttribute).array, offset); offset += part.attributes[name].count * itemSize; }
    geometry.setAttribute(name, new THREE.BufferAttribute(array, itemSize));
  }
  return geometry;
}

function mergeable(object: THREE.Object3D): object is Drawable {
  const drawable = object as Partial<THREE.Mesh & THREE.Line & THREE.InstancedMesh & THREE.SkinnedMesh>;
  if (!(drawable.isMesh || drawable.isLine) || drawable.isInstancedMesh || drawable.isSkinnedMesh) return false;
  const { geometry, material } = object as Drawable;
  return !Array.isArray(material) && object.children.length === 0 && object.renderOrder === 0 && object.frustumCulled
    && !geometry.morphAttributes.position && Object.keys(object.userData).length === 0;
}

/** Strips and loops become explicit segment pairs so any line topology shares one LineSegments draw. */
function segments(line: THREE.Line) {
  const position = line.geometry.index ? line.geometry.toNonIndexed().getAttribute('position') : line.geometry.getAttribute('position');
  if ((line as THREE.LineSegments).isLineSegments) return new THREE.BufferGeometry().setAttribute('position', position.clone());
  const count = position.count, pairs = (line as THREE.LineLoop).isLineLoop ? count : count - 1;
  const array = new Float32Array(Math.max(0, pairs) * 6);
  for (let i = 0; i < pairs; i++) {
    const a = i, b = (i + 1) % count;
    array.set([position.getX(a), position.getY(a), position.getZ(a), position.getX(b), position.getY(b), position.getZ(b)], i * 6);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(array, 3));
}

/**
 * Bake visible, static descendants of `root` into one draw per material (and occluder role).
 * Objects in `keep` and their subtrees stay live, e.g. animated, pickable or toggled parts.
 * Materials are shared, not cloned, so runtime material changes still reach the merged draw.
 * Run before the first render: replaced source geometries were never uploaded to the GPU.
 */
export function mergeStatic(root: THREE.Object3D, { keep = new Set<THREE.Object3D>(), occluders = [] as THREE.Object3D[] } = {}) {
  root.updateMatrixWorld(true);
  inverse.copy(root.matrixWorld).invert();
  const buckets = new Map<string, Bucket>();
  const visit = (object: THREE.Object3D) => {
    if (keep.has(object) || !object.visible) return;
    if (object !== root && mergeable(object)) {
      relative.multiplyMatrices(inverse, object.matrixWorld);
      // A mirrored transform would flip triangle winding under FrontSide culling.
      if (relative.determinant() > 0) {
        const lines = !!(object as THREE.Line).isLine, occluder = occluders.includes(object), material = object.material as THREE.Material;
        const key = `${lines ? 'line' : 'mesh'}:${material.uuid}:${occluder}`;
        const bucket = buckets.get(key) ?? { lines, material, occluder, parts: [], sources: [] };
        const part = lines ? segments(object as THREE.Line) : object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
        part.applyMatrix4(relative); bucket.parts.push(part); bucket.sources.push(object); buckets.set(key, bucket);
      }
    }
    for (const child of object.children) visit(child);
  };
  visit(root);
  let draws = 0;
  for (const { lines, material, occluder, parts, sources } of buckets.values()) {
    if (sources.length < 2) { for (const part of parts) part.dispose(); continue; }
    const geometry = concatenate(parts);
    for (const part of parts) part.dispose();
    const merged = lines ? new THREE.LineSegments(geometry, material) : new THREE.Mesh(geometry, material);
    merged.name = `static:${material.type}`; root.add(merged);
    for (const source of sources) {
      source.removeFromParent();
      if (occluder) occluders.splice(occluders.indexOf(source), 1);
    }
    if (occluder) occluders.push(merged);
    draws += sources.length - 1;
  }
  return draws;
}
