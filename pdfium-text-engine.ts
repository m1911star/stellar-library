import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { HighlightRect } from './library-contract';

export type PdfiumSelectionResult = {
  quote: string;
  rects: HighlightRect[];
  startIndex: number;
  endIndex: number;
};

type CachedPage = {
  pagePtr: number;
  textPtr: number;
  width: number;
  height: number;
  charCount: number;
};

let modulePromise: Promise<WrappedPdfiumModule> | null = null;

async function getPdfiumModule(): Promise<WrappedPdfiumModule> {
  if (!modulePromise) {
    modulePromise = (async () => {
      const wasmUrl = new URL(`${import.meta.env.BASE_URL}pdfjs/pdfium.wasm`, location.href).href;
      const response = await fetch(wasmUrl);
      if (!response.ok) throw new Error(`Failed to fetch pdfium.wasm (${response.status})`);
      const wasmBinary = await response.arrayBuffer();
      const mod = await init({ wasmBinary });
      mod.PDFiumExt_Init();
      return mod;
    })().catch(err => {
      modulePromise = null;
      throw err;
    });
  }
  return modulePromise;
}

/**
 * Pixel-accurate PDFium WASM character hit-testing & selection engine for one open PDF document.
 * Uses FPDFText_GetCharIndexAtPos, FPDFText_CountRects, FPDFText_GetRect, and FPDFText_GetText.
 */
export class PdfiumTextEngine {
  private mod: WrappedPdfiumModule | null = null;
  private docPtr = 0;
  private dataPtr = 0;
  private pages = new Map<number, CachedPage>();
  private disposed = false;
  private readyPromise: Promise<boolean>;

  constructor(private readonly url: string) {
    this.readyPromise = this.load();
  }

  get ready(): Promise<boolean> {
    return this.readyPromise;
  }

  private async load(): Promise<boolean> {
    try {
      const [mod, resp] = await Promise.all([getPdfiumModule(), fetch(this.url)]);
      if (this.disposed || !resp.ok) return false;
      const bytes = new Uint8Array(await resp.arrayBuffer());
      if (this.disposed || !bytes.byteLength) return false;

      const dataPtr = mod.pdfium.wasmExports.malloc(bytes.byteLength);
      if (!dataPtr) return false;
      const exportsObj = mod.pdfium.wasmExports;
      if ('memory' in exportsObj && exportsObj.memory instanceof WebAssembly.Memory) {
        new Uint8Array(exportsObj.memory.buffer, dataPtr, bytes.byteLength).set(bytes);
      } else {
        for (let i = 0; i < bytes.byteLength; i++) mod.pdfium.setValue(dataPtr + i, bytes[i], 'i8');
      }

      const docPtr = mod.FPDF_LoadMemDocument(dataPtr, bytes.byteLength, '');
      if (!docPtr) {
        mod.pdfium.wasmExports.free(dataPtr);
        return false;
      }
      this.mod = mod;
      this.dataPtr = dataPtr;
      this.docPtr = docPtr;
      return true;
    } catch {
      return false;
    }
  }

  private ensurePage(pageNumber: number): CachedPage | null {
    if (this.disposed || !this.mod || !this.docPtr || pageNumber < 1) return null;
    const cached = this.pages.get(pageNumber);
    if (cached) return cached;

    // Keep at most 4 open PDFium text pages in WASM memory (simple FIFO eviction)
    if (this.pages.size >= 4) {
      const oldestKey = this.pages.keys().next().value;
      if (oldestKey !== undefined) {
        const old = this.pages.get(oldestKey);
        if (old) {
          this.mod.FPDFText_ClosePage(old.textPtr);
          this.mod.FPDF_ClosePage(old.pagePtr);
        }
        this.pages.delete(oldestKey);
      }
    }

    const pagePtr = this.mod.FPDF_LoadPage(this.docPtr, pageNumber - 1);
    if (!pagePtr) return null;
    const textPtr = this.mod.FPDFText_LoadPage(pagePtr);
    if (!textPtr) {
      this.mod.FPDF_ClosePage(pagePtr);
      return null;
    }
    const width = this.mod.FPDF_GetPageWidthF(pagePtr) || this.mod.FPDF_GetPageWidth(pagePtr);
    const height = this.mod.FPDF_GetPageHeightF(pagePtr) || this.mod.FPDF_GetPageHeight(pagePtr);
    const charCount = this.mod.FPDFText_CountChars(textPtr);
    const entry: CachedPage = { pagePtr, textPtr, width, height, charCount };
    this.pages.set(pageNumber, entry);
    return entry;
  }

  pageCharCount(pageNumber: number): number {
    const entry = this.ensurePage(pageNumber);
    return entry ? entry.charCount : -1;
  }

  /**
   * Hit-test a normalized [0..1] top-left screen coordinate on a page and return the character index, or -1.
   * Note: PDF user space has origin at bottom-left, so yPdf = (1 - normY) * pageHeight.
   */
  charIndexAt(pageNumber: number, normX: number, normY: number, tolerancePx = 12): number {
    const entry = this.ensurePage(pageNumber);
    if (!entry || !this.mod || entry.charCount <= 0) return -1;
    const xPdf = Math.max(0, Math.min(entry.width, normX * entry.width));
    const yPdf = Math.max(0, Math.min(entry.height, (1 - normY) * entry.height));
    return this.mod.FPDFText_GetCharIndexAtPos(entry.textPtr, xPdf, yPdf, tolerancePx, tolerancePx);
  }

  /** Expand a single clicked character index to word boundaries (supports both Latin words and CJK tokens). */
  wordRangeAt(pageNumber: number, charIndex: number): [number, number] | null {
    const entry = this.ensurePage(pageNumber);
    if (!entry || !this.mod || charIndex < 0 || charIndex >= entry.charCount) return null;
    const isWordChar = (idx: number) => {
      const code = this.mod!.FPDFText_GetUnicode(entry.textPtr, idx);
      if (code <= 32) return false;
      const ch = String.fromCharCode(code);
      return /[\p{L}\p{N}_]/u.test(ch);
    };
    if (!isWordChar(charIndex)) return [charIndex, charIndex];
    let start = charIndex;
    let end = charIndex;
    // For CJK ideographs, select 1-2 char token or run up to punctuation; for Latin, select full word
    const centerCode = this.mod.FPDFText_GetUnicode(entry.textPtr, charIndex);
    const isCjk = centerCode >= 0x4e00 && centerCode <= 0x9fff;
    if (isCjk) {
      return [start, Math.min(entry.charCount - 1, end + 1)];
    }
    while (start > 0 && isWordChar(start - 1)) start--;
    while (end < entry.charCount - 1 && isWordChar(end + 1)) end++;
    return [start, end];
  }

  /** Extract exact UTF-16 text and normalized [0..1] top-left highlight rectangles for [startIndex..endIndex]. */
  getSelection(pageNumber: number, indexA: number, indexB: number): PdfiumSelectionResult | null {
    const entry = this.ensurePage(pageNumber);
    if (!entry || !this.mod || entry.charCount <= 0) return null;
    const startIndex = Math.max(0, Math.min(indexA, indexB));
    const endIndex = Math.min(entry.charCount - 1, Math.max(indexA, indexB));
    const count = endIndex - startIndex + 1;
    if (count <= 0) return null;

    // 1. Extract exact UTF-16 text via FPDFText_GetText
    const utf16ByteLen = (count + 1) * 2;
    const textBuf = this.mod.pdfium.wasmExports.malloc(utf16ByteLen);
    let quote = '';
    if (textBuf) {
      try {
        const written = this.mod.FPDFText_GetText(entry.textPtr, startIndex, count, textBuf);
        if (written > 1) {
          quote = this.mod.pdfium.UTF16ToString(textBuf, (written - 1) * 2).replace(/\r\n/g, '\n').replace(/\s+/gu, ' ').trim();
        }
      } finally {
        this.mod.pdfium.wasmExports.free(textBuf);
      }
    }
    if (!quote) return null;

    // 2. Extract exact line-merged bounding boxes via FPDFText_CountRects / FPDFText_GetRect
    const rectCount = this.mod.FPDFText_CountRects(entry.textPtr, startIndex, count);
    const rects: HighlightRect[] = [];
    if (rectCount > 0) {
      // 4 doubles (left, top, right, bottom) = 32 bytes
      const rectBuf = this.mod.pdfium.wasmExports.malloc(32);
      if (rectBuf) {
        try {
          const leftPtr = rectBuf;
          const topPtr = rectBuf + 8;
          const rightPtr = rectBuf + 16;
          const bottomPtr = rectBuf + 24;
          const limit = Math.min(rectCount, 120);
          for (let i = 0; i < limit; i++) {
            const ok = this.mod.FPDFText_GetRect(entry.textPtr, i, leftPtr, topPtr, rightPtr, bottomPtr);
            if (!ok) continue;
            const left = this.mod.pdfium.getValue(leftPtr, 'double');
            const top = this.mod.pdfium.getValue(topPtr, 'double');
            const right = this.mod.pdfium.getValue(rightPtr, 'double');
            const bottom = this.mod.pdfium.getValue(bottomPtr, 'double');
            const x = Math.max(0, Math.min(1, left / entry.width));
            const y = Math.max(0, Math.min(1, 1 - top / entry.height));
            const x2 = Math.max(0, Math.min(1, right / entry.width));
            const y2 = Math.max(0, Math.min(1, 1 - bottom / entry.height));
            if (x2 - x > 0.001 && y2 - y > 0.001) {
              rects.push({ x, y, w: x2 - x, h: y2 - y });
            }
          }
        } finally {
          this.mod.pdfium.wasmExports.free(rectBuf);
        }
      }
    }

    if (!rects.length) return null;
    return { quote, rects, startIndex, endIndex };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.mod) {
      for (const entry of this.pages.values()) {
        this.mod.FPDFText_ClosePage(entry.textPtr);
        this.mod.FPDF_ClosePage(entry.pagePtr);
      }
      this.pages.clear();
      if (this.docPtr) {
        this.mod.FPDF_CloseDocument(this.docPtr);
        this.docPtr = 0;
      }
      if (this.dataPtr) {
        this.mod.pdfium.wasmExports.free(this.dataPtr);
        this.dataPtr = 0;
      }
      this.mod = null;
    }
  }
}
