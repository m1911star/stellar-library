import { LibraryClient } from './library-client';
import type { LibraryBook } from './library-contract';
import './library-panel.css';

export function installLibraryPanel({ onRead, onLocate, onOpen, onClose }: {
  onRead: (book: LibraryBook, trigger: HTMLElement, initialPage?: number) => Promise<void>;
  onLocate?: (book: LibraryBook) => void;
  onOpen: () => void;
  onClose: () => void;
}) {
  const client = new LibraryClient();
  const trigger = document.querySelector<HTMLButtonElement>('#library-toggle')!;
  const panel = document.createElement('dialog');
  panel.id = 'library-panel';
  panel.setAttribute('aria-labelledby', 'library-title');
  panel.innerHTML = `
    <header class="library-heading"><div><p>PERSONAL ARCHIVE / LOCAL ONLY</p><h2 id="library-title">我的书库</h2><small>真实藏书独立于虚构展品。支持按书目或跨书全文检索并直达页码。</small></div><button id="library-close" type="button" aria-label="关闭我的书库">×</button></header>
    <form id="library-search-form" class="library-filters"><label>检索<input id="library-query" type="search" placeholder="标题、作者、分类或正文关键词" maxlength="300" /></label><label>范围<select id="library-scope"><option value="catalog">搜书目</option><option value="fulltext">搜正文全文</option></select></label><label>集合<select id="library-collection"><option value="">全部集合</option></select></label><button type="submit">搜索</button><a href="admin.html">导入 / 管理书库 ↗</a></form>
    <p id="library-status" role="status" aria-live="polite"></p>
    <div id="library-results" class="library-results" aria-busy="false"></div>
    <footer class="library-pagination"><button id="library-prev" type="button">上一页</button><span id="library-page"></span><button id="library-next" type="button">下一页</button><button id="library-refresh" type="button">刷新</button></footer>`;
  document.querySelector('#app')!.append(panel);
  const query = panel.querySelector<HTMLInputElement>('#library-query')!;
  const scope = panel.querySelector<HTMLSelectElement>('#library-scope')!;
  const collection = panel.querySelector<HTMLSelectElement>('#library-collection')!;
  const status = panel.querySelector<HTMLElement>('#library-status')!;
  const results = panel.querySelector<HTMLElement>('#library-results')!;
  const pageLabel = panel.querySelector<HTMLElement>('#library-page')!;
  const previous = panel.querySelector<HTMLButtonElement>('#library-prev')!;
  const next = panel.querySelector<HTMLButtonElement>('#library-next')!;
  let page = 1, total = 0, generation = 0, choosing = false, opened = false;
  const pageSize = 24;

  function message(text: string, error = false) {
    status.textContent = text;
    status.dataset.error = String(error);
  }
  function release() {
    if (!opened) return;
    opened = false;
    ++generation;
    choosing = false;
    trigger.setAttribute('aria-expanded', 'false');
    onClose();
    trigger.focus({ preventScroll: true });
  }
  function close() {
    if (!panel.open) return;
    panel.close();
    release();
  }
  panel.addEventListener('close', () => { if (!panel.open) release(); });
  panel.querySelector('#library-close')!.addEventListener('click', close);

  async function choose(id: string, initialPage?: number) {
    if (choosing || !panel.open) return;
    choosing = true;
    const request = ++generation;
    let handedOff = false;
    message('正在取得书目和文档版本…');
    try {
      const book = await client.book(id);
      if (request !== generation || !panel.open) return;
      handedOff = true;
      close();
      await onRead(book, trigger, initialPage);
    } catch (error) {
      if (!handedOff && request !== generation) return;
      if (!panel.open) await open();
      message(error instanceof Error ? error.message : '书籍暂时无法打开。', true);
    } finally { if (request === generation) choosing = false; }
  }

  async function load() {
    const request = ++generation;
    choosing = false;
    results.setAttribute('aria-busy', 'true');
    results.replaceChildren();
    previous.disabled = next.disabled = true;
    const trimmed = query.value.trim();
    if (scope.value === 'fulltext') {
      if (!trimmed) {
        pageLabel.textContent = '全文检索';
        message('请输入要搜索的正文关键词（支持中文短语跨书检索）。');
        results.setAttribute('aria-busy', 'false');
        return;
      }
      message('正在执行跨书全文检索…');
      try {
        const search = await client.searchFullText(trimmed, collection.value);
        if (request !== generation || !panel.open) return;
        for (const hit of search.hits) {
          const card = document.createElement('article');
          card.className = 'library-card';
          card.dataset.bookId = hit.bookId;
          const image = document.createElement('img');
          image.src = hit.coverUrl; image.alt = ''; image.loading = 'lazy'; image.width = 160; image.height = 210;
          const info = document.createElement('div');
          const title = document.createElement('h3'); title.textContent = hit.title;
          const pageBadge = document.createElement('p'); pageBadge.className = 'library-hit-page';
          pageBadge.textContent = `命中第 ${hit.page} 页${hit.author ? ` · ${hit.author}` : ''}`;
          const snippet = document.createElement('small'); snippet.className = 'library-hit-snippet';
          snippet.textContent = hit.snippet;
          const actionRow = document.createElement('div');
          actionRow.className = 'library-card-actions';
          const read = document.createElement('button'); read.type = 'button'; read.textContent = `直达第 ${hit.page} 页`;
          read.addEventListener('click', () => { void choose(hit.bookId, hit.page); });
          actionRow.append(read);
          if (onLocate) {
            const locate = document.createElement('button'); locate.type = 'button'; locate.className = 'library-locate-btn'; locate.textContent = '馆内光带定位';
            locate.addEventListener('click', async () => {
              try {
                const fullBook = await client.book(hit.bookId);
                close();
                onLocate(fullBook);
              } catch {}
            });
            actionRow.append(locate);
          }
          info.append(title, pageBadge, snippet, actionRow); card.append(image, info); results.append(card);
        }
        pageLabel.textContent = `共 ${search.hits.length} 条命中`;
        message(search.hits.length ? `在已上架藏书正文中找到 ${search.hits.length} 处匹配` : '未在已上架藏书正文中找到匹配段落。');
      } catch (error) {
        if (request === generation && panel.open) {
          message(error instanceof Error ? error.message : '全文检索失败，请重试。', true);
          pageLabel.textContent = '—';
        }
      } finally { if (request === generation) results.setAttribute('aria-busy', 'false'); }
      return;
    }
    message('正在读取本地书目…');
    try {
      const response = await client.books({ q: query.value.trim(), collection: collection.value, page, pageSize });
      if (request !== generation || !panel.open) return;
      if (page > 1 && !response.items.length && response.total) { page = Math.ceil(response.total / pageSize); await load(); return; }
      total = response.total;
      const selectedCollection = collection.value;
      const options = [new Option('全部集合', ''), ...response.collections.map(name => new Option(name, name))];
      collection.replaceChildren(...options);
      collection.value = selectedCollection;
      for (const book of response.items) {
        const card = document.createElement('article');
        card.className = 'library-card';
        card.dataset.bookId = book.id;
        const image = document.createElement('img');
        image.src = book.coverUrl; image.alt = ''; image.loading = 'lazy'; image.width = 160; image.height = 210;
        const info = document.createElement('div');
        const title = document.createElement('h3'); title.textContent = book.title;
        const author = document.createElement('p'); author.textContent = book.author || '作者未填写';
        const detail = document.createElement('small'); detail.textContent = [book.collection, book.category, `${book.pageCount} 页`].filter(Boolean).join(' · ');
        const actionRow = document.createElement('div');
        actionRow.className = 'library-card-actions';
        const read = document.createElement('button'); read.type = 'button'; read.textContent = '开始阅读';
        read.addEventListener('click', () => { void choose(book.id); });
        actionRow.append(read);
        if (onLocate) {
          const locate = document.createElement('button'); locate.type = 'button'; locate.className = 'library-locate-btn'; locate.textContent = '光带寻书';
          locate.addEventListener('click', () => { close(); onLocate(book); });
          actionRow.append(locate);
        }
        info.append(title, author, detail, actionRow); card.append(image, info); results.append(card);
      }
      const pages = Math.max(1, Math.ceil(total / pageSize));
      pageLabel.textContent = `${page} / ${pages}`;
      previous.disabled = page <= 1; next.disabled = page >= pages;
      message(total ? `${total} 本藏书 · 每页最多 ${pageSize} 本` : query.value || collection.value ? '没有匹配的已上架书籍。' : '书库还没有已上架的书。前往“导入 / 管理书库”，导入 PDF 并上架。');
    } catch (error) {
      if (request === generation && panel.open) {
        message(error instanceof Error ? error.message : '书库请求失败，请重试。', true);
        pageLabel.textContent = '—';
      }
    } finally { if (request === generation) results.setAttribute('aria-busy', 'false'); }
  }

  async function open() {
    if (!panel.open) {
      onOpen();
      panel.showModal();
      opened = true;
      trigger.setAttribute('aria-expanded', 'true');
    }
    await load();
    if (panel.open) query.focus({ preventScroll: true });
  }
  panel.querySelector('#library-search-form')!.addEventListener('submit', event => { event.preventDefault(); page = 1; void load(); });
  scope.addEventListener('change', () => { page = 1; void load(); });
  collection.addEventListener('change', () => { page = 1; void load(); });
  previous.addEventListener('click', () => { --page; void load(); });
  next.addEventListener('click', () => { ++page; void load(); });
  panel.querySelector('#library-refresh')!.addEventListener('click', () => { void load(); });

  return {
    open, close,
    async preview(id: string) { await open(); if (panel.open) await choose(id); },
    get active() { return panel.open; },
  };
}
