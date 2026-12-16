async function saveExportToFolder(output, filePath, format, downloadUrl) {
  const url = new URL(downloadUrl);
  if (url.protocol !== 'https:') throw new Error('导出文件地址需要使用 HTTPS');
  const { blob, finalUrl } = await requestYuque(url.href, {
    credentials: url.origin === 'https://www.yuque.com' ? 'include' : 'omit'
  }, '读取导出文件', {
    read: async response => ({ blob: await response.blob(), finalUrl: response.url }),
    bodyTimeout: 120000,
    output
  });
  const issue = checkFileMetadata({ fileSize: blob.size, mime: blob.type, finalUrl }, format);
  if (issue) throw new Error(`未写入文件：${issue.error}`);
  const prefix = await blob.slice(0, 1024).text();
  if (/^\s*(?:<!doctype\s+html\b|<html\b)/i.test(prefix)) {
    throw new Error('下载到网页，未写入文件，请检查登录状态');
  }
  return output.write(filePath, blob);
}

async function reserveExportFile(directory, filename) {
  const dot = filename.lastIndexOf('.');
  // 仅在分配文件名时加锁，避免并发任务同时选中同一个空闲名称。
  return navigator.locks.request('yuque-export-create', async () => {
    for (let index = 0; ; index++) {
      const name = index ? `${filename.slice(0, dot)} (${index})${filename.slice(dot)}` : filename;
      try {
        await directory.getFileHandle(name);
      } catch (error) {
        if (error.name === 'TypeMismatchError') continue;
        if (error.name !== 'NotFoundError') throw error;
        return directory.getFileHandle(name, { create: true });
      }
    }
  });
}

async function removeEmptyExport(directory, file) {
  // 只处理本次分配的文件。清理期间禁止其他导出任务重新分配同名文件。
  await navigator.locks.request('yuque-export-create', async () => {
    const current = await directory.getFileHandle(file.name);
    if (!await file.isSameEntry(current)) return;
    if ((await current.getFile()).size === 0) await directory.removeEntry(file.name);
  });
}

async function writeExportFile(root, filePath, blob) {
  const parts = filePath.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || part.includes('\\'))) {
    throw new Error('导出路径包含无效的文件夹名称');
  }
  const filename = parts.pop();
  let directory = root;
  let file;
  try {
    for (const part of parts) {
      directory = await directory.getDirectoryHandle(part, { create: true });
    }
    file = await reserveExportFile(directory, filename);
    const writer = await file.createWritable({ mode: 'exclusive' });
    try {
      await writer.write(blob);
      await writer.close();
    } catch (error) {
      await writer.abort().catch(() => {});
      throw error;
    }
    const saved = await file.getFile();
    if (!saved.size || saved.size !== blob.size) throw new Error('写入后文件大小不符，请检查目标文件夹');
    return { state: 'complete' };
  } catch (error) {
    let message = `写入 ${filePath} 失败：${error.message}`;
    if (error.name === 'NotAllowedError') message = '没有写入权限，请在「导出设置」中重新授权';
    if (error.name === 'NotFoundError') message = '找不到保存位置，请重新选择文件夹';
    if (file) {
      try {
        await removeEmptyExport(directory, file);
      } catch (cleanupError) {
        if (cleanupError.name !== 'NotFoundError') {
          message += `。未能确认空文件已清理，请检查 ${[...parts, file.name].join('/')}`;
        }
      }
    }
    throw new Error(message);
  }
}
