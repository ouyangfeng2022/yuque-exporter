const pendingDownloads = new Map();
const DOWNLOAD_CHECK_INTERVAL_MS = 10000;
const DOWNLOAD_CONFIRM_TIMEOUT_MS = 120000;
const EXPORT_FORMATS = {
  markdown: { ext: '.md', types: ['text/markdown', 'text/x-markdown', 'text/plain', 'application/markdown'] },
  lake: { ext: '.lake', types: ['text/plain'] },
  pdf: { ext: '.pdf', types: ['application/pdf'] },
  word: { ext: '.docx', types: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'application/zip'] },
  jpg: { ext: '.jpg', types: ['image/jpeg', 'image/jpg'] }
};

chrome.downloads.onChanged.addListener(({ id, state, error }) => {
  const pending = pendingDownloads.get(id);
  if (!pending) return;
  // 完成事件只包含变更字段，必须重新读取完整下载记录。
  if (state?.current === 'complete') pending.checkStatus();
  if (state?.current === 'interrupted') pending.settle(downloadInterrupted(error?.current));
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'batchExport') {
    const requestWithTabId = {
      ...request,
      tabId: request.tabId || sender.tab?.id
    };

    handleBatchExport(requestWithTabId).then(result => {
      sendResponse(result);
    }).catch(error => {
      sendResponse({ success: false, error: error.message });
    });
    return true;
  }

  if (request.action === 'getCookies') {
    chrome.tabs.sendMessage(request.tabId, { action: 'getCookies' }, (response) => {
      sendResponse(response);
    });
    return true;
  }

  return false;
});

async function fetchTocData(username, book, cookieHeader) {
  const url = `https://www.yuque.com/${username}/${book.slug}`;
  const response = await fetch(url, {
    headers: {
      'cookie': cookieHeader,
      'accept': 'text/html'
    }
  });

  if (!response.ok) {
    throw new Error(`读取知识库目录失败: HTTP ${response.status}`);
  }

  const html = await response.text();

  const match = html.match(/window\.appData\s*=\s*JSON\.parse\(decodeURIComponent\("(.+?)"\)\)/);
  if (!match) {
    throw new Error('未找到知识库目录数据，请检查登录状态');
  }

  let pageBook;
  try {
    pageBook = JSON.parse(decodeURIComponent(match[1])).book;
  } catch {
    throw new Error('无法解析知识库目录');
  }
  if (!Array.isArray(pageBook?.toc)) throw new Error('知识库目录数据无效');
  if (pageBook.id != null && String(pageBook.id) !== String(book.id)) {
    throw new Error('目录与所选知识库不匹配');
  }
  return pageBook.toc;
}

async function fetchBookOwnerMap(cookieHeader) {
  const response = await fetch('https://www.yuque.com/api/mine/book_stacks', {
    headers: {
      'accept': 'application/json',
      'cookie': cookieHeader,
    },
  });

  if (!response.ok) {
    throw new Error(`读取知识库列表失败: HTTP ${response.status}`);
  }

  const data = await response.json();
  if (!Array.isArray(data?.data)) throw new Error('语雀返回的知识库列表无效');
  const map = {};
  for (const stack of data.data) {
    for (const book of stack.books || []) {
      if (book.user?.login) {
        map[book.id] = book.user.login;
      }
    }
  }
  return map;
}

function buildUuidMap(tocItems) {
  const map = Object.create(null);
  for (const item of tocItems) {
    if (item.uuid) {
      if (map[item.uuid]) throw new Error('知识库目录中有重复的节点标识');
      map[item.uuid] = item;
    }
  }
  return map;
}

function getItemPath(uuid, uuidMap) {
  const parts = [];
  const visited = new Set();
  let current = uuidMap[uuid];

  while (current && current.parent_uuid) {
    if (visited.has(current.uuid)) throw new Error('知识库目录存在循环引用');
    visited.add(current.uuid);
    const parent = uuidMap[current.parent_uuid];
    if (!parent) throw new Error('知识库目录缺少父节点');
    if (parent.type === 'TITLE') {
      parts.unshift(sanitizeFilename(parent.title));
    }
    current = parent;
  }

  return parts.join('/');
}

function buildDocPathMap(tocItems) {
  const uuidMap = buildUuidMap(tocItems);
  const docMap = Object.create(null);

  for (const item of tocItems) {
    if (item.type === 'DOC') {
      if (!item.doc_id || !item.uuid) throw new Error('知识库目录缺少文档标识');
      if (docMap[item.doc_id]) throw new Error(`目录中有重复文档：${item.title || item.doc_id}`);
      const dirPath = getItemPath(item.uuid, uuidMap);
      docMap[item.doc_id] = {
        slug: item.url,
        title: item.title,
        path: dirPath
      };
    }
  }

  return docMap;
}

function checkDocumentList(book, docsData, docPathMap, summary, directoryError) {
  const byId = new Map();
  for (const doc of docsData.data) {
    if (!doc?.id) throw new Error('文档列表缺少文档标识');
    if (doc.book_id != null && String(doc.book_id) !== String(book.id)) {
      throw new Error('文档列表与所选知识库不匹配');
    }
    byId.set(String(doc.id), doc);
  }

  const issues = [];
  const duplicates = docsData.data.length - byId.size;
  if (duplicates) issues.push(`已跳过 ${duplicates} 条重复记录`);
  const expected = book.items_count;
  const total = docsData.meta?.total;
  if (Number.isInteger(expected) && expected >= 0 && expected !== byId.size) {
    issues.push(`知识库标记 ${expected} 篇，列表实际读取 ${byId.size} 篇`);
  }
  // 语雀在无法提供总数时返回 -1。
  if (Number.isInteger(total) && total >= 0 && total !== byId.size && total !== expected) {
    issues.push(`接口报告 ${total} 篇，列表实际读取 ${byId.size} 篇`);
  }

  for (const [id, info] of Object.entries(docPathMap)) {
    if (!byId.has(id)) {
      summary.failedDocuments.push({
        bookName: book.name,
        title: info.title || id,
        error: '目录中有此文档，但文档列表未返回，未导出'
      });
    }
  }
  if (byId.size && !Object.keys(docPathMap).length) {
    directoryError = directoryError || '目录未包含任何文档';
  } else {
    for (const [id, doc] of byId) {
      if (!docPathMap[id]) issues.push(`《${doc.title || id}》未在目录中找到，按知识库根目录处理`);
    }
  }
  if (directoryError || issues.length) {
    summary.bookWarnings.push({ bookName: book.name, directoryError, issues });
  }
  return Array.from(byId.values());
}

async function handleBatchExport(request) {
  const { book, books, options = {}, tabId } = request;
  const bookList = books || (book ? [book] : []);
  const summary = {
    count: 0,
    bookWarnings: [],
    failedBooks: [],
    failedDocuments: [],
    unconfirmedDocuments: []
  };

  try {
    if (!bookList.length) throw new Error('请先选择知识库');
    await new Promise((resolve, reject) => {
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(tab);
      });
    });

    const cookieResponse = await new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, { action: 'getCookies' }, (response) => {
        resolve(response);
      });
    });

    if (!cookieResponse?.cookie) {
      throw new Error('无法获取 Cookie');
    }

    const cookieHeader = cookieResponse.cookie;

    const ownerMap = await fetchBookOwnerMap(cookieHeader);

    const concurrency = Math.max(1, Number(options.concurrency) || 1);
    // 每批并发任务之间的间隔（毫秒），给语雀服务器留出喘息时间
    const batchGapMs = 1000;
    let totalCount = 0;

    for (let bi = 0; bi < bookList.length; bi++) {
      const currentBook = bookList[bi];

      const username = ownerMap[currentBook.id];
      if (!username) {
        summary.failedBooks.push({ bookName: currentBook.name, error: '无法获取知识库所属用户' });
        continue;
      }

      // 目录只用于还原路径。读取失败时仍按文档列表下载到知识库根目录。
      let docPathMap = Object.create(null);
      let directoryError;
      try {
        const tocItems = await fetchTocData(username, currentBook, cookieHeader);
        docPathMap = buildDocPathMap(tocItems);
      } catch (error) {
        directoryError = error.message || '无法读取知识库目录';
      }

      let docs;
      try {
        const docsResponse = await fetch(`https://www.yuque.com/api/docs?book_id=${currentBook.id}`, {
          headers: {
            'accept': 'application/json',
            'cookie': cookieHeader
          }
        });
        if (!docsResponse.ok) {
          throw new Error(`读取文档列表失败: HTTP ${docsResponse.status}`);
        }
        const docsData = await docsResponse.json();
        if (!Array.isArray(docsData?.data)) throw new Error('语雀返回的文档列表无效');
        docs = checkDocumentList(currentBook, docsData, docPathMap, summary, directoryError);
      } catch (error) {
        summary.failedBooks.push({ bookName: currentBook.name, error: error.message });
        continue;
      }

      if (docs.length === 0) {
        continue;
      }

      totalCount += docs.length;

      const ctx = {
        tabId,
        finished: 0,
        total: docs.length,
        bookName: currentBook.name,
        bookIndex: bi + 1,
        bookTotal: bookList.length,
      };

      sendProgress(tabId, {
        bookName: ctx.bookName,
        current: 0,
        total: ctx.total,
        bookIndex: ctx.bookIndex,
        bookTotal: ctx.bookTotal,
        filename: '正在导出...'
      });

      const results = await mapWithConcurrency(docs, concurrency, (doc) => downloadSingleDoc(doc, {
        currentBook, docPathMap, username, options, cookieHeader, ctx,
      }), batchGapMs);
      let successCount = 0;
      results.forEach((result, index) => {
        if (result.state === 'complete') {
          successCount++;
          return;
        }

        const entry = {
          bookName: currentBook.name,
          title: docs[index]?.title || '未命名',
          error: result.error
        };
        if (result.state === 'unconfirmed') summary.unconfirmedDocuments.push(entry);
        else summary.failedDocuments.push(entry);
      });
      summary.count += successCount;

      sendProgress(tabId, {
        bookName: currentBook.name,
        current: docs.length,
        total: docs.length,
        bookIndex: bi + 1,
        bookTotal: bookList.length,
        filename: `${currentBook.name} 处理结束，已确认 ${successCount} 个文件`,
        bookDone: true,
        successCount
      });
    }

    const success = !summary.failedBooks.length && !summary.failedDocuments.length &&
      !summary.unconfirmedDocuments.length && !summary.bookWarnings.length;
    sendProgress(tabId, {
      current: totalCount,
      total: totalCount,
      filename: success ? '全部完成' : '处理结束，请查看导出结果',
      done: true,
      successCount: summary.count
    });

    return { ...summary, success };

  } catch (error) {

    sendProgress(tabId, {
      error: error.message,
      done: true,
    });

    return { ...summary, success: false, error: error.message };
  }
}

function sendProgress(tabId, data) {
  if (tabId == null) return;

  chrome.tabs.sendMessage(tabId, {
    action: 'batchProgress',
    ...data
  }).catch(() => {
    // The originating tab may have closed or navigated away.
  });
}

// 分批并发：每批至多 limit 个任务同时运行，批与批之间停顿 gapMs
// 返回与 items 同序的结果数组。控制批次以减轻服务器压力。
async function mapWithConcurrency(items, limit, worker, gapMs = 0) {
  const results = new Array(items.length);
  limit = Math.max(1, limit);
  const batchCount = Math.ceil(items.length / limit);

  for (let b = 0; b < batchCount; b++) {
    const start = b * limit;
    const end = Math.min(start + limit, items.length);

    await Promise.all(
      Array.from({ length: end - start }, (_, k) => {
        const index = start + k;
        return Promise.resolve(worker(items[index], index))
          .then((r) => { results[index] = r; })
          .catch((error) => { results[index] = { state: 'failed', error: error.message }; });
      })
    );

    // 批间间隔（最后一批不需要等待）
    if (gapMs > 0 && b < batchCount - 1) {
      await sleep(gapMs);
    }
  }

  return results;
}

function downloadInterrupted(error) {
  return { state: 'failed', error: error ? `Chrome 下载中断 (${error})` : 'Chrome 下载中断' };
}

function isLoginUrl(url) {
  return /^\/(?:login|signin|sign_in|users\/sign_in)(?:\/|$)/i.test(new URL(url).pathname);
}

function validateDownload(item, format, filename) {
  const mime = (item.mime || '').split(';')[0].trim().toLowerCase();
  if (['text/html', 'application/xhtml+xml', 'application/json', 'text/json', 'application/xml', 'text/xml'].includes(mime) ||
      mime.endsWith('+json')) {
    return { state: 'failed', error: `下载到网页或接口响应 (${mime})，请检查登录状态和下载列表` };
  }
  if (format !== 'lake' && item.finalUrl) {
    try {
      if (isLoginUrl(item.finalUrl)) {
        return { state: 'failed', error: '下载地址指向登录页，请重新登录后导出' };
      }
    } catch {
      return { state: 'unconfirmed', error: '无法识别最终下载地址' };
    }
  }
  if (item.exists === false) return { state: 'failed', error: '下载文件已不存在' };
  const size = item.fileSize >= 0 ? item.fileSize : item.bytesReceived;
  if (size === 0) return { state: 'failed', error: '下载文件为空' };
  if (!(size > 0)) return { state: 'unconfirmed', error: '无法确认下载文件大小' };

  const { ext, types } = EXPORT_FORMATS[format];
  if (!types.includes(mime) && !['application/octet-stream', 'binary/octet-stream'].includes(mime)) {
    return { state: 'unconfirmed', error: `文件类型与 ${ext} 不符或未知 (${mime || '无类型'})，请检查文件` };
  }
  if (!item.filename) return { state: 'unconfirmed', error: '无法确认文件保存位置' };
  const actual = '/' + item.filename.replace(/\\/g, '/');
  const expected = '/' + filename;
  // Chrome 遇到同名文件时会在扩展名前追加序号。
  const stem = actual.slice(0, -ext.length);
  const renamed = stem.replace(/ \(\d+\)$/, '') + ext;
  if (!actual.endsWith(ext) || (!actual.endsWith(expected) && !renamed.endsWith(expected))) {
    return { state: 'unconfirmed', error: `保存路径有变化，请在下载列表中核对 ${filename}` };
  }
  return { state: 'complete' };
}

async function readLakeBody(response) {
  if (response.url && isLoginUrl(response.url)) {
    throw new Error('Lake 下载跳转到登录页，请重新登录语雀');
  }
  const mimeType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  let body = await response.text();
  if (mimeType === 'application/json' || mimeType?.endsWith('+json')) {
    const data = JSON.parse(body);
    body = data?.data?.body;
    if (typeof body !== 'string') throw new Error('语雀未返回 Lake 文档正文');
  }

  const start = body.trimStart().replace(/^(?:<!--[\s\S]*?-->\s*)+/, '');
  if (!start) throw new Error('语雀返回的 Lake 正文为空');
  // 只检查开头的结构，原样保存正文。Lake 也可能使用 HTML 声明或直接返回富文本片段。
  if (/^<!doctype\s+lake\b/i.test(start)) return body;
  const prefix = start.slice(0, 16384);
  const passwordInput = /<input\b[^>]*\btype\s*=\s*["']?password\b/i;
  const loginForm = /<form\b[^>]*\baction\s*=\s*["'][^"']*\/(?:login|signin)\b/i;
  if (passwordInput.test(prefix) || loginForm.test(prefix)) {
    throw new Error('语雀返回了登录表单，请重新登录后导出');
  }
  if (/<script\b[^>]*>[\s\S]*?window\.appData\s*=/i.test(prefix)) {
    throw new Error('Lake 接口返回了语雀站点页面，请检查登录状态和文档导出权限');
  }
  const disposition = response.headers.get('content-disposition') || '';
  const lakeAttachment = /\bfilename\*?\s*=\s*[^;]*\.lake["']?\s*(?:;|$)/i.test(disposition);
  const lakeAttribute = /<[a-z][^>]*\sdata-lake-[\w-]+\s*=/i;
  const lakeClass = /\sclass\s*=\s*["'][^"']*\b(?:lake-content|lake-engine|ne-p|ne-text)\b/i;
  if (lakeAttachment || lakeAttribute.test(prefix) || lakeClass.test(prefix)) return body;

  const page = /^(?:<!doctype\s+html\b|<(?:html|head|body|title|meta|script|form)(?=[\s/>]))/i.test(start);
  if (page || (mimeType === 'text/html' && /<script\b/i.test(prefix))) {
    throw new Error('Lake 接口返回了无法识别的网页，请检查登录状态和文档导出权限');
  }
  return body;
}

async function saveDownload(url, filename, format) {
  const downloadId = await new Promise((resolve, reject) => {
    chrome.downloads.download({ url, filename, saveAs: false }, (id) => {
      const error = chrome.runtime.lastError;
      if (error || id == null) reject(new Error(error?.message || 'Chrome 未启动下载'));
      else resolve(id);
    });
  });

  return new Promise((resolve) => {
    const checkStatus = () => {
      chrome.downloads.search({ id: downloadId }, (items) => {
        if (chrome.runtime.lastError || !items?.length) return;
        const [item] = items;
        if (item.state === 'interrupted') settle(downloadInterrupted(item.error));
        if (item.state === 'complete') settle(validateDownload(item, format, filename));
      });
    };
    // 确认较快完成的下载，并在 Service Worker 等待期间定期检查状态。
    const interval = setInterval(checkStatus, DOWNLOAD_CHECK_INTERVAL_MS);
    const timeout = setTimeout(() => {
      settle({ state: 'unconfirmed', error: '等待 Chrome 下载结果超时，请检查浏览器下载列表' });
    }, DOWNLOAD_CONFIRM_TIMEOUT_MS);
    const settle = (result) => {
      clearInterval(interval);
      clearTimeout(timeout);
      pendingDownloads.delete(downloadId);
      resolve(result);
    };
    pendingDownloads.set(downloadId, { checkStatus, settle });
    checkStatus();
  });
}

async function downloadSingleDoc(doc, ctx) {
  const { currentBook, docPathMap, username, options, cookieHeader, ctx: progress } = ctx;
  const tocInfo = docPathMap[doc.id];
  const title = doc.title || '未命名';
  let result;

  try {
    const format = options.format || 'markdown';
    const isMarkdown = format === 'markdown';
    if (!Object.prototype.hasOwnProperty.call(EXPORT_FORMATS, format)) {
      throw new Error('不支持的导出格式');
    }

    let filePath = sanitizeFilename(currentBook.name);
    if (tocInfo?.path) {
      filePath += '/' + tocInfo.path;
    }

    filePath += '/' + sanitizeFilename(title) + EXPORT_FORMATS[format].ext;
    if (format !== 'lake') {
      const exportPayload = { type: format, force: 0 };
      if (isMarkdown) {
        const markdownOptions = { latexType: options.latexcode ? 2 : 1 };
        if (options.anchor) markdownOptions.enableAnchor = 1;
        if (options.linebreak) markdownOptions.enableBreak = 1;
        if (options.useMdai) markdownOptions.useMdai = 1;
        exportPayload.options = JSON.stringify(markdownOptions);
      } else if (format === 'pdf' && options.toc) {
        exportPayload.options = JSON.stringify({ enableToc: 1 });
      }

      const csrfToken = cookieHeader.match(/(?:^|;\s*)yuque_ctoken=([^;]+)/)?.[1];
      const exportHeaders = {
        'accept': 'application/json',
        'content-type': 'application/json',
        'cookie': cookieHeader,
        'referer': `https://www.yuque.com/${username}/${currentBook.slug}`,
        'x-requested-with': 'XMLHttpRequest'
      };
      if (csrfToken) exportHeaders['x-csrf-token'] = csrfToken;

      // Markdown 与语雀网页使用相同的轮询间隔和等待上限。
      const pollIntervalMs = isMarkdown ? 5000 : 3000;
      const maxAttempts = isMarkdown ? 132 : 3;
      let exportResult = null;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const exportResponse = await fetch(`https://www.yuque.com/api/docs/${doc.id}/export`, {
          method: 'POST',
          credentials: 'include',
          headers: exportHeaders,
          body: JSON.stringify(exportPayload)
        });

        if (!exportResponse.ok) {
          throw new Error(`导出请求失败: HTTP ${exportResponse.status}`);
        }

        const exportData = await exportResponse.json();
        const result = exportData?.data;
        if (result?.state === 'success') {
          if (typeof result.url !== 'string' || !result.url.trim()) {
            throw new Error('语雀未返回导出文件的下载地址');
          }
          exportResult = result;
          break;
        }
        if (result?.state === 'error' || result?.state === 'failed') {
          throw new Error(result.error || result.message || '语雀导出失败');
        }
        if (isMarkdown && !['pending', 'processing'].includes(result?.state)) {
          if (typeof result?.state !== 'string' || !result.state.trim()) {
            throw new Error('语雀未返回 Markdown 导出任务状态');
          }
          throw new Error(`语雀返回了未知的 Markdown 导出任务状态: ${result.state}`);
        }

        if (attempt + 1 < maxAttempts) await sleep(pollIntervalMs);
      }

      if (!exportResult?.url) {
        throw new Error('导出超时或失败');
      }

      let downloadUrl = exportResult.url;
      if (downloadUrl.startsWith('/')) {
        downloadUrl = 'https://www.yuque.com' + downloadUrl;
      }

      result = await saveDownload(downloadUrl, filePath, format);

    } else {
      const downloadUrl = `https://www.yuque.com/${username}/${currentBook.slug}/${doc.slug}/lake?attachment=true`;

      const lakeResponse = await fetch(downloadUrl, {
        credentials: 'include'
      });
      if (!lakeResponse.ok) {
        throw new Error(`HTTP ${lakeResponse.status}`);
      }

      const lakeBody = await readLakeBody(lakeResponse);
      // text/plain 会让 Chromium 将自定义的 .lake 后缀改成 .txt。
      const dataUrl = 'data:application/octet-stream;base64,' + btoa(unescape(encodeURIComponent(lakeBody)));

      result = await saveDownload(dataUrl, filePath, format);
    }
  } catch (error) {
    result = { state: 'failed', error: error.message };
  }

  let filename = title;
  if (result.state === 'failed') filename += ` (失败: ${result.error})`;
  if (result.state === 'unconfirmed') filename += ' (下载未确认)';
  progress.finished++;
  sendProgress(progress.tabId, {
    bookName: progress.bookName,
    current: progress.finished,
    total: progress.total,
    bookIndex: progress.bookIndex,
    bookTotal: progress.bookTotal,
    filename
  });
  return result;
}

function sanitizeFilename(name) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

