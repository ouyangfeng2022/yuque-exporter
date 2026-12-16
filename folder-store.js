// 仅在扩展窗口与后台中使用。目录句柄保存在扩展自己的 IndexedDB 中。
const folderStore = (() => {
  const minPollIntervalMs = 200;

  function normalizePollIntervalMs(value) {
    return Number.isFinite(value) ? Math.max(minPollIntervalMs, Math.round(value)) : 1000;
  }

  async function access(mode, operation) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('yuque-export', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('settings');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction('settings', mode);
        transaction.onabort = () => reject(transaction.error || new Error('无法保存文件夹设置'));
        const result = operation(transaction.objectStore('settings'));
        transaction.oncomplete = () => resolve(result?.());
      });
    } finally {
      db.close();
    }
  }

  async function read() {
    const settings = await access('readonly', store => {
      const folder = store.get('folder');
      const active = store.get('active');
      const concurrency = store.get('concurrency');
      const pollInterval = store.get('pollIntervalMs');
      return () => ({
        folder: folder.result,
        concurrency: concurrency.result || 2,
        pollIntervalMs: normalizePollIntervalMs(pollInterval.result),
        activeId: active.result
      });
    });
    const { folder, activeId, concurrency, pollIntervalMs } = settings;
    const enabled = activeId !== undefined;
    if (enabled && (!activeId || activeId !== folder?.id || !folder.handle)) {
      throw new Error('保存位置记录不完整，请在导出设置中重新选择文件夹');
    }
    return { folder, enabled, concurrency, pollIntervalMs };
  }

  function select(handle) {
    const id = crypto.randomUUID();
    return access('readwrite', store => {
      store.put({ handle, id }, 'folder');
      store.put(id, 'active');
    });
  }

  function setActive(id) {
    return access('readwrite', store => {
      if (id) store.put(id, 'active');
      else store.delete('active');
    });
  }

  function setConcurrency(value) {
    if (![1, 2, 4, 8].includes(value)) throw new Error('下载并发数无效');
    return access('readwrite', store => {
      store.put(value, 'concurrency');
    });
  }

  function setPollIntervalMs(value) {
    if (!Number.isFinite(value) || value < minPollIntervalMs) throw new Error('轮询间隔不能低于 0.2 秒');
    return access('readwrite', store => {
      store.put(normalizePollIntervalMs(value), 'pollIntervalMs');
    });
  }

  return { read, select, setActive, setConcurrency, setPollIntervalMs, normalizePollIntervalMs };
})();
