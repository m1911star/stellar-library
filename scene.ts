// Original procedural architecture. The library and its technologies are fictional.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeStatic } from './rigs/static-merge';
import { EXHIBITS, SECTORS, OBSERVATION_RING, exhibitPosition, type SectorId } from './exhibits';
import { createProceduralMaps } from './procedural-textures';
import { createAssetPipeline } from './assets-loader';

type Artifact = {
  root: THREE.Group; halo: THREE.Mesh; trimMaterial: THREE.MeshStandardMaterial;
  coverTexture: THREE.CanvasTexture; defaultCoverCanvas: HTMLCanvasElement;
  phase: number; baseRotation: number; baseY: number; floorY: number;
};
/** An instanced box: position, scale, optional yaw and instance colour. */
type Row = [x: number, y: number, z: number, w: number, h: number, d: number, angle?: number, color?: string];


const LEVELS = 7, STORY = 6.8, BAYS = 30, RADIUS = 43.5, START = -2.24, END = 2.24;
const TAU = Math.PI * 2;

export function createScene({ renderer }: { renderer: THREE.WebGLRenderer }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#060e17');
  scene.fog = new THREE.FogExp2('#071421', 0.0018);
  const resources = new Set<{ dispose(): void }>();
  const occluders: THREE.Object3D[] = [], pickables: THREE.Mesh[] = [], artifacts: Artifact[] = [], rings: THREE.Group[] = [];
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const dummy = new THREE.Object3D(), instanceColor = new THREE.Color();
  let seed = 2186, time = 0, selected = -1, bookCount = 0, activeSector: SectorId | null = null;
  const random = () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; };
  const between = (a: number, b: number) => a + (b - a) * random();
  const maps = createProceduralMaps(renderer.capabilities.getMaxAnisotropy());
  resources.add(maps);
  const standard = (color: THREE.ColorRepresentation, roughness = 0.5, metalness = 0.3) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const metal = new THREE.MeshStandardMaterial({ color: '#243741', roughness: 0.48, metalness: 0.65, bumpMap: maps.brushedMetalBump, bumpScale: 0.035, roughnessMap: maps.brushedMetalRoughness });
  const edge = standard('#566365', 0.35, 0.7);
  const backing = standard('#101e28', 0.8, 0.15);
  const deck = new THREE.MeshStandardMaterial({ color: '#ffffff', map: maps.stoneColor, roughness: 0.64, metalness: 0.32, bumpMap: maps.stoneBump, bumpScale: 0.04, roughnessMap: maps.stoneRoughness });
  const brass = new THREE.MeshStandardMaterial({ color: '#b49362', roughness: 0.36, metalness: 0.74, bumpMap: maps.brassBump, bumpScale: 0.02 });
  const paper = standard('#b3b1a1', 0.9, 0.0);
  const volumes = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68, metalness: 0.05, bumpMap: maps.clothBump, bumpScale: 0.015 });
  const peopleMaterial = standard('#a1a6a0', 0.62, 0.15);
  const cyan = new THREE.MeshStandardMaterial({ color: '#a0e5da', emissive: '#66d6d1', emissiveIntensity: 3.3, roughness: 0.35, metalness: 0.1 });
  const amber = new THREE.MeshStandardMaterial({ color: '#eed7a8', emissive: '#efb967', emissiveIntensity: 2.1, roughness: 0.35 });
  const lowGlow = new THREE.MeshStandardMaterial({ color: '#8fc5bc', emissive: '#72bdbb', emissiveIntensity: 0.65, roughness: 0.4 });
  const ink = new THREE.LineBasicMaterial({ color: '#84c4c2', transparent: true, opacity: 0.45 });
  const brightLine = new THREE.LineBasicMaterial({ color: new THREE.Color('#6fe6e0').multiplyScalar(2.4), transparent: true, opacity: 0.8 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#7cadbb', metalness: 0.1, roughness: 0.17, transparent: true, opacity: 0.09, depthWrite: false, side: THREE.DoubleSide });

  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = scene, x = 0, y = 0, z = 0) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z); parent.add(object); return object;
  }
  function box(parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
    const object = mesh(unitBox, material, parent, x, y, z); object.scale.set(w, h, d); return object;
  }
  function batch(parent: THREE.Object3D, material: THREE.Material, rows: Row[], geometry: THREE.BufferGeometry = unitBox) {
    const object = new THREE.InstancedMesh(geometry, material, rows.length);
    rows.forEach(([x, y, z, w, h, d, angle = 0, color], i) => {
      dummy.position.set(x, y, z); dummy.scale.set(w, h, d); dummy.rotation.set(0, angle, 0); dummy.updateMatrix();
      object.setMatrixAt(i, dummy.matrix);
      if (color) object.setColorAt(i, instanceColor.set(color));
    });
    object.instanceMatrix.needsUpdate = true;
    if (object.instanceColor) object.instanceColor.needsUpdate = true;
    object.computeBoundingSphere(); parent.add(object); return object;
  }
  function line(points: THREE.Vector3[], material = ink, parent: THREE.Object3D = scene, loop = false) {
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const object = loop ? new THREE.LineLoop(geometry, material) : new THREE.Line(geometry, material);
    parent.add(object); return object;
  }
  function ring(radius: number, y: number, material = ink, parent: THREE.Object3D = scene, from = 0, to = TAU) {
    return line(Array.from({ length: 193 }, (_, i) => {
      const a = from + (to - from) * i / 192;
      return new THREE.Vector3(Math.sin(a) * radius, y, -Math.cos(a) * radius);
    }), material, parent);
  }
  function annulus(inner: number, outer: number, height: number, from = 0, to = TAU) {
    const shape = new THREE.Shape(), n = Math.ceil((to - from) * 32);
    for (let i = 0; i <= n; i++) {
      const a = from + (to - from) * i / n;
      const x = Math.sin(a) * outer, y = Math.cos(a) * outer;
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    }
    for (let i = n; i >= 0; i--) {
      const a = from + (to - from) * i / n;
      shape.lineTo(Math.sin(a) * inner, Math.cos(a) * inner);
    }
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, steps: 1 });
    geometry.rotateX(-Math.PI / 2); return geometry;
  }
  function signTexture(text: string, color = '#cfdbd2', width = 1024, height = 96) {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#11212a'; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = color; ctx.fillRect(24, 20, 3, height - 40);
    ctx.font = `400 ${height * 0.34}px monospace`; ctx.textBaseline = 'middle';
    ctx.fillText(text, 54, height / 2);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); resources.add(texture); return texture;
  }
  function person(parent: THREE.Object3D, x: number, y: number, z: number, rotation = 0) {
    const group = new THREE.Group(); parent.add(group); group.position.set(x, y, z); group.rotation.y = rotation;
    mesh(new THREE.SphereGeometry(0.17, 8, 6), peopleMaterial, group, 0, 1.58, 0);
    mesh(new THREE.CylinderGeometry(0.20, 0.26, 0.66, 7), peopleMaterial, group, 0, 1.06, 0);
    for (const side of [-1, 1]) {
      box(group, metal, side * 0.115, 0.4, 0, 0.14, 0.73, 0.17);
      const arm = box(group, peopleMaterial, side * 0.28, 1.01, 0.025, 0.115, 0.60, 0.13);
      arm.rotation.z = side * 0.13;
    }
  }

  // Start with a synchronous RoomEnvironment fallback, then upgrade seamlessly to local HDR IBL.
  const assets = createAssetPipeline(renderer);
  resources.add(assets);
  const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
  const fallbackEnvironment = pmrem.fromScene(room, 0.04);
  scene.environment = fallbackEnvironment.texture; scene.environmentIntensity = 0.42;
  resources.add(fallbackEnvironment); room.dispose(); pmrem.dispose();
  let envWarm = false;
  let nightEnvTexture: THREE.Texture | null = null;
  let warmEnvTexture: THREE.Texture | null = null;
  let onEnvironmentReady: (() => void) | null = null;
  void assets.loadEnvironment('assets/env/stellar-night.hdr').then(loaded => {
    if (!loaded) return;
    nightEnvTexture = loaded.texture;
    if (!envWarm) {
      scene.environment = nightEnvTexture;
      scene.environmentIntensity = 0.62;
      onEnvironmentReady?.();
    }
  });
  void assets.loadEnvironment('assets/env/stellar-warm.hdr').then(loaded => {
    if (!loaded) return;
    warmEnvTexture = loaded.texture;
    if (envWarm) {
      scene.environment = warmEnvTexture;
      scene.environmentIntensity = 0.68;
      onEnvironmentReady?.();
    }
  });
  const skyFill = new THREE.HemisphereLight('#94b7d1', '#15252d', 1.2); scene.add(skyFill);
  const key = new THREE.DirectionalLight('#c5dbed', 2.9); key.position.set(20, 65, 55);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 10;
  key.shadow.camera.far = 180;
  key.shadow.camera.left = -46;
  key.shadow.camera.right = 46;
  key.shadow.camera.top = 46;
  key.shadow.camera.bottom = -46;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.04;
  scene.add(key);
  const warmFill = new THREE.DirectionalLight('#edbf8f', 1.8); warmFill.position.set(-45, 28, 30); scene.add(warmFill);
  // The point light and emissive star share an owner and world scale; bloom is not illumination.
  const coreLight = new THREE.PointLight('#72d5dc', 1100, 100, 2); coreLight.position.set(0, 23, 0); scene.add(coreLight);
  const portalLights: THREE.PointLight[] = [];

  // Monumental plinth, inlaid approach, and actual miniature people provide scale.
  mesh(new THREE.CylinderGeometry(50.8, 51.6, 1.0, 160), metal, scene, 0, -1.4, 0);
  const floor = mesh(new THREE.CylinderGeometry(49.8, 50.7, 1.0, 160), deck, scene, 0, -0.4, 0);
  floor.receiveShadow = true;
  occluders.push(floor);
  ring(50.9, -1.15, brightLine); ring(48.8, 0.13); ring(32, 0.13); ring(19.8, 0.13);
  for (let i = 0; i < 96; i++) {
    const a = i / 96 * TAU, r1 = i % 4 === 0 ? 48 : 49;
    line([new THREE.Vector3(Math.sin(a) * r1, 0.14, -Math.cos(a) * r1), new THREE.Vector3(Math.sin(a) * 49.5, 0.14, -Math.cos(a) * 49.5)]);
  }
  for (const x of [-3.5, 3.5]) {
    box(scene, brass, x, 0.16, 32, 0.08, 0.025, 31);
    box(scene, lowGlow, x + Math.sign(x) * 0.12, 0.17, 32, 0.025, 0.02, 31);
  }
  for (let z = 25; z <= 44; z += 3) box(scene, metal, 0, 0.16, z, 6.7, 0.03, 0.06);
  const floorSign = mesh(new THREE.PlaneGeometry(5.2, 0.8), new THREE.MeshBasicMaterial({ map: signTexture('A S T R A L  /  0 7') }), scene, 0, 0.19, 41);
  floorSign.rotation.x = -Math.PI / 2;

  const palette = ['#4c777d', '#738b84', '#a79576', '#476876', '#8e705b', '#5d647e', '#2e5660', '#bcaa8b', '#426861'];
  const sections = ['01   ORIGINS / HUMAN MEMORY', '02   ASTRONOMY / STAR MAPS', '03   BOTANICA / LIFE FORMS', '04   CHRONICLES / CIVILIZATIONS', '05   COSMOLOGY / POSSIBILITIES', '06   POETRY / DISTANT VOICES', '07   THE UNWRITTEN / TOMORROW'];
  // All levels share one instanced draw per material; only the section signs keep a texture per level.
  const shelfRows: Row[] = [], wallRows: Row[] = [], bookRows: Row[] = [], pageRows: Row[] = [], accentRows: Row[] = [], brassRows: Row[] = [];
  const signGeometry = new THREE.PlaneGeometry(1, 1);
  for (let level = 0; level < LEVELS; level++) {
    const levelY = level * STORY + 0.18;
    const group = new THREE.Group(); group.position.y = levelY; scene.add(group);
    const signRows: Row[] = [];
    const slab = mesh(annulus(36.8, 47.0, 0.38, START - 0.04, END + 0.04), deck, group); occluders.push(slab);
    ring(36.84, 0.12, brightLine, group, START - 0.04, END + 0.04);
    ring(46.8, 0.4, ink, group, START - 0.04, END + 0.04);
    for (let bay = 0; bay < BAYS; bay++) {
      const a = START + (END - START) * (bay + 0.5) / BAYS, sin = Math.sin(a), cos = Math.cos(a);
      function put(rows: Row[], x: number, y: number, z: number, w: number, h: number, d: number, color?: string) {
        rows.push([RADIUS * sin + x * cos - z * sin, levelY + y, -RADIUS * cos + x * sin + z * cos, w, h, d, -a, color]);
      }
      put(wallRows, 0, 3.23, -0.39, 6.22, 6.05, 0.31);
      put(shelfRows, -3.04, 3.13, 0.48, 0.17, 6.3, 2.2);
      put(shelfRows, 3.04, 3.13, 0.48, 0.17, 6.3, 2.2);
      put(shelfRows, 0, 6.17, 0.47, 6.30, 0.32, 2.25);
      put(brassRows, -3.03, 3.12, 1.61, 0.055, 6.25, 0.025);
      put(brassRows, 3.03, 3.12, 1.61, 0.055, 6.25, 0.025);
      for (let row = 0; row < 4; row++) {
        const base = 0.48 + row * 1.36;
        put(shelfRows, 0, base, 0.59, 5.96, 0.12, 2.0);
        put(brassRows, 0, base + 0.01, 1.605, 5.93, 0.026, 0.03);
        let x = -2.87;
        while (x < 2.65) {
          const w = between(0.145, 0.245), h = between(0.67, 1.08), gap = random() < 0.03 ? 0.13 : 0.029;
          if (x + w > 2.88) break;
          const color = palette[(bay + row * 2 + Math.floor(random() * 5)) % palette.length];
          put(bookRows, x + w / 2, base + 0.06 + h / 2, 0.71, w, h, 0.74, color);
          put(pageRows, x + w / 2, base + h + 0.037, 0.665, w * 0.79, 0.013, 0.53);
          put(brassRows, x + w / 2, base + h * 0.33, 1.086, w * 0.56, 0.027, 0.009);
          bookCount++; x += w + gap;
        }
      }
      // The walkway is wide enough to read as usable, with a continuous handrail.
      for (const x of [-2.85, 0, 2.85]) put(shelfRows, x, 1.06, 5.88, 0.07, 1.35, 0.07);
      put(shelfRows, 0, 1.72, 5.88, 6.42, 0.085, 0.11);
      put(accentRows, 0, 1.78, 5.88, 6.43, 0.025, 0.035);
      if (bay % 3 === 1) put(signRows, 0, 5.86, 1.65, 5.3, 0.48, 1);
      if (bay % 4 === 1) {
        put(accentRows, 0, 5.46, 1.35, 4.3, 0.028, 0.05);
        put(shelfRows, 0, 5.48, 1.39, 4.4, 0.085, 0.22);
      }
      if (level === 1 && bay === 6 || level === 3 && bay === 22) {
        person(group, (RADIUS - 4.5) * sin, 0.39, -(RADIUS - 4.5) * cos, -a);
      }
    }
    const signMaterial = new THREE.MeshBasicMaterial({ map: signTexture(sections[level]) });
    batch(scene, signMaterial, signRows, signGeometry);
  }
  batch(scene, metal, shelfRows); occluders.push(batch(scene, backing, wallRows));
  batch(scene, volumes, bookRows); batch(scene, paper, pageRows);
  batch(scene, brass, brassRows); batch(scene, lowGlow, accentRows);

  // Continuous buttresses, recessed ribs and apertures give the stacked bays a structural order.
  const columns: Row[] = [], columnTrims: Row[] = [], footings: Row[] = [];
  for (let i = 0; i <= BAYS; i += 3) {
    const a = START + (END - START) * i / BAYS;
    columns.push([Math.sin(a) * 46.5, 24.0, -Math.cos(a) * 46.5, 1.45, 49.0, 2.35, -a]);
    columnTrims.push([Math.sin(a) * 45.25, 24, -Math.cos(a) * 45.25, 0.13, 46.3, 0.055, -a]);
    footings.push([Math.sin(a) * 46.4, 1.1, -Math.cos(a) * 46.4, 2.45, 2.2, 3.1, -a]);
  }
  batch(scene, metal, columns); batch(scene, brass, footings); batch(scene, lowGlow, columnTrims);
  mesh(annulus(43.6, 47.4, 0.9, START - 0.06, END + 0.06), metal, scene, 0, 47.7, 0);
  ring(43.7, 48.1, brightLine, scene, START - 0.06, END + 0.06);
  for (const a of [START, END]) {
    const p = new THREE.Group(); p.position.set(Math.sin(a) * 40.8, 0.4, -Math.cos(a) * 40.8); p.rotation.y = -a; scene.add(p);
    box(p, metal, 0, 23.8, 0, 1.5, 47.6, 2.1);
    box(p, brass, 0, 23.8, 1.1, 1.07, 46.3, 0.12);
    box(p, cyan, 0, 23.8, 1.2, 0.12, 45.4, 0.05);
    const light = new THREE.PointLight('#72d5dc', 240, 67, 2); light.position.set(0, 22, 3); p.add(light); portalLights.push(light);
  }

  // A vaulted oculus frames space rather than sealing the room with an opaque lid.
  for (let i = 0; i < 11; i++) {
    const a = START + (END - START) * i / 10;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.sin(a) * 45.7, 48.1, -Math.cos(a) * 45.7),
      new THREE.Vector3(Math.sin(a) * 36.0, 56.2, -Math.cos(a) * 36.0),
      new THREE.Vector3(Math.sin(a) * 16.3, 60.3, -Math.cos(a) * 16.3),
    ]);
    mesh(new THREE.TubeGeometry(curve, 36, 0.3, 6, false), metal);
    const highlight = curve.getPoints(72).map(p => p.clone().add(new THREE.Vector3(0, 0.23, 0)));
    line(highlight, i % 2 === 0 ? brightLine : ink);
  }
  mesh(annulus(15.9, 16.7, 0.35), brass, scene, 0, 60.1, 0);
  ring(16.1, 60.48, brightLine); ring(28, 57.6, ink, scene, START, END);

  // The suspended observation ring has three explicitly connected approach bridges.
  // A wider observation deck leaves an inner walking lane around the two upper exhibits.
  const gallery = mesh(annulus(OBSERVATION_RING.inner, OBSERVATION_RING.outer, 0.38), metal, scene, 0, OBSERVATION_RING.floor - 0.39, 0);
  gallery.receiveShadow = true;
  occluders.push(gallery);
  ring(OBSERVATION_RING.inner + 0.04, OBSERVATION_RING.floor + 0.05, brightLine); ring(OBSERVATION_RING.outer - 0.06, OBSERVATION_RING.floor + 0.07, ink);
  for (const a of [-1.55, -0.12, 1.52]) {
    const bridge = new THREE.Group(); bridge.rotation.y = -a;
    bridge.position.set(Math.sin(a) * 28.2, STORY * 3 + 0.18, -Math.cos(a) * 28.2); scene.add(bridge);
    const bridgeFloor = box(bridge, deck, 0, 0.17, 0, 3.3, 0.34, 26.2); occluders.push(bridgeFloor);
    for (const x of [-1.62, 1.62]) {
      box(bridge, brass, x, 0.19, 0, 0.08, 0.34, 26.3);
      box(bridge, lowGlow, x, 1.68, 0, 0.055, 0.055, 26.3);
      for (let z = -12.5; z < 13; z += 2.5) box(bridge, edge, x, 1.0, z, 0.045, 1.35, 0.055);
    }
    for (let z = -12.2; z < 13; z += 1.7) box(bridge, edge, 0, 0.355, z, 3.0, 0.018, 0.035);
  }
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * TAU;
    for (const r of [OBSERVATION_RING.inner + 0.1, OBSERVATION_RING.outer - 0.2]) box(scene, edge, Math.sin(a) * r, OBSERVATION_RING.floor + 0.67, -Math.cos(a) * r, 0.045, 1.22, 0.045);
  }
  ring(OBSERVATION_RING.inner + 0.1, OBSERVATION_RING.floor + 1.29, ink); ring(OBSERVATION_RING.outer - 0.2, OBSERVATION_RING.floor + 1.29, ink);
  person(scene, -14.8, STORY * 3 + 0.57, 2.5, 1.2);

  // Reading plaza: terminals, chairs and page blocks stay legible from the close view.
  const plaza = mesh(new THREE.CylinderGeometry(11.6, 12.1, 0.55, 96), metal, scene, 0, 0.44, 0);
  plaza.receiveShadow = true;
  ring(11.3, 0.75, brightLine); ring(6.8, 0.75); ring(5.3, 0.76);
  const deskAnchors: THREE.Group[] = [];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU, group = new THREE.Group(); scene.add(group);
    group.position.set(Math.sin(a) * 9.1, 0.75, -Math.cos(a) * 9.1); group.rotation.y = -a;
    const fallback = new THREE.Group(); fallback.name = 'desk-fallback'; group.add(fallback);
    box(fallback, metal, 0, 0.67, 0, 2.05, 0.12, 1.15);
    for (const x of [-0.77, 0.77]) box(fallback, brass, x, 0.31, 0, 0.075, 0.62, 0.83);
    const screen = box(fallback, lowGlow, 0.24, 0.96, -0.17, 0.82, 0.52, 0.025); screen.rotation.x = -0.28;
    box(fallback, paper, -0.47, 0.76, 0.18, 0.48, 0.055, 0.41);
    box(fallback, metal, 0, 0.43, 1.09, 0.54, 0.09, 0.48);
    box(fallback, metal, 0, 0.77, 1.28, 0.54, 0.61, 0.07);
    box(fallback, brass, 0, 0.19, 1.09, 0.08, 0.4, 0.08);
    deskAnchors.push(group);
  }
  void assets.loadGltf('assets/models/reading-desk.glb').then(gltf => {
    if (!gltf) return;
    for (const anchor of deskAnchors) {
      const fallback = anchor.getObjectByName('desk-fallback');
      if (fallback) fallback.visible = false;
      const clone = gltf.scene.clone(true);
      clone.traverse(node => {
        if (node instanceof THREE.Mesh) {
          node.castShadow = true;
          node.receiveShadow = true;
        }
      });
      anchor.add(clone);
    }
    onEnvironmentReady?.();
  });
  person(scene, 7.9, 0.77, 2.3, -1.7);
  mesh(new THREE.CylinderGeometry(3.8, 4.8, 0.65, 64), brass, scene, 0, 1.04, 0);
  mesh(new THREE.CylinderGeometry(2.9, 3.7, 1.25, 64), metal, scene, 0, 1.8, 0);
  ring(3.2, 2.5, brightLine);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * TAU;
    const fin = box(scene, metal, Math.sin(a) * 2.7, 3.7, -Math.cos(a) * 2.7, 0.2, 3.5, 0.65); fin.rotation.y = -a;
    box(scene, cyan, Math.sin(a) * 2.7, 5.5, -Math.cos(a) * 2.7, 0.14, 0.05, 0.38).rotation.y = -a;
  }

  // Holographic star. A rim/scan shader, not a claim of a physical energy simulation.
  const core = new THREE.Group(); core.position.y = 25; scene.add(core);
  mesh(new THREE.SphereGeometry(5.28, 48, 32), new THREE.MeshStandardMaterial({ color: '#092832', emissive: '#064456', emissiveIntensity: 0.6, metalness: 0.24, roughness: 0.4 }), core);
  const hologram = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, color: { value: new THREE.Color('#72e8e3') } },
    vertexShader: `varying vec3 vNormal; varying vec3 vView; varying vec3 vPosition;
      void main(){vec4 view=modelViewMatrix*vec4(position,1.0);vView=-view.xyz;vNormal=normalize(normalMatrix*normal);vPosition=position;gl_Position=projectionMatrix*view;}`,
    fragmentShader: `uniform float time;uniform vec3 color;varying vec3 vNormal;varying vec3 vView;varying vec3 vPosition;
      void main(){float rim=pow(1.0-abs(dot(normalize(vNormal),normalize(vView))),2.3);
      float scan=pow(0.5+0.5*sin(vPosition.y*11.0-time*1.4),18.0);
      float band=0.5+0.5*sin(vPosition.y*0.8+time*0.2);
      gl_FragColor=vec4(color*(0.55+rim*2.5+scan*0.65),0.065+rim*0.55+scan*0.085+band*0.015);}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  mesh(new THREE.SphereGeometry(5.6, 64, 40), hologram, core);
  const geodesic = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(5.42, 2)), new THREE.LineBasicMaterial({ color: '#5cc8cf', transparent: true, opacity: 0.23 })); core.add(geodesic);
  for (let i = -3; i <= 3; i++) ring(Math.sqrt(5.6 ** 2 - (i * 1.3) ** 2), i * 1.3, brightLine, core);
  for (let i = 0; i < 3; i++) {
    const orbit = new THREE.Group(); core.add(orbit);
    orbit.rotation.set(0.35 + i * 0.8, i * 0.5, i * 0.65);
    const radius = 7.1 + i * 1.02;
    const torus = mesh(new THREE.TorusGeometry(radius, 0.065, 6, 128, TAU * 0.86), i === 1 ? cyan : brass, orbit); torus.rotation.x = Math.PI / 2;
    ring(radius + 0.22, 0, ink, orbit);
    const satellite = mesh(new THREE.OctahedronGeometry(0.22), cyan, orbit, radius, 0, 0);
    satellite.rotation.z = Math.PI / 4; rings.push(orbit);
  }
  const corePositions: number[] = [];
  for (let i = 0; i < 320; i++) {
    const a = between(0, TAU), cos = between(-1, 1), r = between(5.35, 5.5), sin = Math.sqrt(1 - cos * cos);
    corePositions.push(r * sin * Math.cos(a), r * cos, r * sin * Math.sin(a));
  }
  const coreGeometry = new THREE.BufferGeometry(); coreGeometry.setAttribute('position', new THREE.Float32BufferAttribute(corePositions, 3));
  const corePoints = new THREE.Points(coreGeometry, new THREE.PointsMaterial({ color: '#b9fff2', size: 0.075, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })); core.add(corePoints);
  const beamMaterial = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `uniform float time;varying vec2 vUv;void main(){float rib=pow(0.5+0.5*sin(vUv.x*50.26),10.0);float flow=pow(0.5+0.5*sin(vUv.y*35.0-time*2.0),10.0);gl_FragColor=vec4(0.24,0.82,0.88,(0.018+rib*0.05+flow*0.055)*(1.0-vUv.y*0.4));}`,
    transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
  });
  mesh(new THREE.CylinderGeometry(1.5, 2.25, 18.5, 48, 1, true), beamMaterial, scene, 0, 12.0, 0);
  ring(2.2, 4.0, brightLine);

  // Holographic wayfinding is visual-only; each sector owns its colour, arc and bilingual sign.
  const sectorMarkers = SECTORS.map(sector => {
    const material = new THREE.LineBasicMaterial({ color: new THREE.Color(sector.color).multiplyScalar(1.4), transparent: true, opacity: 0.55 });
    const from = sector.angle - sector.span / 2, to = sector.angle + sector.span / 2;
    for (const radius of [sector.radius - 2.2, sector.radius + 2.2]) ring(radius, sector.floor + 0.04, material, scene, from, to);
    for (const angle of [from, to]) line([sector.radius - 2.2, sector.radius + 2.2].map(radius => new THREE.Vector3(Math.sin(angle) * radius, sector.floor + 0.04, -Math.cos(angle) * radius)), material);
    const beacon = new THREE.Group(); beacon.name = `sector-${sector.id}`;
    beacon.position.set(Math.sin(sector.angle) * (sector.radius + 2.2), sector.floor, -Math.cos(sector.angle) * (sector.radius + 2.2));
    beacon.rotation.y = Math.PI - sector.angle; scene.add(beacon);
    line([new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(0, 4.75, 0)], material, beacon);
    mesh(new THREE.PlaneGeometry(6.2, 0.62), new THREE.MeshBasicMaterial({ map: signTexture(`${sector.id} / ${sector.title}`, sector.color), side: THREE.DoubleSide, transparent: true, opacity: 0.9 }), beacon, 0, 5.45, 0);
    mesh(new THREE.PlaneGeometry(6.2, 0.38), new THREE.MeshBasicMaterial({ map: signTexture(sector.english, sector.color), side: THREE.DoubleSide, transparent: true, opacity: 0.86 }), beacon, 0, 4.92, 0);
    return { id: sector.id, color: new THREE.Color(sector.color), material };
  });

  // Stable IDs and sector-local placement replace the six-slot angle array.
  EXHIBITS.forEach((record, i) => {
    const { x, y, z, angle } = exhibitPosition(record);
    const pedestal = new THREE.Group(); pedestal.position.set(x, y + 0.07, z); scene.add(pedestal);
    const baseCylinder = mesh(new THREE.CylinderGeometry(1.28, 1.6, 0.33, 40), metal, pedestal, 0, 0.17, 0); baseCylinder.castShadow = true; baseCylinder.receiveShadow = true;
    const shaft = mesh(new THREE.CylinderGeometry(0.7, 1.13, 1.65, 8), metal, pedestal, 0, 1.13, 0); shaft.castShadow = true; shaft.receiveShadow = true;
    const cap = mesh(new THREE.CylinderGeometry(1.16, 0.8, 0.17, 40), brass, pedestal, 0, 2.02, 0); cap.castShadow = true;
    const trimMaterial = new THREE.MeshStandardMaterial({ color: record.color, emissive: record.color, emissiveIntensity: 2.0, roughness: 0.3 });
    const pad = mesh(new THREE.TorusGeometry(1.03, 0.026, 6, 48), trimMaterial, pedestal, 0, 2.15, 0); pad.rotation.x = Math.PI / 2;
    const root = new THREE.Group(); root.name = record.id; root.position.set(x, y + 3.97, z); root.rotation.y = Math.PI - angle; scene.add(root);
    const coverMaterial = new THREE.MeshStandardMaterial({ color: record.color, roughness: 0.44, metalness: 0.38, bumpMap: maps.clothBump, bumpScale: 0.025 });
    const pagesBlock = box(root, paper, 0, 0, 0, 1.8, 2.66, 0.42); pagesBlock.castShadow = true;
    for (const side of [-1, 1]) { const board = box(root, coverMaterial, 0, 0, side * 0.265, 2.04, 2.92, 0.055); board.castShadow = true; }
    box(root, coverMaterial, -0.97, 0, 0, 0.14, 2.92, 0.53);
    for (const yy of [-1.33, 1.33]) box(root, brass, 0, yy, 0.31, 1.82, 0.038, 0.016);
    for (const xx of [-0.9, 0.9]) box(root, brass, xx, 0, 0.31, 0.038, 2.66, 0.016);
    for (let page = 0; page < 7; page++) box(root, edge, 0.902, 0, -0.17 + page * 0.055, 0.006, 2.49, 0.006);
    const canvas = document.createElement('canvas'); canvas.width = 384; canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#102731'; ctx.fillRect(0, 0, 384, 512);
    ctx.strokeStyle = record.color; ctx.lineWidth = 1.2;
    ctx.strokeRect(17, 18, 350, 476);
    ctx.beginPath(); ctx.arc(192, 230, 106, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(192, 230, 73, 111, 0.6, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(192, 230, 103, 43, -0.45, 0, TAU); ctx.stroke();
    for (let star = 0; star < 27; star++) {
      const sx = between(50, 334), sy = between(95, 346); ctx.fillStyle = record.color;
      ctx.beginPath(); ctx.arc(sx, sy, between(0.6, 2.1), 0, TAU); ctx.fill();
    }
    ctx.textAlign = 'center'; ctx.fillStyle = '#dae9da'; ctx.font = '20px monospace'; ctx.fillText('A S T R A L', 192, 64);
    ctx.font = '42px Georgia'; ctx.fillText(String(i + 1).padStart(2, '0'), 192, 242);
    ctx.font = '15px monospace'; ctx.fillText(record.id + '  /  ARCHIVE', 192, 405);
    ctx.font = '12px monospace'; ctx.fillText('CIVILIZATION REMEMBERS', 192, 440);
    const defaultCoverCanvas = document.createElement('canvas'); defaultCoverCanvas.width = 384; defaultCoverCanvas.height = 512;
    const defaultCtx = defaultCoverCanvas.getContext('2d')!;
    defaultCtx.drawImage(canvas, 0, 0);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; resources.add(texture);
    mesh(new THREE.PlaneGeometry(1.73, 2.51), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.5, metalness: 0.12, emissive: record.color, emissiveIntensity: 0.08 }), root, 0, 0, 0.302);
    const halo = mesh(new THREE.TorusGeometry(1.8, 0.02, 6, 64), trimMaterial, pedestal, 0, 2.22, 0); halo.rotation.x = Math.PI / 2; halo.visible = false;
    // The pick proxy is raycast-only; a hidden material skips its draw without leaving the pick list.
    const proxy = mesh(new THREE.BoxGeometry(2.22, 3.08, 0.73), new THREE.MeshBasicMaterial({ visible: false }), root);
    proxy.userData.artifactIndex = i; pickables.push(proxy);
    mergeStatic(root, { keep: new Set([proxy]) });
    artifacts.push({ root, halo, trimMaterial, coverTexture: texture, defaultCoverCanvas, phase: i * 1.2, baseRotation: root.rotation.y, baseY: root.position.y, floorY: y });
  });

  // Far field: faint stars and a single crescent world, with no remote textures.
  const stars: number[] = [], dust: number[] = [];
  for (let i = 0; i < 2400; i++) {
    const a = between(0, TAU), c = between(-0.35, 1), r = between(190, 650), s = Math.sqrt(1 - c * c);
    stars.push(r * s * Math.sin(a), r * c, r * s * Math.cos(a));
  }
  const starGeometry = new THREE.BufferGeometry(); starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
  scene.add(new THREE.Points(starGeometry, new THREE.PointsMaterial({ size: 0.30, color: '#b1cddd', transparent: true, opacity: 0.73, depthWrite: false, fog: false })));
  for (let i = 0; i < 650; i++) {
    const a = between(0, TAU), r = between(4, 35);
    dust.push(r * Math.sin(a), between(1, 55), r * Math.cos(a));
  }
  const dustGeometry = new THREE.BufferGeometry(); dustGeometry.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
  const dustCloud = new THREE.Points(dustGeometry, new THREE.PointsMaterial({ size: 0.07, color: '#afded6', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })); scene.add(dustCloud);
  const planetMaterial = new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vNormal;varying vec3 vLocal;void main(){vNormal=normal;vLocal=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec3 vNormal;varying vec3 vLocal;void main(){float sun=max(0.0,dot(normalize(vNormal),normalize(vec3(-1.0,0.6,0.4))));float band=0.96+0.04*sin(vLocal.y*0.65);vec3 c=mix(vec3(0.014,0.03,0.05),vec3(0.18,0.3,0.37),pow(sun,1.9))*band;gl_FragColor=vec4(c,1.0);}`,
  });
  mesh(new THREE.SphereGeometry(33, 48, 32), planetMaterial, scene, 150, 100, -250);

  // Hundreds of static trims, rails and inlays become one draw per material. Animated, pickable
  // and selection-toggled parts stay live; artifact roots already merged their own rigid parts.
  mergeStatic(scene, { occluders, keep: new Set([floor, gallery, plaza, geodesic, corePoints, dustCloud, ...rings, ...deskAnchors, ...artifacts.flatMap(artifact => [artifact.root, artifact.halo])]) });

  function setWarm(warm: boolean) {
    envWarm = warm;
    const preferredEnv = warm ? warmEnvTexture : nightEnvTexture;
    scene.environment = preferredEnv ?? fallbackEnvironment.texture;
    scene.environmentIntensity = preferredEnv ? (warm ? 0.68 : 0.62) : 0.42;
    key.color.set(warm ? '#ffe3b6' : '#c5dbed'); key.intensity = warm ? 3.7 : 2.9;
    skyFill.color.set(warm ? '#d3c8b8' : '#94b7d1'); skyFill.intensity = warm ? 1.45 : 1.2;
    warmFill.intensity = warm ? 2.7 : 1.8;
    coreLight.intensity = warm ? 700 : 1100;
    cyan.color.set(warm ? '#f4d4a0' : '#a0e5da'); cyan.emissive.set(warm ? '#eaba79' : '#66d6d1');
    portalLights.forEach(light => { light.color.set(warm ? '#f2c58a' : '#72d5dc'); light.intensity = warm ? 320 : 240; });
  }
  function highlight() {
    sectorMarkers.forEach(marker => {
      marker.material.opacity = marker.id === activeSector ? 0.95 : 0.55;
      marker.material.color.copy(marker.color).multiplyScalar(marker.id === activeSector ? 2.8 : 1.4);
    });
    artifacts.forEach((artifact, i) => {
      const lit = i === selected || EXHIBITS[i].sector === activeSector;
      artifact.halo.visible = lit; artifact.trimMaterial.emissiveIntensity = lit ? 3.5 : 2.0;
    });
  }
  function setArtifactCover(index: number, cover: { image?: HTMLImageElement | null; title?: string; author?: string; accent?: string } | null) {
    const artifact = artifacts[index];
    if (!artifact) return;
    const canvas = artifact.coverTexture.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    if (!cover) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(artifact.defaultCoverCanvas, 0, 0);
      artifact.coverTexture.needsUpdate = true;
      return;
    }
    const accent = cover.accent || EXHIBITS[index].color;
    ctx.fillStyle = '#0e222c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (cover.image && cover.image.naturalWidth > 0 && cover.image.naturalHeight > 0) {
      const pad = 16, innerW = canvas.width - pad * 2, innerH = canvas.height - pad * 2;
      const scale = Math.max(innerW / cover.image.naturalWidth, innerH / cover.image.naturalHeight);
      const drawW = cover.image.naturalWidth * scale, drawH = cover.image.naturalHeight * scale;
      ctx.save();
      ctx.beginPath(); ctx.rect(pad, pad, innerW, innerH); ctx.clip();
      ctx.drawImage(cover.image, pad + (innerW - drawW) / 2, pad + (innerH - drawH) / 2, drawW, drawH);
      ctx.restore();
      const grad = ctx.createLinearGradient(0, canvas.height - 132, 0, canvas.height - pad);
      grad.addColorStop(0, 'rgba(7, 19, 27, 0)');
      grad.addColorStop(0.55, 'rgba(7, 19, 27, 0.82)');
      grad.addColorStop(1, 'rgba(7, 19, 27, 0.94)');
      ctx.fillStyle = grad;
      ctx.fillRect(pad, canvas.height - 132, innerW, 132 - pad);
    }
    ctx.strokeStyle = accent; ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);
    if (cover.title) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#eef6f4';
      ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", sans-serif';
      const title = cover.title.length > 14 ? `${cover.title.slice(0, 13)}…` : cover.title;
      ctx.fillText(title, canvas.width / 2, canvas.height - 56);
    }
    if (cover.author) {
      ctx.textAlign = 'center';
      ctx.fillStyle = accent;
      ctx.font = '13px "PingFang SC", "Microsoft YaHei", sans-serif';
      const author = cover.author.length > 22 ? `${cover.author.slice(0, 21)}…` : cover.author;
      ctx.fillText(author, canvas.width / 2, canvas.height - 30);
    }
    artifact.coverTexture.needsUpdate = true;
  }
  function select(index: number) { selected = index; highlight(); }
  function selectSector(id: SectorId | null) {
    if (activeSector === id) return;
    activeSector = id; highlight();
  }
  function update(dt: number) {
    if (dt <= 0) return false;
    time += dt;
    hologram.uniforms.time.value = time; beamMaterial.uniforms.time.value = time;
    geodesic.rotation.y = time * 0.035; corePoints.rotation.y = -time * 0.08;
    rings.forEach((orbit, i) => { orbit.rotation.y = i * 0.5 + time * (0.04 + i * 0.025); });
    dustCloud.rotation.y = time * 0.007;
    artifacts.forEach((artifact, i) => {
      artifact.root.position.y = artifact.baseY + Math.sin(time * 0.7 + artifact.phase) * 0.17;
      if (EXHIBITS[i].sector === activeSector) artifact.trimMaterial.emissiveIntensity = 3.5 + Math.sin(time * 1.4) * 0.3;
      // Selected objects hold their cover toward the viewer instead of spinning out of view.
      if (i !== selected) artifact.root.rotation.y = artifact.baseRotation + Math.sin(time * 0.19 + artifact.phase) * 0.23;
    });
    return true;
  }
  function dispose() {
    scene.traverse(object => {
      const { geometry, material } = object as Partial<THREE.Mesh>;
      if (geometry) resources.add(geometry);
      for (const entry of Array.isArray(material) ? material : material ? [material] : []) resources.add(entry);
    });
    for (const resource of resources) resource.dispose();
  }
  return {
    scene, update, dispose, setWarm, select, selectSector, setArtifactCover,
    setOnEnvironmentReady(callback: () => void) { onEnvironmentReady = callback; },
    assets, artifacts, pickables, occluders,
    stats: { books: bookCount, levels: LEVELS, artifacts: EXHIBITS.length },
  };
}
