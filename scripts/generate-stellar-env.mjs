#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_DIR = resolve(ROOT, 'public/assets/env');

function floatToRgbe(r, g, b) {
  const maxVal = Math.max(r, g, b);
  if (maxVal < 1e-32) return [0, 0, 0, 0];
  let exponent = Math.floor(Math.log2(maxVal)) + 1;
  const scale = (256 / Math.pow(2, exponent));
  const rgbe = [
    Math.min(255, Math.max(0, Math.floor(r * scale))),
    Math.min(255, Math.max(0, Math.floor(g * scale))),
    Math.min(255, Math.max(0, Math.floor(b * scale))),
    Math.min(255, Math.max(0, exponent + 128)),
  ];
  return rgbe;
}

function generateStellarHdr(width, height, warm) {
  const header = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`;
  const headerBytes = Buffer.from(header, 'ascii');
  const pixels = Buffer.alloc(width * height * 4);
  let offset = 0;

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const phi = v * Math.PI; // 0 = zenith, pi = nadir
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = u * Math.PI * 2;
      const dx = sinPhi * Math.cos(theta);
      const dy = cosPhi;
      const dz = sinPhi * Math.sin(theta);

      // Base dome gradient: deep starlight ceiling fading into dark slate floor bounce.
      const skyWeight = Math.max(0, dy);
      const floorWeight = Math.max(0, -dy);
      let r = warm ? 0.08 + skyWeight * 0.22 + floorWeight * 0.04 : 0.04 + skyWeight * 0.12 + floorWeight * 0.025;
      let g = warm ? 0.09 + skyWeight * 0.20 + floorWeight * 0.04 : 0.08 + skyWeight * 0.22 + floorWeight * 0.045;
      let b = warm ? 0.11 + skyWeight * 0.16 + floorWeight * 0.045 : 0.13 + skyWeight * 0.30 + floorWeight * 0.06;

      // Overhead oculus light ring (bright crisp specular highlight on brass & metal).
      const oculus = Math.exp(-Math.pow((dy - 0.88) / 0.11, 2));
      const oculusBoost = warm ? [2.8, 2.2, 1.5] : [1.8, 2.7, 3.1];
      r += oculus * oculusBoost[0];
      g += oculus * oculusBoost[1];
      b += oculus * oculusBoost[2];

      // Equatorial gallery rim lights (subtle warm/cyan architectural strips).
      const horizon = Math.exp(-Math.pow((dy - 0.06) / 0.12, 2));
      const ribMod = 0.55 + 0.45 * Math.cos(theta * 12);
      const rimColor = warm ? [1.2, 0.82, 0.42] : [0.32, 0.95, 1.05];
      r += horizon * ribMod * rimColor[0];
      g += horizon * ribMod * rimColor[1];
      b += horizon * ribMod * rimColor[2];

      // Key sun-like directional specular lobe for sharp metallic catchlights.
      const keyDot = Math.max(0, dx * 0.36 + dy * 0.72 + dz * 0.59);
      const keyLobe = Math.pow(keyDot, 24) * 5.2;
      r += keyLobe * (warm ? 1.15 : 0.85);
      g += keyLobe * (warm ? 0.95 : 1.02);
      b += keyLobe * (warm ? 0.68 : 1.15);

      // Warm fill accent opposite the key for brass reflections.
      const fillDot = Math.max(0, dx * -0.74 + dy * 0.42 + dz * 0.52);
      const fillLobe = Math.pow(fillDot, 16) * 2.4;
      r += fillLobe * 1.15;
      g += fillLobe * 0.82;
      b += fillLobe * 0.48;

      const [re, ge, be, exp] = floatToRgbe(r, g, b);
      pixels[offset++] = re;
      pixels[offset++] = ge;
      pixels[offset++] = be;
      pixels[offset++] = exp;
    }
  }
  return Buffer.concat([headerBytes, pixels]);
}

await mkdir(ENV_DIR, { recursive: true });
await writeFile(resolve(ENV_DIR, 'stellar-night.hdr'), generateStellarHdr(256, 128, false));
await writeFile(resolve(ENV_DIR, 'stellar-warm.hdr'), generateStellarHdr(256, 128, true));
console.log('Generated stellar-night.hdr and stellar-warm.hdr in public/assets/env/');
