// 仅重试读取请求和使用 force: 0 的导出轮询。下载、写盘等操作在重试范围之外。
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function retryDelay(response, attempt) {
  const delay = 1000 * 2 ** attempt;
  const header = response?.headers.get('Retry-After');
  if (!header) return delay;
  const requested = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isNaN(requested) ? delay : Math.max(delay, requested);
}

async function requestYuque(url, init, label, {
  read = response => response.json(),
  deadline = Infinity,
  bodyTimeout = 30000,
  output
} = {}) {
  for (let attempt = 0; ; attempt++) {
    if (output?.error) throw output.error;
    if (Date.now() >= deadline) throw new Error(label + '超时');
    const controller = new AbortController();
    const startTimer = ms => setTimeout(() => controller.abort(), Math.min(ms, deadline - Date.now()));
    let timer = startTimer(25000);
    let response;
    let failure;
    try {
      response = await fetch(url, { credentials: 'include', ...init, signal: controller.signal });
      clearTimeout(timer);
      if (response.ok) {
        timer = startTimer(bodyTimeout);
        return await read(response);
      }
      const hint = response.status === 401 ? '，请重新登录语雀' : response.status === 429 ? '，请求过于频繁，请稍后再试' : '';
      failure = new Error(`${label}失败：HTTP ${response.status}${hint}`);
      response.body?.cancel().catch(() => {});
      if (![408, 429, 500, 502, 503, 504].includes(response.status)) throw failure;
    } catch (error) {
      if (controller.signal.aborted) {
        failure = new Error(label + '超时');
      } else if (error.name === 'TypeError') {
        failure = new Error(`${label}失败，请检查网络或站点访问权限：${error.message}`);
      } else {
        throw error;
      }
    } finally {
      clearTimeout(timer);
    }
    const delay = retryDelay(response, attempt);
    // 不提前重试服务端要求长时间等待的请求。
    if (attempt >= 2 || delay > 60000 || Date.now() + delay >= deadline) throw failure;
    await sleep(delay);
  }
}
