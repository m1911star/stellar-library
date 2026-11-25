import { TextLayer, type PDFDocumentProxy } from 'pdfjs-dist';
import type { Annotation, AnnotationColor, HighlightRect } from './library-contract';

export type SelectionDraft = {
  page: number;
  rects: HighlightRect[];
  quote: string;
  anchorX: number;
  anchorY: number;
};

/**
 * Clean 2D PDF study surface with official PDF.js transparent TextLayer and persistent highlight overlays.
 */
export function createCleanPdfView(container: HTMLElement, { onCreateAnnotation }: {
  onCreateAnnotation: (draft: SelectionDraft, color: AnnotationColor, note: string) => Promise<void>;
}) {
  const scroll = document.createElement('div');
  scroll.className = 'clean-pdf-scroll';
  const stage = document.createElement('div');
  stage.className = 'clean-pdf-stage';
  scroll.append(stage);

  const popover = document.createElement('div');
  popover.className = 'clean-selection-bar';
  popover.hidden = true;
  popover.innerHTML = `
    <div class="clean-color-row" role="group" aria-label="高亮颜色">
      <button type="button" data-hl-color="gold" title="金色高亮"></button>
      <button type="button" data-hl-color="cyan" title="青色高亮"></button>
      <button type="button" data-hl-color="mint" title="薄荷高亮"></button>
      <button type="button" data-hl-color="rose" title="玫瑰高亮"></button>
    </div>
    <button type="button" data-hl-action="note">高亮并记笔记</button>
    <button type="button" data-hl-action="copy">复制</button>`;
  container.append(scroll, popover);

  let renderGeneration = 0;
  let activeDraft: SelectionDraft | null = null;
  let currentAnnotations: Annotation[] = [];
  let pageWrappers = new Map<number, HTMLElement>();

  function hidePopover() {
    popover.hidden = true;
    activeDraft = null;
  }

  function renderHighlightsForPage(pageNumber: number) {
    const wrapper = pageWrappers.get(pageNumber);
    if (!wrapper) return;
    const layer = wrapper.querySelector<HTMLElement>('.clean-highlight-layer');
    if (!layer) return;
    layer.replaceChildren();
    for (const item of currentAnnotations) {
      if (item.page !== pageNumber) continue;
      for (const rect of item.rects) {
        const mark = document.createElement('div');
        mark.className = `clean-highlight clean-highlight--${item.color}`;
        mark.style.left = `${rect.x * 100}%`;
        mark.style.top = `${rect.y * 100}%`;
        mark.style.width = `${rect.w * 100}%`;
        mark.style.height = `${rect.h * 100}%`;
        if (item.note) mark.title = item.note;
        layer.append(mark);
      }
    }
  }

  function setAnnotations(annotations: Annotation[]) {
    currentAnnotations = annotations;
    for (const pageNumber of pageWrappers.keys()) renderHighlightsForPage(pageNumber);
  }

  function computeDraftFromSelection(): SelectionDraft | null {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const quote = selection.toString().replace(/\s+/gu, ' ').trim();
    if (!quote) return null;
    const range = selection.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const hostEl = (common instanceof Element ? common : common.parentElement)?.closest<HTMLElement>('[data-clean-page]');
    if (!hostEl || !stage.contains(hostEl)) return null;
    const pageNumber = Number(hostEl.dataset.cleanPage);
    const pageRect = hostEl.getBoundingClientRect();
    if (!pageRect.width || !pageRect.height) return null;
    const rects: HighlightRect[] = [];
    for (const raw of Array.from(range.getClientRects())) {
      if (raw.width < 2 || raw.height < 2) continue;
      const x = Math.max(0, Math.min(1, (raw.left - pageRect.left) / pageRect.width));
      const y = Math.max(0, Math.min(1, (raw.top - pageRect.top) / pageRect.height));
      const right = Math.max(0, Math.min(1, (raw.right - pageRect.left) / pageRect.width));
      const bottom = Math.max(0, Math.min(1, (raw.bottom - pageRect.top) / pageRect.height));
      if (right - x > 0.001 && bottom - y > 0.001) {
        rects.push({ x, y, w: right - x, h: bottom - y });
      }
    }
    if (!rects.length) return null;
    const rangeBox = range.getBoundingClientRect();
    const containerBox = container.getBoundingClientRect();
    return {
      page: pageNumber,
      rects: rects.slice(0, 120),
      quote,
      anchorX: Math.max(16, Math.min(containerBox.width - 240, rangeBox.left - containerBox.left)),
      anchorY: Math.max(12, rangeBox.top - containerBox.top - 52),
    };
  }

  const handleMouseUp = () => {
    const draft = computeDraftFromSelection();
    if (!draft) {
      hidePopover();
      return;
    }
    activeDraft = draft;
    popover.style.left = `${draft.anchorX}px`;
    popover.style.top = `${draft.anchorY}px`;
    popover.hidden = false;
  };
  stage.addEventListener('mouseup', handleMouseUp);
  stage.addEventListener('touchend', handleMouseUp);

  popover.addEventListener('click', event => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('button');
    if (!target || !activeDraft) return;
    const draft = activeDraft;
    if (target.dataset.hlAction === 'copy') {
      void navigator.clipboard?.writeText(draft.quote).catch(() => {});
      window.getSelection()?.removeAllRanges();
      hidePopover();
      return;
    }
    if (target.dataset.hlAction === 'note') {
      const note = window.prompt('添加批注笔记（可留空）：', '') ?? '';
      window.getSelection()?.removeAllRanges();
      hidePopover();
      void onCreateAnnotation(draft, 'gold', note);
      return;
    }
    const color = target.dataset.hlColor as AnnotationColor | undefined;
    if (color) {
      window.getSelection()?.removeAllRanges();
      hidePopover();
      void onCreateAnnotation(draft, color, '');
    }
  });

  async function render(pdf: PDFDocumentProxy, pageNumbers: number[], zoom: number) {
    const token = ++renderGeneration;
    hidePopover();
    stage.replaceChildren();
    pageWrappers.clear();

    const availW = Math.max(320, scroll.clientWidth - 20);
    const availH = Math.max(320, scroll.clientHeight - 16);
    const count = Math.max(1, pageNumbers.length);
    const perPageW = count > 1 ? (availW - 14) / 2 : availW;

    for (const pageNumber of pageNumbers) {
      const page = await pdf.getPage(pageNumber);
      if (token !== renderGeneration) { page.cleanup(); return; }
      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = Math.min(perPageW / baseViewport.width, availH / baseViewport.height);
      const cssScale = Math.max(0.5, fitScale * zoom);
      const viewport = page.getViewport({ scale: cssScale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const renderViewport = page.getViewport({ scale: cssScale * dpr });

      const wrapper = document.createElement('div');
      wrapper.className = 'clean-pdf-page';
      wrapper.dataset.cleanPage = String(pageNumber);
      wrapper.style.width = `${Math.floor(viewport.width)}px`;
      wrapper.style.height = `${Math.floor(viewport.height)}px`;
      wrapper.style.setProperty('--scale-factor', String(cssScale));

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(renderViewport.width));
      canvas.height = Math.max(1, Math.floor(renderViewport.height));
      canvas.style.width = '100%';
      canvas.style.height = '100%';

      const highlightLayer = document.createElement('div');
      highlightLayer.className = 'clean-highlight-layer';

      const textLayerDiv = document.createElement('div');
      textLayerDiv.className = 'clean-text-layer textLayer';

      wrapper.append(canvas, highlightLayer, textLayerDiv);
      stage.append(wrapper);
      pageWrappers.set(pageNumber, wrapper);
      renderHighlightsForPage(pageNumber);

      try {
        await page.render({ canvas, viewport: renderViewport }).promise;
        if (token !== renderGeneration) return;
        const textContent = await page.getTextContent();
        if (token !== renderGeneration) return;
        const textLayer = new TextLayer({
          textContentSource: textContent,
          container: textLayerDiv,
          viewport,
        });
        await textLayer.render();
      } finally {
        page.cleanup();
      }
    }
  }

  function clear() {
    ++renderGeneration;
    hidePopover();
    stage.replaceChildren();
    pageWrappers.clear();
  }

  return {
    render,
    setAnnotations,
    clear,
    dispose() {
      clear();
      stage.removeEventListener('mouseup', handleMouseUp);
      stage.removeEventListener('touchend', handleMouseUp);
      scroll.remove();
      popover.remove();
    },
  };
}
