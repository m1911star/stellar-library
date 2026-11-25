import * as THREE from 'three';
import { getDocument, GlobalWorkerOptions, type PDFPageProxy, type RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { supportedPageDimensions } from './pdf-limits';

GlobalWorkerOptions.workerSrc = workerUrl;
const assets = `${import.meta.env.BASE_URL}pdfjs/`;
export const PDF_BUDGET = { pages: 6, bytes: 48 * 1024 * 1024, pagePixels: 2 * 1024 * 1024 };
export type Layout = 'single' | 'spread';
export type OutlineEntry = { title: string; page: number; level: number };
export type PageTexture = {
  key: string; number: number; texture: THREE.CanvasTexture; canvas: HTMLCanvasElement;
  width: number; height: number; bytes: number; aspect: number; quality: number;
};

export function spreadPages(page: number, total: number, layout: Layout): (number | null)[] {
  if (layout === 'single') return [page];
  const left = page - page % 2;
  return [left || null, left + 1 <= total ? left + 1 : null];
}

export function adjacentPage(page: number, total: number, layout: Layout, direction: number) {
  const next = layout === 'single' ? page + direction : page - page % 2 + direction * 2;
  return next > total ? page : Math.max(1, next);
}

export function loadPdf(url: string) {
  return getDocument({
    url, cMapUrl: `${assets}cmaps/`, cMapPacked: true,
    standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`,
    useSystemFonts: false, enableXfa: false,
    disableAutoFetch: true, disableStream: true,
  });
}

export function pdfErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'PasswordException') return '此 PDF 受密码保护，3D 模式暂不支持解密；请使用原文阅读工具。';
  if (name.includes('Response') || name === 'MissingPDFException') return 'PDF 文件不存在或无法下载。可以重试；原文地址也可能暂时不可用。';
  if (error instanceof Error && error.message.startsWith('页面')) return error.message;
  return 'PDF 文件损坏、网络中断或格式暂不支持。可以重试或使用原文阅读工具。';
}

/** One document, one serial raster queue, a pixel- AND count-bounded LRU. No whole-book rasterization. */
export class PdfPages {
  readonly loading;
  readonly ready;
  private cache = new Map<string, PageTexture>();
  private pinned = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  private task: RenderTask | null = null;
  private epoch = 0;
  private disposed = false;
  private reserved = 0;
  private pending = 0;
  private peakBytes = 0;
  private peakPages = 0;
  private rendered = 0;

  constructor(url: string, private maxTextureSize: number, private changed: () => void) {
    this.loading = loadPdf(url);
    this.ready = this.loading.promise;
    // A user can close before the first awaited getPage; cancellation is not an unhandled rejection.
    void this.ready.catch(() => {});
  }

  get stats() {
    const bytes = [...this.cache.values()].reduce((sum, page) => sum + page.bytes, 0) + this.reserved;
    return { count: this.cache.size + (this.reserved ? 1 : 0), bytes, active: this.task ? 1 : 0,
      pending: this.pending, peakBytes: this.peakBytes, peakPages: this.peakPages, rendered: this.rendered };
  }

  private publish() {
    const { bytes, count } = this.stats;
    this.peakBytes = Math.max(bytes, this.peakBytes); this.peakPages = Math.max(count, this.peakPages);
    this.changed();
  }

  private guard(epoch: number) {
    if (this.disposed || epoch !== this.epoch) throw new DOMException('Cancelled', 'AbortError');
  }

  private dimensions(page: PDFPageProxy) {
    const view = page.getViewport({ scale: 1 });
    const { width, height } = view;
    if (!supportedPageDimensions(width, height)) {
      throw new Error('页面尺寸超出安全范围（单边 1–14400 points、长宽比不超过 12:1），请打开原文。');
    }
    return view;
  }

  async firstAspect() {
    const epoch = this.epoch;
    const pdf = await this.ready; this.guard(epoch);
    const page = await pdf.getPage(1);
    try {
      this.guard(epoch);
      const view = this.dimensions(page);
      return view.width / view.height;
    } finally { page.cleanup(); }
  }

  async outline(): Promise<OutlineEntry[]> {
    const epoch = this.epoch;
    const pdf = await this.ready; this.guard(epoch);
    const items = await pdf.getOutline();
    if (!items || !items.length) return [];
    const results: OutlineEntry[] = [];
    const visit = async (nodes: typeof items, level: number) => {
      for (const node of nodes) {
        this.guard(epoch);
        let dest: unknown = node.dest;
        if (typeof dest === 'string') dest = await pdf.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) {
          try {
            const pageIndex = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0] as never);
            if (Number.isInteger(pageIndex) && pageIndex >= 0) {
              results.push({ title: node.title.trim() || `第 ${pageIndex + 1} 页`, page: pageIndex + 1, level });
            }
          } catch {
            // Skip unresolved outline targets instead of failing the reader.
          }
        }
        if (node.items?.length) await visit(node.items, level + 1);
      }
    };
    await visit(items, 0);
    return results;
  }

  async searchPages(query: string): Promise<Array<{ page: number; snippet: string }>> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const epoch = this.epoch;
    const pdf = await this.ready; this.guard(epoch);
    const needle = trimmed.toLocaleLowerCase();
    const matches: Array<{ page: number; snippet: string }> = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      this.guard(epoch);
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const text = content.items.map(item => ('str' in item && typeof item.str === 'string' ? item.str : '')).join(' ').replace(/\s+/gu, ' ').trim();
        const index = text.toLocaleLowerCase().indexOf(needle);
        if (index !== -1) {
          const start = Math.max(0, index - 24);
          const end = Math.min(text.length, index + trimmed.length + 44);
          matches.push({ page: pageNumber, snippet: `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}` });
          if (matches.length >= 60) break;
        }
      } finally {
        page.cleanup();
      }
    }
    return matches;
  }

  pin(pages: PageTexture[]) {
    this.pinned = new Set(pages.map(page => page.key));
  }

  private release(page: PageTexture) {
    page.texture.dispose(); page.canvas.width = page.canvas.height = 0;
    this.cache.delete(page.key);
  }

  private makeRoom(bytes: number) {
    while (this.cache.size + 1 > PDF_BUDGET.pages || this.stats.bytes + bytes > PDF_BUDGET.bytes) {
      const victim = [...this.cache.values()].find(page => !this.pinned.has(page.key));
      if (!victim) throw new Error('页面纹理已达到内存预算，请缩小阅读比例或使用原文。');
      this.release(victim);
    }
  }

  cancelPending() { ++this.epoch; this.task?.cancel(); }

  get(number: number, width: number): Promise<PageTexture> {
    const epoch = this.epoch;
    ++this.pending; this.publish();
    const result = this.queue.then(() => this.render(number, width, epoch));
    this.queue = result.then(() => {}, () => {});
    return result.finally(() => { --this.pending; this.publish(); });
  }

  private async render(number: number, requestedWidth: number, epoch: number): Promise<PageTexture> {
    this.guard(epoch);
    const quality = Math.max(512, Math.ceil(requestedWidth / 256) * 256);
    const reuse = [...this.cache.values()].find(page => page.number === number && page.quality >= quality);
    if (reuse) { this.cache.delete(reuse.key); this.cache.set(reuse.key, reuse); return reuse; }
    const pdf = await this.ready; this.guard(epoch);
    const page = await pdf.getPage(number); this.guard(epoch);
    let canvas: HTMLCanvasElement | null = null;
    try {
      const natural = this.dimensions(page);
      const scale = Math.min(quality / natural.width,
        Math.sqrt(PDF_BUDGET.pagePixels / (natural.width * natural.height)),
        this.maxTextureSize / natural.width, this.maxTextureSize / natural.height);
      const viewport = page.getViewport({ scale });
      const width = Math.max(1, Math.floor(viewport.width)), height = Math.max(1, Math.floor(viewport.height));
      const key = `${number}:${width}x${height}`;
      const existing = this.cache.get(key);
      if (existing) { existing.quality = quality; this.cache.delete(key); this.cache.set(key, existing); return existing; }
      const bytes = width * height * 4;
      this.makeRoom(bytes); this.reserved = bytes;
      canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      // Match the rounded canvas dimensions exactly; subpixel rounding must not clip the final row/column.
      const transform = [width / viewport.width, 0, 0, height / viewport.height, 0, 0];
      this.task = page.render({ canvas, viewport, transform }); this.publish();
      await this.task.promise; this.guard(epoch);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      const result = { key, number, canvas, texture, width, height, bytes, aspect: natural.width / natural.height, quality };
      this.cache.set(key, result); this.reserved = 0; canvas = null; ++this.rendered;
      return result;
    } finally {
      if (canvas) canvas.width = canvas.height = 0;
      this.reserved = 0; this.task = null; page.cleanup(); this.publish();
    }
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true; this.cancelPending();
    for (const page of this.cache.values()) this.release(page);
    this.pinned.clear(); this.publish();
    await Promise.allSettled([this.queue, this.loading.destroy()]);
    this.publish();
  }
}
