import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;
const assets = `${import.meta.env.BASE_URL}pdfjs/`;

export function loadPdf(url: string) {
  return getDocument({
    url,
    cMapUrl: `${assets}cmaps/`, cMapPacked: true,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    useSystemFonts: false,
    enableXfa: false,
  });
}

export async function renderPdfPage(document: PDFDocumentProxy, number: number, width = 1200, signal?: AbortSignal) {
  const page = await document.getPage(number);
  const natural = page.getViewport({ scale: 1 });
  signal?.throwIfAborted();
  const scale = Math.min(width / natural.width, 2400 / natural.height);
  const viewport = page.getViewport({ scale });
  const canvas = window.document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  const task = page.render({ canvas, viewport });
  const cancel = () => task.cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    await task.promise;
    signal?.throwIfAborted();
    return canvas;
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
    page.cleanup();
  }
}
