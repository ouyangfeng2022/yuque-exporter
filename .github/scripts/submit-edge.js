// Microsoft Edge Add-ons Update API v1.1 使用 ApiKey，路径仍为 /v1。
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

async function submitEdge(zip, env, request = fetch, wait = sleep) {
  for (const key of ['EDGE_PRODUCT_ID', 'EDGE_CLIENT_ID', 'EDGE_API_KEY']) {
    if (!env[key]?.trim()) throw new Error('请先配置 GitHub Actions Secret ' + key);
  }
  const product = env.EDGE_PRODUCT_ID.trim();
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(product)) {
    throw new Error('EDGE_PRODUCT_ID 必须是 Partner Center 中的产品 GUID');
  }
  const base = 'https://api.addons.microsoftedge.microsoft.com/v1/products/' + product + '/submissions';
  const headers = {
    'Authorization': 'ApiKey ' + env.EDGE_API_KEY.trim(),
    'X-ClientID': env.EDGE_CLIENT_ID.trim()
  };

  async function call(url, options = {}) {
    return request(url, {
      ...options,
      headers: { ...headers, ...options.headers },
      redirect: 'error',
      signal: AbortSignal.timeout(60000)
    });
  }

  async function perform(label, endpoint, type, body) {
    // POST 的结果不明确时停止，避免覆盖草稿或重复提交。
    const response = await call(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': type },
      body
    });
    if (response.status !== 202) throw new Error(label + '未被接受，HTTP ' + response.status);
    const location = response.headers.get('location');
    const id = location?.split(/[?#]/)[0].split('/').filter(Boolean).pop();
    if (!id || !/^[a-z0-9_-]+$/i.test(id)) throw new Error(label + '未返回有效操作 ID');
    const deadline = Date.now() + 7 * 60 * 1000;
    while (Date.now() < deadline) {
      await wait(5000);
      // 仅提取操作 ID，不向响应头里的任意地址发送凭据。
      const result = await call(endpoint + '/operations/' + id);
      if (result.status === 429 || result.status >= 500) {
        const delay = Number(result.headers.get('retry-after')) * 1000;
        if (delay > 0 && delay < deadline - Date.now()) await wait(delay);
        else if (delay > 0) break;
        continue;
      }
      if (!result.ok) throw new Error(label + '状态查询失败，HTTP ' + result.status);
      const operation = await result.json();
      if (operation.status === 'Succeeded') return;
      if (operation.status !== 'InProgress') {
        const code = String(operation.errorCode || operation.status).replace(/[^a-z0-9_-]/gi, '');
        throw new Error(label + '失败，微软返回 ' + code);
      }
    }
    throw new Error(label + '等待超时');
  }

  await perform('上传安装包', base + '/draft/package', 'application/zip', zip);
  console.log('微软已确认安装包上传成功。');
  const notes = 'To test, sign in to www.yuque.com, load your knowledge bases, select a book and export it. The optional custom folder requires write access. The additional CDN hosts serve exported files.';
  await perform('提交审核', base, 'application/json', JSON.stringify({ notes }));
}

if (require.main === module) {
  const zip = fs.readFileSync(path.join(process.env.RUNNER_TEMP, 'yuque-export-extension.zip'));
  submitEdge(zip, process.env).then(() => {
    console.log('已创建 Edge 商店审核提交。实际上架状态请查看 Partner Center。');
  }).catch(error => {
    console.error(error.message);
    console.error('请在 Partner Center 核对草稿和审核状态后再决定是否重试。');
    process.exitCode = 1;
  });
}

module.exports = submitEdge;
