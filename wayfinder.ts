import * as THREE from 'three';
import { BUILDING, FLOORS, floorForY, type FloorIndex } from './architecture-layout';

export type WaypointTarget = {
  bookId?: string;
  label: string;
  floor: FloorIndex;
  position: THREE.Vector3;
};

/**
 * Animated cyan holographic floor ribbon & pulsing target beacon that guides the user
 * across the 3-floor sanctuary (routing through the panoramic elevator when floors differ).
 */
export function createWayfinder(scene: THREE.Scene) {
  const root = new THREE.Group();
  root.name = 'holographic-wayfinder';
  root.visible = false;
  scene.add(root);

  const ribbonMaterial = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      color: { value: new THREE.Color('#7ff2e8') },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform vec3 color;
      varying vec2 vUv;
      void main() {
        float edge = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
        float pulse = 0.45 + 0.55 * sin(vUv.x * 28.0 - time * 5.2);
        float chevrons = smoothstep(0.68, 0.92, sin((vUv.x * 16.0 - abs(vUv.y - 0.5) * 3.5) - time * 4.5));
        float alpha = edge * (0.28 + pulse * 0.32 + chevrons * 0.40);
        gl_FragColor = vec4(color * (1.2 + chevrons * 0.9), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const beaconMat = new THREE.MeshBasicMaterial({
    color: '#8ff6ec',
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beaconRing = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.42, 32), beaconMat);
  beaconRing.rotation.x = -Math.PI / 2;
  const beaconPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.16, 1.8, 16, 1, true), beaconMat);
  beaconPillar.position.y = 0.9;
  const beaconGroup = new THREE.Group();
  beaconGroup.add(beaconRing, beaconPillar);
  root.add(beaconGroup);

  let ribbonMesh: THREE.Mesh | null = null;
  let target: WaypointTarget | null = null;
  let elapsed = 0;

  function buildRibbonGeometry(points: THREE.Vector3[], width = 0.34): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.25);
    const segments = Math.max(24, Math.min(120, Math.ceil(curve.getLength() * 3)));
    const sampled = curve.getPoints(segments);
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    let dist = 0;

    for (let i = 0; i < sampled.length; i++) {
      const p = sampled[i];
      if (i > 0) dist += p.distanceTo(sampled[i - 1]);
      if (i < sampled.length - 1) tangent.subVectors(sampled[i + 1], p).normalize();
      else if (i > 0) tangent.subVectors(p, sampled[i - 1]).normalize();
      else tangent.set(0, 0, -1);
      side.crossVectors(up, tangent).normalize().multiplyScalar(width * 0.5);

      positions.push(p.x - side.x, p.y, p.z - side.z);
      positions.push(p.x + side.x, p.y, p.z + side.z);
      uvs.push(dist * 0.35, 0);
      uvs.push(dist * 0.35, 1);
      if (i < sampled.length - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  function arcPoints(from: THREE.Vector3, to: THREE.Vector3, y: number): THREE.Vector3[] {
    const rFrom = Math.hypot(from.x, from.z);
    const rTo = Math.hypot(to.x, to.z);
    // Walk along a gentle walkway arc around the central atrium void on upper floors.
    if (y > 1.0 && from.distanceTo(to) > 4.5) {
      const a1 = Math.atan2(from.x, -from.z);
      const a2 = Math.atan2(to.x, -to.z);
      let delta = a2 - a1;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const steps = Math.max(3, Math.ceil(Math.abs(delta) / 0.45));
      const walkwayR = Math.max(13.2, Math.min(16.2, (rFrom + rTo) * 0.5));
      const pts: THREE.Vector3[] = [new THREE.Vector3(from.x, y, from.z)];
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const a = a1 + delta * t;
        pts.push(new THREE.Vector3(Math.sin(a) * walkwayR, y, -Math.cos(a) * walkwayR));
      }
      pts.push(new THREE.Vector3(to.x, y, to.z));
      return pts;
    }
    const mid = from.clone().lerp(to, 0.5);
    mid.y = y;
    // Keep 1F path slightly clear of the central star plinth (radius 3.7)
    if (Math.hypot(mid.x, mid.z) < 5.2) {
      const angle = Math.atan2(mid.x || 1, -mid.z);
      mid.x = Math.sin(angle) * 6.0;
      mid.z = -Math.cos(angle) * 6.0;
    }
    return [new THREE.Vector3(from.x, y, from.z), mid, new THREE.Vector3(to.x, y, to.z)];
  }

  function rebuildPath(playerPos: THREE.Vector3) {
    if (ribbonMesh) {
      ribbonMesh.geometry.dispose();
      root.remove(ribbonMesh);
      ribbonMesh = null;
    }
    if (!target) {
      root.visible = false;
      return;
    }
    const playerFloor = floorForY(playerPos.y);
    const floorY = playerFloor.y + 0.06;
    let routeDest: THREE.Vector3;
    if (playerFloor.index !== target.floor) {
      // Route to the panoramic elevator on the current floor first.
      routeDest = new THREE.Vector3(BUILDING.elevator.x, floorY, BUILDING.elevator.entryZ);
    } else {
      routeDest = new THREE.Vector3(target.position.x, floorY, target.position.z);
    }
    const start = new THREE.Vector3(playerPos.x, floorY, playerPos.z);
    if (start.distanceTo(routeDest) > 1.1) {
      const pts = arcPoints(start, routeDest, floorY);
      ribbonMesh = new THREE.Mesh(buildRibbonGeometry(pts), ribbonMaterial);
      ribbonMesh.renderOrder = 3;
      root.add(ribbonMesh);
    }
    beaconGroup.position.set(target.position.x, FLOORS[target.floor].y + 0.08, target.position.z);
    root.visible = true;
  }

  let lastRebuildPos = new THREE.Vector3(999, 999, 999);

  return {
    setTarget(next: WaypointTarget | null, playerPos: THREE.Vector3) {
      target = next;
      lastRebuildPos.copy(playerPos);
      rebuildPath(playerPos);
    },
    getTarget() { return target; },
    clear() {
      target = null;
      root.visible = false;
      if (ribbonMesh) {
        ribbonMesh.geometry.dispose();
        root.remove(ribbonMesh);
        ribbonMesh = null;
      }
    },
    update(dt: number, playerPos: THREE.Vector3): boolean {
      if (!target) return false;
      elapsed += dt;
      ribbonMaterial.uniforms.time.value = elapsed;
      const pulse = 1 + Math.sin(elapsed * 3.5) * 0.14;
      beaconRing.scale.set(pulse, pulse, 1);
      beaconPillar.rotation.y = elapsed * 0.8;

      // Auto-clear when user arrives right at the target on the right floor.
      const playerFloor = floorForY(playerPos.y);
      if (playerFloor.index === target.floor && Math.hypot(playerPos.x - target.position.x, playerPos.z - target.position.z) < 1.85) {
        this.clear();
        return true;
      }
      if (playerPos.distanceToSquared(lastRebuildPos) > 1.2) {
        lastRebuildPos.copy(playerPos);
        rebuildPath(playerPos);
      }
      return true;
    },
    dispose() {
      this.clear();
      ribbonMaterial.dispose();
      beaconMat.dispose();
      beaconRing.geometry.dispose();
      beaconPillar.geometry.dispose();
      root.removeFromParent();
    },
  };
}
