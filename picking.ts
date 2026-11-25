import * as THREE from 'three';
import { $ } from './dom';
import { EXHIBITS } from './exhibits';

/** Click-to-open and hover hints for the six artifacts, ignoring books hidden behind an opaque deck or shelf backing. */
export function createPicking({ canvas, camera, world, blocked, getTitle, onPick }: {
  canvas: HTMLCanvasElement; camera: THREE.Camera;
  world: { scene: THREE.Scene; pickables: THREE.Object3D[]; occluders: THREE.Object3D[] };
  blocked: () => boolean; getTitle?: (index: number) => string; onPick: (index: number) => void;
}) {
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(), hint = $('#hover-hint');
  let down: { id: number; x: number; y: number; button: number } | null = null, lastHover = 0, gesture = false;
  const activePointers = new Set<number>();

  function clear() {
    activePointers.clear(); down = null; gesture = false;
    canvas.style.cursor = 'grab'; hint.hidden = true;
  }
  function pick(event: PointerEvent): number | null {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    world.scene.updateMatrixWorld(); camera.updateMatrixWorld(); raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(world.pickables, false)[0];
    if (!hit) return null;
    const obstruction = raycaster.intersectObjects(world.occluders, false)[0];
    return obstruction && obstruction.distance < hit.distance - 0.1 ? null : hit.object.userData.artifactIndex;
  }

  canvas.addEventListener('pointerdown', event => {
    if (blocked()) return;
    activePointers.add(event.pointerId); if (activePointers.size > 1) gesture = true;
    down = { id: event.pointerId, x: event.clientX, y: event.clientY, button: event.button };
    hint.hidden = true;
  });
  canvas.addEventListener('pointercancel', event => {
    activePointers.delete(event.pointerId); if (!activePointers.size) gesture = false; down = null;
  });
  canvas.addEventListener('pointerup', event => {
    if (blocked()) return;
    if (!gesture && down && down.id === event.pointerId && down.button === 0 && Math.hypot(event.clientX - down.x, event.clientY - down.y) < 6) {
      const index = pick(event); if (index !== null) onPick(index);
    }
    activePointers.delete(event.pointerId); if (!activePointers.size) gesture = false; down = null;
  });
  canvas.addEventListener('pointermove', event => {
    if (blocked() || event.buttons || event.pointerType === 'touch' || performance.now() - lastHover < 65) return;
    lastHover = performance.now(); const index = pick(event);
    canvas.style.cursor = index === null ? 'grab' : 'pointer'; hint.hidden = index === null;
    if (index !== null) {
      const rect = canvas.getBoundingClientRect(); hint.textContent = `查看 · ${getTitle ? getTitle(index) : EXHIBITS[index].title}`;
      hint.style.left = `${Math.min(rect.width - 170, event.clientX - rect.left + 16)}px`;
      hint.style.top = `${Math.max(8, event.clientY - rect.top - 36)}px`;
    }
  });
  canvas.addEventListener('pointerleave', () => { hint.hidden = true; });
  return { clear };
}
