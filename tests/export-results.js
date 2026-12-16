// 在仓库根目录执行 node tests/export-results.js，无需安装依赖。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const book = { id: 1, slug: 'book', name: 'Book', items_count: 1, user: { login: 'owner' } };
const doc = { id: 2, title: 'Example', slug: 'example' };
const toc = [
  { type: 'TITLE', uuid: 'a', title: 'Chapter' },
  { type: 'DOC', uuid: 'b', parent_uuid: 'a', doc_id: '2', title: doc.title }
];

async function runBatch(options = {}) {
  const files = [];
  const downloads = [];
  const books = options.books || [book];
  let onChanged;
  let searches = 0;
  const chrome = {
    runtime: { onMessage: { addListener() {} } },
    tabs: {
      get(id, callback) { callback({ id }); },
      async sendMessage(id, message, callback) {
        if (callback) callback({ cookie: 'yuque_ctoken=test' });
      }
    },
    downloads: {
      onChanged: { addListener(fn) { onChanged = fn; } },
      download({ filename, url }, callback) {
        files.push(filename);
        downloads.push(url);
        callback(files.length);
      },
      search({ id }, callback) {
        searches++;
        if (options.event && searches === 1) {
          callback([{ state: 'in_progress' }]);
          queueMicrotask(() => onChanged({ id, state: { current: options.event } }));
          return;
        }
        callback([{
          state: 'complete',
          filename: 'C:\\Downloads\\' + files[id - 1].replace(/\//g, '\\'),
          mime: 'application/octet-stream',
          fileSize: 12,
          ...options.item
        }]);
      }
    }
  };
  async function fetch(url, init) {
    if (url.endsWith('/book_stacks')) return Response.json({ data: [{ books }] });
    if (url.endsWith('/owner/bad')) return new Response('', { status: 503 });
    if (url.endsWith('/owner/book')) {
      const data = { book: { id: book.id, toc: options.toc || toc } };
      return new Response('window.appData = JSON.parse(decodeURIComponent("' + encodeURIComponent(JSON.stringify(data)) + '"))');
    }
    if (url.includes('/api/docs?')) return Response.json(options.list || { data: [doc], meta: { total: -1 } });
    if (url.endsWith('/export')) return Response.json({ data: { state: 'success', url: '/file' } });
    if (url.includes('/lake?')) {
      assert.equal(new URL(url).searchParams.get('attachment'), 'true');
      assert.equal(init.credentials, 'include');
      const response = new Response(options.lake, { headers: options.headers });
      Object.defineProperty(response, 'url', { value: options.finalUrl || url });
      return response;
    }
    throw new Error('未预期的请求 ' + url);
  }

  const env = { chrome, fetch, URL, btoa, setTimeout, clearTimeout, setInterval, clearInterval };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8'), env);
  const result = await env.handleBatchExport({ tabId: 1, books, options: { format: options.format } });
  return { ...result, files, searches, downloads };
}

async function main() {
  const ok = await runBatch({ item: { mime: 'text/markdown' } });
  assert.equal(ok.success, true);
  assert.equal(ok.count, 1);
  assert.deepEqual(ok.files, ['Book/Chapter/Example.md']);
  assert.equal((await runBatch({ format: 'word' })).files[0], 'Book/Chapter/Example.docx');

  const html = await runBatch({ event: 'complete', item: { mime: 'text/html' } });
  assert.equal(html.searches, 2);
  assert.equal(html.count, 0);
  assert.equal(html.failedDocuments.length, 1);
  assert.equal(html.success, false);
  assert.equal((await runBatch({ event: 'interrupted' })).failedDocuments.length, 1);

  for (const item of [{ fileSize: 0 }, { exists: false }, { finalUrl: 'https://www.yuque.com/login' }]) {
    assert.equal((await runBatch({ item })).failedDocuments.length, 1);
  }
  for (const item of [{ fileSize: -1 }, { mime: 'image/jpeg' }, { filename: 'Example.md' }]) {
    const result = await runBatch({ item });
    assert.equal(result.unconfirmedDocuments.length, 1);
    assert.equal(result.count, 0);
    assert.equal(result.success, false);
  }
  const renamed = await runBatch({ item: { filename: 'D:/Book/Chapter/Example (1).md' } });
  assert.equal(renamed.success, true);

  for (const lake of [' \n', '<title>Login</title>', '<!doctype html><html></html>']) {
    const result = await runBatch({ format: 'lake', lake });
    assert.equal(result.failedDocuments.length, 1);
    assert.equal(result.files.length, 0);
  }
  assert.equal((await runBatch({ format: 'lake', lake: '<!doctype lake><html>正文</html>' })).success, true);

  const htmlHeaders = { 'content-type': 'text/html; charset=utf-8' };
  const attachment = { ...htmlHeaders, 'content-disposition': 'attachment; filename="example.lake"' };
  for (const [lake, headers] of [
    ['<p>待办事项</p>', htmlHeaders],
    ['<div><p>待办事项</p></div>', htmlHeaders],
    ['<!DOCTYPE html><div class="lake-content"><p>正文</p></div>', htmlHeaders],
    ['<html><body><p data-lake-id="a">TODO</p></body></html>', htmlHeaders],
    ['<html><body><p>正文</p></body></html>', attachment],
    ['<!-- header -->\n<!DOCTYPE lake><html>正文</html>', htmlHeaders]
  ]) {
    const result = await runBatch({ format: 'lake', lake, headers });
    assert.equal(result.success, true, JSON.stringify(result.failedDocuments));
    assert.equal(Buffer.from(result.downloads[0].split(',')[1], 'base64').toString('utf8'), lake);
  }
  const jsonBody = '<p>JSON 正文</p>';
  const jsonResult = await runBatch({
    format: 'lake',
    headers: { 'content-type': 'application/json' },
    lake: JSON.stringify({ data: { body: jsonBody } })
  });
  assert.equal(jsonResult.success, true);
  assert.equal(Buffer.from(jsonResult.downloads[0].split(',')[1], 'base64').toString('utf8'), jsonBody);
  for (const opts of [
    { lake: '<html><body>登录</body></html>', headers: htmlHeaders },
    { lake: '<!doctype html><form><input type="password"></form>', headers: attachment },
    { lake: '<div id="app"></div><script>window.appData = {}</script>', headers: htmlHeaders },
    { lake: '<p>请登录</p>', finalUrl: 'https://www.yuque.com/login?goto=doc' }
  ]) {
    const result = await runBatch({ format: 'lake', ...opts });
    assert.equal(result.success, false);
    assert.equal(result.files.length, 0);
  }

  const noDirectory = { ...book, id: 3, name: 'Flat', slug: 'bad' };
  const mixed = await runBatch({ books: [noDirectory, book] });
  assert.equal(mixed.count, 2);
  assert.deepEqual(mixed.files, ['Flat/Example.md', 'Book/Chapter/Example.md']);
  assert.equal(mixed.failedBooks.length, 0);
  assert.equal(mixed.failedDocuments.length, 0);
  assert.equal(mixed.bookWarnings.length, 1);
  assert.match(mixed.bookWarnings[0].directoryError, /503/);
  assert.equal(mixed.bookWarnings[0].issues.length, 0);
  const lakeFallback = await runBatch({ books: [noDirectory], format: 'lake', lake: '<p>正文</p>' });
  assert.deepEqual(lakeFallback.files, ['Flat/Example.lake']);
  assert.equal(lakeFallback.count, 1);
  const badList = await runBatch({ books: [noDirectory], list: { data: null } });
  assert.equal(badList.failedBooks.length, 1);
  assert.equal(badList.files.length, 0);
  const failedFile = await runBatch({ books: [noDirectory], item: { fileSize: 0 } });
  assert.equal(failedFile.failedDocuments.length, 1);
  assert.equal(failedFile.count, 0);
  assert.equal(failedFile.bookWarnings.length, 1);
  const missing = await runBatch({ list: { data: [] } });
  assert.equal(missing.failedDocuments[0].title, doc.title);
  assert.equal(missing.success, false);
  const cycle = await runBatch({ toc: [{ ...toc[1], parent_uuid: 'b' }] });
  assert.equal(cycle.failedBooks.length, 0);
  assert.match(cycle.bookWarnings[0].directoryError, /循环引用/);
  assert.deepEqual(cycle.files, ['Book/Example.md']);
  for (const options of [{ toc: [] }, { list: { data: [doc, doc] } }, { list: { data: [doc], meta: { total: 5 } } }]) {
    const result = await runBatch(options);
    assert.equal(result.bookWarnings.length, 1);
    assert.equal(result.count, 1);
    assert.equal(result.success, false);
  }
  console.log('导出结果回归检查通过');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
