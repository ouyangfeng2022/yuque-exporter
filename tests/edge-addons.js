// 只使用模拟响应，不访问微软，不需要真实凭据。
const assert = require('node:assert/strict');
const submitEdge = require('../.github/scripts/submit-edge');

const settings = {
  EDGE_PRODUCT_ID: '00000000-0000-0000-0000-000000000000',
  EDGE_CLIENT_ID: 'test-client',
  EDGE_API_KEY: 'test-key'
};
const base = 'https://api.addons.microsoftedge.microsoft.com/v1/products/' + settings.EDGE_PRODUCT_ID + '/submissions';
const upload = base + '/draft/package';
const zip = Buffer.from('test package');
const accepted = id => new Response(null, { status: 202, headers: { Location: id } });
const status = (status, errorCode) => Response.json({ status, errorCode });

async function main() {
  const calls = [];
  let replies;
  async function request(url, options) {
    assert.equal(options.headers.Authorization, 'ApiKey test-key');
    assert.equal(options.headers['X-ClientID'], 'test-client');
    assert.equal(options.redirect, 'error');
    if (options.method === 'POST') {
      if (url === upload) {
        assert.equal(options.headers['Content-Type'], 'application/zip');
        assert.equal(options.body, zip);
      } else {
        assert.equal(url, base);
        assert.ok(JSON.parse(options.body).notes);
      }
    }
    calls.push([options.method || 'GET', url]);
    assert.ok(replies.length, '发生了额外请求');
    return replies.shift();
  }
  const run = (env = settings) => submitEdge(zip, env, request, async () => {});
  await assert.rejects(run({ ...settings, EDGE_API_KEY: '' }), /EDGE_API_KEY/);
  await assert.rejects(run({ ...settings, EDGE_PRODUCT_ID: 'store-id' }), /GUID/);
  assert.equal(calls.length, 0);

  replies = [
    accepted('a'), status('InProgress'), status('Succeeded'),
    accepted(base + '/operations/b'), new Response(null, { status: 503 }), status('Succeeded')
  ];
  await run();
  assert.deepEqual(calls, [
    ['POST', upload], ['GET', upload + '/operations/a'], ['GET', upload + '/operations/a'],
    ['POST', base], ['GET', base + '/operations/b'], ['GET', base + '/operations/b']
  ]);

  calls.length = 0;
  replies = [accepted('a'), status('Failed', 'InvalidPackage')];
  await assert.rejects(run(), /InvalidPackage/);
  assert.equal(calls.length, 2);
  replies = [accepted('a'), status('Succeeded'), accepted('b'), status('Failed', 'InProgressSubmission')];
  await assert.rejects(run(), /InProgressSubmission/);
  assert.equal(calls.length, 6);
  replies = [new Response(null, { status: 401 })];
  await assert.rejects(run(), /401/);
  assert.equal(calls.length, 7);
  console.log('Edge 发布模拟测试通过');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
