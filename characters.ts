import * as THREE from 'three';
import { OBSERVATION_RING, sectorAt } from './exhibits';
import type { createAssetPipeline } from './assets-loader';

type Point = { x: number; z: number };
type Zone = {
  id: string; label: string; y: number; inner: number; outer: number;
  start: THREE.Vector2; heading: number; minAngle?: number; maxAngle?: number;
  bridge?: { angle: number; minAlong: number; maxAlong: number; halfWidth: number };
};
type Body = { mesh: THREE.InstancedMesh; used: number; playerStart: number };
type Part = { node: THREE.Object3D; body: Body; index: number };
type Actor = {
  root: THREE.Group;
  position: THREE.Vector2;
  arms: [THREE.Group, THREE.Group];
  legs: [THREE.Group, THREE.Group];
  parts: Part[];
  heading: number;
  phase: number;
  zone: Zone;
  color: string;
  accent: string;
  mixer?: THREE.AnimationMixer;
  idleAction?: THREE.AnimationAction;
  walkAction?: THREE.AnimationAction;
  walkBlend: number;
  target?: THREE.Vector2;
  speed?: number;
  wait?: number;
  blocked?: number;
};

const BODY_RADIUS = 0.48;
const ARTIFACT_RADIUS = 1.95;
const PLAYER_SPEED = 4.4;
const STORY = 6.8;
const ARCHIVE_START = -2.24 + 0.08;
const ARCHIVE_END = 2.24 - 0.08;
const bridgeZone = (angle: number, label: string): Zone => ({
  id: `bridge-${label}`, label: `连接桥 ${label} · 04`, y: STORY * 3 + 0.57, inner: 15.1, outer: 41.3,
  start: new THREE.Vector2(Math.sin(angle) * 28.2, -Math.cos(angle) * 28.2),
  heading: Math.atan2(-Math.sin(angle), Math.cos(angle)), bridge: { angle, minAlong: 15.1, maxAlong: 41.3, halfWidth: 1.62 },
});
const groundZone: Zone = {
  id: 'ground', label: '地面中庭', y: 0.13, inner: 12.8, outer: 34.2,
  start: new THREE.Vector2(0, 23), heading: Math.PI,
};
const zones: Zone[] = [
  groundZone,
  { id: 'reading-plaza', label: '阅读平台', y: 0.77, inner: 5.3, outer: 7.7, start: new THREE.Vector2(0, -6.5), heading: 0 },
  ...Array.from({ length: 7 }, (_, index): Zone => ({
    id: `archive-${index + 1}`, label: `书廊 ${String(index + 1).padStart(2, '0')}`,
    y: index * STORY + 0.57, inner: 38.1, outer: 41.7,
    start: new THREE.Vector2(0, -39.8), heading: 0, minAngle: ARCHIVE_START, maxAngle: ARCHIVE_END,
  })),
  bridgeZone(-1.55, 'A'), bridgeZone(-0.12, 'B'), bridgeZone(1.52, 'C'),
  { id: 'observation-ring', label: '观景环 · 04', y: OBSERVATION_RING.floor, inner: OBSERVATION_RING.inner + 0.6, outer: OBSERVATION_RING.outer - 0.7, start: new THREE.Vector2(0, 16), heading: Math.PI },
];

/** One player and six ambient visitors, with kinematic support on authored walkable surfaces. */
export function createCharacters({ scene, artifactPositions, assets, onReady }: {
  scene: THREE.Scene;
  artifactPositions: (Point & { y: number })[];
  assets?: ReturnType<typeof createAssetPipeline>;
  onReady?: () => void;
}) {
  const npcStarts: Point[] = [
    { x: -5, z: 21 }, { x: 7, z: 22 }, { x: -24, z: 16 },
    { x: 25, z: 12 }, { x: -20, z: -18 }, { x: 12, z: -27 },
  ];
  const actorCount = npcStarts.length + 1;
  const box = new THREE.BoxGeometry(1, 1, 1);
  const head = new THREE.SphereGeometry(0.21, 10, 7);
  const torso = new THREE.CylinderGeometry(0.22, 0.30, 0.70, 7);
  const ring = new THREE.TorusGeometry(0.48, 0.025, 5, 32);
  const skin = new THREE.MeshStandardMaterial({ color: '#b89278', roughness: 0.75 });
  const dark = new THREE.MeshStandardMaterial({ color: '#14232b', roughness: 0.58, metalness: 0.22 });
  const glow = new THREE.MeshStandardMaterial({ color: '#a4f3e5', emissive: '#55cec5', emissiveIntensity: 2.4, roughness: 0.35 });
  // Per-actor suit and accent colours ride on instanceColor, so the whole cast shares a few draws.
  const suit = new THREE.MeshStandardMaterial({ color: 'white', roughness: 0.56, metalness: 0.18 });
  const trim = new THREE.MeshStandardMaterial({ color: 'white', emissive: 'white', emissiveIntensity: 0.35, roughness: 0.42 });
  trim.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor;');
  };
  trim.customProgramCacheKey = () => 'character-trim-instance-emissive';
  const obstacles = artifactPositions.map(point => ({ ...point, radius: ARTIFACT_RADIUS }));
  const temp = new THREE.Vector2(), tint = new THREE.Color();

  function body(geometry: THREE.BufferGeometry, material: THREE.Material, perActor: number): Body {
    const mesh = new THREE.InstancedMesh(geometry, material, perActor * actorCount);
    mesh.name = 'character-bodies'; mesh.frustumCulled = false; mesh.castShadow = true; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh); return { mesh, used: 0, playerStart: perActor * npcStarts.length };
  }
  const bodies = {
    torso: body(torso, suit, 1), head: body(head, skin, 1), dark: body(box, dark, 3), suit: body(box, suit, 2), trim: body(box, trim, 3),
  };

  function addMesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, position: [number, number, number], scale: [number, number, number] = [1, 1, 1]) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(...position); object.scale.set(...scale); parent.add(object); return object;
  }
  function addPart(parts: Part[], parent: THREE.Object3D, target: Body, position: [number, number, number], scale: [number, number, number] = [1, 1, 1], color?: string) {
    const node = new THREE.Object3D(); node.position.set(...position); node.scale.set(...scale); parent.add(node);
    const index = target.used++;
    if (color) target.mesh.setColorAt(index, tint.set(color));
    parts.push({ node, body: target, index });
  }

  function makeActor(color: string, accent: string, zone: Zone, isPlayer = false): Actor {
    const root = new THREE.Group(); root.name = isPlayer ? 'player-character' : 'roaming-visitor'; scene.add(root);
    const parts: Part[] = [];
    addPart(parts, root, bodies.torso, [0, 1.08, 0], undefined, color);
    addPart(parts, root, bodies.head, [0, 1.62, 0]);
    addPart(parts, root, bodies.dark, [0, 1.62, 0.19], [0.24, 0.075, 0.035]);
    addPart(parts, root, bodies.trim, [0, 1.19, 0.24], [0.25, 0.055, 0.035], accent);
    const arms: THREE.Group[] = [], legs: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group(); arm.position.set(side * 0.29, 1.31, 0); root.add(arm);
      addPart(parts, arm, bodies.suit, [0, -0.27, 0], [0.13, 0.54, 0.15], color); arms.push(arm);
      const leg = new THREE.Group(); leg.position.set(side * 0.14, 0.76, 0); root.add(leg);
      addPart(parts, leg, bodies.dark, [0, -0.31, 0], [0.16, 0.62, 0.19]);
      addPart(parts, leg, bodies.trim, [0, -0.64, 0.07], [0.19, 0.10, 0.31], accent); legs.push(leg);
    }
    if (isPlayer) {
      const marker = addMesh(root, ring, glow, [0, 0.035, 0]); marker.rotation.x = Math.PI / 2;
    }
    return { root, position: zone.start.clone(), arms: arms as Actor['arms'], legs: legs as Actor['legs'], parts, heading: zone.heading, phase: 0, zone, color, accent, walkBlend: 0 };
  }

  function polarAngle(point: THREE.Vector2) { return Math.atan2(point.x, -point.y); }
  function setPolar(point: THREE.Vector2, angle: number, radius: number) { point.set(Math.sin(angle) * radius, -Math.cos(angle) * radius); }

  function constrain(point: THREE.Vector2, zone: Zone) {
    if (zone.bridge) {
      const { angle, minAlong, maxAlong, halfWidth } = zone.bridge;
      const ux = Math.sin(angle), uz = -Math.cos(angle), vx = Math.cos(angle), vz = Math.sin(angle);
      const along = THREE.MathUtils.clamp(point.x * ux + point.y * uz, minAlong + BODY_RADIUS, maxAlong - BODY_RADIUS);
      const side = THREE.MathUtils.clamp(point.x * vx + point.y * vz, -halfWidth + BODY_RADIUS, halfWidth - BODY_RADIUS);
      point.set(ux * along + vx * side, uz * along + vz * side); return point;
    }
    let radius = THREE.MathUtils.clamp(point.length(), zone.inner + BODY_RADIUS, zone.outer - BODY_RADIUS);
    let angle = polarAngle(point);
    if (zone.minAngle !== undefined) angle = Math.max(zone.minAngle, angle);
    if (zone.maxAngle !== undefined) angle = Math.min(zone.maxAngle, angle);
    setPolar(point, angle, radius);
    for (const obstacle of obstacles) {
      if (Math.abs(obstacle.y - zone.y) >= 0.5) continue;
      temp.set(point.x - obstacle.x, point.y - obstacle.z);
      const minimum = obstacle.radius + BODY_RADIUS;
      if (temp.lengthSq() < minimum * minimum) {
        if (temp.lengthSq() < 1e-8) temp.set(1, 0); else temp.normalize();
        point.set(obstacle.x + temp.x * minimum, obstacle.z + temp.y * minimum);
      }
    }
    radius = THREE.MathUtils.clamp(point.length(), zone.inner + BODY_RADIUS, zone.outer - BODY_RADIUS);
    setPolar(point, polarAngle(point), radius);
    return point;
  }

  function valid(point: THREE.Vector2, zone: Zone) {
    if (zone.bridge) {
      const { angle, minAlong, maxAlong, halfWidth } = zone.bridge;
      const along = point.x * Math.sin(angle) - point.y * Math.cos(angle);
      const side = point.x * Math.cos(angle) + point.y * Math.sin(angle);
      return along >= minAlong + BODY_RADIUS && along <= maxAlong - BODY_RADIUS && Math.abs(side) <= halfWidth - BODY_RADIUS;
    }
    const radius = point.length(), angle = polarAngle(point);
    if (radius < zone.inner + BODY_RADIUS || radius > zone.outer - BODY_RADIUS) return false;
    if (zone.minAngle !== undefined && angle < zone.minAngle || zone.maxAngle !== undefined && angle > zone.maxAngle) return false;
    return obstacles.every(obstacle => Math.abs(obstacle.y - zone.y) >= 0.5 || Math.hypot(point.x - obstacle.x, point.y - obstacle.z) >= obstacle.radius + BODY_RADIUS);
  }

  let usingRiggedModel = false;

  function animate(actor: Actor, amount: number, dt: number) {
    actor.phase += dt * (amount > 0 ? 8 : 2);
    const swing = Math.sin(actor.phase) * 0.62 * amount;
    if (actor.mixer && actor.idleAction && actor.walkAction) {
      const targetBlend = Math.min(1, Math.max(0, amount));
      actor.walkBlend += (targetBlend - actor.walkBlend) * Math.min(1, dt * 10 || 1);
      actor.walkAction.setEffectiveWeight(actor.walkBlend);
      actor.idleAction.setEffectiveWeight(1 - actor.walkBlend);
      actor.mixer.update(dt);
      actor.root.position.set(actor.position.x, actor.zone.y, actor.position.y);
      actor.root.updateMatrixWorld(true);
      return;
    }
    actor.legs[0].rotation.x = swing; actor.legs[1].rotation.x = -swing;
    actor.arms[0].rotation.x = -swing * 0.72; actor.arms[1].rotation.x = swing * 0.72;
    actor.root.position.set(actor.position.x, actor.zone.y + Math.abs(Math.sin(actor.phase)) * 0.025 * amount, actor.position.y);
    // Every pose change ends here, so this is where the rig is copied into the shared instances.
    actor.root.updateMatrixWorld(true);
    for (const { node, body, index } of actor.parts) { body.mesh.setMatrixAt(index, node.matrixWorld); body.mesh.instanceMatrix.needsUpdate = true; }
  }

  function face(actor: Actor, x: number, z: number) {
    actor.heading = Math.atan2(x, z); actor.root.rotation.y = actor.heading;
  }

  function move(actor: Actor, x: number, z: number, distance: number) {
    const beforeX = actor.position.x, beforeZ = actor.position.y;
    actor.position.x += x * distance; actor.position.y += z * distance; constrain(actor.position, actor.zone);
    return Math.hypot(actor.position.x - beforeX, actor.position.y - beforeZ);
  }

  // Visitors take the first instance slots; the player's slots come last so hiding it only trims counts.
  const colors = ['#6f788f', '#806b67', '#587982', '#7d755c', '#596d62', '#745d78'];
  const accents = ['#9fcfe2', '#e5a98a', '#88dfd2', '#e5c784', '#9ed3aa', '#c0ace8'];
  const npcs = npcStarts.map((start, index) => {
    const actor = makeActor(colors[index], accents[index], groundZone);
    actor.position.set(start.x, start.z); actor.heading = index * 0.9; actor.root.rotation.y = actor.heading; actor.speed = 1.05 + index * 0.08;
    actor.wait = index * 0.18; actor.blocked = 0; animate(actor, 0, 0); return actor;
  });

  let zoneIndex = 0;
  const player = makeActor('#477d82', '#89e8dd', groundZone, true);
  function setPlayerVisible(visible: boolean) {
    player.root.visible = visible;
    if (!usingRiggedModel) {
      for (const { mesh, playerStart } of Object.values(bodies)) mesh.count = visible ? mesh.instanceMatrix.count : playerStart;
    }
  }
  player.root.rotation.y = player.heading; setPlayerVisible(false); animate(player, 0, 0);

  if (assets) {
    void assets.loadGltf('assets/models/archivist.glb').then(gltf => {
      if (!gltf) return;
      const idleClip = gltf.animations.find(clip => clip.name === 'Idle') ?? gltf.animations[0];
      const walkClip = gltf.animations.find(clip => clip.name === 'Walk') ?? gltf.animations[1] ?? idleClip;
      if (!idleClip || !walkClip) return;

      for (const actor of [...npcs, player]) {
        const clone = gltf.scene.clone(true);
        const coatMat = new THREE.MeshStandardMaterial({ color: actor.color, roughness: 0.56, metalness: 0.16 });
        const trimMat = new THREE.MeshStandardMaterial({ color: actor.accent, emissive: actor.accent, emissiveIntensity: 0.45, roughness: 0.36, metalness: 0.32 });
        clone.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return;
          node.castShadow = true;
          const mat = node.material as THREE.Material | undefined;
          if (mat?.name === 'SuitCoat') node.material = coatMat;
          else if (mat?.name === 'SuitTrim') node.material = trimMat;
        });
        actor.root.add(clone);
        const mixer = new THREE.AnimationMixer(clone);
        const idleAction = mixer.clipAction(idleClip);
        const walkAction = mixer.clipAction(walkClip);
        idleAction.play();
        walkAction.play();
        walkAction.setEffectiveWeight(0);
        mixer.update(actor.phase * 0.25);
        actor.mixer = mixer;
        actor.idleAction = idleAction;
        actor.walkAction = walkAction;
      }
      usingRiggedModel = true;
      for (const { mesh } of Object.values(bodies)) mesh.visible = false;
      onReady?.();
    });
  }
  const savedPositions = new Map<number, THREE.Vector2>([[0, player.position.clone()]]);
  let seed = 7319;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

  function chooseTarget(actor: Actor) {
    const angle = polarAngle(actor.position);
    for (let attempt = 0; attempt < 20; attempt++) {
      const direction = random() < 0.5 ? -1 : 1;
      const nextAngle = angle + direction * (0.25 + random() * 0.48);
      const radius = THREE.MathUtils.clamp(actor.position.length() + (random() - 0.5) * 10, actor.zone.inner + BODY_RADIUS + 0.8, actor.zone.outer - BODY_RADIUS - 0.8);
      const candidate = new THREE.Vector2(); setPolar(candidate, nextAngle, radius);
      if (valid(candidate, actor.zone)) { actor.target = candidate; return; }
    }
    actor.target = actor.position.clone().rotateAround(new THREE.Vector2(), 0.35); constrain(actor.target, actor.zone);
  }
  npcs.forEach(actor => chooseTarget(actor));

  function updatePlayer(direction: Point, dt: number) {
    if (!player.root.visible || dt <= 0) return false;
    temp.set(direction.x, direction.z);
    if (temp.lengthSq() > 1) temp.normalize();
    if (temp.lengthSq() < 1e-8) { animate(player, 0, dt); return false; }
    const beforeX = player.position.x, beforeZ = player.position.y;
    const moved = move(player, temp.x, temp.y, PLAYER_SPEED * dt);
    if (moved > 1e-5) face(player, player.position.x - beforeX, player.position.y - beforeZ);
    animate(player, moved / (PLAYER_SPEED * dt), dt); return moved > 1e-5;
  }

  function updateNpcs(dt: number) {
    if (dt <= 0) return false;
    let movedAny = false;
    for (const actor of npcs) {
      if ((actor.wait ?? 0) > 0) {
        actor.wait = Math.max(0, (actor.wait ?? 0) - dt); animate(actor, 0, dt); continue;
      }
      if (!actor.target || actor.position.distanceTo(actor.target) < 0.35) {
        actor.wait = 0.6 + random() * 1.8; chooseTarget(actor); animate(actor, 0, dt); continue;
      }
      temp.copy(actor.target).sub(actor.position).normalize();
      const expected = (actor.speed ?? 1) * dt, beforeX = actor.position.x, beforeZ = actor.position.y;
      const moved = move(actor, temp.x, temp.y, expected);
      if (moved > expected * 0.2) {
        actor.blocked = 0; face(actor, actor.position.x - beforeX, actor.position.y - beforeZ); movedAny = true;
      } else if ((actor.blocked = (actor.blocked ?? 0) + dt) > 0.55) {
        actor.blocked = 0; actor.wait = 0.25; chooseTarget(actor);
      }
      animate(actor, Math.min(1, moved / Math.max(expected, 1e-6)), dt);
    }
    return movedAny;
  }

  function setZone(index: number) {
    if (!Number.isInteger(index) || !zones[index] || index === zoneIndex) return false;
    savedPositions.set(zoneIndex, player.position.clone()); zoneIndex = index; player.zone = zones[index];
    player.position.copy(savedPositions.get(index) ?? player.zone.start); constrain(player.position, player.zone);
    player.heading = player.zone.heading; player.root.rotation.y = player.heading; animate(player, 0, 0); return true;
  }

  function nearestArtifact(maxEdgeDistance = 2.2) {
    let nearest = -1, distance = Infinity;
    obstacles.forEach((obstacle, index) => {
      if (Math.abs(obstacle.y - player.zone.y) >= 0.5) return;
      const edge = Math.hypot(player.position.x - obstacle.x, player.position.y - obstacle.z) - obstacle.radius;
      if (edge <= maxEdgeDistance && edge < distance) { nearest = index; distance = edge; }
    });
    return nearest;
  }

  return {
    setPlayerActive(active: boolean) { setPlayerVisible(active); animate(player, 0, 0); },
    setZone,
    updatePlayer,
    updateNpcs,
    nearestArtifact,
    focus: () => [player.position.x, player.zone.y + 1.2, player.position.y] as [number, number, number],
    getState: () => ({
      active: player.root.visible,
      player: [player.position.x, player.zone.y, player.position.y] as [number, number, number],
      playerFacing: [Math.sin(player.heading), Math.cos(player.heading)] as [number, number],
      npcs: npcs.map(actor => [actor.position.x, actor.zone.y, actor.position.y] as [number, number, number]),
      nearestArtifact: nearestArtifact(),
      sector: sectorAt(player.position.x, player.zone.y, player.position.y),
      artifacts: obstacles.map(({ x, y, z, radius }) => ({ x, y, z, radius })),
      zone: { index: zoneIndex, id: player.zone.id, label: player.zone.label },
      zones: zones.map((zone, index) => ({ index, id: zone.id, label: zone.label, y: zone.y, kind: zone.bridge ? 'bridge' : 'annulus' })),
      supported: valid(player.position, player.zone),
      bounds: { inner: player.zone.inner + BODY_RADIUS, outer: player.zone.outer - BODY_RADIUS, minAngle: player.zone.minAngle ?? null, maxAngle: player.zone.maxAngle ?? null },
    }),
  };
}
