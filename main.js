import * as THREE from 'three';
import { CATALOG, createScene } from './scene.js';
import { installViewer } from './viewer-contract.ts';
import { createCameraRig } from './rigs/camera-orbit-follow.ts';
import { createPostStack } from './rigs/post-stack.js';
import { createCharacters } from './characters.ts';

const VIEW_LABELS = {
  overview: ['01', '全馆总览', '七层回廊，一座文明的记忆宫殿。'],
  atrium: ['02', '星核中庭', '在星光之下，聆听跨越世纪的回声。'],
  gallery: ['03', '空中书廊', '沿着悬浮回廊，寻找下一段故事。'],
  zenith: ['04', '穹顶俯瞰', '让每一条路径，都通向未知的世界。'],
};
const $ = selector => document.querySelector(selector);
const announce = message => { $('#announcement').textContent = message; };
const MUSIC_TRACKS = [
  { title: 'Meditation Impromptu 01', file: 'meditation-01.mp3' },
  { title: 'Meditation Impromptu 02', file: 'meditation-02.mp3' },
];

function installMusicPlayer() {
  const audio = $('#music-audio'), panel = $('#music-panel'), play = $('#music-play');
  const mute = $('#music-mute'), volume = $('#music-volume'), track = $('#music-track');
  const title = $('#music-title'), status = $('#music-status');
  const toggles = [...document.querySelectorAll('[data-music-toggle]')];
  let selected = 0, loaded = -1, playRequest = 0, resumeAfterVisibility = false;
  const getPreference = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const savePreference = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const savedVolume = Number(getPreference('stellar-library:music-volume', '0.35'));
  audio.volume = Number.isFinite(savedVolume) ? Math.min(1, Math.max(0, savedVolume)) : 0.35;
  audio.muted = getPreference('stellar-library:music-muted', 'false') === 'true';
  volume.value = String(audio.volume);

  function setStatus(state, message) {
    panel.dataset.state = state; status.textContent = message;
  }
  function syncButtons() {
    const playing = !audio.paused && !audio.ended;
    play.textContent = playing ? '暂停' : '播放';
    play.setAttribute('aria-pressed', String(playing));
    mute.textContent = audio.muted ? '取消静音' : '静音';
    mute.setAttribute('aria-pressed', String(audio.muted));
  }
  function setPanel(open) {
    panel.hidden = !open;
    for (const button of toggles) {
      button.setAttribute('aria-expanded', String(open));
      button.setAttribute('aria-label', open ? '关闭背景音乐' : '打开背景音乐');
    }
  }
  function prepare() {
    if (loaded === selected) return;
    audio.src = `${import.meta.env.BASE_URL}music/${MUSIC_TRACKS[selected].file}`;
    audio.load(); loaded = selected;
  }
  async function startPlayback() {
    const request = ++playRequest;
    prepare(); setStatus('loading', `正在载入 ${MUSIC_TRACKS[selected].title}…`);
    try { await audio.play(); }
    catch {
      if (request !== playRequest) return;
      if (panel.dataset.state !== 'error') setStatus('blocked', '播放未开始。请再次点按播放；阅读功能不受影响。');
      syncButtons();
    }
  }
  function chooseTrack(index, keepPlaying = false) {
    ++playRequest; resumeAfterVisibility = false; loaded = -1; audio.pause();
    audio.removeAttribute('src'); audio.load();
    selected = index; track.value = String(index); title.textContent = MUSIC_TRACKS[index].title;
    panel.dataset.track = String(index);
    setStatus('idle', `已选择 ${MUSIC_TRACKS[index].title}。`); syncButtons();
    if (keepPlaying) startPlayback();
  }

  for (const button of toggles) button.addEventListener('click', () => setPanel(panel.hidden));
  $('#music-close').addEventListener('click', () => {
    setPanel(false);
    (toggles.find(button => button.offsetParent !== null) ?? toggles[0]).focus();
  });
  play.addEventListener('click', () => {
    if (audio.paused) startPlayback();
    else { ++playRequest; resumeAfterVisibility = false; audio.pause(); setStatus('paused', `已暂停 ${MUSIC_TRACKS[selected].title}。`); }
  });
  mute.addEventListener('click', () => {
    audio.muted = !audio.muted; savePreference('stellar-library:music-muted', String(audio.muted)); syncButtons();
  });
  volume.addEventListener('input', () => {
    audio.volume = Number(volume.value); savePreference('stellar-library:music-volume', volume.value);
  });
  track.addEventListener('change', () => chooseTrack(Number(track.value), !audio.paused && loaded >= 0));
  audio.addEventListener('play', () => {
    setStatus('playing', `正在播放 ${MUSIC_TRACKS[selected].title}；曲库将顺序循环。`); syncButtons();
  });
  audio.addEventListener('pause', () => {
    syncButtons();
    if (loaded < 0 || ['blocked', 'error'].includes(panel.dataset.state)) return;
    setStatus(resumeAfterVisibility ? 'background' : 'paused', resumeAfterVisibility ? '页面在后台，音乐已暂停；返回后继续。' : `已暂停 ${MUSIC_TRACKS[selected].title}。`);
  });
  audio.addEventListener('ended', () => chooseTrack((selected + 1) % MUSIC_TRACKS.length, true));
  audio.addEventListener('error', () => {
    const failedTitle = MUSIC_TRACKS[selected].title;
    ++playRequest; resumeAfterVisibility = false; loaded = -1; audio.removeAttribute('src');
    setStatus('error', `${failedTitle} 加载失败。可重试或切换曲目；阅读功能不受影响。`); syncButtons();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (!audio.paused) { ++playRequest; resumeAfterVisibility = true; audio.pause(); setStatus('background', '页面在后台，音乐已暂停；返回后继续。'); }
    } else if (resumeAfterVisibility) { resumeAfterVisibility = false; startPlayback(); }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.preventDefault(); event.stopImmediatePropagation(); setPanel(false);
  }, { capture: true });
  syncButtons(); setPanel(false);
}

function start() {
  const canvas = $('#world'), viewport = canvas.parentElement;
  const portrait = viewport.clientWidth / viewport.clientHeight < 0.85;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const VIEWS = {
    overview: { position: portrait ? [95, 64, 181] : [30, 39, 117], target: [0, 24, -5] },
    atrium: { position: [10, 27.2, 35.5], target: [0, 25, -2] },
    gallery: { position: [-25, 24.2, 11], target: [-27, 23, -26] },
    zenith: { position: [22, 98, 47], target: [0, 15, -6] },
  };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  // ponytail: cap fill-rate rather than adding an adaptive quality system; profile before adding one.
  renderer.setPixelRatio(Math.min(devicePixelRatio, portrait ? 1.4 : 1.65));
  const camera = new THREE.PerspectiveCamera(portrait ? 55 : 43, 1, 0.12, 1400);
  const world = createScene({ renderer });
  const characters = createCharacters({ scene: world.scene, artifactPositions: world.artifacts.map(artifact => ({ x: artifact.root.position.x, z: artifact.root.position.z })) });
  const post = createPostStack({ renderer, scene: world.scene, camera,
    bloom: { threshold: 1.2, strength: 0.65, radius: 0.65 }, vignette: 0.22,
    toneMapping: { mode: 'ACESFilmic', exposure: 1.05 },
  });
  let loop = null, paused = reducedMotion.matches, warm = false, selected = -1;
  let reader = null, readerRequest = 0;
  const invalidate = () => loop?.invalidate();
  const rig = createCameraRig({ camera, canvas, views: VIEWS, invalidate,
    limits: { minPolarDeg: 8, maxPolarDeg: 112, minDist: 4, maxDist: 290 } });
  rig.controls.rotateSpeed = 0.56; rig.controls.zoomSpeed = 0.73;
  const detail = $('#book-detail');
  const sidebar = $('#library-sidebar'), sidebarToggle = $('#sidebar-toggle');
  const walkControls = $('#walk-controls'), walkButton = $('#walk'), walkInteract = $('#walk-interact'), walkZone = $('#walk-zone');
  const walkActions = new Set(), walkForward = new THREE.Vector3(), walkRight = new THREE.Vector3();
  const WALK_KEYS = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
  const exploreLimits = { maxDistance: rig.controls.maxDistance, maxPolarAngle: rig.controls.maxPolarAngle };
  let walkMode = false, walkReturnView = 'overview', nearbyArtifact = -1;
  let sidebarOpen = true, sidebarBeforeFullscreen = true, wasFullscreen = false;
  const count = $('#book-count');
  count.textContent = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(world.stats.books);
  count.title = `${world.stats.books.toLocaleString()} 册实际生成的三维藏书`;
  count.dataset.count = String(world.stats.books);

  function caption(number, name, description) {
    $('#view-number').textContent = number; $('#view-name').textContent = name;
    $('#view-description').textContent = description;
  }
  function clearWalkInput() { walkActions.clear(); }
  function updateWalkCaption() {
    const zone = characters.getState().zone;
    walkZone.value = String(zone.index); $('#walk-zone-code').textContent = zone.id.startsWith('archive-') ? zone.id.replace('archive-', 'LEVEL ') : zone.id.toUpperCase();
    caption('⌁', '自由漫游', `${zone.label} · 6 位访客 · PageUp / PageDown 切换区域`);
  }
  function updateNearbyArtifact() {
    const state = characters.getState();
    const next = walkMode && !detail.open && !reader?.active ? state.nearestArtifact : -1;
    if (next === nearbyArtifact) return;
    nearbyArtifact = next; walkInteract.hidden = next < 0;
    $('#walk-status').textContent = next < 0 ? `${state.zone.label} · 移动并用光梯切换区域。` : `已接近《${CATALOG[next].title}》，按 E 或点按查看。`;
  }
  function focusPlayer() {
    const target = characters.focus(), direction = new THREE.Vector3(0, 0.42, 1).normalize();
    rig.settle(); camera.position.fromArray(target).addScaledVector(direction, 8.5);
    rig.controls.target.fromArray(target); rig.controls.update(); invalidate();
  }
  function changeWalkZone(index) {
    if (!walkMode || !characters.setZone(index)) return;
    clearWalkInput(); nearbyArtifact = -2; updateWalkCaption(); updateNearbyArtifact(); focusPlayer();
    canvas.focus({ preventScroll: true }); announce(`光梯已抵达${characters.getState().zone.label}。`);
  }
  function enterWalk() {
    if (walkMode || reader?.active) return;
    walkReturnView = VIEWS[document.documentElement.dataset.view] ? document.documentElement.dataset.view : 'overview';
    if (detail.open) detail.close();
    walkMode = true; clearPointerState(); clearWalkInput(); characters.setPlayerActive(true);
    rig.controls.maxDistance = 14; rig.controls.maxPolarAngle = THREE.MathUtils.degToRad(84);
    document.documentElement.dataset.walking = 'true'; document.documentElement.dataset.view = 'walk';
    walkControls.hidden = false; walkButton.setAttribute('aria-pressed', 'true'); walkButton.title = '退出角色漫游';
    $('#walk-label').textContent = '退出';
    for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', 'false');
    canvas.setAttribute('aria-label', '第三人称角色漫游。WASD 或方向键移动，PageUp 或 PageDown 切换区域，拖拽环绕，靠近典藏后按 E 查看。');
    updateWalkCaption(); nearbyArtifact = -2; updateNearbyArtifact(); focusPlayer(); canvas.focus({ preventScroll: true });
    announce('已进入角色漫游。使用 WASD 或方向键移动。');
  }
  function leaveWalk(restoreView = true) {
    if (!walkMode) return;
    const destination = walkReturnView;
    walkMode = false; clearWalkInput(); characters.setPlayerActive(false); nearbyArtifact = -1;
    rig.controls.maxDistance = exploreLimits.maxDistance; rig.controls.maxPolarAngle = exploreLimits.maxPolarAngle;
    delete document.documentElement.dataset.walking; walkControls.hidden = true; walkInteract.hidden = true;
    walkButton.setAttribute('aria-pressed', 'false'); walkButton.title = '进入角色漫游'; $('#walk-label').textContent = '漫游';
    canvas.setAttribute('aria-label', '交互式星穹图书馆。拖拽旋转，滚轮缩放。也可使用下方视角按钮和左侧典藏索引。');
    announce('已退出角色漫游。');
    if (restoreView) view(destination, true); else invalidate();
  }
  function view(name, smooth = false) {
    if (!VIEWS[name]) return false;
    if (walkMode) leaveWalk(false);
    ++readerRequest; reader?.close();
    if (detail.open) detail.close();
    document.documentElement.dataset.view = name;
    for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === name));
    caption(...VIEW_LABELS[name]);
    if (smooth && !reducedMotion.matches) {
      const destination = new THREE.Vector3(...VIEWS[name].position), target = new THREE.Vector3(...VIEWS[name].target);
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
  function showBook(index) {
    if (!Number.isInteger(index) || !CATALOG[index]) return;
    if (walkMode) { clearWalkInput(); nearbyArtifact = -2; }
    ++readerRequest; reader?.close();
    selected = index; world.select(index);
    const record = CATALOG[index];
    for (const button of document.querySelectorAll('[data-book]')) button.setAttribute('aria-pressed', String(Number(button.dataset.book) === index));
    for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', 'false');
    $('#detail-id').textContent = `ARCHIVE / ${record.id}`;
    $('#detail-title').textContent = record.title; $('#detail-english').textContent = record.english;
    $('#detail-category').textContent = record.category; $('#detail-year').textContent = record.year;
    $('#detail-description').textContent = record.description;
    $('#read-book').hidden = !record.document;
    $('#document-note').textContent = record.document ? `阅读文档：${record.document.title}（独立的真实文档，非虚构典藏原著）` : '暂无可阅读内容';
    detail.style.setProperty('--artifact-color', record.color);
    document.documentElement.dataset.selection = record.id;
    document.documentElement.dataset.view = 'artifact';
    if (!detail.open) detail.show();
    if (walkMode) updateNearbyArtifact();
    caption(String(index + 1).padStart(2, '0'), record.title, '典藏近观 · 拖拽检查封面与装帧');
    const artifact = world.artifacts[index], direction = new THREE.Vector3(0.32, 0.20, 1).normalize();
    artifact.root.rotation.y = Math.atan2(direction.x, direction.z);
    const target = artifact.root.position.clone();
    if (reducedMotion.matches) {
      camera.position.copy(target).addScaledVector(direction, 8.7);
      rig.controls.target.copy(target); rig.controls.update();
    } else rig.focus(target.toArray(), 8.7, direction.toArray());
    resize(); announce(`正在查看典藏：${record.title}`); invalidate();
  }
  for (const [i, record] of CATALOG.entries()) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'book-item'; button.dataset.book = String(i);
    button.setAttribute('aria-pressed', 'false'); button.setAttribute('aria-controls', 'book-detail');
    button.style.setProperty('--book-color', record.color);
    const number = document.createElement('span'); number.className = 'book-number'; number.textContent = String(i + 1).padStart(2, '0');
    const swatch = document.createElement('span'); swatch.className = 'book-color'; swatch.setAttribute('aria-hidden', 'true');
    const title = document.createElement('span'); title.className = 'book-title'; title.textContent = record.title;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', '#i-arrow'); icon.append(use);
    button.append(number, swatch, title, icon); button.addEventListener('click', () => showBook(i)); $('#book-list').append(button);
  }
  $('#read-book').addEventListener('click', async () => {
    const record = CATALOG[selected], artifact = world.artifacts[selected];
    const source = record?.document;
    if (!source) return;
    const request = ++readerRequest;
    $('#read-book').disabled = true;
    try {
      const { createReader } = await import('./reader.ts');
      if (request !== readerRequest || !detail.open) return;
      reader ??= createReader({ renderer, camera, controls: rig.controls, invalidate, onClose: () => { clearPointerState(); resize(); } });
      clearPointerState(); rig.settle(); reader.open(source, $('#read-book'), { texture: artifact.coverTexture, color: record.color }); resize();
    } catch (error) {
      if (request === readerRequest) {
        $('#document-note').textContent = '阅读模块加载失败，请重试。';
        announce('阅读模块加载失败，请重试。');
      }
    } finally { $('#read-book').disabled = false; }
  });
  $('#close-detail').addEventListener('click', () => detail.close());
  $('#next-book').addEventListener('click', () => showBook((selected + 1) % CATALOG.length));
  detail.addEventListener('close', () => {
    if (detail.open) return;
    ++readerRequest; reader?.close();
    selected = -1; world.select(-1); document.documentElement.dataset.selection = '';
    for (const button of document.querySelectorAll('[data-book]')) button.setAttribute('aria-pressed', 'false');
    if (walkMode) {
      document.documentElement.dataset.view = 'walk'; updateWalkCaption();
      nearbyArtifact = -2; updateNearbyArtifact(); focusPlayer(); canvas.focus({ preventScroll: true });
    } else if (document.documentElement.dataset.view === 'artifact') {
      document.documentElement.dataset.view = 'free';
      caption('—', '自由观察', '继续环绕探索，或选择一个新的视角。');
    }
    resize(); invalidate();
  });
  for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => view(button.dataset.view, true));
  $('#enter').addEventListener('click', () => view('atrium', true));
  $('#reset').addEventListener('click', () => view('overview', true));
  walkButton.addEventListener('click', () => walkMode ? leaveWalk() : enterWalk());
  walkZone.addEventListener('change', () => changeWalkZone(Number(walkZone.value)));
  $('#walk-exit').addEventListener('click', () => leaveWalk());
  walkInteract.addEventListener('click', () => { if (nearbyArtifact >= 0) showBook(nearbyArtifact); });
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
  function setSidebar(open) {
    const hadFocus = sidebar.contains(document.activeElement);
    sidebarOpen = open; sidebar.hidden = !open; sidebar.inert = !open;
    document.documentElement.dataset.sidebar = open ? 'expanded' : 'collapsed';
    sidebarToggle.setAttribute('aria-expanded', String(open));
    const label = open ? '收起信息侧栏' : '展开信息侧栏';
    sidebarToggle.setAttribute('aria-label', label); sidebarToggle.title = label;
    sidebarToggle.querySelector('span').textContent = open ? '收起侧栏' : '展开侧栏';
    if (!open && hadFocus) sidebarToggle.focus();
    resize(); invalidate();
  }
  sidebarToggle.addEventListener('click', () => setSidebar(!sidebarOpen));

  const fullscreen = $('#fullscreen');
  if (!document.fullscreenEnabled) fullscreen.hidden = true;
  fullscreen.addEventListener('click', async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await $('#app').requestFullscreen(); }
    catch { announce('当前浏览器不允许全屏；仍可在窗口中完整探索。'); }
  });
  document.addEventListener('fullscreenchange', () => {
    const isFullscreen = !!document.fullscreenElement;
    if (isFullscreen && !wasFullscreen) { sidebarBeforeFullscreen = sidebarOpen; setSidebar(false); }
    else if (!isFullscreen && wasFullscreen) setSidebar(sidebarBeforeFullscreen);
    wasFullscreen = isFullscreen;
    fullscreen.setAttribute('aria-label', isFullscreen ? '退出全屏' : '进入全屏'); resize();
  });

  for (const button of document.querySelectorAll('[data-walk-control]')) {
    const action = button.dataset.walkControl;
    const stop = () => { walkActions.delete(action); delete button.dataset.active; invalidate(); };
    button.addEventListener('pointerdown', event => {
      if (!walkMode || detail.open || reader?.active) return;
      event.preventDefault(); button.setPointerCapture?.(event.pointerId);
      walkActions.add(action); button.dataset.active = 'true'; invalidate();
    });
    button.addEventListener('pointerup', stop); button.addEventListener('pointercancel', stop);
    button.addEventListener('lostpointercapture', stop);
  }
  document.addEventListener('keyup', event => {
    const action = WALK_KEYS[event.code];
    if (action) { walkActions.delete(action); invalidate(); }
  });
  addEventListener('blur', clearWalkInput);

  // Pointer picking excludes books hidden behind an opaque deck or shelf backing.
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  let down = null, lastHover = 0, gesture = false;
  const activePointers = new Set();
  function clearPointerState() {
    activePointers.clear(); down = null; gesture = false;
    canvas.style.cursor = 'grab'; $('#hover-hint').hidden = true;
  }
  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    world.scene.updateMatrixWorld(); camera.updateMatrixWorld(); raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(world.pickables, false)[0];
    if (!hit) return null;
    const obstruction = raycaster.intersectObjects(world.occluders, false)[0];
    return obstruction && obstruction.distance < hit.distance - 0.1 ? null : hit.object.userData.artifactIndex;
  }
  canvas.addEventListener('pointerdown', event => {
    if (reader?.active || walkMode) return;
    activePointers.add(event.pointerId); if (activePointers.size > 1) gesture = true;
    down = { id: event.pointerId, x: event.clientX, y: event.clientY, button: event.button };
    $('#hover-hint').hidden = true;
  });
  canvas.addEventListener('pointercancel', event => {
    activePointers.delete(event.pointerId); if (!activePointers.size) gesture = false; down = null;
  });
  canvas.addEventListener('pointerup', event => {
    if (reader?.active || walkMode) return;
    if (!gesture && down && down.id === event.pointerId && down.button === 0 && Math.hypot(event.clientX - down.x, event.clientY - down.y) < 6) {
      const index = pick(event); if (index !== null) showBook(index);
    }
    activePointers.delete(event.pointerId); if (!activePointers.size) gesture = false; down = null;
  });
  canvas.addEventListener('pointermove', event => {
    if (reader?.active || walkMode || event.buttons || event.pointerType === 'touch' || performance.now() - lastHover < 65) return;
    lastHover = performance.now(); const index = pick(event), hint = $('#hover-hint');
    canvas.style.cursor = index === null ? 'grab' : 'pointer'; hint.hidden = index === null;
    if (index !== null) {
      const rect = canvas.getBoundingClientRect(); hint.textContent = `查看 · ${CATALOG[index].title}`;
      hint.style.left = `${Math.min(rect.width - 170, event.clientX - rect.left + 16)}px`;
      hint.style.top = `${Math.max(8, event.clientY - rect.top - 36)}px`;
    }
  });
  canvas.addEventListener('pointerleave', () => { $('#hover-hint').hidden = true; });
  document.addEventListener('keydown', event => {
    if (reader?.active) { reader.keydown(event); return; }
    if (event.key === 'Escape' && detail.open) { detail.close(); return; }
    if (walkMode && !detail.open && event.key === 'Escape') { event.preventDefault(); leaveWalk(); return; }
    const formTarget = event.target.closest?.('input,select,textarea,button,a');
    if (walkMode && !detail.open && !formTarget) {
      if (event.code === 'PageUp' || event.code === 'PageDown') {
        event.preventDefault();
        const state = characters.getState(), delta = event.code === 'PageUp' ? 1 : -1;
        changeWalkZone(THREE.MathUtils.clamp(state.zone.index + delta, 0, state.zones.length - 1)); return;
      }
      const action = WALK_KEYS[event.code];
      if (action) { event.preventDefault(); walkActions.add(action); invalidate(); return; }
      if (event.code === 'KeyE' && nearbyArtifact >= 0) { event.preventDefault(); showBook(nearbyArtifact); return; }
    }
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

  // Demand-driven scheduler from the 3Dviz scaffold: paused scenes really stop drawing.
  function createRenderLoop({ draw, fps = 60 }) {
    let pending = null, previous = null, lastRender = null, active = true, drawing = false, dirty = false;
    const step = 1000 / fps;
    function frame(timestamp) {
      pending = null; if (!active) return;
      const elapsed = previous === null ? step : timestamp - previous;
      if (lastRender !== null && timestamp - lastRender < step) { pending = requestAnimationFrame(frame); return; }
      previous = timestamp; lastRender = timestamp; dirty = false; drawing = true;
      let moving = false;
      try { moving = draw(Math.min(elapsed / 1000, 0.05)); } finally { drawing = false; }
      if (active && (moving || dirty)) pending = requestAnimationFrame(frame); else previous = null;
    }
    const api = {
      invalidate() { dirty = true; if (active && !drawing && pending === null) pending = requestAnimationFrame(frame); },
      setActive(value) { active = value; if (active) return api.invalidate(); if (pending !== null) cancelAnimationFrame(pending); pending = previous = lastRender = null; },
      dispose() { active = false; if (pending !== null) cancelAnimationFrame(pending); pending = null; },
    };
    return api;
  }
  let ready = false, frames = 0;
  const viewer = installViewer({ camera, controls: rig.controls, renderer, views: VIEWS, setView: name => view(name), invalidate, frames: () => frames, walkState: characters.getState });
  loop = createRenderLoop({ draw(dt) {
    ++frames;
    const reading = !!reader?.active, walking = walkMode && !detail.open && !reading;
    let characterMoved = false, walkingInput = false;
    if (!reading) {
      let x = 0, z = 0;
      if (walking) {
        walkForward.subVectors(rig.controls.target, camera.position); walkForward.y = 0;
        if (walkForward.lengthSq() < 1e-8) walkForward.set(0, 0, -1); else walkForward.normalize();
        walkRight.set(-walkForward.z, 0, walkForward.x);
        const forward = Number(walkActions.has('forward')) - Number(walkActions.has('back'));
        const right = Number(walkActions.has('right')) - Number(walkActions.has('left'));
        x = walkForward.x * forward + walkRight.x * right; z = walkForward.z * forward + walkRight.z * right;
        walkingInput = forward !== 0 || right !== 0;
      }
      characterMoved = characters.updatePlayer({ x, z }, dt);
      characterMoved = characters.updateNpcs(paused ? 0 : dt) || characterMoved;
      if (characterMoved && walking) updateNearbyArtifact();
    }
    const readingMoved = reading ? reader.update(dt) : false;
    const moved = reading ? false : world.update(paused ? 0 : dt);
    const cameraChanged = reading ? false : rig.update(dt);
    let followChanged = false;
    if (walking) {
      walkForward.fromArray(characters.focus()).sub(rig.controls.target);
      if (walkForward.lengthSq() > 1e-10) {
        camera.position.add(walkForward); rig.controls.target.add(walkForward); rig.controls.update(); followChanged = true;
      }
    }
    if (reading) renderer.render(reader.scene, camera); else post.render(dt);
    viewer.markReady();
    if (!ready) { ready = true; $('#loading').hidden = true; viewport.setAttribute('aria-busy', 'false'); }
    return moved || cameraChanged || readingMoved || characterMoved || followChanged || walkingInput;
  } });
  const observer = new ResizeObserver(resize); observer.observe(viewport);
  document.addEventListener('visibilitychange', () => { clearWalkInput(); loop.setActive(!document.hidden); });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault(); loop.setActive(false); $('#error').hidden = false;
    $('#error').textContent = '浏览器暂停了图形上下文。请刷新页面以重新打开档案馆。';
  });
  addEventListener('pagehide', event => {
    if (event.persisted) { loop.setActive(false); return; }
    observer.disconnect(); reader?.dispose(); loop.dispose(); post.dispose(); rig.dispose(); world.dispose(); renderer.dispose();
  }, { once: true });
  addEventListener('pageshow', event => { if (event.persisted) loop.setActive(!document.hidden); });
  updateMotionControl(); document.documentElement.dataset.lighting = 'night'; setSidebar(true);
  view('overview'); resize(); loop.setActive(!document.hidden);
}

try { installMusicPlayer(); }
catch (error) {
  $('#music-panel').hidden = true;
  for (const button of document.querySelectorAll('[data-music-toggle]')) button.hidden = true;
  console.warn('背景音乐控件未能初始化；阅读与场景仍可使用。', error);
}
try { start(); }
catch (error) {
  $('#loading').hidden = true; $('#error').hidden = false;
  $('#error').textContent = '档案馆暂时无法启动。请使用启用硬件加速的新版 Chrome、Edge 或 Safari，并刷新重试。';
  console.error(error);
}
