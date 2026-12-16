const chooseButton = document.getElementById('choose');
const allowButton = document.getElementById('allow');
const resetButton = document.getElementById('reset');
const doneButton = document.getElementById('done');
const current = document.getElementById('current');
const previous = document.getElementById('previous');
const remembered = document.getElementById('remembered');
const concurrency = document.getElementById('concurrency');
const pollInterval = document.getElementById('poll-interval');
const statusText = document.getElementById('status');
let savedFolder;
let pollSave = Promise.resolve(true);

function setBusy(busy) {
  for (const control of [allowButton, resetButton, doneButton, concurrency, pollInterval]) {
    control.disabled = busy;
  }
  chooseButton.disabled = busy || !window.showDirectoryPicker;
}

async function renderSettings() {
  let settings;
  try {
    settings = await folderStore.read();
  } catch (error) {
    pollInterval.value = '';
    current.textContent = '无法获取保存位置';
    previous.hidden = false;
    remembered.textContent = '请重新选择文件夹或恢复默认';
    allowButton.hidden = true;
    resetButton.hidden = false;
    throw error;
  }
  const { folder, enabled, concurrency: rate } = settings;
  pollInterval.value = settings.pollIntervalMs / 1000;
  savedFolder = folder;
  current.textContent = enabled ? folder.handle.name : '浏览器默认下载目录';
  current.title = current.textContent;
  chooseButton.textContent = enabled ? '更换…' : '选择文件夹…';
  resetButton.hidden = !enabled;
  previous.hidden = !folder;
  if (folder) {
    const granted = await folder.handle.queryPermission({ mode: 'readwrite' }) === 'granted';
    remembered.textContent = enabled
      ? (granted ? '同名文件将自动编号' : '需要写入权限')
      : '上次使用：' + folder.handle.name;
    remembered.title = remembered.textContent;
    allowButton.hidden = enabled && granted;
    allowButton.textContent = granted ? '使用此文件夹' : '重新授权';
  }
  for (const input of concurrency.querySelectorAll('input')) {
    input.checked = Number(input.value) === rate;
  }
}

async function notifySettingsChanged() {
  // 只通知面板重新读取，不向页面传递目录句柄。正在导出的面板在本批结束后刷新。
  const tabs = await chrome.tabs.query({ url: 'https://www.yuque.com/*' });
  await Promise.all(tabs.map(tab =>
    chrome.tabs.sendMessage(tab.id, { action: 'exportSettingsChanged' }).catch(() => {})
  ));
}

async function updateSettings(operation) {
  setBusy(true);
  statusText.className = '';
  statusText.textContent = '更改将自动保存';
  try {
    if (operation) {
      await operation();
      statusText.textContent = '设置已保存';
      await notifySettingsChanged();
    }
    await renderSettings();
    if (!window.showDirectoryPicker) statusText.textContent = '此浏览器不支持选择文件夹';
  } catch (error) {
    if (error.name !== 'AbortError') {
      statusText.className = 'error';
      statusText.textContent = error.name === 'NotAllowedError' ? '未获得写入权限，请重新选择文件夹。' : error.message;
    }
    if (operation) await renderSettings().catch(() => {});
  } finally {
    setBusy(false);
    if (!pollInterval.value) pollInterval.disabled = true;
  }
}

chooseButton.addEventListener('click', () => updateSettings(async () => {
  const handle = await window.showDirectoryPicker({ id: 'yuque-export', mode: 'readwrite' });
  await folderStore.select(handle);
}));

allowButton.addEventListener('click', () => updateSettings(async () => {
  const status = await savedFolder.handle.requestPermission({ mode: 'readwrite' });
  if (status !== 'granted') throw new Error('未获得写入权限，请重新授权或更换文件夹。');
  await folderStore.setActive(savedFolder.id);
}));

resetButton.addEventListener('click', () => updateSettings(() => folderStore.setActive(null)));
concurrency.addEventListener('change', event => {
  updateSettings(() => folderStore.setConcurrency(Number(event.target.value)));
});
// 输入数字时保留焦点，按输入顺序保存，避免较早的写入覆盖最终值。
pollInterval.addEventListener('input', () => {
  const seconds = pollInterval.valueAsNumber;
  if (!pollInterval.validity.valid) {
    statusText.className = 'error';
    statusText.textContent = '请输入至少 0.2 秒的轮询间隔';
    return;
  }
  statusText.className = '';
  statusText.textContent = '正在保存…';
  pollSave = pollSave.then(async () => {
    if (pollInterval.valueAsNumber !== seconds) return true;
    await folderStore.setPollIntervalMs(seconds * 1000);
    await notifySettingsChanged();
    if (pollInterval.valueAsNumber === seconds) statusText.textContent = '设置已保存';
    return true;
  }).catch(error => {
    statusText.className = 'error';
    statusText.textContent = error.message;
    return false;
  });
});

doneButton.addEventListener('click', async () => {
  if (!pollInterval.reportValidity()) return;
  if (await pollSave) window.close();
});
updateSettings();
