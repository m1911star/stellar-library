import { LibraryClient } from './library-client';
import type { EpubBookContent, LibraryBook } from './library-contract';

export type EpubTheme = 'night' | 'sepia' | 'paper';

/**
 * Clean reflowable EPUB reader overlay. Shares bookmarks, reading progress, and chapter search
 * with the same local SQLite library backend.
 */
export function createEpubReader({ onClose }: { onClose: () => void }) {
  const client = new LibraryClient();
  const root = document.createElement('section');
  root.id = 'epub-reader';
  root.className = 'epub-reader';
  root.dataset.theme = 'night';
  root.hidden = true;
  root.innerHTML = `
    <header class="epub-header">
      <div class="epub-heading">
        <p class="eyebrow">READING ROOM / EPUB 流式精读</p>
        <h2 id="epub-title"></h2>
        <p id="epub-credit"></p>
      </div>
      <div class="epub-actions">
        <button id="epub-toc-toggle" type="button" aria-expanded="false">章节目录</button>
        <label class="epub-control">字号
          <select id="epub-font-size">
            <option value="16">16px</option>
            <option value="18" selected>18px</option>
            <option value="21">21px</option>
            <option value="24">24px</option>
          </select>
        </label>
        <label class="epub-control">主题
          <select id="epub-theme">
            <option value="night" selected>星夜</option>
            <option value="sepia">羊皮纸</option>
            <option value="paper">日间白</option>
          </select>
        </label>
        <button id="epub-close" type="button">关闭阅读 ×</button>
      </div>
    </header>
    <div class="epub-body">
      <aside id="epub-toc" class="epub-toc" hidden></aside>
      <article id="epub-content" class="epub-content" tabindex="0"></article>
    </div>
    <footer class="epub-footer">
      <button id="epub-prev" type="button">← 上一章</button>
      <span id="epub-progress"></span>
      <button id="epub-next" type="button">下一章 →</button>
      <a id="epub-original" target="_blank" rel="noopener">原始 EPUB ↗</a>
    </footer>`;
  document.querySelector('#app')!.append(root);

  const titleEl = root.querySelector<HTMLElement>('#epub-title')!;
  const creditEl = root.querySelector<HTMLElement>('#epub-credit')!;
  const tocEl = root.querySelector<HTMLElement>('#epub-toc')!;
  const tocToggle = root.querySelector<HTMLButtonElement>('#epub-toc-toggle')!;
  const contentEl = root.querySelector<HTMLElement>('#epub-content')!;
  const progressEl = root.querySelector<HTMLElement>('#epub-progress')!;
  const prevBtn = root.querySelector<HTMLButtonElement>('#epub-prev')!;
  const nextBtn = root.querySelector<HTMLButtonElement>('#epub-next')!;
  const fontSelect = root.querySelector<HTMLSelectElement>('#epub-font-size')!;
  const themeSelect = root.querySelector<HTMLSelectElement>('#epub-theme')!;
  const originalLink = root.querySelector<HTMLAnchorElement>('#epub-original')!;

  let active = false;
  let currentBook: LibraryBook | null = null;
  let content: EpubBookContent | null = null;
  let chapterIndex = 1;
  let generation = 0;
  let returnFocus: HTMLElement | null = null;

  function applyPreferences() {
    const size = localStorage.getItem('stellar-epub:font') || '18';
    const theme = (localStorage.getItem('stellar-epub:theme') as EpubTheme | null) || 'night';
    fontSelect.value = size;
    themeSelect.value = theme;
    root.dataset.theme = theme;
    contentEl.style.fontSize = `${size}px`;
  }

  function renderToc() {
    tocEl.replaceChildren();
    if (!content) return;
    const list = document.createElement('ul');
    list.className = 'epub-toc-list';
    for (const chapter of content.chapters) {
      const item = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = `${chapter.index}. ${chapter.title}`;
      btn.setAttribute('aria-current', String(chapter.index === chapterIndex));
      btn.addEventListener('click', () => showChapter(chapter.index));
      item.append(btn);
      list.append(item);
    }
    tocEl.append(list);
  }

  function showChapter(index: number) {
    if (!content || !currentBook) return;
    const clamped = Math.max(1, Math.min(content.chapters.length, index));
    chapterIndex = clamped;
    const chapter = content.chapters[clamped - 1];
    contentEl.innerHTML = `<header class="epub-chapter-head"><h1>${chapter.title}</h1></header>${chapter.html}`;
    contentEl.scrollTop = 0;
    progressEl.textContent = `第 ${clamped} / ${content.chapters.length} 章 · ${chapter.title}`;
    prevBtn.disabled = clamped <= 1;
    nextBtn.disabled = clamped >= content.chapters.length;
    renderToc();
    void client.saveReadingState(currentBook.id, { page: clamped, layout: 'single', zoom: 1 }).catch(() => {});
  }

  async function open(book: LibraryBook, trigger?: HTMLElement | null, initialChapter?: number) {
    const token = ++generation;
    returnFocus = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    currentBook = book;
    active = true;
    applyPreferences();
    root.hidden = false;
    document.documentElement.dataset.reading = 'true';
    titleEl.textContent = book.title;
    creditEl.textContent = [book.author || '作者未填写', book.collection, `${book.pageCount} 章`].filter(Boolean).join(' · ');
    originalLink.href = book.fileUrl;
    tocEl.hidden = true;
    tocToggle.setAttribute('aria-expanded', 'false');
    contentEl.innerHTML = '<p class="epub-loading">正在加载 EPUB 章节内容…</p>';
    progressEl.textContent = '加载中…';
    prevBtn.disabled = nextBtn.disabled = true;

    try {
      const [loaded, savedState] = await Promise.all([
        client.epubContent(book.id, book.versionId),
        client.readingState(book.id).catch(() => null),
      ]);
      if (!active || token !== generation) return;
      content = loaded;
      const start = initialChapter ?? savedState?.page ?? 1;
      showChapter(start);
      contentEl.focus({ preventScroll: true });
    } catch (error) {
      if (active && token === generation) {
        const message = error instanceof Error ? error.message : 'EPUB 内容加载失败。';
        contentEl.innerHTML = `<p class="epub-loading">${message}</p>`;
      }
    }
  }

  function close() {
    if (!active) return;
    active = false;
    ++generation;
    currentBook = null;
    content = null;
    root.hidden = true;
    delete document.documentElement.dataset.reading;
    returnFocus?.focus({ preventScroll: true });
    returnFocus = null;
    onClose();
  }

  function keydown(event: KeyboardEvent) {
    if (!active) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.target instanceof HTMLElement && event.target.matches('input,select,textarea')) return;
    if (event.key === 'ArrowLeft') { event.preventDefault(); showChapter(chapterIndex - 1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); showChapter(chapterIndex + 1); }
  }

  tocToggle.addEventListener('click', () => {
    tocEl.hidden = !tocEl.hidden;
    tocToggle.setAttribute('aria-expanded', String(!tocEl.hidden));
  });
  prevBtn.addEventListener('click', () => showChapter(chapterIndex - 1));
  nextBtn.addEventListener('click', () => showChapter(chapterIndex + 1));
  root.querySelector('#epub-close')!.addEventListener('click', close);
  fontSelect.addEventListener('change', () => {
    contentEl.style.fontSize = `${fontSelect.value}px`;
    try { localStorage.setItem('stellar-epub:font', fontSelect.value); } catch {}
  });
  themeSelect.addEventListener('change', () => {
    root.dataset.theme = themeSelect.value;
    try { localStorage.setItem('stellar-epub:theme', themeSelect.value); } catch {}
  });

  return {
    open,
    close,
    keydown,
    get active() { return active; },
    dispose() { close(); root.remove(); },
  };
}
