// Keep PDF.js support files local, generated from the same locked package as its worker.
import { cpSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';

const source = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const destination = new URL('../public/pdfjs/', import.meta.url);
// Only this generated, ignored directory is replaced; never clean public/books or vendor sources.
rmSync(destination, { recursive: true, force: true });
mkdirSync(destination, { recursive: true });
for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync(new URL(directory, source), new URL(directory, destination), { recursive: true });
}
copyFileSync(new URL('LICENSE', source), new URL('LICENSE', destination));
const pdfiumWasm = new URL('../node_modules/@embedpdf/pdfium/dist/pdfium.wasm', import.meta.url);
copyFileSync(pdfiumWasm, new URL('pdfium.wasm', destination));
const dracoSrc = new URL('../node_modules/three/examples/jsm/libs/draco/gltf/', import.meta.url);
const dracoDst = new URL('../public/vendor/draco/', import.meta.url);
mkdirSync(dracoDst, { recursive: true });
cpSync(dracoSrc, dracoDst, { recursive: true });
