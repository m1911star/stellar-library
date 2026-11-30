import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export type LoadedEnvironment = {
  texture: THREE.Texture;
  dispose: () => void;
};

const assetUrl = (relative: string) =>
  new URL(relative.replace(/^\/+/, ''), new URL(import.meta.env.BASE_URL, location.href)).href;

/**
 * Same-origin local asset pipeline for glTF models and Radiance HDR environments.
 * Every loader fails softly so offline or missing assets fall back to procedural geometry / RoomEnvironment.
 */
export function createAssetPipeline(renderer: THREE.WebGLRenderer) {
  const gltfLoader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(assetUrl('vendor/draco/'));
  gltfLoader.setDRACOLoader(dracoLoader);
  const hdrLoader = new HDRLoader();
  const gltfCache = new Map<string, Promise<GLTF | null>>();
  const envCache = new Map<string, Promise<LoadedEnvironment | null>>();
  const owned = new Set<{ dispose(): void }>();
  function loadEnvironment(relativePath: string): Promise<LoadedEnvironment | null> {
    const key = assetUrl(relativePath);
    const existing = envCache.get(key);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const hdr = await hdrLoader.loadAsync(key);
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const target = pmrem.fromEquirectangular(hdr);
        hdr.dispose();
        pmrem.dispose();
        const entry: LoadedEnvironment = {
          texture: target.texture,
          dispose() { target.dispose(); },
        };
        owned.add(entry);
        return entry;
      } catch {
        return null;
      }
    })();

    envCache.set(key, promise);
    return promise;
  }

  function loadGltf(relativePath: string): Promise<GLTF | null> {
    const key = assetUrl(relativePath);
    const existing = gltfCache.get(key);
    if (existing) return existing;

    const promise = gltfLoader.loadAsync(key).catch(() => null);
    gltfCache.set(key, promise);
    return promise;
  }

  return {
    loadEnvironment,
    loadGltf,
    dispose() {
      dracoLoader.dispose();
      for (const item of owned) item.dispose();
      owned.clear();
      envCache.clear();
      gltfCache.clear();
    },
  };
}
