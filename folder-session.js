// 已授权时沿用后台写入。临时授权需要由持有权限的扩展页面完成整个批次的写入。
async function openFolderSession(request) {
  // 即使面板显示默认下载，启动前也要核对保存位置，防止使用过时的设置。
  const { folder, enabled } = await folderStore.read();
  const folderId = request.options?.folderId;
  if (enabled === false && folderId === null) return null;
  if (!enabled || !folderId || folder?.id !== folderId) {
    throw new Error('保存位置已变更，请重新确认文件夹');
  }
  let pending;
  let writer;
  let failure;
  async function ensurePermission() {
    if (writer) return;
    const granted = !pending && await folder.handle.queryPermission({ mode: 'readwrite' }) === 'granted';
    // 文件生成期间许可也可能过期。并发文档共享同一次授权，取消后不再弹窗。
    if (!pending) {
      if (granted) return;
      sendProgress(request.tabId, { waitingForPermission: true });
      pending = openPermissionWindow(folder.id, request);
    }
    try {
      writer = await pending;
    } catch (error) {
      failure = error;
      throw error;
    }
  }

  await ensurePermission();
  return {
    get error() { return failure || writer?.error; },
    async write(path, blob) {
      await ensurePermission();
      return writer ? writer.write(path, blob) : writeExportFile(folder.handle, path, blob);
    },
    close() { writer?.close(); }
  };
}

async function openPermissionWindow(folderId, request) {
  // 扩展源内每个任务使用独立通道，Blob 无需转为 Base64 或经过语雀页面。
  const token = crypto.randomUUID();
  const channel = new BroadcastChannel('yuque-export-' + token);
  const pending = new Map();
  let nextId = 0;
  let windowId;
  let failure;
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  let readyTimer = setTimeout(() => close(new Error('导出窗口启动超时，请重新导出')), 20000);

  function write(path, blob) {
    if (failure) throw failure;
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      channel.postMessage({ action: 'write', id, path, blob });
      const timer = setTimeout(() => {
        close(new Error('等待文件写入结果超时，已停止本批导出，请先核对目标文件夹'));
      }, 120000);
      pending.set(id, { resolve, reject, timer });
    });
  }

  function close(error = new DOMException('已取消本次导出', 'AbortError')) {
    if (failure) return;
    failure = error;
    clearTimeout(readyTimer);
    clearInterval(checkWindow);
    chrome.windows.onRemoved.removeListener(onRemoved);
    rejectReady(error);
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      // 窗口可能已经写完文件，只是响应丢失。不要重写或断言文件不存在。
      item.resolve({ state: 'unconfirmed', error: error.message });
    }
    pending.clear();
    channel.postMessage({ action: 'finish' });
    channel.close();
  }

  function onRemoved(id) {
    if (id === windowId) close(new DOMException('导出窗口已关闭', 'AbortError'));
  }

  channel.onmessage = ({ data }) => {
    if (failure) return;
    if (data.action === 'awaitingPermission') {
      clearTimeout(readyTimer);
      readyTimer = setTimeout(() => close(new Error('等待文件夹授权超时，请重新导出')), 180000);
    } else if (data.action === 'ready') {
      clearTimeout(readyTimer);
      sendProgress(request.tabId, { permissionGranted: true });
      resolveReady({ write, close, get error() { return failure; } });
    } else if (data.action === 'cancel') {
      close(new DOMException(data.error || '已取消本次导出', 'AbortError'));
    } else if (data.action === 'error') {
      close(new Error(data.error));
    } else if (data.action === 'result') {
      const item = pending.get(data.id);
      if (!item) return;
      clearTimeout(item.timer);
      pending.delete(data.id);
      if (data.error) item.reject(new Error(data.error));
      else item.resolve({ state: 'complete' });
    }
  };
  channel.onmessageerror = () => close(new Error('无法读取文件写入结果'));
  chrome.windows.onRemoved.addListener(onRemoved);
  const checkWindow = setInterval(() => {
    if (windowId == null) return;
    chrome.windows.get(windowId, () => {
      if (chrome.runtime.lastError) onRemoved(windowId);
    });
  }, 15000);

  const url = `folder-access.html?folder=${encodeURIComponent(folderId)}&session=${token}`;
  openExportWindow(url, request.windowId, request).then(win => {
    windowId = win.id;
  }).catch(close);
  return ready;
}
