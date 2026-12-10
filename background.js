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

  if (!response.ok) return {};

  const data = await response.json();
  const map = {};
  for (const stack of data.data || []) {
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
  const { book, books, options, tabId } = request;
  const bookList = books || (book ? [book] : []);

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
    let totalSuccess = 0;

    for (let bi = 0; bi < bookList.length; bi++) {
      const currentBook = bookList[bi];

      const username = ownerMap[currentBook.id] || null;

      if (!username) {
        continue;
      }

      const tocItems = await fetchTocData(username, currentBook.slug, cookieHeader);
      const docPathMap = tocItems ? buildDocPathMap(tocItems) : {};

      const docsResponse = await fetch(`https://www.yuque.com/api/docs?book_id=${currentBook.id}`, {
        headers: {
          'accept': 'application/json',
          'cookie': cookieHeader,
        },
      });

      if (!docsResponse.ok) {
        continue;
      }

      const docsData = await docsResponse.json();
      const docs = docsData.data || [];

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
      const successCount = results.filter(Boolean).length;
      totalSuccess += successCount;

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
      successCount: totalSuccess,
    });

    return { success: true, count: totalSuccess };

  } catch (error) {

    sendProgress(tabId, {
      error: error.message,
      done: true,
    });

    return { success: false, error: error.message };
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
          .catch(() => { results[index] = false; });
      })
    );

    // 批间间隔（最后一批不需要等待）
    if (gapMs > 0 && b < batchCount - 1) {
      await sleep(gapMs);
    }
  }

  return results;
}

// 下载单篇文档。成功返回 true，失败返回 false 并发送失败进度
async function downloadSingleDoc(doc, ctx) {
  const { currentBook, docPathMap, username, options, cookieHeader, ctx: progress } = ctx;
  const tocInfo = docPathMap[doc.id];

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
      filePath += '/' + sanitizeFilename(doc.title || '未命名') + fileExt;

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
        const result = exportData.data;
        if (result?.state === 'success') {
          exportResult = result;
          break;
        }
        if (result?.state === 'error') {
          throw new Error(result.error || result.message || '语雀导出失败');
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
      await new Promise((resolve, reject) => {
        chrome.downloads.download({
          url: downloadUrl,
          filename: safePath,
          saveAs: false,
        }, (downloadId) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(downloadId);
        });
      });

    } else {
      filePath += '/' + sanitizeFilename(doc.title || '未命名') + '.lake';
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

      const lakeBody = await lakeResponse.text();
      const safePath = filePath.replace(/[<>:"|?*]/g, '_');
      const dataUrl = 'data:text/plain;charset=utf-8;base64,' + btoa(unescape(encodeURIComponent(lakeBody)));

      await new Promise((resolve, reject) => {
        chrome.downloads.download({
          url: dataUrl,
          filename: safePath,
          saveAs: false,
        }, (downloadId) => {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(downloadId);
        });
      });
    }

    progress.finished++;
    sendProgress(progress.tabId, {
      bookName: progress.bookName,
      current: progress.finished,
      total: progress.total,
      bookIndex: progress.bookIndex,
      bookTotal: progress.bookTotal,
      filename: doc.title,
    });
    return true;
  } catch (error) {
    progress.finished++;
    sendProgress(progress.tabId, {
      bookName: progress.bookName,
      current: progress.finished,
      total: progress.total,
      bookIndex: progress.bookIndex,
      bookTotal: progress.bookTotal,
      filename: `${doc.title} (失败: ${error.message})`,
    });
    return false;
  }
}

function sanitizeFilename(name) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

