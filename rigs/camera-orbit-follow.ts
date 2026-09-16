import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const TWEEN_SECONDS = 0.9;

export function createCameraRig({ camera, canvas, limits, views, invalidate = () => {} }: {
  camera: THREE.PerspectiveCamera; canvas: HTMLElement;
  limits: { minPolarDeg: number; maxPolarDeg: number; minDist: number; maxDist: number };
  views: Record<string, { position: number[]; target: number[] }>; invalidate?: () => void;
}) {
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.enablePan = false;
  controls.minDistance = limits.minDist; controls.maxDistance = limits.maxDist;
  controls.minPolarAngle = THREE.MathUtils.degToRad(limits.minPolarDeg);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(limits.maxPolarDeg);
  const home = Object.keys(views)[0];
  let tween: { elapsed: number; from: THREE.Vector3; targetFrom: THREE.Vector3; to: THREE.Vector3; target: THREE.Vector3 } | null = null;
  let follow: (() => number[]) | null = null;

  // A direct manipulation cancels scripted motion; reading additionally settles residual damping.
  const cancel = () => { tween = null; follow = null; invalidate(); };
  const wake = () => invalidate();
  controls.addEventListener('start', cancel);
  controls.addEventListener('change', wake);
  controls.addEventListener('end', wake);

  function focus(position: number[], distance = 7, viewDirection: number[] | null = null, followFn: (() => number[]) | null = null) {
    follow = followFn;
    const target = new THREE.Vector3().fromArray(position);
    const direction = viewDirection ? new THREE.Vector3().fromArray(viewDirection).normalize() : camera.position.clone().sub(controls.target).normalize();
    tween = { elapsed: 0, from: camera.position.clone(), targetFrom: controls.target.clone(),
      to: target.clone().addScaledVector(direction, distance), target };
    invalidate();
  }

  function settle() {
    cancel();
    const damping = controls.enableDamping;
    controls.enableDamping = false; controls.update(); controls.enableDamping = damping;
  }

  function setView(name: string) {
    const view = views[name];
    if (!view) return false;
    settle(); camera.position.fromArray(view.position); controls.target.fromArray(view.target); controls.update();
    invalidate(); return true;
  }

  return {
    controls, focus, cancel, settle, setView, reset: () => setView(home),
    update(dt: number) {
      if (tween) {
        if (follow) {
          const next = new THREE.Vector3().fromArray(follow());
          tween.to.add(next.clone().sub(tween.target)); tween.target.copy(next);
        }
        tween.elapsed += dt;
        const p = Math.min(1, tween.elapsed / TWEEN_SECONDS), ease = p * p * (3 - 2 * p);
        camera.position.lerpVectors(tween.from, tween.to, ease);
        controls.target.lerpVectors(tween.targetFrom, tween.target, ease);
        if (p === 1) tween = null;
      } else if (follow) {
        const target = new THREE.Vector3().fromArray(follow());
        camera.position.add(target.clone().sub(controls.target)); controls.target.copy(target);
      }
      return controls.update() || Boolean(tween || follow);
    },
    dispose() {
      tween = follow = null;
      controls.removeEventListener('start', cancel); controls.removeEventListener('change', wake); controls.removeEventListener('end', wake);
      controls.dispose();
    },
  };
}
