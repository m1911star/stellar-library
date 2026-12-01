import { LibraryClient } from './library-client';
import type { BookPage, BookUpdate, ImportJob, ImportPage, ImportStatus, LibraryBook } from './library-contract';

const client = new LibraryClient();

function element<T extends HTMLElement>(id: string): T {
  const value = document.getElementById(id);
  if (!value) throw new Error(`缺少管理页面元素：#${id}`);
  return value as T;
}

const dom = {
  dataDirectory: element<HTMLElement>('data-directory'),
  uploadLimit: element<HTMLElement>('upload-limit'),
  storageSummary: element<HTMLElement>('storage-summary'),
  exportAllNotes: element<HTMLButtonElement>('export-all-notes'),
  cleanupStorage: element<HTMLButtonElement>('cleanup-storage'),
  globalDropOverlay: element<HTMLElement>('global-drop-overlay'),
  connectionStatus: element<HTMLElement>('connection-status'),
  connectionHelp: element<HTMLElement>('connection-help'),
  retryConnection: element<HTMLButtonElement>('retry-connection'),
  importForm: element<HTMLFormElement>('import-form'),
  importFieldset: element<HTMLFieldSetElement>('import-fieldset'),
  dropZone: element<HTMLLabelElement>('drop-zone'),
  importFiles: element<HTMLInputElement>('import-files'),
  importFeedback: element<HTMLElement>('import-feedback'),
  importBatchList: element<HTMLOListElement>('import-batch-list'),
  bookSearchForm: element<HTMLFormElement>('book-search-form'),
  bookQuery: element<HTMLInputElement>('book-query'),
  collectionFilter: element<HTMLSelectElement>('collection-filter'),
  publishedFilter: element<HTMLSelectElement>('published-filter'),
  searchBooks: element<HTMLButtonElement>('search-books'),
  booksFeedback: element<HTMLElement>('books-feedback'),
  booksTotal: element<HTMLElement>('books-total'),
  batchBar: element<HTMLElement>('batch-bar'),
  batchCount: element<HTMLElement>('batch-count'),
  batchCollection: element<HTMLInputElement>('batch-collection'),
  batchApplyCollection: element<HTMLButtonElement>('batch-apply-collection'),
  batchPublish: element<HTMLButtonElement>('batch-publish'),
  batchUnpublish: element<HTMLButtonElement>('batch-unpublish'),
  batchClear: element<HTMLButtonElement>('batch-clear'),
  bookList: element<HTMLElement>('book-list'),
  booksPrev: element<HTMLButtonElement>('books-prev'),
  booksNext: element<HTMLButtonElement>('books-next'),
  booksPage: element<HTMLElement>('books-page'),
  editorEmpty: element<HTMLElement>('editor-empty'),
  editorContent: element<HTMLElement>('editor-content'),
  editorState: element<HTMLElement>('editor-state'),
  editorForm: element<HTMLFormElement>('editor-form'),
  editorFieldset: element<HTMLFieldSetElement>('editor-fieldset'),
  editTitle: element<HTMLInputElement>('edit-title'),
  editAuthor: element<HTMLInputElement>('edit-author'),
  editLanguage: element<HTMLInputElement>('edit-language'),
  editCategory: element<HTMLInputElement>('edit-category'),
  editCollection: element<HTMLInputElement>('edit-collection'),
  collectionOptions: element<HTMLDataListElement>('collection-options'),
  editDescription: element<HTMLTextAreaElement>('edit-description'),
  editSourceUrl: element<HTMLInputElement>('edit-source-url'),
  editLicense: element<HTMLInputElement>('edit-license'),
  togglePublished: element<HTMLButtonElement>('toggle-published'),
  deleteBook: element<HTMLButtonElement>('delete-book'),
  exportBookNotes: element<HTMLButtonElement>('export-book-notes'),
  previewBook: element<HTMLAnchorElement>('preview-book'),
  editorFeedback: element<HTMLElement>('editor-feedback'),
  detailFilename: element<HTMLElement>('detail-filename'),
  detailBytes: element<HTMLElement>('detail-bytes'),
  detailPages: element<HTMLElement>('detail-pages'),
  detailVersion: element<HTMLElement>('detail-version'),
  detailHash: element<HTMLElement>('detail-hash'),
  versionForm: element<HTMLFormElement>('version-form'),
  versionFieldset: element<HTMLFieldSetElement>('version-fieldset'),
  versionFile: element<HTMLInputElement>('version-file'),
  versionFeedback: element<HTMLElement>('version-feedback'),
  refreshImports: element<HTMLButtonElement>('refresh-imports'),
  tasksFeedback: element<HTMLElement>('tasks-feedback'),
  importList: element<HTMLElement>('import-list'),
  importsPrev: element<HTMLButtonElement>('imports-prev'),
  importsNext: element<HTMLButtonElement>('imports-next'),
  importsPage: element<HTMLElement>('imports-page'),
};

const BOOK_PAGE_SIZE = 12;
const IMPORT_PAGE_SIZE = 12;
const POLL_DELAY_MS = 1_000;

let connected = false;
let selectedBook: LibraryBook | null = null;
let currentBookPage: BookPage | null = null;
let currentImportPage: ImportPage | null = null;
let bookPageNumber = 1;
let importPageNumber = 1;
let batchUploading = false;
let editorBusy = false;
let editorDirty = false;
let booksRequestSequence = 0;
let selectionRequestSequence = 0;
let connectionRequestSequence = 0;
let importsRequestSequence = 0;
let importsRefreshInFlight = false;
let importsRefreshQueued = false;
let pollTimer: number | undefined;
const pendingJobs = new Map<string, ImportJob>();
const pendingBookRefreshIds = new Set<string>();
const checkedBookIds = new Set<string>();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '发生未知错误。';
}

function setFeedback(target: HTMLElement, message: string, tone?: 'error' | 'success'): void {
  target.textContent = message;
  if (tone) target.dataset.tone = tone;
  else delete target.dataset.tone;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KiB', 'MiB', 'GiB'];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${unit}`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function clearChildren(node: HTMLElement): void {
  while (node.firstChild) node.firstChild.remove();
}

function updateInteractiveState(): void {
  dom.importFieldset.disabled = !connected || batchUploading;
  dom.searchBooks.disabled = !connected;
  dom.bookQuery.disabled = !connected;
  dom.collectionFilter.disabled = !connected;
  dom.publishedFilter.disabled = !connected;
  dom.editorFieldset.disabled = !connected || !selectedBook || editorBusy;
  dom.versionFieldset.disabled = !connected || !selectedBook || editorBusy;
  dom.refreshImports.disabled = !connected || importsRefreshInFlight;
  dom.exportAllNotes.disabled = !connected;
  dom.cleanupStorage.disabled = !connected || batchUploading || editorBusy;
  const bookPageCount = currentBookPage ? Math.max(1, Math.ceil(currentBookPage.total / currentBookPage.pageSize)) : 0;
  dom.booksPrev.disabled = !connected || editorBusy || !currentBookPage || currentBookPage.page <= 1;
  dom.booksNext.disabled = !connected || editorBusy || !currentBookPage || currentBookPage.page >= bookPageCount;
  const importPageCount = currentImportPage ? Math.max(1, Math.ceil(currentImportPage.total / currentImportPage.pageSize)) : 0;
  dom.importsPrev.disabled = !connected || importsRefreshInFlight || !currentImportPage || currentImportPage.page <= 1;
  dom.importsNext.disabled = !connected || importsRefreshInFlight || !currentImportPage || currentImportPage.page >= importPageCount;
  dom.bookList.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
    button.disabled = !connected || editorBusy;
  });
  dom.importList.querySelectorAll<HTMLButtonElement>('[data-book-target]').forEach(button => {
    button.disabled = !connected || editorBusy;
  });
}

function setConnected(value: boolean): void {
  connected = value;
  updateInteractiveState();
}

function renderCollections(collections: string[]): void {
  const selected = dom.collectionFilter.value;
  clearChildren(dom.collectionFilter);
  const all = document.createElement('option');
  all.value = '';
  all.textContent = '全部集合';
  dom.collectionFilter.append(all);

  const unique = [...new Set(collections.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if (selected && !unique.includes(selected)) unique.unshift(selected);
  for (const collection of unique) {
    const option = document.createElement('option');
    option.value = collection;
    option.textContent = collection;
    dom.collectionFilter.append(option);
  }
  dom.collectionFilter.value = selected;

  clearChildren(dom.collectionOptions);
  for (const collection of unique) {
    const option = document.createElement('option');
    option.value = collection;
    dom.collectionOptions.append(option);
  }
}

function syncBatchBar(): void {
  dom.batchBar.hidden = checkedBookIds.size === 0;
  dom.batchCount.textContent = `已选 ${checkedBookIds.size} 本`;
  const disabled = !connected || editorBusy || checkedBookIds.size === 0;
  dom.batchCollection.disabled = disabled;
  dom.batchApplyCollection.disabled = disabled;
  dom.batchPublish.disabled = disabled;
  dom.batchUnpublish.disabled = disabled;
  dom.batchClear.disabled = disabled;
}

function renderBookList(page: BookPage): void {
  clearChildren(dom.bookList);
  dom.booksTotal.textContent = `${page.total} 本`;
  const pageCount = Math.max(1, Math.ceil(page.total / page.pageSize));
  dom.booksPage.textContent = `第 ${page.page} / ${pageCount} 页`;
  dom.booksPrev.disabled = !connected || editorBusy || page.page <= 1;
  dom.booksNext.disabled = !connected || editorBusy || page.page >= pageCount;

  if (page.items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-list';
    empty.textContent = '没有符合筛选条件的书。';
    dom.bookList.append(empty);
    syncBatchBar();
    return;
  }

  for (const book of page.items) {
    const card = document.createElement('article');
    card.className = 'book-card';
    card.dataset.bookId = book.id;
    card.setAttribute('aria-current', String(selectedBook?.id === book.id));

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'book-card-check';
    checkbox.checked = checkedBookIds.has(book.id);
    checkbox.setAttribute('aria-label', `选择《${book.title || book.filename}》`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) checkedBookIds.add(book.id);
      else checkedBookIds.delete(book.id);
      syncBatchBar();
    });

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'book-card-button';
    button.disabled = editorBusy;

    const cover = document.createElement('img');
    cover.className = 'book-card-cover';
    cover.src = book.coverUrl;
    cover.alt = '';
    cover.loading = 'lazy';
    cover.width = 210;
    cover.height = 280;

    const meta = document.createElement('div');
    meta.className = 'book-card-meta';
    const head = document.createElement('div');
    head.className = 'book-card-head';
    const title = document.createElement('strong');
    title.textContent = book.title || book.filename;
    const status = document.createElement('span');
    status.className = 'book-status';
    status.textContent = book.published ? '已上架' : '草稿';
    head.append(title, status);

    const details = document.createElement('small');
    details.textContent = [book.author || '未填作者', book.collection, `${book.pageCount} 页`].filter(Boolean).join(' · ');
    meta.append(head, details);
    button.append(cover, meta);
    button.addEventListener('click', () => {
      if (!editorBusy) void selectBook(book.id);
    });

    card.append(checkbox, button);
    dom.bookList.append(card);
  }
  syncBatchBar();
}

async function loadBooks(): Promise<void> {
  if (!connected) return;
  const requestSequence = ++booksRequestSequence;
  setFeedback(dom.booksFeedback, '正在读取书目…');
  try {
    const page = await client.books({
      q: dom.bookQuery.value.trim(),
      collection: dom.collectionFilter.value,
      published: dom.publishedFilter.value as 'true' | 'false' | 'all',
      page: bookPageNumber,
      pageSize: BOOK_PAGE_SIZE,
    });
    if (requestSequence !== booksRequestSequence) return;
    currentBookPage = page;
    bookPageNumber = page.page;
    renderCollections(page.collections);
    renderBookList(page);
    setFeedback(dom.booksFeedback, page.total === 0 ? '当前筛选没有结果。' : '');
  } catch (error) {
    if (requestSequence !== booksRequestSequence) return;
    setFeedback(dom.booksFeedback, errorMessage(error), 'error');
  } finally {
    if (requestSequence === booksRequestSequence) updateInteractiveState();
  }
}

function fillBookFileState(book: LibraryBook): void {
  dom.editorState.textContent = book.published ? '已上架' : '草稿';
  dom.togglePublished.textContent = book.published ? '保存并下架' : '保存并上架';
  dom.previewBook.href = `./?book=${encodeURIComponent(book.id)}`;
  dom.previewBook.textContent = book.published ? '查看书籍' : '预览草稿';
  dom.detailFilename.textContent = book.filename;
  dom.detailBytes.textContent = formatBytes(book.bytes);
  dom.detailPages.textContent = String(book.pageCount);
  dom.detailVersion.textContent = book.versionId;
  dom.detailHash.textContent = book.sha256;
}

function fillEditor(book: LibraryBook): void {
  dom.editorEmpty.hidden = true;
  dom.editorContent.hidden = false;
  editorDirty = false;
  fillBookFileState(book);
  dom.editTitle.value = book.title;
  dom.editAuthor.value = book.author;
  dom.editLanguage.value = book.language;
  dom.editCategory.value = book.category;
  dom.editCollection.value = book.collection;
  dom.editDescription.value = book.description;
  dom.editSourceUrl.value = book.sourceUrl;
  dom.editLicense.value = book.license;
  dom.bookList.querySelectorAll<HTMLElement>('.book-card').forEach(card => {
    card.setAttribute('aria-current', String(card.dataset.bookId === book.id));
  });
  updateInteractiveState();
}

async function selectBook(id: string): Promise<void> {
  if (!connected || editorBusy) return;
  if (editorDirty && !window.confirm('当前书籍有未保存的修改。重新读取书籍会放弃这些修改，是否继续？')) return;
  const requestSequence = ++selectionRequestSequence;
  setFeedback(dom.editorFeedback, '正在读取书籍…');
  try {
    const book = await client.book(id);
    if (requestSequence !== selectionRequestSequence) return;
    selectedBook = book;
    fillEditor(book);
    setFeedback(dom.editorFeedback, '');
  } catch (error) {
    if (requestSequence !== selectionRequestSequence) return;
    setFeedback(dom.editorFeedback, errorMessage(error), 'error');
  }
}

async function refreshSelectedAfterProcessing(bookId: string): Promise<void> {
  if (selectedBook?.id !== bookId) return;
  if (editorBusy) {
    pendingBookRefreshIds.add(bookId);
    return;
  }
  const requestSequence = ++selectionRequestSequence;
  try {
    const book = await client.book(bookId);
    if (requestSequence !== selectionRequestSequence || selectedBook?.id !== bookId) return;
    selectedBook = book;
    if (editorDirty) fillBookFileState(book); else fillEditor(book);
    setFeedback(dom.versionFeedback, '新版本已处理完成，当前文件信息已更新。', 'success');
  } catch (error) {
    if (requestSequence === selectionRequestSequence && selectedBook?.id === bookId) {
      setFeedback(dom.versionFeedback, `无法刷新新版本信息：${errorMessage(error)}`, 'error');
    }
  }
}

function editorPatch(): BookUpdate {
  return {
    title: dom.editTitle.value,
    author: dom.editAuthor.value,
    language: dom.editLanguage.value,
    category: dom.editCategory.value,
    collection: dom.editCollection.value,
    description: dom.editDescription.value,
    sourceUrl: dom.editSourceUrl.value,
    license: dom.editLicense.value,
  };
}

function setEditorBusy(value: boolean): void {
  editorBusy = value;
  if (value) ++selectionRequestSequence;
  updateInteractiveState();
  if (currentBookPage) renderBookList(currentBookPage);
  if (!value && selectedBook && pendingBookRefreshIds.delete(selectedBook.id)) {
    void refreshSelectedAfterProcessing(selectedBook.id);
  }
}

async function saveMetadata(): Promise<void> {
  if (!selectedBook || editorBusy) return;
  const bookId = selectedBook.id;
  setEditorBusy(true);
  setFeedback(dom.editorFeedback, '正在保存元数据…');
  try {
    const book = await client.updateBook(bookId, editorPatch());
    if (selectedBook?.id !== bookId) return;
    selectedBook = book;
    fillEditor(book);
    setFeedback(dom.editorFeedback, '元数据已保存。', 'success');
    await loadBooks();
  } catch (error) {
    setFeedback(dom.editorFeedback, errorMessage(error), 'error');
  } finally {
    setEditorBusy(false);
  }
}

async function togglePublished(): Promise<void> {
  if (!selectedBook || editorBusy) return;
  if (!dom.editorForm.reportValidity()) return;
  const bookId = selectedBook.id;
  const publish = !selectedBook.published;
  setEditorBusy(true);
  setFeedback(dom.editorFeedback, publish ? '正在上架…' : '正在下架…');
  try {
    const book = await client.updateBook(bookId, { ...editorPatch(), published: publish });
    if (selectedBook?.id !== bookId) return;
    selectedBook = book;
    fillEditor(book);
    setFeedback(dom.editorFeedback, publish ? '元数据已保存，并已上架到本机阅读目录。' : '元数据已保存，并已从本机阅读目录下架。', 'success');
    await loadBooks();
  } catch (error) {
    setFeedback(dom.editorFeedback, errorMessage(error), 'error');
  } finally {
    setEditorBusy(false);
  }
}

const statusLabels: Record<ImportStatus, string> = {
  uploading: '上传中',
  queued: '排队中',
  processing: '处理中',
  ready: '已就绪',
  failed: '失败',
  duplicate: '重复文件',
};

function createBatchItem(file: File): { item: HTMLLIElement; progress: HTMLProgressElement; status: HTMLElement; error: HTMLElement } {
  const item = document.createElement('li');
  item.className = 'batch-item';
  const line = document.createElement('div');
  line.className = 'batch-line';
  const name = document.createElement('strong');
  name.textContent = file.name;
  const status = document.createElement('span');
  status.textContent = '等待上传';
  line.append(name, status);
  const progress = document.createElement('progress');
  progress.max = 1;
  progress.value = 0;
  progress.setAttribute('aria-label', `${file.name} 上传进度`);
  const error = document.createElement('p');
  error.hidden = true;
  item.append(line, progress, error);
  dom.importBatchList.append(item);
  return { item, progress, status, error };
}

async function uploadBatch(files: File[]): Promise<void> {
  batchUploading = true;
  updateInteractiveState();
  clearChildren(dom.importBatchList);
  const rows = files.map(createBatchItem);
  let succeeded = 0;
  setFeedback(dom.importFeedback, `准备上传 ${files.length} 个文件…`);

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const row = rows[index];
    row.status.textContent = '创建任务…';
    try {
      const job = await client.createImport({ filename: file.name, bytes: file.size });
      pendingJobs.set(job.id, job);
      row.status.textContent = '上传 0%';
      const result = await client.upload(job.id, file, fraction => {
        row.progress.value = fraction;
        row.status.textContent = `上传 ${Math.round(fraction * 100)}%`;
      });
      inspectJobTransitions([result]);
      row.progress.value = 1;
      row.status.textContent = result.status === 'duplicate' ? '重复文件，已找到现有书籍' : '已上传，后台处理中';
      succeeded += 1;
    } catch (error) {
      row.status.textContent = '上传失败';
      row.error.hidden = false;
      row.error.textContent = errorMessage(error);
    }
  }

  batchUploading = false;
  dom.importFiles.value = '';
  updateInteractiveState();
  setFeedback(
    dom.importFeedback,
    succeeded === files.length
      ? `${succeeded} 个文件均已上传；后台处理结果见任务列表，可以继续操作。`
      : `已上传 ${succeeded} / ${files.length} 个文件。失败项可查看各自原因。`,
    succeeded === files.length ? 'success' : 'error',
  );
  importPageNumber = 1;
  await refreshImports();
}

async function uploadVersion(file: File): Promise<void> {
  if (!selectedBook || editorBusy) return;
  const bookId = selectedBook.id;
  setEditorBusy(true);
  setFeedback(dom.versionFeedback, '正在创建新版本任务…');
  try {
    const job = await client.createImport({ filename: file.name, bytes: file.size, bookId });
    pendingJobs.set(job.id, job);
    const result = await client.upload(job.id, file, fraction => {
      setFeedback(dom.versionFeedback, `正在上传新版本… ${Math.round(fraction * 100)}%`);
    });
    dom.versionFile.value = '';
    inspectJobTransitions([result]);
    if (result.status === 'duplicate') {
      setFeedback(dom.versionFeedback, '文件与已有内容重复，旧版本保持不变。可在任务列表打开已有书籍。', 'success');
    } else {
      setFeedback(dom.versionFeedback, '新版本已上传，正在后台处理；完成前旧版本仍可正常阅读。', 'success');
    }
    importPageNumber = 1;
    await refreshImports();
  } catch (error) {
    setFeedback(dom.versionFeedback, `${errorMessage(error)} 旧版本未受影响。`, 'error');
  } finally {
    setEditorBusy(false);
  }
}

function scheduleImportPoll(): void {
  if (pollTimer !== undefined) window.clearTimeout(pollTimer);
  pollTimer = undefined;
  if (document.visibilityState !== 'visible' || pendingJobs.size === 0 || !connected) return;
  pollTimer = window.setTimeout(() => {
    pollTimer = undefined;
    void refreshImports();
  }, POLL_DELAY_MS);
}

function inspectJobTransitions(items: ImportJob[]): void {
  let readyTransition = false;
  const refreshBookIds = new Set<string>();
  for (const job of items) {
    const tracked = pendingJobs.has(job.id);
    if (job.status === 'uploading' || job.status === 'queued' || job.status === 'processing') {
      pendingJobs.set(job.id, job);
      continue;
    }
    pendingJobs.delete(job.id);
    if (tracked && job.status === 'ready' && job.bookId) {
      readyTransition = true;
      refreshBookIds.add(job.bookId);
    }
    if (tracked && job.status === 'failed' && job.bookId && selectedBook?.id === job.bookId) {
      setFeedback(dom.versionFeedback, `新版本处理失败：${job.error ?? '未知错误'}。旧版本保持不变。`, 'error');
    }
  }
  if (readyTransition) void loadBooks();
  for (const bookId of refreshBookIds) void refreshSelectedAfterProcessing(bookId);
}

function taskAction(label: string, handler: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', () => handler(button));
  return button;
}

function renderImportList(page: ImportPage): void {
  clearChildren(dom.importList);
  const pageCount = Math.max(1, Math.ceil(page.total / page.pageSize));
  dom.importsPage.textContent = `第 ${page.page} / ${pageCount} 页`;
  dom.importsPrev.disabled = !connected || page.page <= 1;
  dom.importsNext.disabled = !connected || page.page >= pageCount;

  if (page.items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-list';
    empty.textContent = '还没有导入任务。';
    dom.importList.append(empty);
    return;
  }

  for (const job of page.items) {
    const article = document.createElement('article');
    article.className = 'task';
    article.dataset.status = job.status;

    const head = document.createElement('div');
    head.className = 'task-head';
    const filename = document.createElement('strong');
    filename.textContent = job.filename;
    const status = document.createElement('span');
    status.className = 'task-status';
    status.textContent = statusLabels[job.status];
    head.append(filename, status);

    const meta = document.createElement('p');
    meta.className = 'task-meta';
    meta.textContent = `${formatBytes(job.bytes)} · 更新于 ${formatDate(job.updatedAt)}`;
    article.append(head, meta);

    if (job.error) {
      const reason = document.createElement('p');
      reason.className = 'task-error';
      reason.textContent = `原因：${job.error}`;
      article.append(reason);
    }

    const actions = document.createElement('div');
    actions.className = 'task-actions';
    if (job.status === 'failed' && job.canRetry) {
      const retry = taskAction('重试任务', button => void retryImport(job, button));
      actions.append(retry);
    }
    const targetBookId = job.status === 'duplicate' ? job.duplicateBookId : job.bookId;
    if (targetBookId) {
      const openBook = taskAction(job.status === 'duplicate' ? '打开已有书籍' : '打开书籍', () => void selectBook(targetBookId));
      openBook.dataset.bookTarget = targetBookId;
      openBook.disabled = editorBusy;
      actions.append(openBook);
    }
    if (actions.childElementCount > 0) article.append(actions);
    dom.importList.append(article);
  }
}

async function retryImport(job: ImportJob, button: HTMLButtonElement): Promise<void> {
  if (job.status !== 'failed' || !job.canRetry) return;
  button.disabled = true;
  setFeedback(dom.tasksFeedback, `正在重试 ${job.filename}…`);
  try {
    const queued = await client.retry(job.id);
    pendingJobs.set(job.id, queued);
    setFeedback(dom.tasksFeedback, '重试任务已进入队列。', 'success');
    await refreshImports();
  } catch (error) {
    setFeedback(dom.tasksFeedback, errorMessage(error), 'error');
    button.disabled = false;
  }
}

async function refreshImports(): Promise<void> {
  if (!connected || document.visibilityState === 'hidden') return;
  const requestSequence = ++importsRequestSequence;
  if (importsRefreshInFlight) {
    importsRefreshQueued = true;
    return;
  }

  importsRefreshInFlight = true;
  updateInteractiveState();
  const requestedPage = importPageNumber;
  try {
    const page = await client.imports(requestedPage, IMPORT_PAGE_SIZE);
    const visibleIds = new Set(page.items.map(job => job.id));
    const otherJobs = await Promise.all([...pendingJobs.keys()].filter(id => !visibleIds.has(id)).map(id => client.importJob(id)));
    if (requestSequence !== importsRequestSequence || requestedPage !== importPageNumber) return;
    currentImportPage = page;
    importPageNumber = page.page;
    inspectJobTransitions([...page.items, ...otherJobs]);
    renderImportList(page);
    setFeedback(dom.tasksFeedback, pendingJobs.size ? '后台处理中；页面可见时持续跟踪待完成任务（含其他页）。' : '');
  } catch (error) {
    if (requestSequence === importsRequestSequence) setFeedback(dom.tasksFeedback, errorMessage(error), 'error');
  } finally {
    importsRefreshInFlight = false;
    updateInteractiveState();
    if (importsRefreshQueued) {
      importsRefreshQueued = false;
      void refreshImports();
    } else {
      scheduleImportPoll();
    }
  }
}

async function refreshStorageSummary(): Promise<void> {
  try {
    const summary = await client.storageSummary();
    const reclaimText = summary.reclaimableBytes > 0
      ? `可回收 ${formatBytes(summary.reclaimableBytes)}（历史版本 ${summary.historicalVersionCount} · 失败/重复任务 ${summary.failedImportCount}）`
      : `无冗余文件（历史版本 ${summary.historicalVersionCount} · 失败/重复任务 ${summary.failedImportCount}）`;
    dom.storageSummary.textContent = `总计 ${formatBytes(summary.totalStoredBytes)} · ${reclaimText}`;
  } catch {
    dom.storageSummary.textContent = '—';
  }
}

function triggerMarkdownDownload(filename: string, md: string): void {
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function connect(): Promise<void> {
  const requestSequence = ++connectionRequestSequence;
  dom.connectionHelp.hidden = true;
  setFeedback(dom.connectionStatus, '正在连接本机书库服务…');
  setConnected(false);
  try {
    const info = await client.info();
    if (requestSequence !== connectionRequestSequence) return;
    dom.dataDirectory.textContent = info.dataDirectory;
    dom.uploadLimit.textContent = formatBytes(info.maxUploadBytes);
    setConnected(true);
    setFeedback(dom.connectionStatus, '已连接。本页面只管理当前电脑上的私有书库。', 'success');
    await Promise.all([loadBooks(), refreshImports(), refreshStorageSummary()]);
  } catch (error) {
    if (requestSequence !== connectionRequestSequence) return;
    setConnected(false);
    dom.dataDirectory.textContent = '未连接';
    dom.uploadLimit.textContent = '—';
    dom.storageSummary.textContent = '—';
    setFeedback(dom.connectionStatus, errorMessage(error), 'error');
    dom.connectionHelp.hidden = false;
  }
}

dom.retryConnection.addEventListener('click', () => void connect());
dom.bookSearchForm.addEventListener('submit', event => {
  event.preventDefault();
  bookPageNumber = 1;
  void loadBooks();
});
dom.booksPrev.addEventListener('click', () => {
  if (bookPageNumber <= 1 || editorBusy) return;
  bookPageNumber -= 1;
  void loadBooks();
});
dom.booksNext.addEventListener('click', () => {
  if (editorBusy) return;
  bookPageNumber += 1;
  void loadBooks();
});
dom.editorForm.addEventListener('input', () => { editorDirty = true; });
dom.editorForm.addEventListener('submit', event => {
  event.preventDefault();
  void saveMetadata();
});
dom.togglePublished.addEventListener('click', () => void togglePublished());
dom.exportAllNotes.addEventListener('click', async () => {
  if (!connected) return;
  try {
    const md = await client.exportNotesMarkdown();
    triggerMarkdownDownload('stellar-library-notes.md', md);
    setFeedback(dom.connectionStatus, '已导出全库书签与划线笔记（Markdown）。', 'success');
  } catch (error) {
    setFeedback(dom.connectionStatus, errorMessage(error), 'error');
  }
});
dom.exportBookNotes.addEventListener('click', async () => {
  if (!connected || !selectedBook) return;
  try {
    const md = await client.exportNotesMarkdown(selectedBook.id);
    const safe = selectedBook.title.replace(/[\\/:*?"<>|]+/gu, '_');
    triggerMarkdownDownload(`${safe}-notes.md`, md);
    setFeedback(dom.editorFeedback, `已导出《${selectedBook.title}》的书签与笔记（Markdown）。`, 'success');
  } catch (error) {
    setFeedback(dom.editorFeedback, errorMessage(error), 'error');
  }
});
dom.cleanupStorage.addEventListener('click', async () => {
  if (!connected || batchUploading || editorBusy) return;
  if (!window.confirm('将清理旧替换版本的历史原件、失败/重复导入记录及孤立派生目录（当前书目与在用版本不受影响）。确定继续？')) return;
  editorBusy = true;
  updateInteractiveState();
  setFeedback(dom.connectionStatus, '正在扫描并回收冗余存储空间…');
  try {
    const result = await client.cleanupStorage();
    await Promise.all([refreshStorageSummary(), refreshImports()]);
    setFeedback(
      dom.connectionStatus,
      `清理完成：回收 ${formatBytes(result.reclaimedBytes)}（清理历史版本 ${result.removedVersions}、失败/重复任务 ${result.removedImports}、孤立目录 ${result.removedObjectDirs}）。`,
      'success',
    );
  } catch (error) {
    setFeedback(dom.connectionStatus, errorMessage(error), 'error');
  } finally {
    editorBusy = false;
    updateInteractiveState();
  }
});
dom.deleteBook.addEventListener('click', async () => {
  if (!connected || !selectedBook || editorBusy) return;
  const target = selectedBook;
  if (!window.confirm(`确定彻底删除《${target.title}》及其本地版本文件吗？此操作无法撤销。`)) return;
  editorBusy = true;
  updateInteractiveState();
  setFeedback(dom.editorFeedback, '正在删除书籍…');
  try {
    await client.deleteBook(target.id);
    checkedBookIds.delete(target.id);
    selectedBook = null;
    editorDirty = false;
    dom.editorContent.hidden = true;
    dom.editorEmpty.hidden = false;
    dom.editorState.textContent = '未选择';
    setFeedback(dom.booksFeedback, `已删除《${target.title}》。`, 'success');
    await loadBooks();
  } catch (error) {
    setFeedback(dom.editorFeedback, errorMessage(error), 'error');
  } finally {
    editorBusy = false;
    updateInteractiveState();
    syncBatchBar();
  }
});
async function applyBatch(patch: { collection?: string; published?: boolean }): Promise<void> {
  const ids = [...checkedBookIds];
  if (!connected || editorBusy || ids.length === 0) return;
  editorBusy = true;
  updateInteractiveState();
  syncBatchBar();
  setFeedback(dom.booksFeedback, `正在批量更新 ${ids.length} 本书…`);
  try {
    const result = await client.batchUpdateBooks({ ids, ...patch });
    checkedBookIds.clear();
    if (selectedBook && ids.includes(selectedBook.id)) {
      selectedBook = await client.book(selectedBook.id);
      fillEditor(selectedBook);
    }
    await loadBooks();
    setFeedback(dom.booksFeedback, `已批量更新 ${result.updated} 本书。`, 'success');
  } catch (error) {
    setFeedback(dom.booksFeedback, errorMessage(error), 'error');
  } finally {
    editorBusy = false;
    updateInteractiveState();
    syncBatchBar();
  }
}
dom.batchApplyCollection.addEventListener('click', () => {
  void applyBatch({ collection: dom.batchCollection.value.trim() });
});
dom.batchPublish.addEventListener('click', () => { void applyBatch({ published: true }); });
dom.batchUnpublish.addEventListener('click', () => { void applyBatch({ published: false }); });
dom.batchClear.addEventListener('click', () => {
  checkedBookIds.clear();
  dom.bookList.querySelectorAll<HTMLInputElement>('.book-card-check').forEach(box => { box.checked = false; });
  syncBatchBar();
});
for (const eventName of ['dragenter', 'dragover']) {
  dom.dropZone.addEventListener(eventName, event => {
    event.preventDefault();
    if (!connected || batchUploading) return;
    dom.dropZone.dataset.dragover = 'true';
  });
}
for (const eventName of ['dragleave', 'drop']) {
  dom.dropZone.addEventListener(eventName, event => {
    event.preventDefault();
    delete dom.dropZone.dataset.dragover;
  });
}
dom.dropZone.addEventListener('drop', event => {
  if (!connected || batchUploading) return;
  const dropped = Array.from(event.dataTransfer?.files ?? []).filter(file => {
    const lower = file.name.toLowerCase();
    return file.type === 'application/pdf' || file.type === 'application/epub+zip' || lower.endsWith('.pdf') || lower.endsWith('.epub');
  });
  if (dropped.length === 0) {
    setFeedback(dom.importFeedback, '请拖入 PDF 或 EPUB 文件。', 'error');
    return;
  }
  void uploadBatch(dropped);
});
let globalDragDepth = 0;
function hasDroppedFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}
window.addEventListener('dragenter', event => {
  if (!connected || batchUploading || !hasDroppedFiles(event)) return;
  event.preventDefault();
  globalDragDepth += 1;
  dom.globalDropOverlay.hidden = false;
});
window.addEventListener('dragover', event => {
  if (!connected || batchUploading || !hasDroppedFiles(event)) return;
  event.preventDefault();
});
window.addEventListener('dragleave', event => {
  if (!hasDroppedFiles(event)) return;
  globalDragDepth = Math.max(0, globalDragDepth - 1);
  if (globalDragDepth === 0) dom.globalDropOverlay.hidden = true;
});
window.addEventListener('drop', event => {
  globalDragDepth = 0;
  dom.globalDropOverlay.hidden = true;
  if (event.target instanceof Node && dom.dropZone.contains(event.target)) return;
  if (!connected || batchUploading || !hasDroppedFiles(event)) return;
  event.preventDefault();
  const dropped = Array.from(event.dataTransfer?.files ?? []).filter(file => {
    const lower = file.name.toLowerCase();
    return file.type === 'application/pdf' || file.type === 'application/epub+zip' || lower.endsWith('.pdf') || lower.endsWith('.epub');
  });
  if (dropped.length === 0) {
    setFeedback(dom.importFeedback, '请拖入 PDF 或 EPUB 文件。', 'error');
    return;
  }
  void uploadBatch(dropped);
});
dom.importForm.addEventListener('submit', event => {
  event.preventDefault();
  const files = Array.from(dom.importFiles.files ?? []);
  if (files.length === 0 || batchUploading) return;
  void uploadBatch(files);
});
dom.versionForm.addEventListener('submit', event => {
  event.preventDefault();
  const file = dom.versionFile.files?.[0];
  if (file) void uploadVersion(file);
});
dom.refreshImports.addEventListener('click', () => void refreshImports());
dom.importsPrev.addEventListener('click', () => {
  if (importPageNumber <= 1) return;
  importPageNumber -= 1;
  void refreshImports();
});
dom.importsNext.addEventListener('click', () => {
  importPageNumber += 1;
  void refreshImports();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (pollTimer !== undefined) window.clearTimeout(pollTimer);
    pollTimer = undefined;
  } else if (connected) {
    void refreshImports();
  }
});
window.addEventListener('beforeunload', event => {
  if (editorDirty || batchUploading || editorBusy) { event.preventDefault(); event.returnValue = ''; }
});

updateInteractiveState();
void connect();
