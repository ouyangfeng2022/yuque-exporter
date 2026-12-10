const pendingDownloads = new Map();
const DOWNLOAD_CHECK_INTERVAL_MS = 10000;
const DOWNLOAD_CONFIRM_TIMEOUT_MS = 120000;

chrome.downloads.onChanged.addListener(({ id, state, error }) => {
  updateDownloadStatus(id, state?.current, error?.current);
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

async function fetchTocData(username, bookSlug, cookieHeader) {
  const url = `https://www.yuque.com/${username}/${bookSlug}`;
  const response = await fetch(url, {
    headers: {
      'cookie': cookieHeader,
      'accept': 'text/html',
    },
  });

  if (!response.ok) {
    return null;
  }

  const html = await response.text();

  const match = html.match(/window\.appData\s*=\s*JSON\.parse\(decodeURIComponent\("(.+?)"\)\)/);
  if (!match) {
    return null;
  }

  const decoded = decodeURIComponent(match[1]);
  const appData = JSON.parse(decoded);
  return appData.book?.toc || null;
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
  const map = {};
  for (const item of tocItems) {
    if (item.uuid) {
      map[item.uuid] = item;
    }
  }
  return map;
}

function getItemPath(uuid, uuidMap) {
  const parts = [];
  let current = uuidMap[uuid];

  while (current && current.parent_uuid) {
    const parent = uuidMap[current.parent_uuid];
    if (parent && parent.type === 'TITLE') {
      parts.unshift(sanitizeFilename(parent.title));
    }
    current = parent;
  }

  return parts.join('/');
}

function buildDocPathMap(tocItems) {
  const uuidMap = buildUuidMap(tocItems);
  const docMap = {};

  for (const item of tocItems) {
    if (item.type === 'DOC' && item.doc_id) {
      const dirPath = getItemPath(item.uuid, uuidMap);
      docMap[item.doc_id] = {
        slug: item.url,
        title: item.title,
        path: dirPath,
      };
    }
  }

  return docMap;
}


async function handleBatchExport(request) {
  const { book, books, options = {}, tabId } = request;
  const bookList = books || (book ? [book] : []);
  const summary = {
    count: 0,
    failedBooks: [],
    failedDocuments: [],
    unconfirmedDocuments: []
  };

  try {
    const tab = await new Promise((resolve, reject) => {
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

      let docs;
      let docPathMap;
      try {
        const tocItems = await fetchTocData(username, currentBook.slug, cookieHeader);
        docPathMap = tocItems ? buildDocPathMap(tocItems) : {};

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
        docs = docsData.data;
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
        filename: `${currentBook.name} 完成`,
        bookDone: true,
        successCount: successCount,
      });
    }

    sendProgress(tabId, {
      current: totalCount,
      total: totalCount,
      filename: '全部完成',
      done: true,
      successCount: summary.count,
    });

    const success = !summary.failedBooks.length && !summary.failedDocuments.length && !summary.unconfirmedDocuments.length;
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

function updateDownloadStatus(downloadId, state, error) {
  const settle = pendingDownloads.get(downloadId);
  if (state === 'complete') {
    settle?.({ state: 'complete' });
  } else if (state === 'interrupted') {
    settle?.({ state: 'failed', error: error ? `Chrome 下载中断 (${error})` : 'Chrome 下载中断' });
  }
}

async function readLakeBody(response) {
  const mimeType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  let body = await response.text();
  if (mimeType === 'application/json' || mimeType?.endsWith('+json')) {
    const data = JSON.parse(body);
    body = data?.data?.body;
    if (typeof body !== 'string') throw new Error('语雀未返回 Lake 文档正文');
  }

  const start = body.trimStart().replace(/^(?:<!--[\s\S]*?-->\s*)+/, '');
  // 语雀的 Lake 文件可以用 <!DOCTYPE lake> 声明并包含 <html> 根节点。
  if (/^(?:<!doctype\s+html\b|<(?:html|head|body)(?=[\s/>]))/i.test(start)) {
    throw new Error('语雀返回了网页，无法保存为 Lake 文档');
  }
  return body;
}

async function saveDownload(url, filename) {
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
        updateDownloadStatus(downloadId, item.state, item.error);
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
    pendingDownloads.set(downloadId, settle);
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
    const isExport = isMarkdown || ['pdf', 'word', 'jpg'].includes(format);

    let filePath = sanitizeFilename(currentBook.name);
    if (tocInfo?.path) {
      filePath += '/' + tocInfo.path;
    }

    if (isExport) {
      const fileExt = isMarkdown ? '.md' : `.${format}`;
      filePath += '/' + sanitizeFilename(title) + fileExt;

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

      const safePath = filePath.replace(/[<>:"|?*]/g, '_');
      result = await saveDownload(downloadUrl, safePath);

    } else {
      filePath += '/' + sanitizeFilename(title) + '.lake';
      const downloadUrl = `https://www.yuque.com/${username}/${currentBook.slug}/${doc.slug}/lake?attachment=1`;

      const lakeResponse = await fetch(downloadUrl, {
        headers: {
          'accept': 'application/json',
          'cookie': cookieHeader,
          'referer': `https://www.yuque.com/${username}/${currentBook.slug}`
        }
      });
      if (!lakeResponse.ok) {
        throw new Error(`HTTP ${lakeResponse.status}`);
      }

      const lakeBody = await readLakeBody(lakeResponse);
      const safePath = filePath.replace(/[<>:"|?*]/g, '_');
      const dataUrl = 'data:text/plain;charset=utf-8;base64,' + btoa(unescape(encodeURIComponent(lakeBody)));

      result = await saveDownload(dataUrl, safePath);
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

