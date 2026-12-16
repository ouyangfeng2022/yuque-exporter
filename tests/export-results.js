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

function loadBackground(chrome, fetch) {
  const env = vm.createContext({ chrome, fetch, URL, btoa, Blob, DOMException, TextEncoder, AbortController, setTimeout, clearTimeout, setInterval, clearInterval });
  env.importScripts = (...files) => {
    for (const file of files) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), env, { filename: file });
    }
  };
  env.importScripts('background.js');
  return env;
}

function testSettingsPlacement() {
  const listener = { addListener() {} };
  const { getSettingsBounds } = loadBackground({
    runtime: { onMessage: listener },
    downloads: { onChanged: listener }
  });
  const screen = { left: -1600, top: 0, width: 1600, height: 900 };
  const parent = { left: -1500, top: 30, width: 1320, height: 800 };
  const anchor = { left: -540, right: -220, top: 180, x: -260 };
  const left = getSettingsBounds(parent, anchor, screen, 480);
  assert.equal(left.width, 560);
  assert.equal(left.height, 480);
  assert.equal(left.left + left.width, anchor.left - 12);
  assert.equal(left.top, anchor.top);
  const right = getSettingsBounds(parent, { ...anchor, left: -1480, right: -1160, top: 620 }, screen, 480);
  assert.equal(right.left, -1160 + 12);
  assert.equal(right.top + right.height, parent.top + parent.height);
  const narrow = { left: 100, top: 70, width: 575, height: 600 };
  const near = getSettingsBounds(narrow, { left: 300, right: 620, x: 590, top: 140 });
  assert.equal(near.left + near.width, narrow.left + narrow.width);
  const centered = getSettingsBounds(parent, null, screen);
  assert.equal(centered.left + centered.width / 2, parent.left + parent.width / 2);
  const smallScreen = { left: -500, top: 0, width: 500, height: 800 };
  const small = getSettingsBounds(smallScreen, null, smallScreen);
  assert.equal(small.width, smallScreen.width);
  assert.equal(small.left, smallScreen.left);
}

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
    const override = await options.respond?.(url, init);
    if (override) return override;
    if (url.endsWith('/book_stacks')) return Response.json({ data: [{ books }] });
    if (url.endsWith('/owner/bad')) return new Response('', { status: 503 });
    if (url.endsWith('/owner/book')) {
      const data = { book: { id: book.id, toc: options.toc || toc } };
      return new Response('window.appData = JSON.parse(decodeURIComponent("' + encodeURIComponent(JSON.stringify(data)) + '"))');
    }
    if (url.includes('/api/docs?')) return Response.json(options.list || { data: [doc], meta: { total: -1 } });
    if (url.endsWith('/export')) return Response.json({ data: { state: 'success', url: '/file' } });
    if (url === 'https://www.yuque.com/file') {
      assert.equal(init.credentials, 'include');
      return new Response(options.content ?? '# Markdown', { headers: options.headers });
    }
    if (url.includes('/lake?')) {
      assert.equal(new URL(url).searchParams.get('attachment'), 'true');
      assert.equal(init.credentials, 'include');
      const response = new Response(options.lake, { headers: options.headers });
      Object.defineProperty(response, 'url', { value: options.finalUrl || url });
      return response;
    }
    throw new Error('未预期的请求 ' + url);
  }

  const env = loadBackground(chrome, fetch);
  let now = Date.now();
  const delays = [];
  env.Date = class extends Date { static now() { return now; } };
  env.sleep = async ms => {
    delays.push(ms);
    now += ms;
  };
  const store = vm.runInContext('folderStore', env);
  store.read = async () => ({ enabled: false });
  if (options.directory) {
    env.navigator = { locks: { request: (name, operation) => operation() } };
    store.read = async () => ({ folder: { id: 'saved', handle: options.directory }, enabled: true });
    if (options.openPermissionWindow) env.openPermissionWindow = options.openPermissionWindow;
  }
  if (options.readSettings) store.read = options.readSettings;
  const result = await env.handleBatchExport({
    tabId: 1,
    books,
    options: { format: options.format, folderId: options.directory ? 'saved' : null, pollIntervalMs: options.pollIntervalMs }
  });
  return { ...result, files, searches, downloads, delays };
}

async function testCustomFolder() {
  const saved = new Map([['Book/Chapter/Example.md', '原文件']]);
  let failWrite = false;
  let failRemove = false;
  function folder(prefix) {
    return {
      queryPermission: async () => 'granted',
      getDirectoryHandle: async name => folder(prefix + name + '/'),
      async removeEntry(name) {
        if (failRemove) throw new Error('清理失败');
        saved.delete(prefix + name);
      },
      async getFileHandle(name, opts) {
        const key = prefix + name;
        if (!saved.has(key) && !opts?.create) throw new DOMException('missing', 'NotFoundError');
        if (!saved.has(key)) saved.set(key, '');
        return {
          name,
          isSameEntry: async other => other.name === name,
          getFile: async () => new Blob([saved.get(key)]),
          createWritable: async () => ({
            async write(blob) {
              if (failWrite) throw new Error('空间不足');
              saved.set(key, await blob.text());
            },
            async close() {},
            async abort() {}
          })
        };
      }
    };
  }
  const directory = folder('');
  const exported = await runBatch({ directory });
  assert.equal(exported.count, 1);
  assert.equal(exported.downloads.length, 0);
  assert.equal(saved.get('Book/Chapter/Example.md'), '原文件');
  assert.equal(saved.get('Book/Chapter/Example (1).md'), '# Markdown');
  const lake = '<p>中文正文</p>';
  assert.equal((await runBatch({ directory, format: 'lake', lake })).count, 1);
  assert.equal(saved.get('Book/Chapter/Example.lake'), lake);
  for (const content of ['', '<html>Login</html>']) {
    const invalid = await runBatch({ directory, content });
    assert.equal(invalid.failedDocuments.length, 1);
    assert.equal(invalid.downloads.length, 0);
  }
  assert.equal(saved.size, 3);
  // 失败时仅删除本次创建的空文件，保留原有的空文件和非空文件。
  saved.set('Book/Chapter/Example (2).md', '');
  const retryPath = 'Book/Chapter/Example (3).md';
  failWrite = true;
  const noSpace = await runBatch({ directory });
  assert.match(noSpace.failedDocuments[0].error, /空间不足/);
  assert.equal(saved.has(retryPath), false);
  assert.equal(saved.get('Book/Chapter/Example (2).md'), '');
  assert.equal(saved.get('Book/Chapter/Example.md'), '原文件');
  failWrite = false;
  assert.equal((await runBatch({ directory })).count, 1);
  assert.equal(saved.get(retryPath), '# Markdown');
  failWrite = failRemove = true;
  const residue = await runBatch({ directory });
  assert.match(residue.failedDocuments[0].error, /空间不足.*空文件.*Example \(4\)\.md/);
  failWrite = failRemove = false;
  directory.getDirectoryHandle = async () => { throw new DOMException('denied', 'NotAllowedError'); };
  const failed = await runBatch({ directory });
  assert.equal(failed.failedDocuments.length, 1);
  assert.equal(failed.downloads.length, 0);
  // 导出开始时已授权，生成文档后写入前权限过期。
  let checks = 0;
  directory.queryPermission = async () => ++checks === 1 ? 'granted' : 'prompt';
  let closed = false;
  let written = 0;
  const resumed = await runBatch({
    directory,
    async openPermissionWindow(id) {
      assert.equal(id, 'saved');
      return {
        async write(path, blob) {
          assert.equal(path, 'Book/Chapter/Example.md');
          assert.equal(await blob.text(), '# Markdown');
          written++;
          return { state: 'complete' };
        },
        close() { closed = true; }
      };
    }
  });
  assert.equal(resumed.count, 1);
  assert.equal(written, 1);
  assert.equal(closed, true);
  assert.equal(resumed.downloads.length, 0);
  checks = 0;
  const cancelled = await runBatch({
    directory,
    async openPermissionWindow() { throw new DOMException('取消', 'AbortError'); }
  });
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.error, '取消');
  assert.equal(cancelled.count, 0);
  assert.equal(cancelled.downloads.length, 0);
  const lostReply = await runBatch({
    directory,
    async openPermissionWindow() {
      return {
        async write() {
          this.error = new Error('写入结果超时');
          return { state: 'unconfirmed', error: this.error.message };
        },
        close() {}
      };
    }
  });
  assert.equal(lostReply.writeUnconfirmed, true);
  assert.equal(lostReply.count, 0);
  assert.equal(lostReply.failedDocuments.length, 0);
  assert.equal(lostReply.unconfirmedDocuments.length, 1);
  assert.equal(lostReply.downloads.length, 0);
}

async function testDestination() {
  for (const readSettings of [
    async () => { throw new Error('读取设置失败'); },
    async () => ({ enabled: true, folder: { id: 'changed' } })
  ]) {
    const result = await runBatch({ readSettings });
    assert.equal(result.success, false);
    assert.equal(result.downloads.length, 0);
    assert.equal(result.count, 0);
  }
  const reset = await runBatch({ directory: {}, readSettings: async () => ({ enabled: false }) });
  assert.match(reset.error, /保存位置已变更/);
  assert.equal(reset.downloads.length, 0);
}

async function testDirectoryNames() {
  const listener = { addListener() {} };
  const env = loadBackground({ runtime: { onMessage: listener }, downloads: { onChanged: listener } });
  const titles = ['项目 A', '项目_A', 'A:B', 'A/B', 'a_b', 'A_B (1)', 'CON', '末尾. ', '...', '子目录'];
  const directories = titles.map((title, i) => ({ type: 'TITLE', uuid: 'd' + i, title }));
  const entries = directories.map((parent, i) => ({
    type: 'DOC', uuid: 'f' + i, doc_id: i + 1, parent_uuid: parent.uuid
  }));
  const paths = env.buildDocPathMap([
    ...directories, ...entries,
    { type: 'DOC', uuid: 'extra', doc_id: 11, parent_uuid: 'd3' },
    { type: 'TITLE', uuid: 'nested', parent_uuid: 'd3', title: '子目录' },
    { type: 'DOC', uuid: 'child', doc_id: 12, parent_uuid: 'nested' }
  ]);
  assert.deepEqual(Object.values(paths).map(entry => entry.path), [
    '项目 A', '项目_A', 'A_B', 'A_B (1)', 'a_b (2)', 'A_B (1) (1)', '_CON',
    '末尾', '未命名', '子目录', 'A_B (1)', 'A_B (1)/子目录'
  ]);
  assert.equal(env.sanitizeFilename('😀'.repeat(60)), '😀'.repeat(50));
  const result = await runBatch({ books: [
    { ...book, name: '知识库 A' }, { ...book, id: 3, slug: 'bad', name: '知识库 A' }
  ] });
  assert.deepEqual(result.files, ['知识库 A/Chapter/Example.md', '知识库 A (1)/Example.md']);
}

async function testPagination() {
  const second = { id: 3, title: 'Next', slug: 'next' };
  const settings = {
    books: [{ ...book, items_count: 2 }],
    toc: [...toc, { ...toc[1], uuid: 'c', doc_id: 3, title: second.title }]
  };
  const offsets = [];
  const complete = await runBatch({
    ...settings,
    respond(url) {
      if (!url.includes('/api/docs?')) return;
      const query = new URL(url).searchParams;
      assert.equal(query.get('book_id'), '1');
      assert.equal(query.get('limit'), '100');
      const offset = Number(query.get('offset'));
      offsets.push(offset);
      return Response.json({ data: [offset ? second : doc], meta: { total: -1 } });
    }
  });
  assert.deepEqual(offsets, [0, 1]);
  assert.deepEqual(complete.files, ['Book/Chapter/Example.md', 'Book/Chapter/Next.md']);
  assert.equal(complete.success, true);
  const repeated = await runBatch(settings);
  assert.equal(repeated.count, 1);
  assert.match(repeated.bookWarnings[0].issues.join(' '), /重复页/);
  const partial = await runBatch({
    ...settings,
    respond(url) {
      if (url.includes('offset=1')) return new Response('', { status: 503 });
    }
  });
  assert.deepEqual(partial.delays, [1000, 2000]);
  assert.equal(partial.success, false);
  assert.equal(partial.count, 1);
  assert.equal(partial.failedDocuments[0].title, second.title);
  assert.match(partial.bookWarnings[0].issues.join(' '), /列表可能不完整.*503/);
  assert.equal(partial.failedBooks.length, 0);
}

async function testRequests() {
  const listener = { addListener() {} };
  for (const stage of ['headers', 'body']) {
    let aborted = 0;
    const env = loadBackground({ runtime: { onMessage: listener }, downloads: { onChanged: listener } },
      async (url, { signal }) => {
        const stalled = () => new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted++;
            reject(signal.reason);
          });
        });
        return stage === 'headers' ? stalled() : { ok: true, headers: new Headers(), json: stalled };
      });
    env.sleep = async () => {};
    env.setTimeout = fn => setTimeout(fn, 1);
    await assert.rejects(env.requestYuque('https://www.yuque.com/', {}, '请求'), /请求超时/);
    assert.equal(aborted, 3);
  }
  for (const format of ['pdf', 'jpg', 'word', 'markdown']) {
    let calls = 0;
    const exported = await runBatch({
      format,
      respond(url, init) {
        if (!url.endsWith('/export')) return;
        assert.equal(init.method, 'POST');
        assert.equal(JSON.parse(init.body).type, format);
        assert.equal(JSON.parse(init.body).force, 0);
        if (++calls <= 4) return Response.json({ data: { state: 'pending' } });
      }
    });
    assert.equal(exported.success, true);
    assert.equal(exported.downloads.length, 1);
    assert.deepEqual(exported.delays, Array(4).fill(1000));
  }
  for (const [format, pollIntervalMs, expected] of [
    ['markdown', 200, 200], ['pdf', 50, 200], ['jpg', 250, 250], ['word', 1500, 1500],
    ['markdown', NaN, 1000], ['pdf', -100, 200]
  ]) {
    let calls = 0;
    const result = await runBatch({
      format,
      pollIntervalMs,
      respond(url) {
        if (url.endsWith('/export') && ++calls === 1) return Response.json({ data: { state: 'pending' } });
      }
    });
    assert.equal(result.count, 1);
    assert.deepEqual(result.delays, [expected]);
  }
  const lake = await runBatch({ format: 'lake', pollIntervalMs: 200, lake: '<p>正文</p>' });
  assert.equal(lake.count, 1);
  assert.deepEqual(lake.delays, []);
  const timeout = await runBatch({
    format: 'pdf',
    pollIntervalMs: 3000,
    respond(url) {
      if (url.endsWith('/export')) return Response.json({ data: { state: 'processing' } });
    }
  });
  assert.match(timeout.failedDocuments[0].error, /超时/);
  assert.equal(timeout.delays.length, 59);
  assert.equal(timeout.downloads.length, 0);
  let attempts = 0;
  const recovered = await runBatch({
    pollIntervalMs: 200,
    respond(url) {
      if (!url.endsWith('/export')) return;
      if (++attempts === 1) throw new TypeError('offline');
      if (attempts === 2) return new Response('', { status: 429, headers: { 'Retry-After': '4' } });
    }
  });
  assert.deepEqual(recovered.delays, [1000, 4000]);
  assert.equal(recovered.downloads.length, 1);
  for (const status of [401, 403, 404, 429, 503]) {
    const failed = await runBatch({
      format: 'lake',
      respond(url) {
        if (url.includes('/lake?')) return new Response('', { status });
      }
    });
    assert.deepEqual(failed.delays, status >= 429 ? [1000, 2000] : []);
    assert.equal(failed.downloads.length, 0);
    assert.match(failed.failedDocuments[0].error, new RegExp('HTTP ' + status));
  }
}

async function testPermissionTimeouts() {
  const listener = { addListener() {}, removeListener() {} };
  const chrome = {
    runtime: { onMessage: listener },
    downloads: { onChanged: listener },
    windows: { onRemoved: listener }
  };
  const env = loadBackground(chrome);
  env.crypto = { randomUUID: () => 'session' };
  env.openExportWindow = async () => ({ id: 1 });
  const timers = new Map();
  env.setTimeout = (fn, ms) => {
    timers.set(fn, ms);
    return fn;
  };
  env.clearTimeout = fn => timers.delete(fn);
  function expire(ms) {
    const timer = Array.from(timers.keys()).find(fn => timers.get(fn) === ms);
    assert.ok(timer);
    timer();
  }
  let channel;
  env.BroadcastChannel = class {
    constructor() { channel = this; }
    postMessage() {}
    close() { this.closed = true; }
    receive(action, id) { this.onmessage({ data: { action, id } }); }
  };
  const startup = env.openPermissionWindow('saved', {});
  expire(20000);
  await assert.rejects(startup, /启动超时/);
  assert.equal(channel.closed, true);
  const waiting = env.openPermissionWindow('saved', {});
  channel.receive('awaitingPermission');
  expire(180000);
  await assert.rejects(waiting, /授权超时/);
  const ready = env.openPermissionWindow('saved', {});
  channel.receive('ready');
  const writer = await ready;
  const first = writer.write('first.md', new Blob(['1']));
  const second = writer.write('second.md', new Blob(['2']));
  channel.receive('result', 1);
  assert.equal((await first).state, 'complete');
  assert.equal(timers.size, 1);
  expire(120000);
  assert.equal((await second).state, 'unconfirmed');
  assert.match(writer.error.message, /写入结果超时/);
  assert.equal(timers.size, 0);
  assert.equal(channel.closed, true);
}

async function main() {
  await testPermissionTimeouts();
  await testRequests();
  await testPagination();
  testSettingsPlacement();
  await testDestination();
  await testDirectoryNames();
  await testCustomFolder();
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
