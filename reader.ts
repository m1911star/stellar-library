import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PdfPages, spreadPages, adjacentPage, pdfErrorMessage, type Layout, type PageTexture } from './pdf-pages';

export type ReadingDocument = {
  title: string; author: string; file: string; sourceUrl: string;
  license: string; licenseEvidence: string; attribution: string;
};
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const PAGE_HEIGHT = 6;

/** A separate reading root, not a second renderer/camera/render loop. */
export function createReader({ renderer, camera, controls, invalidate, onClose }: {
  renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; controls: OrbitControls;
  invalidate: () => void; onClose: () => void;
}) {
  const panel = element('reader'), status = element('reader-status');
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#08131b');
  const geometry = new THREE.PlaneGeometry(1, 1);
  const paperMaterial = new THREE.MeshBasicMaterial({ color: 'white', toneMapped: false, fog: false });
  const leaves = [0, 1].map(() => {
    const root = new THREE.Group();
    const paper = new THREE.Mesh(geometry, paperMaterial);
    const ink = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }));
    ink.position.z = 0.002; root.add(paper, ink); scene.add(root); root.visible = false;
    return { root, paper, ink };
  });
  let active = false, generation = 0, anchor = 1, total = 0, zoom = 1, aspect = 1;
  let layout: Layout = 'spread';
  let pages: PdfPages | null = null, source: ReadingDocument | null = null;
  let shown: (PageTexture | null)[] = [], rasterWidth = 0;
  let retirement: Promise<unknown> = Promise.resolve();
  let snapshot: { position: THREE.Vector3; target: THREE.Vector3; enabled: boolean; focus: HTMLElement | null; canvasLabel: string } | null = null;

  const visiblePages = () => shown.filter((page): page is PageTexture => page !== null);
  const desiredLayout = (): Layout => {
    const value = element<HTMLSelectElement>('reader-layout').value;
    return value === 'auto' ? (innerWidth < 760 ? 'single' : 'spread') : value as Layout;
  };
  function requestedWidth(mode: Layout) {
    const canvas = renderer.domElement;
    const fit = Math.min(canvas.clientHeight / PAGE_HEIGHT, canvas.clientWidth / (PAGE_HEIGHT * aspect * (mode === 'spread' ? 2 : 1))) / 1.10;
    return Math.max(512, Math.ceil(PAGE_HEIGHT * aspect * fit * zoom * Math.min(devicePixelRatio, 2) / 256) * 256);
  }

  function syncStats(owner: PdfPages) {
    const stats = owner.stats;
    panel.dataset.textureCount = String(stats.count); panel.dataset.textureBytes = String(stats.bytes);
    panel.dataset.activeRenders = String(stats.active); panel.dataset.pendingTasks = String(stats.pending);
    panel.dataset.peakBytes = String(stats.peakBytes); panel.dataset.peakPages = String(stats.peakPages);
    panel.dataset.rendered = String(stats.rendered);
    element('reader-resource').textContent = `页面缓存 ${stats.count}/6 · ${(stats.bytes / 1048576).toFixed(1)}/48 MiB RGBA`;
    invalidate();
  }
  function state(value: string, message: string) {
    panel.dataset.state = value; status.textContent = message;
    panel.setAttribute('aria-busy', String(value === 'loading'));
    const ready = value === 'ready';
    for (const id of ['reader-jump', 'reader-submit', 'reader-layout', 'reader-zoom']) element<HTMLInputElement>(id).disabled = !ready;
    element<HTMLButtonElement>('reader-prev').disabled = !ready || adjacentPage(anchor, total, layout, -1) === anchor;
    element<HTMLButtonElement>('reader-next').disabled = !ready || adjacentPage(anchor, total, layout, 1) === anchor;
    element('reader-retry').hidden = value !== 'error';
    invalidate();
  }

  function frame() {
    if (!active) return;
    camera.clearViewOffset();
    const width = PAGE_HEIGHT * aspect * (layout === 'spread' ? 2 : 1);
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(PAGE_HEIGHT, width / camera.aspect) / (2 * tan) * 1.10 / zoom;
    const heightInView = distance * tan * 2, widthInView = heightInView * camera.aspect;
    const x = Number(element<HTMLInputElement>('reader-pan-x').value) / 100 * Math.max(0, (width - widthInView) / 2);
    const y = Number(element<HTMLInputElement>('reader-pan-y').value) / 100 * Math.max(0, (PAGE_HEIGHT - heightInView) / 2);
    camera.position.set(x, y, distance); camera.lookAt(x, y, 0); camera.updateProjectionMatrix(); invalidate();
  }

  function paint() {
    const width = PAGE_HEIGHT * aspect;
    for (const [index, leaf] of leaves.entries()) {
      leaf.root.visible = index < shown.length;
      leaf.root.position.set(layout === 'spread' ? (index === 0 ? -1 : 1) * width / 2 : 0, 0, 0);
      leaf.paper.scale.set(width, PAGE_HEIGHT, 1);
      const data = shown[index]; leaf.ink.visible = !!data;
      leaf.ink.material.map = data?.texture ?? null; leaf.ink.material.needsUpdate = true;
      if (data) {
        const h = Math.min(PAGE_HEIGHT, width / data.aspect);
        leaf.ink.scale.set(h * data.aspect, h, 1);
      }
    }
    frame();
  }

  async function prefetch(owner: PdfPages, current: number, mode: Layout, width: number) {
    const next = adjacentPage(current, total, mode, 1);
    if (next === current) return;
    try {
      for (const number of spreadPages(next, total, mode)) {
        if (number !== null) await owner.get(number, width);
      }
    } catch { /* Neighbour prefetch is optional; a requested page reports its own error. */ }
  }

  async function show(target: number) {
    const owner = pages;
    if (!owner || !active) return;
    const request = ++generation, mode = desiredLayout(), width = requestedWidth(mode);
    owner.cancelPending(); owner.pin(visiblePages());
    state('loading', '正在渲染目标页面…');
    const next: (PageTexture | null)[] = [];
    try {
      for (const number of spreadPages(target, total, mode)) {
        const data = number === null ? null : await owner.get(number, width);
        if (!active || request !== generation || pages !== owner) return;
        next.push(data); owner.pin([...visiblePages(), ...next.filter((page): page is PageTexture => page !== null)]);
      }
      shown = next; layout = mode; anchor = target; rasterWidth = width;
      owner.pin(visiblePages()); paint();
      panel.dataset.page = String(anchor); panel.dataset.layout = layout;
      panel.dataset.pages = JSON.stringify(shown.map(page => page?.number ?? null));
      panel.dataset.pageAspects = JSON.stringify(shown.map(page => page?.aspect ?? null));
      panel.dataset.resolutions = JSON.stringify(shown.map(page => page ? [page.width, page.height] : null));
      const numbers = shown.map(page => page?.number).filter((number): number is number => number !== undefined);
      element('reader-page').textContent = `PDF ${numbers.join('–')} / ${total} 页`;
      element<HTMLInputElement>('reader-jump').value = String(anchor);
      element<HTMLInputElement>('reader-jump').removeAttribute('aria-invalid');
      state('ready', `${layout === 'spread' ? '双页' : '单页'}阅读 · ${zoom > 1 ? '用位置滑块查看放大页面的其余部分。' : '可翻页、跳页或放大；文字选择请打开原始 PDF。'}`);
      void prefetch(owner, anchor, layout, width);
      resize();
    } catch (error) {
      if (!active || request !== generation || pages !== owner) return;
      owner.pin(visiblePages()); state('error', pdfErrorMessage(error));
    }
  }

  function resize() {
    if (!active) return;
    frame();
    if (pages && total && panel.dataset.state === 'ready' && (desiredLayout() !== layout || requestedWidth(layout) > rasterWidth)) void show(anchor);
  }

  function close() {
    if (!active) return;
    active = false; ++generation;
    const owner = pages; pages = null;
    shown = []; for (const leaf of leaves) { leaf.root.visible = false; leaf.ink.material.map = null; }
    if (owner) {
      retirement = Promise.all([retirement, owner.dispose()]).then(() => {
        if (!active) syncStats(owner);
      });
      syncStats(owner);
    }
    panel.hidden = true; panel.dataset.state = 'closed'; panel.setAttribute('aria-busy', 'false');
    delete document.documentElement.dataset.reading;
    if (snapshot) {
      camera.position.copy(snapshot.position); controls.target.copy(snapshot.target);
      controls.enabled = snapshot.enabled; controls.update();
      renderer.domElement.setAttribute('aria-label', snapshot.canvasLabel);
      snapshot.focus?.focus({ preventScroll: true }); snapshot = null;
    }
    onClose(); invalidate();
  }

  function open(documentSource: ReadingDocument, trigger?: HTMLElement | null) {
    const focus = trigger ?? snapshot?.focus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    close(); source = documentSource; active = true; zoom = 1; total = 0; anchor = 1; aspect = 1; rasterWidth = 0;
    const request = ++generation;
    snapshot = { position: camera.position.clone(), target: controls.target.clone(), enabled: controls.enabled,
      canvasLabel: renderer.domElement.getAttribute('aria-label') ?? '', focus };
    controls.enabled = false;
    renderer.domElement.setAttribute('aria-label', '真实 PDF 的 3D 书页；使用阅读工具翻页、跳页和缩放，Escape 关闭。');
    panel.hidden = false; document.documentElement.dataset.reading = 'true';
    element('reader-title').textContent = source.title; element('reader-credit').textContent = source.attribution;
    element<HTMLAnchorElement>('reader-original').href = `${import.meta.env.BASE_URL}${source.file}`;
    element<HTMLAnchorElement>('reader-source').href = source.sourceUrl;
    element<HTMLAnchorElement>('reader-rights').href = `${import.meta.env.BASE_URL}${source.licenseEvidence}`;
    element('reader-page').textContent = '页数读取中'; element('reader-resource').textContent = '尚未分配页面纹理';
    element<HTMLSelectElement>('reader-zoom').value = '1'; element<HTMLSelectElement>('reader-layout').value = 'auto';
    element<HTMLInputElement>('reader-pan-x').value = '0'; element<HTMLInputElement>('reader-pan-y').value = '100';
    element('reader-pan').hidden = true; layout = desiredLayout();
    panel.dataset.page = '1'; panel.dataset.total = '0'; panel.dataset.pages = '[]';
    for (const key of ['textureCount', 'textureBytes', 'activeRenders', 'pendingTasks', 'peakBytes', 'peakPages', 'rendered']) panel.dataset[key] = '0';
    state('loading', '正在加载真实 PDF…'); element('reader-close').focus(); frame();
    void (async () => {
      try {
        await retirement;
        if (!active || request !== generation) return;
        const owner = new PdfPages(`${import.meta.env.BASE_URL}${documentSource.file}`, renderer.capabilities.maxTextureSize, () => {
          if (pages === owner) syncStats(owner);
        });
        pages = owner;
        const pdf = await owner.ready;
        const firstAspect = await owner.firstAspect();
        if (!active || request !== generation || pages !== owner) return;
        total = pdf.numPages; aspect = firstAspect;
        panel.dataset.total = String(total); element<HTMLInputElement>('reader-jump').max = String(total);
        await show(1);
      } catch (error) {
        if (active && request === generation) state('error', pdfErrorMessage(error));
      }
    })();
  }

  function turn(direction: number) {
    if (!active || panel.dataset.state !== 'ready') return;
    const target = adjacentPage(anchor, total, layout, direction);
    if (target !== anchor) void show(target);
  }
  function keydown(event: KeyboardEvent) {
    if (!active) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    const target = event.target;
    if (target instanceof HTMLElement && (target.matches('input,select,textarea') || target.isContentEditable)) return;
    if (target !== renderer.domElement && !(target instanceof Node && panel.contains(target))) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); turn(event.key === 'ArrowLeft' ? -1 : 1); }
  }
  element('reader-close').addEventListener('click', close);
  element('reader-prev').addEventListener('click', () => turn(-1));
  element('reader-next').addEventListener('click', () => turn(1));
  element('reader-jump-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!active || panel.dataset.state !== 'ready') return;
    const input = element<HTMLInputElement>('reader-jump'), value = input.value.trim(), number = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1 || number > total) {
      input.setAttribute('aria-invalid', 'true'); status.textContent = `请输入 1–${total} 之间的整数页码，当前页面未改变。`; return;
    }
    void show(number);
  });
  element('reader-layout').addEventListener('change', () => { if (active) void show(anchor); });
  element('reader-zoom').addEventListener('change', () => {
    zoom = Number(element<HTMLSelectElement>('reader-zoom').value);
    element('reader-pan').hidden = zoom === 1;
    element<HTMLInputElement>('reader-pan-x').value = '0'; element<HTMLInputElement>('reader-pan-y').value = '100';
    if (active) void show(anchor);
  });
  for (const id of ['reader-pan-x', 'reader-pan-y']) element(id).addEventListener('input', frame);
  element('reader-retry').addEventListener('click', () => { if (source) open(source); });
  return { open, close, resize, keydown, scene, get active() { return active; },
    dispose() { close(); geometry.dispose(); paperMaterial.dispose(); for (const leaf of leaves) leaf.ink.material.dispose(); } };
}
