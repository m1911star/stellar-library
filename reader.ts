import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadPdf, renderPdfPage } from './pdf-pages';

export type ReadingDocument = {
  title: string;
  author: string;
  file: string;
  sourceUrl: string;
  license: string;
  licenseEvidence: string;
  attribution: string;
};

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The reading scene shares the library's renderer, camera and demand-driven scheduler. */
export function createReader({ renderer, camera, controls, invalidate, onClose }: {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  invalidate: () => void;
  onClose: () => void;
}) {
  const panel = element('reader');
  const status = element('reader-status');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#08131b');
  const material = new THREE.MeshBasicMaterial({ color: 'white', toneMapped: false, fog: false });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  scene.add(plane);
  let active = false, generation = 0, zoom = 1;
  let loading: ReturnType<typeof loadPdf> | null = null;
  let abort: AbortController | null = null;
  let source: ReadingDocument | null = null;
  let texture: THREE.CanvasTexture | null = null;
  let snapshot: { position: THREE.Vector3; target: THREE.Vector3; enabled: boolean; focus: HTMLElement | null } | null = null;

  function releaseTexture() {
    if (!texture) return;
    texture.dispose();
    const canvas = texture.image as HTMLCanvasElement;
    canvas.width = canvas.height = 0;
    texture = null; material.map = null; plane.visible = false;
    panel.dataset.textureCount = '0'; panel.dataset.textureBytes = '0';
  }

  function resize() {
    if (!active) return;
    camera.clearViewOffset();
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const distance = Math.max(plane.scale.y, plane.scale.x / camera.aspect) / (2 * Math.tan(halfFov)) * 1.08 / zoom;
    const y = (zoom - 1) * 1.9;
    camera.position.set(0, y, Math.max(1, distance)); camera.lookAt(0, y, 0);
    camera.updateProjectionMatrix(); invalidate();
  }

  async function display() {
    if (!loading || !active) return;
    const request = ++generation;
    abort?.abort(); const controller = new AbortController(); abort = controller;
    panel.dataset.state = 'loading'; panel.setAttribute('aria-busy', 'true');
    status.textContent = '正在读取真实 PDF 页面…';
    element<HTMLButtonElement>('reader-zoom').disabled = true;
    try {
      const pdf = await loading.promise;
      if (!active || request !== generation) return;
      const number = Math.min(6, pdf.numPages);
      const canvas = await renderPdfPage(pdf, number, zoom > 1 ? 1800 : 1000, controller.signal);
      if (!active || request !== generation) { canvas.width = canvas.height = 0; return; }
      releaseTexture();
      texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      material.map = texture; material.needsUpdate = true;
      plane.scale.set(6 * canvas.width / canvas.height, 6, 1); plane.visible = true;
      panel.dataset.page = String(number); panel.dataset.total = String(pdf.numPages);
      panel.dataset.textureCount = '1'; panel.dataset.textureBytes = String(canvas.width * canvas.height * 4);
      element('reader-page').textContent = `PDF 第 ${number} / ${pdf.numPages} 页`;
      element('reader-resource').textContent = `${canvas.width} × ${canvas.height} · ${(canvas.width * canvas.height * 4 / 1048576).toFixed(1)} MiB RGBA`;
      status.textContent = '真实 PDF 的 3D 单页预览；完整翻页将在下一阶段接入。';
      panel.dataset.state = 'ready'; resize();
    } catch (error) {
      if (!active || request !== generation) return;
      status.textContent = `无法读取 PDF：${error instanceof Error ? error.message : '未知错误'}。可以重试或打开原文。`;
      panel.dataset.state = 'error';
    } finally {
      if (active && request === generation) {
        panel.setAttribute('aria-busy', 'false');
        element<HTMLButtonElement>('reader-zoom').disabled = panel.dataset.state !== 'ready';
        element('reader-retry').hidden = panel.dataset.state !== 'error';
        invalidate();
      }
    }
  }

  function close() {
    if (!active) return;
    active = false; ++generation; abort?.abort(); abort = null;
    void loading?.destroy().catch(() => {}); loading = null;
    releaseTexture(); panel.hidden = true; panel.dataset.state = 'closed';
    delete document.documentElement.dataset.reading;
    if (snapshot) {
      camera.position.copy(snapshot.position); controls.target.copy(snapshot.target);
      controls.enabled = snapshot.enabled; controls.update();
      snapshot.focus?.focus({ preventScroll: true }); snapshot = null;
    }
    onClose(); invalidate();
  }

  function open(documentSource: ReadingDocument, trigger?: HTMLElement | null) {
    const focus = trigger ?? snapshot?.focus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    close(); source = documentSource; active = true; zoom = 1;
    snapshot = { position: camera.position.clone(), target: controls.target.clone(), enabled: controls.enabled,
      focus };
    controls.enabled = false;
    panel.hidden = false; document.documentElement.dataset.reading = 'true';
    element('reader-title').textContent = source.title;
    element('reader-credit').textContent = source.attribution;
    element<HTMLAnchorElement>('reader-original').href = `${import.meta.env.BASE_URL}${source.file}`;
    element<HTMLAnchorElement>('reader-source').href = source.sourceUrl;
    element('reader-zoom').textContent = '放大 150%';
    element('reader-close').focus();
    loading = loadPdf(`${import.meta.env.BASE_URL}${source.file}`);
    void display(); resize();
  }
  element('reader-close').addEventListener('click', close);
  element('reader-zoom').addEventListener('click', () => {
    zoom = zoom === 1 ? 1.5 : 1;
    element('reader-zoom').textContent = zoom === 1 ? '放大 150%' : '适合页面';
    void display();
  });
  element('reader-retry').addEventListener('click', () => { if (source) open(source); });
  return { open, close, resize, scene, get active() { return active; }, dispose() { close(); plane.geometry.dispose(); material.dispose(); } };
}
