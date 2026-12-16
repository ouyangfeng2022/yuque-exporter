(function () {
  'use strict';

  if (window.__yuqueExportUI) {
    return;
  }
  window.__yuqueExportUI = true;

  let selectedBooks = [];
  let books = [];
  let isExporting = false;
  let folderSettings = null;
  let loadingFolder = false;
  let settingsRequest = 0;

  const iconUrl = chrome.runtime.getURL('icons/icon128.png');

  const style = document.createElement('style');
  style.textContent = `
    #yuque-export-panel {
      position: fixed;
      top: 120px;
      right: 20px;
      width: 320px;
      max-height: 80vh;
      background: #fff;
      border-radius: 12px;
      box-shadow: 0 4px 24px rgba(0, 0, 0, 0.08);
      border: 1px solid #e5e7eb;
      z-index: 999999;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      font-size: 13px;
      color: #374151;
      overflow: hidden;
      transition: width 0.25s cubic-bezier(0.4, 0, 0.2, 1),
                  max-height 0.25s cubic-bezier(0.4, 0, 0.2, 1),
                  border-radius 0.25s cubic-bezier(0.4, 0, 0.2, 1),
                  box-shadow 0.25s cubic-bezier(0.4, 0, 0.2, 1);
    }

    #yuque-export-panel.collapsed {
      width: 40px;
      max-height: 40px;
      border-radius: 20px;
      cursor: pointer;
    }

    #yuque-export-panel.collapsed:hover {
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
    }

    #yuque-export-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      border-bottom: 1px solid #f3f4f6;
      cursor: move;
      user-select: none;
    }

    #yuque-export-header-title {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    #yuque-export-header-title img {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
      border-radius: 4px;
    }

    #yuque-export-header h3 {
      margin: 0;
      font-size: 13px;
      font-weight: 500;
      color: #111827;
    }

    #yuque-export-header-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    #yuque-export-header button {
      box-sizing: border-box;
      padding: 0;
      margin: 0;
      background: none;
      border: none;
      color: #6b7280;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s, color 0.15s;
    }

    #yuque-export-header button svg {
      display: block;
      flex: none;
      width: 16px;
      height: 16px;
    }

    #yuque-export-header button:hover {
      background: #f3f4f6;
      color: #374151;
    }

    #yuque-export-body {
      padding: 14px;
      max-height: calc(80vh - 41px);
      overflow-y: auto;
    }

    #yuque-export-panel .ye-label {
      display: block;
      font-size: 11px;
      color: #9ca3af;
      margin-bottom: 6px;
      font-weight: 500;
    }

    #yuque-export-panel .ye-btn {
      width: 100%;
      padding: 8px 16px;
      background: #111827;
      color: #fff;
      border: none;
      border-radius: 8px;
      font-size: 13px;
      cursor: pointer;
      transition: background 0.15s;
      font-weight: 500;
    }

    #yuque-export-panel .ye-btn:hover {
      background: #1f2937;
    }

    #yuque-export-panel .ye-btn:active {
      background: #374151;
    }

    #yuque-export-panel .ye-btn:disabled {
      background: #f3f4f6;
      color: #d1d5db;
      cursor: not-allowed;
    }

    #yuque-export-panel .ye-btn:disabled:hover {
      background: #f3f4f6;
    }

    #yuque-export-panel .ye-btn-secondary {
      background: #fff;
      color: #374151;
      border: 1px solid #e5e7eb;
    }

    #yuque-export-panel .ye-btn-secondary:hover {
      background: #f9fafb;
      border-color: #d1d5db;
    }

    #yuque-export-panel .ye-section {
      margin-bottom: 14px;
    }

    #yuque-export-panel .ye-book-list {
      max-height: 180px;
      overflow-y: auto;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      margin-top: 8px;
    }

    #yuque-export-panel .ye-book-item {
      padding: 8px 12px;
      border-bottom: 1px solid #f3f4f6;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
      transition: background 0.1s;
    }

    #yuque-export-panel .ye-book-item:hover {
      background: #f9fafb;
    }

    #yuque-export-panel .ye-book-item:last-child {
      border-bottom: none;
    }

    #yuque-export-panel .ye-book-checkbox {
      flex-shrink: 0;
      margin: 0;
    }

    #yuque-export-panel .ye-book-name {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    #yuque-export-panel .ye-book-count {
      font-size: 11px;
      color: #9ca3af;
      flex-shrink: 0;
    }

    #yuque-export-panel .ye-select-all {
      font-size: 12px;
      color: #374151;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 4px;
      margin-bottom: 6px;
    }

    #yuque-export-panel .ye-hint {
      font-size: 11px;
      color: #9ca3af;
      margin-top: 6px;
    }

    #yuque-export-panel .ye-options {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    #yuque-export-panel .ye-option {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      color: #6b7280;
      cursor: pointer;
    }

    #yuque-export-panel .ye-option input {
      margin: 0;
      accent-color: #111827;
    }

    #yuque-export-panel .ye-location {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      box-sizing: border-box;
      border: 0;
      padding: 7px 10px;
      border-radius: 7px;
      background: #f6f7f9;
      color: #374151;
      font-family: inherit;
      font-size: 12px;
      text-align: left;
      cursor: pointer;
    }

    #yuque-export-panel .ye-location:hover:not(:disabled) {
      background: #edf5f1;
    }

    #yuque-export-panel .ye-location:disabled {
      cursor: default;
      opacity: 0.65;
    }

    #yuque-export-panel .ye-location-link {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
      color: #16634a;
    }

    #yuque-export-panel .ye-location > svg {
      flex-shrink: 0;
      color: #6b7280;
    }

    #yuque-export-panel #ye-destination {
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    #yuque-export-panel #ye-folder-hint {
      color: #92400e;
    }

    #yuque-export-panel .ye-progress {
      margin-top: 12px;
      display: none;
    }

    #yuque-export-panel .ye-progress.active {
      display: block;
    }

    #yuque-export-panel .ye-progress-track {
      height: 3px;
      background: #f3f4f6;
      border-radius: 2px;
      overflow: hidden;
    }

    #yuque-export-panel .ye-progress-fill {
      height: 100%;
      background: #111827;
      width: 0%;
      transition: width 0.3s;
      border-radius: 2px;
    }

    #yuque-export-panel .ye-progress-text {
      font-size: 11px;
      color: #9ca3af;
      margin-top: 6px;
      text-align: center;
    }

    #yuque-export-panel .ye-status {
      margin-top: 10px;
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 12px;
      display: none;
    }

    #yuque-export-panel .ye-status.success {
      background: #f0fdf4;
      color: #15803d;
    }

    #yuque-export-panel .ye-status.error {
      background: #fef2f2;
      color: #dc2626;
    }

    #yuque-export-panel .ye-status.info {
      background: #f9fafb;
      color: #6b7280;
    }

    #yuque-export-panel .ye-status details {
      margin-top: 6px;
    }

    #yuque-export-panel .ye-status summary {
      cursor: pointer;
    }

    #yuque-export-panel .ye-status ul {
      max-height: 120px;
      overflow: auto;
      padding-left: 18px;
      overflow-wrap: anywhere;
    }

    #yuque-export-icon {
      width: 40px;
      height: 40px;
      display: none;
      align-items: center;
      justify-content: center;
      background: #fff;
      border-radius: 20px;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
      overflow: hidden;
    }

    #yuque-export-icon img {
      width: 42px;
      height: 42px;
      border-radius: 4px;
    }

    #yuque-export-panel.collapsed #yuque-export-body,
    #yuque-export-panel.collapsed #yuque-export-header {
      display: none;
    }

    #yuque-export-panel.collapsed #yuque-export-icon {
      display: flex;
    }
  `;
  document.head.appendChild(style);

  const panel = document.createElement('div');
  panel.id = 'yuque-export-panel';
  panel.innerHTML = `
    <div id="yuque-export-icon"><img src="${iconUrl}" alt="logo"></div>
    <div id="yuque-export-header">
      <div id="yuque-export-header-title">
        <img src="${iconUrl}" alt="logo">
        <h3>语雀批量导出插件</h3>
      </div>
      <div id="yuque-export-header-actions">
        <button id="ye-settings-btn" type="button" title="导出设置" aria-label="导出设置" disabled>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
            <path d="M10 2h4l.5 2.5 1.1.5 2.2-1.4 2.6 2.6L19 8.4l.5 1.1 2.5.5v4l-2.5.5-.5 1.1 1.4 2.2-2.6 2.6L15.6 19l-1.1.5L14 22h-4l-.5-2.5-1.1-.5-2.2 1.4-2.6-2.6L5 15.6l-.5-1.1L2 14v-4l2.5-.5.5-1.1-1.4-2.2 2.6-2.6L8.4 5l1.1-.5z"/>
            <circle cx="12" cy="12" r="3.4"/>
          </svg>
        </button>
        <button id="ye-collapse-btn" type="button" title="折叠" aria-label="折叠">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M4 12h16"/>
          </svg>
        </button>
      </div>
    </div>
    <div id="yuque-export-body">
      <div class="ye-section">
        <label class="ye-label">选择知识库</label>
        <button id="ye-refresh-btn" class="ye-btn ye-btn-secondary" style="margin-bottom: 8px;">&#128260; 加载知识库</button>
        <label class="ye-select-all" style="display: none;">
          <input type="checkbox" id="ye-select-all"> 全选
        </label>
        <div id="ye-book-list" class="ye-book-list">
          <div style="padding: 20px; text-align: center; color: #9ca3af; font-size: 12px;">点击上方按钮加载知识库</div>
        </div>
        <div id="ye-selected-hint" class="ye-hint">未选择知识库</div>
      </div>

      <div class="ye-section">
        <label class="ye-label">导出格式</label>
        <div class="ye-options">
          <label class="ye-option">
            <input type="radio" name="ye-format" value="markdown" checked> Markdown
          </label>
          <label class="ye-option" title="导出为语雀 Lake 文档格式">
            <input type="radio" name="ye-format" value="lake"> Lake
          </label>
          <label class="ye-option" title="导出为 PDF 文件">
            <input type="radio" name="ye-format" value="pdf"> PDF
          </label>
          <label class="ye-option" title="导出为 Word 文件">
            <input type="radio" name="ye-format" value="word"> Word
          </label>
          <label class="ye-option" title="导出为 JPG 图片">
            <input type="radio" name="ye-format" value="jpg"> JPG
          </label>
        </div>
      </div>

      <div class="ye-section" id="ye-pdf-options" style="display: none;">
        <label class="ye-label">PDF 选项</label>
        <div class="ye-options">
          <label class="ye-option" title="在 PDF 中导出文档大纲">
            <input type="checkbox" id="ye-opt-toc" checked> 导出大纲
          </label>
        </div>
      </div>

      <div class="ye-section" id="ye-md-options">
        <label class="ye-label">导出选项</label>
        <div class="ye-options">
          <label class="ye-option" title="导出 LaTeX 公式为 Markdown 语法">
            <input type="checkbox" id="ye-opt-latexcode"> LaTeX
          </label>
          <label class="ye-option" title="导出保持语雀的锚点">
            <input type="checkbox" id="ye-opt-anchor"> 锚点
          </label>
          <label class="ye-option" title="导出保持语雀的换行">
            <input type="checkbox" id="ye-opt-linebreak"> 换行
          </label>
          <label class="ye-option" title="导出带PlantUML等额外卡片内容">
            <input type="checkbox" id="ye-opt-usemdai" checked> MDAI
          </label>
        </div>
      </div>

      <div class="ye-section">
        <span class="ye-label">保存位置</span>
        <button id="ye-location-btn" class="ye-location" type="button" title="打开导出设置" disabled>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
          </svg>
          <span id="ye-destination" aria-live="polite">正在读取保存位置…</span>
          <span class="ye-location-link"><span id="ye-location-action">导出设置</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m9 6 6 6-6 6"/>
            </svg>
          </span>
        </button>
        <div id="ye-folder-hint" class="ye-hint" role="status" hidden></div>
      </div>

      <button id="ye-export-btn" class="ye-btn" disabled>&#128229; 批量导出</button>

      <div id="ye-progress" class="ye-progress">
        <div class="ye-progress-track">
          <div id="ye-progress-fill" class="ye-progress-fill"></div>
        </div>
        <div id="ye-progress-text" class="ye-progress-text">准备中...</div>
      </div>

      <div id="ye-status" class="ye-status"></div>
    </div>
  `;
  document.body.appendChild(panel);

  const collapseBtn = document.getElementById('ye-collapse-btn');
  const refreshBtn = document.getElementById('ye-refresh-btn');
  const bookListEl = document.getElementById('ye-book-list');
  const selectAllEl = document.querySelector('.ye-select-all');
  const selectAllCheckbox = document.getElementById('ye-select-all');
  const selectedHint = document.getElementById('ye-selected-hint');
  const exportBtn = document.getElementById('ye-export-btn');
  const progressBar = document.getElementById('ye-progress');
  const progressFill = document.getElementById('ye-progress-fill');
  const progressText = document.getElementById('ye-progress-text');
  const statusEl = document.getElementById('ye-status');
  const mdOptions = document.getElementById('ye-md-options');
  const pdfOptions = document.getElementById('ye-pdf-options');
  const panelIcon = document.getElementById('yuque-export-icon');
  const destination = document.getElementById('ye-destination');
  const locationButton = document.getElementById('ye-location-btn');
  const locationAction = document.getElementById('ye-location-action');
  const settingsButton = document.getElementById('ye-settings-btn');
  const folderHint = document.getElementById('ye-folder-hint');

  function updateExportButton() {
    exportBtn.disabled = isExporting || loadingFolder || !folderSettings || !selectedBooks.length;
  }

  function updateFolderControls() {
    const retry = !loadingFolder && !folderSettings;
    if (folderSettings) {
      destination.textContent = folderSettings.enabled ? folderSettings.name : '浏览器默认下载目录';
    } else {
      destination.textContent = retry ? '无法获取保存位置' : '正在读取保存位置…';
    }
    locationAction.textContent = retry ? '点击重试' : '导出设置';
    locationButton.title = retry ? '重新读取保存位置' : '打开导出设置';
    destination.title = destination.textContent;
    folderHint.hidden = !retry && (!folderSettings?.enabled || folderSettings.granted);
    locationButton.disabled = settingsButton.disabled = isExporting || loadingFolder;
    updateExportButton();
  }

  async function loadFolderSettings() {
    const request = ++settingsRequest;
    loadingFolder = true;
    updateFolderControls();
    try {
      const result = await chrome.runtime.sendMessage({ action: 'getExportSettings' });
      if (request !== settingsRequest) return;
      if (!result?.success || typeof result.enabled !== 'boolean' ||
          (result.enabled && (!result.folderId || !result.name))) {
        throw new Error(result?.error || '未收到有效的保存位置');
      }
      folderSettings = result;
      folderHint.textContent = '点击「批量导出」后，浏览器可能会请你确认写入权限。';
    } catch (error) {
      if (request !== settingsRequest) return;
      folderSettings = null;
      folderHint.textContent = `无法读取导出设置：${error.message}`;
    } finally {
      if (request === settingsRequest) {
        loadingFolder = false;
        updateFolderControls();
      }
    }
  }

  function getWindowPosition(event) {
    const rect = panel.getBoundingClientRect();
    const offset = event.screenX - event.clientX;
    const anchor = event.detail ? {
      left: offset + rect.left,
      right: offset + rect.right,
      x: event.screenX,
      top: event.screenY - event.clientY + rect.top
    } : null;
    const { availLeft, availTop, availWidth, availHeight } = window.screen;
    return {
      anchor,
      screen: { left: availLeft, top: availTop, width: availWidth, height: availHeight }
    };
  }

  async function openExportSettings(event) {
    if (!event.isTrusted || isExporting || loadingFolder) return;
    if (event.currentTarget === locationButton && !folderSettings) return loadFolderSettings();
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'openExportSettings',
        ...getWindowPosition(event)
      });
      if (!result?.success) throw new Error(result?.error || '无法打开导出设置');
    } catch (error) {
      showStatus(error.message, 'error');
    }
  }

  settingsButton.addEventListener('click', openExportSettings);
  locationButton.addEventListener('click', openExportSettings);
  loadFolderSettings();

  document.querySelectorAll('input[name="ye-format"]').forEach(radio => {
    radio.addEventListener('change', () => {
      const format = document.querySelector('input[name="ye-format"]:checked').value;
      mdOptions.style.display = format === 'markdown' ? '' : 'none';
      pdfOptions.style.display = format === 'pdf' ? '' : 'none';
    });
  });

  let isDragging = false;
  let hasDragged = false;
  let dragOffset = { x: 0, y: 0 };

  function adjustExpandDirection() {
    const rect = panel.getBoundingClientRect();
    const expandedWidth = 320;
    const gap = rect.width;
    const needed = expandedWidth - gap;
    if (rect.right + needed > window.innerWidth) {
      panel.style.left = 'auto';
      panel.style.right = Math.max(20, window.innerWidth - rect.right) + 'px';
    } else {
      panel.style.right = 'auto';
      panel.style.left = rect.left + 'px';
    }
  }

  collapseBtn.addEventListener('click', () => {
    const willExpand = panel.classList.contains('collapsed');
    if (willExpand) adjustExpandDirection();
    panel.classList.toggle('collapsed');
  });

  panelIcon.addEventListener('click', () => {
    if (hasDragged) return;
    adjustExpandDirection();
    panel.classList.remove('collapsed');
  });

  function startDrag(e) {
    isDragging = true;
    hasDragged = false;
    const rect = panel.getBoundingClientRect();
    dragOffset.x = e.clientX - rect.left;
    dragOffset.y = e.clientY - rect.top;
    e.preventDefault();
  }

  document.getElementById('yuque-export-header').addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    startDrag(e);
  });

  panelIcon.addEventListener('mousedown', (e) => {
    startDrag(e);
  });

  document.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    hasDragged = true;
    panel.style.left = (e.clientX - dragOffset.x) + 'px';
    panel.style.top = (e.clientY - dragOffset.y) + 'px';
    panel.style.right = 'auto';
  });

  document.addEventListener('mouseup', () => {
    isDragging = false;
  });

  function showStatus(message, type = 'info') {
    statusEl.textContent = message;
    statusEl.className = `ye-status ${type}`;
    statusEl.style.display = 'block';
  }

  function hideStatus() {
    statusEl.style.display = 'none';
  }

  function showBatchResult(response) {
    if (!response) {
      showStatus('批量导出失败：后台未返回结果', 'error');
      return;
    }

    const {
      count = 0, bookWarnings = [], failedBooks = [], failedDocuments = [], unconfirmedDocuments = [], error
    } = response;
    const hasFailures = Boolean((error && !response.cancelled && !response.writeUnconfirmed) ||
      failedBooks.length || failedDocuments.length);
    const needsReview = Boolean(bookWarnings.length || unconfirmedDocuments.length);
    if (response.cancelled && !hasFailures && !needsReview) {
      showStatus(`${error}（已确认下载 ${count} 个文件）`, 'info');
      return;
    }
    if (response.success && !hasFailures && !needsReview) {
      showStatus(count ? `批量导出完成，已确认下载 ${count} 个文件` : '所选知识库中没有可导出的文档', 'success');
      return;
    }

    const missingDirectories = bookWarnings.filter(item => item.directoryError);
    const otherWarnings = bookWarnings.filter(item => item.issues.length);
    let heading = '导出结果待核对';
    if (response.cancelled) {
      heading = '批量导出已取消';
    } else if (hasFailures) {
      heading = count ? '批量导出部分完成' : '批量导出失败';
    } else if (count && missingDirectories.length && !otherWarnings.length && !unconfirmedDocuments.length) {
      heading = '文件下载完成';
    }
    const counts = [`已确认下载 ${count} 个文件`];
    if (failedBooks.length) counts.push(`${failedBooks.length} 个知识库已跳过`);
    if (missingDirectories.length) {
      counts.push(`${missingDirectories.length} 个知识库未获取到目录结构，下载位置为对应知识库根目录`);
    }
    if (otherWarnings.length) counts.push(`${otherWarnings.length} 个知识库的目录或篇数需核对`);
    if (failedDocuments.length) counts.push(`${failedDocuments.length} 篇文档失败`);
    if (unconfirmedDocuments.length) counts.push(`${unconfirmedDocuments.length} 篇下载未确认`);
    if (response.writeUnconfirmed) counts.push('请先核对目标文件夹再重试');
    showStatus(`${heading}：${counts.join('，')}`, hasFailures ? 'error' : 'info');

    const messages = [
      ...failedBooks.map(item => `已跳过 · ${item.bookName}：${item.error}`),
      ...missingDirectories.map(item => `${item.bookName} · 未获取到目录结构（${item.directoryError}）`),
      ...otherWarnings.flatMap(item => item.issues.map(issue => `需核对 · ${item.bookName}：${issue}`)),
      ...failedDocuments.map(item => `失败 · ${item.bookName} / ${item.title}：${item.error}`),
      ...unconfirmedDocuments.map(item => `未确认 · ${item.bookName} / ${item.title}：${item.error}`)
    ];
    if (error) messages.unshift(error);
    if (messages.length === 0) return;

    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '查看异常明细';
    const list = document.createElement('ul');
    for (const message of messages) {
      const item = document.createElement('li');
      item.textContent = message;
      list.appendChild(item);
    }
    details.append(summary, list);
    statusEl.appendChild(details);
  }

  async function getCookies() {
    return document.cookie;
  }

  async function getBookStacks() {
    const cookieHeader = await getCookies();

    if (!cookieHeader) {
      throw new Error('Cookie 为空，请确保已登录语雀');
    }

    const data = await requestYuque('https://www.yuque.com/api/mine/book_stacks', {
      headers: {
        'accept': 'application/json',
        'cookie': cookieHeader,
      },
    }, '获取知识库列表');
    const result = [];
    for (const stack of data.data || []) {
      result.push(...(stack.books || []));
    }

    return result;
  }

  function renderBookList(books) {
    if (!books || books.length === 0) {
      bookListEl.innerHTML = '<div style="padding: 20px; text-align: center; color: #9ca3af; font-size: 12px;">暂无知识库</div>';
      selectAllEl.style.display = 'none';
      return;
    }

    selectAllEl.style.display = 'flex';
    selectAllCheckbox.checked = false;

    bookListEl.replaceChildren(...books.map(book => {
      const item = document.createElement('label');
      item.className = 'ye-book-item';
      item.innerHTML = `
        <input type="checkbox" class="ye-book-checkbox">
        <span class="ye-book-name"></span>
        <span class="ye-book-count"></span>
      `;
      const checkbox = item.querySelector('input');
      checkbox.dataset.bookId = book.id;
      checkbox.addEventListener('change', updateSelectedBooks);
      item.querySelector('.ye-book-name').textContent = book.name;
      item.querySelector('.ye-book-count').textContent = `${book.items_count} 篇`;
      return item;
    }));
  }

  selectAllCheckbox.addEventListener('change', () => {
    bookListEl.querySelectorAll('.ye-book-checkbox').forEach(cb => {
      cb.checked = selectAllCheckbox.checked;
    });
    updateSelectedBooks();
  });

  function updateSelectedBooks() {
    const allCheckboxes = bookListEl.querySelectorAll('.ye-book-checkbox');
    const checkedCheckboxes = bookListEl.querySelectorAll('.ye-book-checkbox:checked');

    selectAllCheckbox.checked = allCheckboxes.length > 0 && checkedCheckboxes.length === allCheckboxes.length;

    const checkedIds = [];
    checkedCheckboxes.forEach(cb => {
      checkedIds.push(parseInt(cb.dataset.bookId));
    });
    selectedBooks = books.filter(b => checkedIds.includes(b.id));
    updateExportButton();

    if (selectedBooks.length === 0) {
      selectedHint.textContent = '未选择知识库';
      selectedHint.style.color = '#9ca3af';
    } else {
      const totalDocs = selectedBooks.reduce((sum, b) => sum + b.items_count, 0);
      selectedHint.textContent = `已选择 ${selectedBooks.length} 个知识库 (${totalDocs} 篇)`;
      selectedHint.style.color = '#374151';
    }
  }

  refreshBtn.addEventListener('click', async () => {
    if (isExporting || refreshBtn.disabled) return;

    refreshBtn.disabled = true;
    refreshBtn.textContent = '加载中...';
    hideStatus();
    books = [];
    bookListEl.textContent = '';
    selectAllEl.style.display = 'none';
    updateSelectedBooks();

    try {
      books = await getBookStacks();
      renderBookList(books);
    } catch (error) {
      showStatus(`加载失败: ${error.message}`, 'error');
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.innerHTML = '&#128260; 加载知识库';
    }
  });

  exportBtn.addEventListener('click', async event => {
    if (!event.isTrusted || isExporting || loadingFolder || !folderSettings) return;

    if (selectedBooks.length === 0) {
      showStatus('请先选择知识库', 'error');
      return;
    }

    const custom = folderSettings.enabled;
    const format = document.querySelector('input[name="ye-format"]:checked').value;
    const options = {
      folderId: custom ? folderSettings.folderId : null,
      format: format,
      attachment: true,
      latexcode: format === 'lake' ? false : document.getElementById('ye-opt-latexcode').checked,
      anchor: format === 'lake' ? false : document.getElementById('ye-opt-anchor').checked,
      linebreak: format === 'lake' ? false : document.getElementById('ye-opt-linebreak').checked,
      useMdai: format === 'lake' ? false : document.getElementById('ye-opt-usemdai').checked,
      toc: format === 'pdf' ? document.getElementById('ye-opt-toc').checked : false,
      concurrency: folderSettings.concurrency || 2,
      pollIntervalMs: folderSettings.pollIntervalMs
    };

    isExporting = true;
    updateFolderControls();
    refreshBtn.disabled = true;
    hideStatus();
    progressFill.style.width = '0%';
    progressBar.classList.add('active');
    progressText.textContent = '正在启动下载任务...';

    try {
      const response = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({
          action: 'batchExport',
          ...getWindowPosition(event),
          books: selectedBooks,
          options: options
        }, (result) => {
          const error = chrome.runtime?.lastError;
          if (error) reject(new Error(error.message));
          else resolve(result);
        });
      });

      showBatchResult(response);
      progressBar.classList.remove('active');
    } catch (error) {
      progressBar.classList.remove('active');
      if (!chrome.runtime?.id || /Extension context invalidated/i.test(error.message)) {
        showStatus('扩展已重新加载或更新，请刷新语雀页面后重新导出。', 'error');
      } else {
        showStatus(`下载失败: ${error.message}`, 'error');
      }
    } finally {
      isExporting = false;
      exportBtn.textContent = '📥 批量导出';
      updateFolderControls();
      loadFolderSettings();
      refreshBtn.disabled = false;
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === 'exportSettingsChanged') {
      if (!isExporting) loadFolderSettings();
      return;
    }
    if (!isExporting || message.action !== 'batchProgress' || message.done) return;
    if (message.elapsedSeconds != null) {
      const seconds = message.elapsedSeconds;
      exportBtn.textContent = `正在导出 · ${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
      return;
    }
    if (message.waitingForPermission) {
      progressText.textContent = '正在确认文件夹写入权限，请查看导出窗口…';
      return;
    }
    if (message.permissionGranted) {
      progressText.textContent = '已获得写入权限，正在继续导出…';
      return;
    }

    const { bookName, current, total, bookIndex, bookTotal, filename } = message;
    const percent = (current / total) * 100;
    progressFill.style.width = `${percent}%`;
    const prefix = bookTotal > 1 ? `[${bookIndex}/${bookTotal} ${bookName}] ` : '';
    progressText.textContent = `${prefix}${current}/${total} - ${filename || '处理中...'}`;
  });
})();
