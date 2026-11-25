import * as THREE from 'three';

export type ProceduralMaterialMaps = {
  stoneColor: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  stoneRoughness: THREE.CanvasTexture;
  brushedMetalBump: THREE.CanvasTexture;
  brushedMetalRoughness: THREE.CanvasTexture;
  brassBump: THREE.CanvasTexture;
  clothBump: THREE.CanvasTexture;
  dispose: () => void;
};

function makeSeededRandom(initialSeed: number) {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function tileTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
  srgb = false,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = Math.min(4, maxAnisotropy);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createProceduralMaps(maxAnisotropy: number): ProceduralMaterialMaps {
  const rand = makeSeededRandom(4219);
  const owned: THREE.CanvasTexture[] = [];

  // Stone deck: subtle dark slate slabs with bevel joints and mineral variation.
  const stoneSize = 256;
  const stoneColorCanvas = document.createElement('canvas');
  const stoneBumpCanvas = document.createElement('canvas');
  const stoneRoughCanvas = document.createElement('canvas');
  stoneColorCanvas.width = stoneBumpCanvas.width = stoneRoughCanvas.width = stoneSize;
  stoneColorCanvas.height = stoneBumpCanvas.height = stoneRoughCanvas.height = stoneSize;

  const colorCtx = stoneColorCanvas.getContext('2d')!;
  const bumpCtx = stoneBumpCanvas.getContext('2d')!;
  const roughCtx = stoneRoughCanvas.getContext('2d')!;

  colorCtx.fillStyle = '#182b37';
  colorCtx.fillRect(0, 0, stoneSize, stoneSize);
  bumpCtx.fillStyle = '#888888';
  bumpCtx.fillRect(0, 0, stoneSize, stoneSize);
  roughCtx.fillStyle = '#929292';
  roughCtx.fillRect(0, 0, stoneSize, stoneSize);

  const tiles = 4;
  const tileStep = stoneSize / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const shade = Math.floor((rand() - 0.5) * 14);
      colorCtx.fillStyle = `rgb(${23 + shade}, ${42 + shade}, ${53 + shade})`;
      colorCtx.fillRect(tx * tileStep + 2, ty * tileStep + 2, tileStep - 4, tileStep - 4);
      const roughVal = Math.floor(124 + rand() * 44);
      roughCtx.fillStyle = `rgb(${roughVal}, ${roughVal}, ${roughVal})`;
      roughCtx.fillRect(tx * tileStep + 2, ty * tileStep + 2, tileStep - 4, tileStep - 4);
    }
  }
  for (let i = 0; i < 1600; i++) {
    const x = Math.floor(rand() * stoneSize);
    const y = Math.floor(rand() * stoneSize);
    const w = 1 + Math.floor(rand() * 3);
    const bright = rand() > 0.5;
    colorCtx.fillStyle = bright ? 'rgba(155,195,205,0.05)' : 'rgba(5,12,18,0.08)';
    colorCtx.fillRect(x, y, w, 1);
    bumpCtx.fillStyle = bright ? 'rgba(215,215,215,0.16)' : 'rgba(55,55,55,0.18)';
    bumpCtx.fillRect(x, y, w, 1);
    roughCtx.fillStyle = bright ? 'rgba(200,200,200,0.12)' : 'rgba(90,90,90,0.12)';
    roughCtx.fillRect(x, y, w, 1);
  }
  bumpCtx.strokeStyle = '#323232';
  bumpCtx.lineWidth = 2;
  roughCtx.strokeStyle = '#c8c8c8';
  roughCtx.lineWidth = 2;
  colorCtx.strokeStyle = 'rgba(7, 16, 23, 0.72)';
  colorCtx.lineWidth = 2;
  for (let i = 0; i <= tiles; i++) {
    const pos = i * tileStep;
    for (const ctx of [colorCtx, bumpCtx, roughCtx]) {
      ctx.beginPath(); ctx.moveTo(pos, 0); ctx.lineTo(pos, stoneSize); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, pos); ctx.lineTo(stoneSize, pos); ctx.stroke();
    }
  }

  // Brushed architectural metal: directional grain + slight roughness streaks.
  const metalSize = 256;
  const metalBumpCanvas = document.createElement('canvas');
  const metalRoughCanvas = document.createElement('canvas');
  metalBumpCanvas.width = metalRoughCanvas.width = metalSize;
  metalBumpCanvas.height = metalRoughCanvas.height = metalSize;
  const mbCtx = metalBumpCanvas.getContext('2d')!;
  const mrCtx = metalRoughCanvas.getContext('2d')!;
  mbCtx.fillStyle = '#808080'; mbCtx.fillRect(0, 0, metalSize, metalSize);
  mrCtx.fillStyle = '#787878'; mrCtx.fillRect(0, 0, metalSize, metalSize);
  for (let y = 0; y < metalSize; y++) {
    const v = Math.floor(110 + rand() * 38);
    mbCtx.fillStyle = `rgb(${v},${v},${v})`;
    mbCtx.fillRect(0, y, metalSize, 1);
    const rv = Math.floor(92 + rand() * 54);
    mrCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    mrCtx.fillRect(0, y, metalSize, 1);
  }
  for (let i = 0; i < 420; i++) {
    const x = rand() * metalSize, y = rand() * metalSize, len = 18 + rand() * 70;
    const tone = rand() > 0.5 ? 'rgba(220,220,220,0.14)' : 'rgba(40,40,40,0.14)';
    mbCtx.fillStyle = tone; mbCtx.fillRect(x, y, len, 1);
    mrCtx.fillStyle = tone; mrCtx.fillRect(x, y, len, 1);
  }

  // Satin brass bump: finer horizontal polish lines.
  const brassCanvas = document.createElement('canvas');
  brassCanvas.width = brassCanvas.height = 128;
  const brassCtx = brassCanvas.getContext('2d')!;
  brassCtx.fillStyle = '#808080'; brassCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y++) {
    const v = Math.floor(118 + rand() * 22);
    brassCtx.fillStyle = `rgb(${v},${v},${v})`;
    brassCtx.fillRect(0, y, 128, 1);
  }

  // Woven bookbinding cloth bump.
  const clothCanvas = document.createElement('canvas');
  clothCanvas.width = clothCanvas.height = 128;
  const clothCtx = clothCanvas.getContext('2d')!;
  clothCtx.fillStyle = '#7c7c7c'; clothCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    clothCtx.fillStyle = y % 4 === 0 ? 'rgba(210,210,210,0.18)' : 'rgba(55,55,55,0.18)';
    clothCtx.fillRect(0, y, 128, 1);
  }
  for (let x = 0; x < 128; x += 2) {
    clothCtx.fillStyle = x % 4 === 0 ? 'rgba(200,200,200,0.14)' : 'rgba(60,60,60,0.14)';
    clothCtx.fillRect(x, 0, 1, 128);
  }

  const stoneColor = tileTexture(stoneColorCanvas, 18, 18, maxAnisotropy, true);
  const stoneBump = tileTexture(stoneBumpCanvas, 18, 18, maxAnisotropy);
  const stoneRoughness = tileTexture(stoneRoughCanvas, 18, 18, maxAnisotropy);
  const brushedMetalBump = tileTexture(metalBumpCanvas, 4, 4, maxAnisotropy);
  const brushedMetalRoughness = tileTexture(metalRoughCanvas, 4, 4, maxAnisotropy);
  const brassBump = tileTexture(brassCanvas, 3, 3, maxAnisotropy);
  const clothBump = tileTexture(clothCanvas, 4, 4, maxAnisotropy);
  owned.push(stoneColor, stoneBump, stoneRoughness, brushedMetalBump, brushedMetalRoughness, brassBump, clothBump);

  return {
    stoneColor,
    stoneBump,
    stoneRoughness,
    brushedMetalBump,
    brushedMetalRoughness,
    brassBump,
    clothBump,
    dispose() {
      for (const tex of owned) tex.dispose();
    },
  };
}
