import * as THREE from 'three';
import { $, announce, caption } from './dom';
import { EXHIBITS, type SectorId } from './exhibits';
import type { createCameraRig } from './rigs/camera-orbit-follow';
import type { createCharacters } from './characters';

const WALK_KEYS: Record<string, string> = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
const LIBRARY_LABEL = '交互式星穹图书馆。拖拽旋转，滚轮缩放。也可使用下方视角按钮和左侧典藏索引。';
const WALK_LABEL = '第三人称角色漫游。WASD 或方向键移动，PageUp 或 PageDown 切换区域，拖拽环绕，靠近典藏后按 E 查看。';

/**
 * Third-person roaming: owns the player's input, HUD and camera follow while active.
 * Detail and reading keep priority; they suspend movement and hand the camera back on close.
 */
export function createWalkMode({ camera, canvas, rig, characters, detail, views, reading, invalidate, clearPointer, restoreView, openArtifact, getTitle, onSectorChange }: {
  camera: THREE.PerspectiveCamera; canvas: HTMLCanvasElement;
  rig: ReturnType<typeof createCameraRig>; characters: ReturnType<typeof createCharacters>;
  detail: HTMLDialogElement; views: Record<string, unknown>; reading: () => boolean; invalidate: () => void;
  clearPointer: () => void; restoreView: (name: string) => void; openArtifact: (index: number) => void;
  getTitle?: (index: number) => string;
  onSectorChange?: (sector: SectorId | null) => void;
}) {
  const controls = $('#walk-controls'), button = $<HTMLButtonElement>('#walk'), interact = $<HTMLButtonElement>('#walk-interact'), zoneSelect = $<HTMLSelectElement>('#walk-zone');
  const actions = new Set<string>(), forward = new THREE.Vector3(), right = new THREE.Vector3();
  const movement = { x: 0, z: 0, pressed: false };
  const exploreLimits = { maxDistance: rig.controls.maxDistance, maxPolarAngle: rig.controls.maxPolarAngle };
  let active = false, returnView = 'overview', nearbyArtifact = -1, currentSector: SectorId | null = null;
  const blocked = () => detail.open || reading();

  function clearInput() { actions.clear(); }
  function syncSector(sector: SectorId | null) {
    if (sector === currentSector) return;
    currentSector = sector;
    onSectorChange?.(sector);
  }
  function updateCaption() {
    const zone = characters.getState().zone;
    zoneSelect.value = String(zone.index); $('#walk-zone-code').textContent = zone.id.startsWith('archive-') ? zone.id.replace('archive-', 'LEVEL ') : zone.id.toUpperCase();
    caption('⌁', '自由漫游', `${zone.label} · 6 位访客 · PageUp / PageDown 切换区域`);
  }
  function refreshNearby() {
    const state = characters.getState();
    syncSector(active && !blocked() ? state.sector : null);
    const next = active && !blocked() ? state.nearestArtifact : -1;
    if (next === nearbyArtifact) return;
    nearbyArtifact = next; interact.hidden = next < 0;
    $('#walk-status').textContent = next < 0 ? `${state.zone.label} · 移动并用光梯切换区域。` : `已接近《${getTitle ? getTitle(next) : EXHIBITS[next].title}》，按 E 或点按查看。`;
  }
  /** Force the next refreshNearby() to rewrite the HUD even when the nearest artifact is unchanged. */
  function staleNearby() { nearbyArtifact = -2; }
  function focusPlayer() {
    const target = characters.focus(), direction = new THREE.Vector3(0, 0.42, 1).normalize();
    rig.settle(); camera.position.fromArray(target).addScaledVector(direction, 8.5);
    rig.controls.target.fromArray(target); rig.controls.update(); invalidate();
  }
  function changeZone(index: number) {
    if (!active || !characters.setZone(index)) return;
    clearInput(); staleNearby(); updateCaption(); refreshNearby(); focusPlayer();
    canvas.focus({ preventScroll: true }); announce(`光梯已抵达${characters.getState().zone.label}。`);
  }
  function enter() {
    if (active || reading()) return;
    const current = document.documentElement.dataset.view ?? '';
    returnView = views[current] ? current : 'overview';
    if (detail.open) detail.close();
    active = true; clearPointer(); clearInput(); characters.setPlayerActive(true);
    rig.controls.maxDistance = 14; rig.controls.maxPolarAngle = THREE.MathUtils.degToRad(84);
    document.documentElement.dataset.walking = 'true'; document.documentElement.dataset.view = 'walk';
    controls.hidden = false; button.setAttribute('aria-pressed', 'true'); button.title = '退出角色漫游';
    $('#walk-label').textContent = '退出';
    for (const view of document.querySelectorAll('[data-view]')) view.setAttribute('aria-pressed', 'false');
    canvas.setAttribute('aria-label', WALK_LABEL);
    updateCaption(); staleNearby(); refreshNearby(); focusPlayer(); canvas.focus({ preventScroll: true });
    announce('已进入角色漫游。使用 WASD 或方向键移动。');
  }
  function leave(restore = true) {
    if (!active) return;
    const destination = returnView;
    active = false; clearInput(); characters.setPlayerActive(false); nearbyArtifact = -1; syncSector(null);
    rig.controls.maxDistance = exploreLimits.maxDistance; rig.controls.maxPolarAngle = exploreLimits.maxPolarAngle;
    delete document.documentElement.dataset.walking; controls.hidden = true; interact.hidden = true;
    button.setAttribute('aria-pressed', 'false'); button.title = '进入角色漫游'; $('#walk-label').textContent = '漫游';
    canvas.setAttribute('aria-label', LIBRARY_LABEL);
    announce('已退出角色漫游。');
    if (restore) restoreView(destination); else invalidate();
  }
  /** A detail opened from roaming just closed: give the player back the camera and keyboard. */
  function resume() {
    document.documentElement.dataset.view = 'walk'; updateCaption();
    staleNearby(); refreshNearby(); focusPlayer(); canvas.focus({ preventScroll: true });
  }
  /** Returns true when the key belonged to roaming. */
  function keydown(event: KeyboardEvent) {
    if (!active || detail.open) return false;
    if (event.key === 'Escape') { event.preventDefault(); leave(); return true; }
    if ((event.target as Element | null)?.closest?.('input,select,textarea,button,a')) return false;
    if (event.code === 'PageUp' || event.code === 'PageDown') {
      event.preventDefault();
      const state = characters.getState(), delta = event.code === 'PageUp' ? 1 : -1;
      changeZone(THREE.MathUtils.clamp(state.zone.index + delta, 0, state.zones.length - 1)); return true;
    }
    const action = WALK_KEYS[event.code];
    if (action) { event.preventDefault(); actions.add(action); invalidate(); return true; }
    if (event.code === 'KeyE' && nearbyArtifact >= 0) { event.preventDefault(); openArtifact(nearbyArtifact); return true; }
    return false;
  }
  /** Camera-relative movement for this frame. */
  function input() {
    forward.subVectors(rig.controls.target, camera.position); forward.y = 0;
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1); else forward.normalize();
    right.set(-forward.z, 0, forward.x);
    const ahead = Number(actions.has('forward')) - Number(actions.has('back'));
    const side = Number(actions.has('right')) - Number(actions.has('left'));
    movement.x = forward.x * ahead + right.x * side; movement.z = forward.z * ahead + right.z * side;
    movement.pressed = ahead !== 0 || side !== 0;
    return movement;
  }
  /** Keep the orbit target on the player; returns true when the camera moved. */
  function follow() {
    forward.fromArray(characters.focus()).sub(rig.controls.target);
    if (forward.lengthSq() <= 1e-10) return false;
    camera.position.add(forward); rig.controls.target.add(forward); rig.controls.update(); return true;
  }

  button.addEventListener('click', () => active ? leave() : enter());
  zoneSelect.addEventListener('change', () => changeZone(Number(zoneSelect.value)));
  $('#walk-exit').addEventListener('click', () => leave());
  interact.addEventListener('click', () => { if (nearbyArtifact >= 0) openArtifact(nearbyArtifact); });
  for (const control of document.querySelectorAll<HTMLElement>('[data-walk-control]')) {
    const action = control.dataset.walkControl!;
    const stop = () => { actions.delete(action); delete control.dataset.active; invalidate(); };
    control.addEventListener('pointerdown', event => {
      if (!active || blocked()) return;
      event.preventDefault(); control.setPointerCapture?.(event.pointerId);
      actions.add(action); control.dataset.active = 'true'; invalidate();
    });
    control.addEventListener('pointerup', stop); control.addEventListener('pointercancel', stop);
    control.addEventListener('lostpointercapture', stop);
  }
  document.addEventListener('keyup', event => {
    const action = WALK_KEYS[event.code];
    if (action) { actions.delete(action); invalidate(); }
  });
  addEventListener('blur', clearInput);

  return {
    get active() { return active; }, get nearbyArtifact() { return nearbyArtifact; },
    enter, leave, resume, keydown, input, follow, clearInput, refreshNearby, staleNearby,
  };
}
