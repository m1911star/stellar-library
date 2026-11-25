#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    result = null;
    onloadend = null;
    readAsArrayBuffer(blob) {
      void blob.arrayBuffer().then(buf => {
        this.result = buf;
        this.onloadend?.();
      });
    }
    readAsDataURL(blob) {
      void blob.arrayBuffer().then(buf => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
        this.onloadend?.();
      });
    }
  };
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = resolve(ROOT, 'public/assets/models');

function exportGlb(object, animations = []) {
  const exporter = new GLTFExporter();
  return new Promise((resolvePromise, reject) => {
    exporter.parse(
      object,
      result => {
        if (result instanceof ArrayBuffer) resolvePromise(Buffer.from(result));
        else reject(new Error('Expected binary GLB output'));
      },
      reject,
      { binary: true, animations },
    );
  });
}

function buildArchivistCharacter() {
  const root = new THREE.Group();
  root.name = 'ArchivistRoot';

  const matCoat = new THREE.MeshStandardMaterial({ name: 'SuitCoat', color: '#477d82', roughness: 0.58, metalness: 0.14 });
  const matTrim = new THREE.MeshStandardMaterial({ name: 'SuitTrim', color: '#89e8dd', emissive: '#6ad9cf', emissiveIntensity: 0.45, roughness: 0.36, metalness: 0.35 });
  const matDark = new THREE.MeshStandardMaterial({ name: 'DarkTrousers', color: '#172630', roughness: 0.64, metalness: 0.18 });
  const matSkin = new THREE.MeshStandardMaterial({ name: 'Skin', color: '#c8a287', roughness: 0.72, metalness: 0.04 });
  const matHair = new THREE.MeshStandardMaterial({ name: 'Hair', color: '#1b232a', roughness: 0.78, metalness: 0.08 });
  const matBrass = new THREE.MeshStandardMaterial({ name: 'BrassBuckle', color: '#c4a06b', roughness: 0.34, metalness: 0.78 });

  const pelvis = new THREE.Group();
  pelvis.name = 'Pelvis';
  pelvis.position.set(0, 0.90, 0);
  root.add(pelvis);

  // Coat skirt / lower tunic
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.27, 0.42, 12), matCoat);
  skirt.position.set(0, -0.10, 0);
  skirt.castShadow = true;
  pelvis.add(skirt);

  // Belt + brass clasp
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.198, 0.202, 0.06, 12), matDark);
  belt.position.set(0, 0.08, 0);
  pelvis.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.03), matBrass);
  buckle.position.set(0, 0.08, 0.195);
  pelvis.add(buckle);

  // Spine & Chest
  const spine = new THREE.Group();
  spine.name = 'Spine';
  spine.position.set(0, 0.10, 0);
  pelvis.add(spine);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.185, 0.46, 12), matCoat);
  torso.position.set(0, 0.23, 0);
  torso.scale.set(1.08, 1, 0.82);
  torso.castShadow = true;
  spine.add(torso);

  // Standing collar & lapel trim
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.14, 0.09, 12, 1, true), matCoat);
  collar.position.set(0, 0.47, 0);
  spine.add(collar);
  const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.03), matTrim);
  lapel.position.set(0, 0.26, 0.175);
  spine.add(lapel);

  // Shoulder mantle / capelet
  const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.30, 0.14, 14), matCoat);
  mantle.position.set(0, 0.41, -0.01);
  mantle.scale.set(1.06, 1, 0.86);
  spine.add(mantle);
  const mantleEdge = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.014, 6, 20), matTrim);
  mantleEdge.rotation.x = Math.PI / 2;
  mantleEdge.position.set(0, 0.345, -0.01);
  mantleEdge.scale.set(1.05, 0.86, 1);
  spine.add(mantleEdge);

  // Small backpack / folio satchel
  const satchel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.09), matDark);
  satchel.position.set(0, 0.24, -0.20);
  spine.add(satchel);
  const satchelStrap = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.04, 0.10), matBrass);
  satchelStrap.position.set(0, 0.29, -0.20);
  spine.add(satchelStrap);

  // Neck & Head
  const headGroup = new THREE.Group();
  headGroup.name = 'Head';
  headGroup.position.set(0, 0.49, 0);
  spine.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.078, 0.09, 10), matSkin);
  neck.position.set(0, 0.04, 0);
  headGroup.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 12), matSkin);
  head.position.set(0, 0.19, 0.01);
  head.scale.set(0.92, 1.04, 0.96);
  head.castShadow = true;
  headGroup.add(head);

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.163, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), matHair);
  hairCap.position.set(0, 0.205, -0.01);
  hairCap.rotation.x = -0.18;
  hairCap.scale.set(0.95, 1.02, 0.98);
  headGroup.add(hairCap);

  // Reading visor / slim glasses
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.036, 0.05), matBrass);
  visor.position.set(0, 0.20, 0.135);
  headGroup.add(visor);

  // Articulated Arms (UpperArm -> Forearm)
  function makeArm(side) {
    const label = side < 0 ? 'Left' : 'Right';
    const shoulder = new THREE.Group();
    shoulder.name = `${label}Arm`;
    shoulder.position.set(side * 0.265, 0.40, 0);
    spine.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.20, 6, 10), matCoat);
    upper.position.set(0, -0.14, 0);
    upper.castShadow = true;
    shoulder.add(upper);

    const forearmGroup = new THREE.Group();
    forearmGroup.name = `${label}Forearm`;
    forearmGroup.position.set(0, -0.27, 0);
    shoulder.add(forearmGroup);

    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.18, 6, 10), matCoat);
    lower.position.set(0, -0.12, 0);
    forearmGroup.add(lower);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 10), matTrim);
    cuff.position.set(0, -0.21, 0);
    forearmGroup.add(cuff);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), matSkin);
    hand.position.set(0, -0.26, 0.01);
    forearmGroup.add(hand);

    return { shoulder, forearmGroup };
  }
  makeArm(-1);
  makeArm(1);

  // Articulated Legs (Thigh -> Shin -> Boot)
  function makeLeg(side) {
    const label = side < 0 ? 'Left' : 'Right';
    const hip = new THREE.Group();
    hip.name = `${label}Leg`;
    hip.position.set(side * 0.105, -0.02, 0);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.28, 6, 10), matDark);
    thigh.position.set(0, -0.20, 0);
    thigh.castShadow = true;
    hip.add(thigh);

    const shinGroup = new THREE.Group();
    shinGroup.name = `${label}Shin`;
    shinGroup.position.set(0, -0.42, 0);
    hip.add(shinGroup);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.28, 6, 10), matDark);
    shin.position.set(0, -0.18, 0);
    shin.castShadow = true;
    shinGroup.add(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.09, 0.23), matDark);
    boot.position.set(0, -0.40, 0.045);
    boot.castShadow = true;
    shinGroup.add(boot);

    const bootTrim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.24), matTrim);
    bootTrim.position.set(0, -0.435, 0.045);
    shinGroup.add(bootTrim);

    return { hip, shinGroup };
  }
  makeLeg(-1);
  makeLeg(1);

  // Build Idle & Walk AnimationClips using QuaternionKeyframeTrack / VectorKeyframeTrack
  function quatFromEulerX(rad) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad, 0, 0));
    return [q.x, q.y, q.z, q.w];
  }
  function quatFromEulerY(rad) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rad, 0));
    return [q.x, q.y, q.z, q.w];
  }

  const idleTimes = [0, 1.2, 2.4];
  const idleClip = new THREE.AnimationClip('Idle', 2.4, [
    new THREE.VectorKeyframeTrack('Pelvis.position', idleTimes, [0, 0.90, 0, 0, 0.916, 0, 0, 0.90, 0]),
    new THREE.QuaternionKeyframeTrack('Head.quaternion', idleTimes, [
      ...quatFromEulerY(-0.06), ...quatFromEulerY(0.06), ...quatFromEulerY(-0.06),
    ]),
    new THREE.QuaternionKeyframeTrack('LeftArm.quaternion', idleTimes, [
      ...quatFromEulerX(0.04), ...quatFromEulerX(-0.03), ...quatFromEulerX(0.04),
    ]),
    new THREE.QuaternionKeyframeTrack('RightArm.quaternion', idleTimes, [
      ...quatFromEulerX(-0.03), ...quatFromEulerX(0.04), ...quatFromEulerX(-0.03),
    ]),
    new THREE.QuaternionKeyframeTrack('LeftForearm.quaternion', idleTimes, [
      ...quatFromEulerX(-0.14), ...quatFromEulerX(-0.10), ...quatFromEulerX(-0.14),
    ]),
    new THREE.QuaternionKeyframeTrack('RightForearm.quaternion', idleTimes, [
      ...quatFromEulerX(-0.10), ...quatFromEulerX(-0.14), ...quatFromEulerX(-0.10),
    ]),
  ]);

  const walkTimes = [0, 0.2, 0.4, 0.6, 0.8];
  const walkClip = new THREE.AnimationClip('Walk', 0.8, [
    new THREE.VectorKeyframeTrack('Pelvis.position', walkTimes, [
      0, 0.90, 0,
      0, 0.935, 0,
      0, 0.90, 0,
      0, 0.935, 0,
      0, 0.90, 0,
    ]),
    new THREE.QuaternionKeyframeTrack('Spine.quaternion', walkTimes, [
      ...quatFromEulerY(0.08),
      ...quatFromEulerY(0.0),
      ...quatFromEulerY(-0.08),
      ...quatFromEulerY(0.0),
      ...quatFromEulerY(0.08),
    ]),
    new THREE.QuaternionKeyframeTrack('LeftLeg.quaternion', walkTimes, [
      ...quatFromEulerX(-0.48),
      ...quatFromEulerX(0.04),
      ...quatFromEulerX(0.45),
      ...quatFromEulerX(-0.04),
      ...quatFromEulerX(-0.48),
    ]),
    new THREE.QuaternionKeyframeTrack('RightLeg.quaternion', walkTimes, [
      ...quatFromEulerX(0.45),
      ...quatFromEulerX(-0.04),
      ...quatFromEulerX(-0.48),
      ...quatFromEulerX(0.04),
      ...quatFromEulerX(0.45),
    ]),
    new THREE.QuaternionKeyframeTrack('LeftShin.quaternion', walkTimes, [
      ...quatFromEulerX(0.14),
      ...quatFromEulerX(0.52),
      ...quatFromEulerX(0.18),
      ...quatFromEulerX(0.08),
      ...quatFromEulerX(0.14),
    ]),
    new THREE.QuaternionKeyframeTrack('RightShin.quaternion', walkTimes, [
      ...quatFromEulerX(0.18),
      ...quatFromEulerX(0.08),
      ...quatFromEulerX(0.14),
      ...quatFromEulerX(0.52),
      ...quatFromEulerX(0.18),
    ]),
    new THREE.QuaternionKeyframeTrack('LeftArm.quaternion', walkTimes, [
      ...quatFromEulerX(0.40),
      ...quatFromEulerX(0.0),
      ...quatFromEulerX(-0.38),
      ...quatFromEulerX(0.0),
      ...quatFromEulerX(0.40),
    ]),
    new THREE.QuaternionKeyframeTrack('RightArm.quaternion', walkTimes, [
      ...quatFromEulerX(-0.38),
      ...quatFromEulerX(0.0),
      ...quatFromEulerX(0.40),
      ...quatFromEulerX(0.0),
      ...quatFromEulerX(-0.38),
    ]),
    new THREE.QuaternionKeyframeTrack('LeftForearm.quaternion', walkTimes, [
      ...quatFromEulerX(-0.36),
      ...quatFromEulerX(-0.22),
      ...quatFromEulerX(-0.18),
      ...quatFromEulerX(-0.24),
      ...quatFromEulerX(-0.36),
    ]),
    new THREE.QuaternionKeyframeTrack('RightForearm.quaternion', walkTimes, [
      ...quatFromEulerX(-0.18),
      ...quatFromEulerX(-0.24),
      ...quatFromEulerX(-0.36),
      ...quatFromEulerX(-0.22),
      ...quatFromEulerX(-0.18),
    ]),
  ]);

  return { root, animations: [idleClip, walkClip] };
}

function buildReadingDesk() {
  const group = new THREE.Group();
  group.name = 'ReadingDeskSuite';

  const matWood = new THREE.MeshStandardMaterial({ name: 'DeskSlate', color: '#1b303a', roughness: 0.48, metalness: 0.45 });
  const matBrass = new THREE.MeshStandardMaterial({ name: 'DeskBrass', color: '#c49f68', roughness: 0.34, metalness: 0.78 });
  const matGlass = new THREE.MeshStandardMaterial({ name: 'LampGlow', color: '#ffe5b0', emissive: '#f4be6a', emissiveIntensity: 2.2, roughness: 0.25 });
  const matScreen = new THREE.MeshStandardMaterial({ name: 'TerminalGlow', color: '#8ee5dc', emissive: '#6ad5cf', emissiveIntensity: 1.15, roughness: 0.3 });
  const matPaper = new THREE.MeshStandardMaterial({ name: 'OpenBook', color: '#d8d2be', roughness: 0.88, metalness: 0.0 });
  const matLeather = new THREE.MeshStandardMaterial({ name: 'ChairPad', color: '#243c44', roughness: 0.72, metalness: 0.12 });

  // Chamfered tabletop + brass inlay rim
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.09, 1.16), matWood);
  top.position.set(0, 0.74, 0);
  top.castShadow = true;
  top.receiveShadow = true;
  group.add(top);

  const rim = new THREE.Mesh(new THREE.BoxGeometry(2.20, 0.03, 1.20), matBrass);
  rim.position.set(0, 0.72, 0);
  group.add(rim);

  // Twin sculpted trestle legs + crossbar
  for (const side of [-0.82, 0.82]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.96), matBrass);
    foot.position.set(side, 0.03, 0);
    group.add(foot);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 0.68, 10), matWood);
    pillar.position.set(side, 0.38, 0);
    pillar.castShadow = true;
    group.add(pillar);
  }
  const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.62, 8), matBrass);
  crossbar.rotation.z = Math.PI / 2;
  crossbar.position.set(0, 0.24, 0);
  group.add(crossbar);

  // Banker's brass reading lamp on left corner
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.04, 14), matBrass);
  lampBase.position.set(-0.74, 0.80, -0.28);
  group.add(lampBase);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 8), matBrass);
  lampStem.position.set(-0.74, 1.01, -0.28);
  group.add(lampStem);
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.14, 16, 1, true), matBrass);
  lampShade.position.set(-0.68, 1.20, -0.20);
  lampShade.rotation.z = -0.35;
  group.add(lampShade);
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), matGlass);
  lampBulb.position.set(-0.68, 1.16, -0.20);
  group.add(lampBulb);

  // Angled archive terminal screen
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.22, 8), matBrass);
  stand.position.set(0.32, 0.88, -0.24);
  group.add(stand);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.46, 0.03), matWood);
  bezel.position.set(0.32, 1.08, -0.20);
  bezel.rotation.x = -0.22;
  group.add(bezel);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.70, 0.40), matScreen);
  screen.position.set(0.32, 1.08, -0.183);
  screen.rotation.x = -0.22;
  group.add(screen);

  // Open folio book on the desk
  const leftPage = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.028, 0.38), matPaper);
  leftPage.position.set(-0.34, 0.805, 0.14);
  leftPage.rotation.z = -0.09;
  group.add(leftPage);
  const rightPage = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.028, 0.38), matPaper);
  rightPage.position.set(-0.07, 0.805, 0.14);
  rightPage.rotation.z = 0.09;
  group.add(rightPage);

  // Sculpted reading chair
  const chairBase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.30, 0.04, 14), matBrass);
  chairBase.position.set(0, 0.02, 1.08);
  group.add(chairBase);
  const chairPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.42, 10), matBrass);
  chairPost.position.set(0, 0.23, 1.08);
  group.add(chairPost);
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.27, 0.08, 16), matLeather);
  seat.position.set(0, 0.46, 1.08);
  seat.scale.set(1.06, 1, 0.92);
  seat.castShadow = true;
  group.add(seat);
  const backrest = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.29, 0.38, 16, 1, true, Math.PI * 0.65, Math.PI * 0.7), matLeather);
  backrest.position.set(0, 0.70, 1.06);
  backrest.castShadow = true;
  group.add(backrest);

  return { root: group, animations: [] };
}

await mkdir(MODELS_DIR, { recursive: true });
const archivist = buildArchivistCharacter();
const archivistGlb = await exportGlb(archivist.root, archivist.animations);
await writeFile(resolve(MODELS_DIR, 'archivist.glb'), archivistGlb);

const desk = buildReadingDesk();
const deskGlb = await exportGlb(desk.root, desk.animations);
await writeFile(resolve(MODELS_DIR, 'reading-desk.glb'), deskGlb);

console.log(`Generated archivist.glb (${archivistGlb.byteLength} B) and reading-desk.glb (${deskGlb.byteLength} B)`);
