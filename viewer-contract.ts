import type { PerspectiveCamera, WebGLRenderer } from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import type { SectorId } from './exhibits';

type Views = Record<string, { position: number[]; target: number[] }>;
type WalkState = {
  active: boolean; player: [number, number, number]; playerFacing: [number, number]; npcs: [number, number, number][];
  nearestArtifact: number; sector: SectorId | null;
  artifacts: { x: number; y: number; z: number; radius: number }[];
  zone: { index: number; id: string; label: string };
  zones: { index: number; id: string; label: string; y: number; kind: string }[]; supported: boolean;
  bounds: { inner: number; outer: number; minAngle: number | null; maxAngle: number | null };
};
type Viewer = {
  views: string[];
  setView: (name: string) => boolean;
  getState: () => {
    camera: number[]; target: number[]; projection: number[]; controlsEnabled: boolean;
    textures: number; geometries: number; frames: number; walk: WalkState;
  };
};
declare global {
  interface Window { __sceneReady?: boolean; __viewer?: Viewer; }
}

/** Preserve the existing capture globals. Diagnostics are read-only, not another control channel. */
export function installViewer({ camera, controls, renderer, views, setView, invalidate, frames, walkState }: {
  camera: PerspectiveCamera; controls: OrbitControls; renderer: WebGLRenderer; views: Views;
  setView: (name: string) => boolean; invalidate: () => void; frames: () => number; walkState: () => WalkState;
}) {
  window.__viewer = {
    views: Object.keys(views),
    setView(name) {
      if (!views[name]) return false;
      const applied = setView(name); invalidate(); return applied;
    },
    getState: () => ({ camera: camera.position.toArray(), target: controls.target.toArray(),
      projection: [...camera.projectionMatrix.elements], controlsEnabled: controls.enabled,
      textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, frames: frames(), walk: walkState() }),
  };
  return { markReady() { window.__sceneReady = true; } };
}
