import * as THREE from 'three';
import { createScene } from './scene';
import { EXHIBITS, buildDisplaySlots, type SceneDisplaySlot } from './exhibits';
import { installViewer } from './viewer-contract';
import { createCameraRig } from './rigs/camera-orbit-follow';
import { createPostStack } from './rigs/post-stack';
import { createCharacters } from './characters';
import { $, announce, caption } from './dom';
import { installMusicPlayer } from './music-player';
import { createRenderLoop, type RenderLoop } from './render-loop';
import { createPicking } from './picking';
import { createWalkMode } from './walk-mode';
import { installLayoutControls } from './layout-controls';
import type { createReader } from './reader';
import type { createEpubReader } from './reader-epub';
import type { LibraryBook } from './library-contract';
import type { installLibraryPanel } from './library-panel';

type ViewName = 'overview' | 'atrium' | 'gallery' | 'zenith';
const VIEW_LABELS: Record<ViewName, [string, string, string]> = {
  overview: ['01', '全馆总览', '七层回廊，一座文明的记忆宫殿。'],
  atrium: ['02', '星核中庭', '在星光之下，聆听跨越世纪的回声。'],
  gallery: ['03', '空中书廊', '沿着悬浮回廊，寻找下一段故事。'],
  zenith: ['04', '穹顶俯瞰', '让每一条路径，都通向未知的世界。'],
};
const isView = (name: string | undefined): name is ViewName => !!name && Object.hasOwn(VIEW_LABELS, name);

function start() {
  const canvas = $<HTMLCanvasElement>('#world'), viewport = canvas.parentElement!;
  const portrait = viewport.clientWidth / viewport.clientHeight < 0.85;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const VIEWS: Record<ViewName, { position: number[]; target: number[] }> = {
    overview: { position: portrait ? [95, 64, 181] : [30, 39, 117], target: [0, 24, -5] },
    atrium: { position: [10, 27.2, 35.5], target: [0, 25, -2] },
    gallery: { position: [-25, 24.2, 11], target: [-27, 23, -26] },
    zenith: { position: [22, 98, 47], target: [0, 15, -6] },
  };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // ponytail: cap fill-rate rather than adding an adaptive quality system; profile before adding one.
  renderer.setPixelRatio(Math.min(devicePixelRatio, portrait ? 1.4 : 1.65));
  const camera = new THREE.PerspectiveCamera(portrait ? 55 : 43, 1, 0.12, 1400);
  const world = createScene({ renderer });
  const characters = createCharacters({
    scene: world.scene,
    artifactPositions: world.artifacts.map(artifact => ({ x: artifact.root.position.x, y: artifact.floorY, z: artifact.root.position.z })),
    assets: world.assets,
    onReady: () => loop?.invalidate(),
  });
  const post = createPostStack({ renderer, scene: world.scene, camera,
    bloom: { threshold: 1.2, strength: 0.65, radius: 0.65 }, vignette: 0.22,
    toneMapping: { mode: 'ACESFilmic', exposure: 1.05 },
  });
  let loop: RenderLoop | null = null, paused = reducedMotion.matches, warm = false, selected = -1;
  let reader: ReturnType<typeof createReader> | null = null, readerRequest = 0;
  let epubReader: ReturnType<typeof createEpubReader> | null = null;
  const anyReaderActive = () => !!reader?.active || !!epubReader?.active;
  const closeAllReaders = () => { reader?.close(); epubReader?.close(); };
  let libraryPanel: ReturnType<typeof installLibraryPanel> | null = null;
  let libraryLoading: Promise<ReturnType<typeof installLibraryPanel>> | null = null;
  let libraryControls = true;
  const invalidate = () => loop?.invalidate();
  world.setOnEnvironmentReady(invalidate);
  const rig = createCameraRig({ camera, canvas, views: VIEWS, invalidate,
    limits: { minPolarDeg: 8, maxPolarDeg: 112, minDist: 4, maxDist: 290 } });
  rig.controls.rotateSpeed = 0.56; rig.controls.zoomSpeed = 0.73;
  const detail = $<HTMLDialogElement>('#book-detail'), readButton = $<HTMLButtonElement>('#read-book');
  const count = $('#book-count');
  count.textContent = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(world.stats.books);
  count.title = `${world.stats.books.toLocaleString()} 册实际生成的三维藏书`;
  count.dataset.count = String(world.stats.books);

  let displaySlots: SceneDisplaySlot[] = buildDisplaySlots([]);
  let syncGeneration = 0;
  const slotTitle = (index: number) => displaySlots[index]?.title ?? EXHIBITS[index]?.title ?? '';
  const picking = createPicking({ canvas, camera, world, blocked: () => anyReaderActive() || !!libraryPanel?.active || walk.active, getTitle: slotTitle, onPick: index => showBook(index) });
  const walk = createWalkMode({ camera, canvas, rig, characters, detail, views: VIEWS, invalidate,
    reading: () => anyReaderActive() || !!libraryPanel?.active, clearPointer: picking.clear, restoreView: name => view(name, true), openArtifact: index => showBook(index),
    getTitle: slotTitle,
    onSectorChange: sector => { world.selectSector(sector); invalidate(); } });

  function view(name: string, smooth = false) {
    if (!isView(name)) return false;
    libraryPanel?.close();
    if (walk.active) walk.leave(false);
    ++readerRequest; closeAllReaders();
    if (detail.open) detail.close();
    document.documentElement.dataset.view = name;
    for (const button of document.querySelectorAll<HTMLElement>('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === name));
    caption(...VIEW_LABELS[name]);
    if (smooth && !reducedMotion.matches) {
      const destination = new THREE.Vector3().fromArray(VIEWS[name].position), target = new THREE.Vector3().fromArray(VIEWS[name].target);
      const direction = destination.clone().sub(target);
      rig.focus(target.toArray(), direction.length(), direction.toArray());
    } else rig.setView(name);
    invalidate(); return true;
  }
  function resize() {
    const { width, height } = viewport.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false); post.setSize(width, height);
    camera.aspect = width / height;
    if (!reader?.active && detail.open && innerWidth < 540) camera.setViewOffset(width, height, 0, height * 0.22, width, height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix(); reader?.resize(); invalidate();
  }
  function renderDetail(index: number) {
    const record = displaySlots[index];
    if (!record) return;
    $('#detail-id').textContent = record.source === 'library' ? `PERSONAL / ${record.id}` : `ARCHIVE / ${record.id}`;
    $('#detail-title').textContent = record.title; $('#detail-english').textContent = record.english;
    $('#detail-category').textContent = record.category; $('#detail-year').textContent = record.year;
    $('#detail-description').textContent = record.description;
    readButton.hidden = !record.document;
    $('#document-note').textContent = record.source === 'library'
      ? `本机真实藏书 · 共 ${record.pageCount ?? '—'} 页，点击下方直接翻阅`
      : record.document ? `阅读文档：${record.document.title}（独立的真实文档，非虚构典藏原著）` : '暂无可阅读内容';
    const fictionNote = document.querySelector<HTMLElement>('.fiction-note');
    if (fictionNote) {
      fictionNote.textContent = record.source === 'library'
        ? '来自本机私有书库的已上架藏书。'
        : '这件藏品与背景故事均为虚构创作。';
    }
    detail.style.setProperty('--artifact-color', record.color);
    document.documentElement.dataset.selection = record.id;
  }
  function showBook(index: number) {
    if (!Number.isInteger(index) || !displaySlots[index]) return;
    if (walk.active) { walk.clearInput(); walk.staleNearby(); }
    ++readerRequest; reader?.close();
    selected = index; world.select(index);
    const record = displaySlots[index];
    for (const button of document.querySelectorAll<HTMLElement>('[data-book]')) button.setAttribute('aria-pressed', String(Number(button.dataset.book) === index));
    for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', 'false');
    renderDetail(index);
    document.documentElement.dataset.view = 'artifact';
    if (!detail.open) detail.show();
    if (walk.active) walk.refreshNearby();
    caption(String(index + 1).padStart(2, '0'), record.title, record.source === 'library' ? '个人藏书近观 · 点击开始阅读' : '典藏近观 · 拖拽检查封面与装帧');
    const artifact = world.artifacts[index], direction = new THREE.Vector3(0.32, 0.20, 1).normalize();
    artifact.root.rotation.y = Math.atan2(direction.x, direction.z);
    const target = artifact.root.position.clone();
    if (reducedMotion.matches) {
      camera.position.copy(target).addScaledVector(direction, 8.7);
      rig.controls.target.copy(target); rig.controls.update();
    } else rig.focus(target.toArray(), 8.7, direction.toArray());
    resize(); announce(`正在查看：${record.title}`); invalidate();
  }
  function loadCoverImage(url: string): Promise<HTMLImageElement | null> {
    return new Promise(resolve => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = url;
    });
  }
  function renderCatalogueList() {
    const list = $('#book-list');
    list.replaceChildren();
    const realCount = displaySlots.filter(slot => slot.source === 'library').length;
    const heading = document.querySelector<HTMLElement>('#collection-title');
    const badge = document.querySelector<HTMLElement>('.section-heading > span');
    if (heading) heading.textContent = realCount > 0 ? '展台藏书' : '文明典藏';
    if (badge) badge.textContent = realCount > 0 ? `SHELF / ${String(realCount).padStart(2, '0')} REAL` : 'CURATED / 06';
    for (const [i, record] of displaySlots.entries()) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'book-item'; button.dataset.book = String(i);
      button.dataset.source = record.source;
      button.setAttribute('aria-pressed', String(i === selected)); button.setAttribute('aria-controls', 'book-detail');
      button.style.setProperty('--book-color', record.color);
      const number = document.createElement('span'); number.className = 'book-number'; number.textContent = String(i + 1).padStart(2, '0');
      const swatch = document.createElement('span'); swatch.className = 'book-color'; swatch.setAttribute('aria-hidden', 'true');
      const title = document.createElement('span'); title.className = 'book-title'; title.textContent = record.title;
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', '#i-arrow'); icon.append(use);
      button.append(number, swatch, title, icon); button.addEventListener('click', () => showBook(i)); list.append(button);
    }
  }
  async function syncPersonalExhibits() {
    const token = ++syncGeneration;
    try {
      const { LibraryClient } = await import('./library-client');
      const client = new LibraryClient();
      const page = await client.books({ published: 'true', page: 1, pageSize: EXHIBITS.length });
      if (token !== syncGeneration) return;
      displaySlots = buildDisplaySlots(page.items);
      renderCatalogueList();
      if (selected >= 0 && detail.open) renderDetail(selected);
      if (walk.active) { walk.staleNearby(); walk.refreshNearby(); }
      await Promise.all(displaySlots.map(async (slot, index) => {
        if (slot.source === 'library' && slot.coverUrl) {
          const image = await loadCoverImage(slot.coverUrl);
          if (token !== syncGeneration) return;
          world.setArtifactCover(index, { image, title: slot.title, author: slot.document?.author || slot.category, accent: slot.color });
        } else {
          world.setArtifactCover(index, null);
        }
      }));
      if (token === syncGeneration) invalidate();
    } catch {
      // Static preview or offline local API keeps the default curated exhibits without noise.
    }
  }
  renderCatalogueList();
  function readerInstance(create: typeof createReader) {
    return reader ??= create({ renderer, camera, controls: rig.controls, invalidate, onClose: () => { picking.clear(); resize(); } });
  }
  function epubReaderInstance(create: typeof createEpubReader) {
    return epubReader ??= create({ onClose: () => { picking.clear(); loop?.setActive(!document.hidden); resize(); } });
  }
  async function readLibraryBook(book: LibraryBook, trigger: HTMLElement, initialPage?: number) {
    const request = ++readerRequest;
    walk.clearInput(); picking.clear(); closeAllReaders();
    if (book.format === 'epub') {
      const { createEpubReader } = await import('./reader-epub');
      if (request !== readerRequest) return;
      rig.settle();
      loop?.setActive(false);
      await epubReaderInstance(createEpubReader).open(book, trigger, initialPage);
      return;
    }
    const { createReader } = await import('./reader');
    if (request !== readerRequest) return;
    rig.settle();
    readerInstance(createReader).open({
      bookId: book.id,
      initialPage,
      title: book.title, author: book.author, file: book.fileUrl,
      sourceUrl: book.sourceUrl, license: book.license, licenseEvidence: book.rightsUrl,
      attribution: [book.author || '作者未填写', book.license || '个人使用 · 未审核分发许可', `文档版本 ${book.versionId.slice(0, 8)}`].join(' · '),
    }, trigger);
    resize();
  }
  async function openLibrary(previewId?: string) {
    try {
      libraryLoading ??= import('./library-panel').then(({ installLibraryPanel }) => {
        libraryPanel = installLibraryPanel({
          onRead: readLibraryBook,
          onOpen() {
            ++readerRequest; reader?.close();
            if (detail.open) detail.close();
            walk.clearInput(); picking.clear(); rig.settle();
            libraryControls = rig.controls.enabled; rig.controls.enabled = false;
            loop?.setActive(false);
          },
          onClose() {
            rig.controls.enabled = libraryControls; walk.clearInput();
            loop?.setActive(!document.hidden); resize();
            void syncPersonalExhibits();
          },
        });
        return libraryPanel;
      });
      const panel = await libraryLoading;
      if (previewId) await panel.preview(previewId); else await panel.open();
    } catch (error) {
      libraryLoading = null;
      announce(error instanceof Error ? error.message : '书库模块加载失败，请重试。');
    }
  }
  $('#library-toggle').addEventListener('click', () => { void openLibrary(); });
  readButton.addEventListener('click', async () => {
    const record = displaySlots[selected], artifact = world.artifacts[selected];
    const source = record?.document;
    if (!source) return;
    if (record.source === 'library' && record.libraryBookId && record.format === 'epub') {
      const { LibraryClient } = await import('./library-client');
      const book = await new LibraryClient().book(record.libraryBookId);
      await readLibraryBook(book, readButton);
      return;
    }
    const request = ++readerRequest;
    readButton.disabled = true;
    try {
      const { createReader } = await import('./reader');
      if (request !== readerRequest || !detail.open) return;
      const activeReader = readerInstance(createReader);
      picking.clear(); rig.settle(); activeReader.open(source, readButton, { texture: artifact.coverTexture, color: record.color }); resize();
    } catch {
      if (request === readerRequest) {
        $('#document-note').textContent = '阅读模块加载失败，请重试。';
        announce('阅读模块加载失败，请重试。');
      }
    } finally { readButton.disabled = false; }
  });
  $('#close-detail').addEventListener('click', () => detail.close());
  $('#next-book').addEventListener('click', () => showBook((selected + 1) % EXHIBITS.length));
  detail.addEventListener('close', () => {
    if (detail.open) return;
    ++readerRequest; reader?.close();
    selected = -1; world.select(-1); document.documentElement.dataset.selection = '';
    for (const button of document.querySelectorAll('[data-book]')) button.setAttribute('aria-pressed', 'false');
    if (walk.active) walk.resume();
    else if (document.documentElement.dataset.view === 'artifact') {
      document.documentElement.dataset.view = 'free';
      caption('—', '自由观察', '继续环绕探索，或选择一个新的视角。');
    }
    resize(); invalidate();
  });
  for (const button of document.querySelectorAll<HTMLElement>('[data-view]')) button.addEventListener('click', () => view(button.dataset.view!, true));
  $('#enter').addEventListener('click', () => view('atrium', true));
  $('#reset').addEventListener('click', () => view('overview', true));
  $('.brand').addEventListener('click', event => { event.preventDefault(); view('overview', true); });

  function updateMotionControl() {
    $('#control').setAttribute('aria-pressed', String(paused));
    $('#control').setAttribute('aria-label', paused ? '恢复场景动画' : '暂停场景动画');
    $('#motion-label').textContent = paused ? '播放' : '暂停';
    $('#motion-icon').textContent = paused ? '▷' : 'Ⅱ';
    document.documentElement.dataset.motion = paused ? 'paused' : 'playing'; invalidate();
  }
  $('#control').addEventListener('click', () => { paused = !paused; updateMotionControl(); });
  reducedMotion.addEventListener('change', event => { if (event.matches) { paused = true; updateMotionControl(); } });
  $('#lighting').addEventListener('click', () => {
    warm = !warm; world.setWarm(warm);
    $('#lighting').setAttribute('aria-pressed', String(warm)); $('#lighting span').textContent = warm ? '暖光' : '星夜';
    document.documentElement.dataset.lighting = warm ? 'warm' : 'night';
    announce(warm ? '已切换暖光照明' : '已切换星夜照明'); invalidate();
  });
  const layout = installLayoutControls({ resize, invalidate });

  document.addEventListener('keydown', event => {
    if (libraryPanel?.active) return;
    if (epubReader?.active) { epubReader.keydown(event); return; }
    if (reader?.active) { reader.keydown(event); return; }
    if (event.key === 'Escape' && detail.open) { detail.close(); return; }
    if (walk.keydown(event)) return;
    if (event.target !== canvas && event.target !== document.body) return;
    if ('1234'.includes(event.key) && event.key.length === 1) { event.preventDefault(); view(Object.keys(VIEWS)[Number(event.key) - 1], true); }
    if (event.code === 'Space') { event.preventDefault(); paused = !paused; updateMotionControl(); }
    if (event.key === 'Home') { event.preventDefault(); view('overview'); }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-', '='].includes(event.key)) {
      event.preventDefault();
      const offset = camera.position.clone().sub(rig.controls.target);
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), event.key === 'ArrowLeft' ? -0.09 : 0.09);
      else offset.setLength(THREE.MathUtils.clamp(offset.length() * (['ArrowUp', '+', '='].includes(event.key) ? 0.9 : 1.1), 4, 290));
      camera.position.copy(rig.controls.target).add(offset); rig.controls.update(); invalidate();
    }
  });

  let ready = false, frames = 0;
  const viewer = installViewer({ camera, controls: rig.controls, renderer, views: VIEWS, setView: name => view(name), invalidate, frames: () => frames, walkState: characters.getState });
  const idle = { x: 0, z: 0, pressed: false };
  loop = createRenderLoop({ draw(dt) {
    ++frames;
    const reading = !!reader?.active, walking = walk.active && !detail.open && !reading;
    let characterMoved = false, walkingInput = false;
    if (!reading) {
      const movement = walking ? walk.input() : idle;
      walkingInput = movement.pressed;
      characterMoved = characters.updatePlayer(movement, dt);
      characterMoved = characters.updateNpcs(paused ? 0 : dt) || characterMoved;
      if (characterMoved && walking) walk.refreshNearby();
    }
    const readingMoved = reading ? reader!.update(dt) : false;
    const moved = reading ? false : world.update(paused ? 0 : dt);
    const cameraChanged = reading ? false : rig.update(dt);
    const followChanged = walking && walk.follow();
    if (reading) renderer.render(reader!.scene, camera); else post.render(dt);
    viewer.markReady();
    if (!ready) { ready = true; $('#loading').hidden = true; viewport.setAttribute('aria-busy', 'false'); }
    return moved || cameraChanged || readingMoved || characterMoved || followChanged || walkingInput;
  } });
  const observer = new ResizeObserver(resize); observer.observe(viewport);
  document.addEventListener('visibilitychange', () => { walk.clearInput(); loop!.setActive(!document.hidden && !libraryPanel?.active); });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault(); loop!.setActive(false); $('#error').hidden = false;
    $('#error').textContent = '浏览器暂停了图形上下文。请刷新页面以重新打开档案馆。';
  });
  addEventListener('pagehide', event => {
    if (event.persisted) { loop!.setActive(false); return; }
    observer.disconnect(); reader?.dispose(); epubReader?.dispose(); loop!.dispose(); post.dispose(); rig.dispose(); world.dispose(); renderer.dispose();
  }, { once: true });
  addEventListener('pageshow', event => { if (event.persisted) loop!.setActive(!document.hidden && !libraryPanel?.active); });
  updateMotionControl(); document.documentElement.dataset.lighting = 'night'; layout.setSidebar(true);
  view('overview'); resize(); loop.setActive(!document.hidden);
  void syncPersonalExhibits();
  const previewId = new URLSearchParams(location.search).get('book');
  if (previewId) void openLibrary(previewId);
}

try { installMusicPlayer(); }
catch (error) {
  $('#music-panel').hidden = true;
  for (const button of document.querySelectorAll<HTMLElement>('[data-music-toggle]')) button.hidden = true;
  console.warn('背景音乐控件未能初始化；阅读与场景仍可使用。', error);
}
try { start(); }
catch (error) {
  $('#loading').hidden = true; $('#error').hidden = false;
  $('#error').textContent = '档案馆暂时无法启动。请使用启用硬件加速的新版 Chrome、Edge 或 Safari，并刷新重试。';
  console.error(error);
}
