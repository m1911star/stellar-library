import { createCanvas } from '@napi-rs/canvas';
import { parentPort, Worker, isMainThread, workerData } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  AnnotationMode,
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';

const MAX_PAGES = 5_000;
const MAX_TEXT_CHARACTERS = 2_000_000;
const MAX_PAGE_DIMENSION = 16_384;
const MAX_PAGE_AREA = 64_000_000;
const COVER_LONG_EDGE = 512;
const COVER_PIXEL_BUDGET = COVER_LONG_EDGE * COVER_LONG_EDGE;

export type PdfMetadataCandidates = {
  title: string;
  author: string;
  description: string;
  language: string;
};

export type PdfProcessingResult = {
  pageCount: number;
  textAvailable: boolean;
  metadata: PdfMetadataCandidates;
  cover: Uint8Array;
  textJson: string;
};

type WorkerRequest = {
  stellarPdfJob: true;
  inputPath: string;
};

type WorkerResponse =
  | { ok: true; result: PdfProcessingResult }
  | { ok: false; error: string };

export type PdfWorkerHandle = {
  promise: Promise<PdfProcessingResult>;
  terminate: () => Promise<void>;
};

function cleanCandidate(value: unknown, maximum: number): string {
  if (typeof value !== 'string') return '';
  return value.replaceAll('\0', '').trim().slice(0, maximum);
}

function metadataValue(
  info: Record<string, unknown>,
  metadata: { get(name: string): unknown } | null,
  infoKey: string,
  metadataKey: string,
  maximum: number,
): string {
  const fromInfo = cleanCandidate(info[infoKey], maximum);
  if (fromInfo !== '') return fromInfo;
  return cleanCandidate(metadata?.get(metadataKey), maximum);
}

function validatePageDimensions(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('PDF contains a page with invalid dimensions');
  }
  if (width > MAX_PAGE_DIMENSION || height > MAX_PAGE_DIMENSION || width * height > MAX_PAGE_AREA) {
    throw new Error('PDF page dimensions exceed the processing pixel budget');
  }
}

function describePdfError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  const detail = error instanceof Error ? error.message : String(error);
  if (name === 'PasswordException' || /password/i.test(detail)) {
    return 'PDF is password protected; encrypted PDFs are not supported';
  }
  if (name === 'InvalidPDFException' || name === 'MissingPDFException' || /invalid pdf|invalid xref|format error/i.test(detail)) {
    return 'PDF is damaged or invalid';
  }
  if (/pixel budget|page dimensions|page count|text extraction/i.test(detail)) return detail;
  return 'PDF processing failed because the document could not be parsed or rendered';
}

function pdfAssetDirectory(relative: string, pdfModuleUrl: string): string {
  const path = fileURLToPath(new URL(relative, pdfModuleUrl)).replaceAll('\\', '/');
  return path.endsWith('/') ? path : `${path}/`;
}

async function processPdf(inputPath: string): Promise<PdfProcessingResult> {
  let loadingTask: PDFDocumentLoadingTask | undefined;
  let document: PDFDocumentProxy | undefined;
  try {
    const pdfModuleUrl = import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs');
    loadingTask = getDocument({
      url: pathToFileURL(inputPath),
      cMapUrl: pdfAssetDirectory('../../cmaps/', pdfModuleUrl),
      cMapPacked: true,
      standardFontDataUrl: pdfAssetDirectory('../../standard_fonts/', pdfModuleUrl),
      wasmUrl: pdfAssetDirectory('../../wasm/', pdfModuleUrl),
      useWorkerFetch: false,
      useSystemFonts: false,
      stopAtErrors: true,
      maxImageSize: 16_000_000,
      canvasMaxAreaInBytes: 64 * 1024 * 1024,
      isOffscreenCanvasSupported: false,
      isImageDecoderSupported: false,
      enableXfa: false,
      disableFontFace: true,
    });
    document = await loadingTask.promise;
    if (document.numPages < 1) throw new Error('PDF has no pages');
    if (document.numPages > MAX_PAGES) {
      throw new Error(`PDF page count exceeds the ${MAX_PAGES}-page limit`);
    }

    const firstPage = await document.getPage(1);
    const firstViewport = firstPage.getViewport({ scale: 1 });
    validatePageDimensions(firstViewport.width, firstViewport.height);
    const scale = COVER_LONG_EDGE / Math.max(firstViewport.width, firstViewport.height);
    const coverViewport = firstPage.getViewport({ scale });
    const coverWidth = Math.max(1, Math.ceil(coverViewport.width));
    const coverHeight = Math.max(1, Math.ceil(coverViewport.height));
    if (coverWidth * coverHeight > COVER_PIXEL_BUDGET) {
      throw new Error('PDF cover exceeds the processing pixel budget');
    }
    const canvas = createCanvas(coverWidth, coverHeight);
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, coverWidth, coverHeight);
    await firstPage.render({
      canvas: canvas as never,
      canvasContext: context as never,
      viewport: coverViewport,
      annotationMode: AnnotationMode.DISABLE,
      background: '#ffffff',
    }).promise;
    const cover = await canvas.encode('webp', 82);

    let characters = 0;
    let truncated = false;
    let textAvailable = false;
    const pages: Array<{ page: number; text: string }> = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = pageNumber === 1 ? firstPage : await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      validatePageDimensions(viewport.width, viewport.height);
      if (truncated) continue;
      let content;
      try {
        content = await page.getTextContent({ includeMarkedContent: false, disableNormalization: false });
      } catch {
        throw new Error(`PDF text extraction failed on page ${pageNumber}`);
      }
      const pieces: string[] = [];
      for (const item of content.items) {
        if (typeof item !== 'object' || item === null || !('str' in item) || typeof item.str !== 'string') continue;
        pieces.push(item.str);
        if ('hasEOL' in item && item.hasEOL === true) pieces.push('\n');
        else pieces.push(' ');
      }
      let pageText = pieces.join('').trimEnd();
      const remaining = MAX_TEXT_CHARACTERS - characters;
      if (pageText.length > remaining) {
        pageText = pageText.slice(0, remaining);
        truncated = true;
      }
      if (/\S/u.test(pageText)) textAvailable = true;
      pages.push({ page: pageNumber, text: pageText });
      characters += pageText.length;
      if (characters >= MAX_TEXT_CHARACTERS && pageNumber < document.numPages) truncated = true;
    }

    let info: Record<string, unknown> = {};
    let metadata: { get(name: string): unknown } | null = null;
    try {
      const result = await document.getMetadata();
      info = result.info as Record<string, unknown>;
      metadata = result.metadata;
    } catch {
      // Metadata is optional; parse/render/text success determines document validity.
    }
    const candidates: PdfMetadataCandidates = {
      title: metadataValue(info, metadata, 'Title', 'dc:title', 500),
      author: metadataValue(info, metadata, 'Author', 'dc:creator', 500),
      description: metadataValue(info, metadata, 'Subject', 'dc:description', 10_000),
      language: metadataValue(info, metadata, 'Language', 'dc:language', 100),
    };
    const textJson = JSON.stringify({
      version: 1,
      characters,
      truncated,
      pages,
    });
    return {
      pageCount: document.numPages,
      textAvailable,
      metadata: candidates,
      cover,
      textJson,
    };
  } finally {
    await loadingTask?.destroy();
  }
}

export function startPdfWorker(inputPath: string): PdfWorkerHandle {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { stellarPdfJob: true, inputPath } satisfies WorkerRequest,
  });
  let settled = false;
  const promise = new Promise<PdfProcessingResult>((resolve, reject) => {
    worker.once('message', (message: WorkerResponse) => {
      settled = true;
      if (message.ok) resolve(message.result);
      else reject(new Error(message.error));
    });
    worker.once('error', () => {
      settled = true;
      reject(new Error('PDF worker failed unexpectedly'));
    });
    worker.once('exit', code => {
      if (!settled) reject(new Error(`PDF worker exited before completing (code ${code})`));
    });
  });
  return {
    promise,
    terminate: async () => {
      if (worker.threadId !== -1) await worker.terminate();
    },
  };
}

if (!isMainThread) {
  const request = workerData as Partial<WorkerRequest> | undefined;
  if (request?.stellarPdfJob === true && typeof request.inputPath === 'string') {
    void processPdf(request.inputPath)
      .then(result => {
        // Native canvas buffers are not transferable; own the encoded bytes at this boundary.
        const cover = new Uint8Array(result.cover);
        result.cover = cover;
        parentPort?.postMessage({ ok: true, result } satisfies WorkerResponse, [cover.buffer]);
      })
      .catch(error => {
        parentPort?.postMessage({ ok: false, error: describePdfError(error) } satisfies WorkerResponse);
      });
  }
}
