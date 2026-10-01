import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { LibraryBook, ImportJob, LibraryInfo, BookPage } from '../library-contract.ts';

const sample = await readFile(new URL('../public/books/zh-0087_read.pdf', import.meta.url));
const damaged = await readFile(new URL('./fixtures/damaged.pdf', import.meta.url));
const single = await readFile(new URL('./fixtures/single.pdf', import.meta.url));

type Running = { base: string; token: string; close: () => Promise<void> };
async function start(dataDirectory: string): Promise<Running> {
  let implementation;
  try { implementation = await import('../server/http.ts'); }
  catch (error) { assert.fail(`Private library HTTP service is not implemented: ${String(error)}`); }
  const app = await implementation.createLibraryServer({ dataDirectory });
  await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const info = await (await fetch(`${base}/api/library`)).json() as LibraryInfo;
  assert.equal(info.mode, 'local');
  return { base, token: info.token, close: app.close };
}
async function json<T>(app: Running, path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`${app.base}${path}`, {
    method,
    headers: { 'X-Library-Token': app.token, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await response.json();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${JSON.stringify(value)}`);
  return value as T;
}
async function upload(app: Running, filename: string, content: Uint8Array, bookId?: string): Promise<ImportJob> {
  const job = await json<ImportJob>(app, '/api/imports', 'POST', { filename, bytes: content.byteLength, bookId });
  const response = await fetch(`${app.base}/api/imports/${job.id}/file`, {
    method: 'PUT', headers: { 'X-Library-Token': app.token, 'Content-Type': 'application/pdf' }, body: content as Uint8Array<ArrayBuffer>,
  });
  assert.ok(response.ok, `Upload ${filename}: ${response.status} ${await response.text()}`);
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const current = await json<ImportJob>(app, `/api/imports/${job.id}`);
    if (['ready', 'failed', 'duplicate'].includes(current.status)) return current;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail(`Import ${filename} did not finish`);
}
async function isolated(run: (app: Running, directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'stellar-library-test-'));
  let app: Running | undefined;
  try { app = await start(directory); await run(app, directory); }
  finally { await app?.close(); await rm(directory, { recursive: true, force: true }); }
}

test('real PDF import starts as draft, preserves bytes, and publishes searchable metadata', async () => {
  await isolated(async app => {
    const job = await upload(app, '中文故事.pdf', sample);
    assert.equal(job.status, 'ready', job.error ?? '');
    const book = await json<LibraryBook>(app, `/api/books/${job.bookId}`);
    assert.equal(book.pageCount, 10);
    assert.equal(book.bytes, sample.byteLength);
    assert.equal(book.published, false);
    assert.equal((await json<BookPage>(app, '/api/books')).total, 0);
    const cover = await fetch(`${app.base}${book.coverUrl}`);
    assert.equal(cover.headers.get('content-type'), 'image/webp');
    assert.equal(Buffer.from(await cover.arrayBuffer()).subarray(0, 4).toString(), 'RIFF');
    assert.deepEqual(Buffer.from(await (await fetch(`${app.base}${book.fileUrl}`)).arrayBuffer()), sample);
    await json(app, `/api/books/${book.id}`, 'PATCH', { title: '银河中的中文阅读', collection: '文学', published: true });
    const result = await json<BookPage>(app, '/api/books?q=中文&collection=文学');
    assert.deepEqual(result.items.map(item => item.id), [book.id]);
    assert.deepEqual(result.collections, ['文学']);
    await json(app, `/api/books/${book.id}`, 'PATCH', { published: false });
    assert.equal((await json<BookPage>(app, '/api/books')).total, 0);
    assert.equal((await json<BookPage>(app, '/api/books?published=all')).total, 1);
  });
});

test('identical uploads report the existing book rather than creating another record', async () => {
  await isolated(async app => {
    const first = await upload(app, 'first.pdf', sample);
    const second = await upload(app, 'same-bytes.pdf', sample);
    assert.equal(second.status, 'duplicate');
    assert.equal(second.duplicateBookId, first.bookId);
    assert.equal((await json<BookPage>(app, '/api/books?published=all')).total, 1);
  });
});

test('one damaged document does not prevent the next queued PDF from being imported', async () => {
  await isolated(async app => {
    const [bad, good] = await Promise.all([upload(app, 'bad.pdf', damaged), upload(app, 'valid.pdf', single)]);
    assert.equal(bad.status, 'failed');
    assert.ok(bad.error);
    assert.equal(bad.canRetry, true);
    assert.equal(good.status, 'ready', good.error ?? '');
    assert.equal((await json<LibraryBook>(app, `/api/books/${good.bookId}`)).pageCount, 1);
  });
});

test('a failed replacement leaves the readable version unchanged; a successful replacement switches atomically', async () => {
  await isolated(async app => {
    const original = await upload(app, 'original.pdf', sample);
    const before = await json<LibraryBook>(app, `/api/books/${original.bookId}`);
    const failed = await upload(app, 'broken-replacement.pdf', damaged, before.id);
    assert.equal(failed.status, 'failed');
    const preserved = await json<LibraryBook>(app, `/api/books/${before.id}`);
    assert.equal(preserved.versionId, before.versionId);
    assert.equal(preserved.fileUrl, before.fileUrl);
    const replacement = await upload(app, 'replacement.pdf', single, before.id);
    assert.equal(replacement.status, 'ready', replacement.error ?? '');
    const after = await json<LibraryBook>(app, `/api/books/${before.id}`);
    assert.equal(after.id, before.id);
    assert.equal(after.title, before.title);
    assert.notEqual(after.versionId, before.versionId);
    assert.equal(after.pageCount, 1);
    assert.deepEqual(Buffer.from(await (await fetch(`${app.base}${before.fileUrl}`)).arrayBuffer()), sample);
  });
});

test('book IDs, edits and original bytes survive closing and reopening the service', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'stellar-library-restart-'));
  let app = await start(directory);
  try {
    const job = await upload(app, 'persistent.pdf', sample);
    await json(app, `/api/books/${job.bookId}`, 'PATCH', { title: '持久化书目', author: '测试作者', published: true });
    await app.close();
    app = await start(directory);
    const restored = await json<BookPage>(app, '/api/books?q=持久化');
    assert.equal(restored.items[0].id, job.bookId);
    assert.equal(restored.items[0].author, '测试作者');
    assert.deepEqual(Buffer.from(await (await fetch(`${app.base}${restored.items[0].fileUrl}`)).arrayBuffer()), sample);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('PDF range responses serve the requested bytes and reject ranges outside the original', async () => {
  await isolated(async app => {
    const job = await upload(app, 'range.pdf', sample);
    const book = await json<LibraryBook>(app, `/api/books/${job.bookId}`);
    const range = await fetch(`${app.base}${book.fileUrl}`, { headers: { Range: 'bytes=10-29' } });
    assert.equal(range.status, 206);
    assert.equal(range.headers.get('content-range'), `bytes 10-29/${sample.byteLength}`);
    assert.deepEqual(Buffer.from(await range.arrayBuffer()), sample.subarray(10, 30));
    const suffix = await fetch(`${app.base}${book.fileUrl}`, { headers: { Range: 'bytes=-8' } });
    assert.equal(suffix.status, 206);
    assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), sample.subarray(-8));
    const invalid = await fetch(`${app.base}${book.fileUrl}`, { headers: { Range: `bytes=${sample.byteLength}-` } });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get('content-range'), `bytes */${sample.byteLength}`);
  });
});

test('external web origins and writes without the local session token cannot mutate the library', async () => {
  await isolated(async app => {
    const deniedRead = await fetch(`${app.base}/api/library`, { headers: { Origin: 'https://untrusted.example' } });
    assert.equal(deniedRead.status, 403);
    const deniedWrite = await fetch(`${app.base}/api/imports`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: 'attack.pdf', bytes: 10 }),
    });
    assert.equal(deniedWrite.status, 403);
    const externalWrite = await fetch(`${app.base}/api/imports`, {
      method: 'POST', headers: { 'X-Library-Token': app.token, Origin: 'https://untrusted.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'attack.pdf', bytes: 10 }),
    });
    assert.equal(externalWrite.status, 403);
    const imports = await json<{ total: number }>(app, '/api/imports');
    assert.equal(imports.total, 0);
  });
});

test('literal wildcard characters in metadata search do not match every book', async () => {
  await isolated(async app => {
    const job = await upload(app, 'wildcard.pdf', sample);
    await json(app, `/api/books/${job.bookId}`, 'PATCH', { title: '100%_完成', published: true });
    assert.equal((await json<BookPage>(app, '/api/books?q=%25_')).total, 1);
    assert.equal((await json<BookPage>(app, '/api/books?q=missing%25_')).total, 0);
  });
});
