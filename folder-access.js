const params = new URLSearchParams(location.search);
const channel = new BroadcastChannel('yuque-export-' + params.get('session'));
const allow = document.getElementById('allow');
const cancel = document.getElementById('cancel');
const statusText = document.getElementById('status');
let handle;
let running = false;
let written = 0;

function startWriting() {
  running = true;
  allow.hidden = true;
  cancel.hidden = true;
  document.getElementById('title').textContent = '正在导出';
  statusText.textContent = '请保持此窗口打开，可将它最小化。导出结束后窗口会自动关闭。';
  channel.postMessage({ action: 'ready' });
}

function reportError(error) {
  channel.postMessage({ action: 'error', error: error.message });
}

window.addEventListener('pagehide', () => {
  channel.postMessage({ action: 'cancel', error: '导出窗口已关闭' });
  channel.close();
}, { once: true });

async function initialize() {
  const { folder, enabled } = await folderStore.read();
  if (!enabled || !folder || folder.id !== params.get('folder')) {
    throw new Error('保存位置已变更，请重新确认文件夹');
  }
  handle = folder.handle;
  document.getElementById('folder').textContent = handle.name;
  if (await handle.queryPermission({ mode: 'readwrite' }) === 'granted') {
    startWriting();
    return;
  }
  statusText.textContent = '请在 3 分钟内确认写入权限。允许后会继续本次导出，无需返回设置重新选择文件夹。';
  channel.postMessage({ action: 'awaitingPermission' });
  allow.disabled = false;
}

allow.addEventListener('click', async () => {
  allow.disabled = true;
  try {
    const permission = await handle.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
      channel.postMessage({ action: 'cancel', error: '未获得文件夹写入权限，已取消本次导出。可在导出设置中重新选择文件夹或恢复默认。' });
      return;
    }
    startWriting();
  } catch (error) {
    reportError(error);
  }
});

cancel.addEventListener('click', () => channel.postMessage({ action: 'cancel' }));
channel.onmessageerror = () => reportError(new Error('导出窗口无法接收文件，请重新导出'));
channel.onmessage = async ({ data }) => {
  if (data.action === 'finish') {
    window.close();
  } else if (running && data.action === 'write') {
    try {
      await writeExportFile(handle, data.path, data.blob);
      written++;
      statusText.textContent = `已写入 ${written} 个文件。请保持窗口打开，导出结束后将自动关闭。`;
      channel.postMessage({ action: 'result', id: data.id });
    } catch (error) {
      channel.postMessage({ action: 'result', id: data.id, error: error.message });
    }
  }
};

initialize().catch(reportError);
