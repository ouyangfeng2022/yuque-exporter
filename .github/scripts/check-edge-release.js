// 只读取 Release 附件，不解压到工作区，也不执行附件中的脚本。
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const tag = process.env.RELEASE_TAG;
const repo = process.env.GITHUB_REPOSITORY;
const filename = 'yuque-export-extension.zip';
const archive = path.join(process.env.RUNNER_TEMP, filename);
const run = (cmd, args) => execFileSync(cmd, args, { maxBuffer: 32 * 1024 * 1024 });

assert.match(tag, /^\d+\.\d+\.\d+-release$/, '请使用 x.y.z-release 格式的标签');
const ref = 'refs/tags/' + tag;
run('git', ['merge-base', '--is-ancestor', ref, 'HEAD']);
if (process.env.GITHUB_EVENT_NAME === 'release') {
  assert.equal(run('git', ['rev-parse', ref + '^{commit}']).toString().trim(), process.env.GITHUB_SHA,
    '标签指向的提交与发布事件不符');
}
const release = JSON.parse(run('gh', ['api', 'repos/' + repo + '/releases/tags/' + tag]));
assert.ok(!release.draft && !release.prerelease && release.tag_name === tag, '只支持正式 Release');
const asset = release.assets.find(item => item.name === filename && item.state === 'uploaded');
assert.ok(asset?.digest, '找不到已上传的 yuque-export-extension.zip 或其摘要');
run('gh', ['release', 'download', tag, '--repo', repo, '--pattern', filename, '--output', archive]);
const digest = 'sha256:' + createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
assert.equal(digest, asset.digest, '安装包 SHA256 与 GitHub Release 不一致');

// 按项目打包约定核对运行文件，兼容 Windows 上 git archive 产生的 CRLF。
const expected = run('git', ['ls-tree', '-r', '--name-only', ref]).toString().trim().split('\n')
  .filter(name => /^(manifest\.json|[^/]+\.(js|html)|icons\/[^/]+)$/.test(name));
const files = run('unzip', ['-Z1', archive]).toString().trim().split(/\r?\n/).filter(name => !name.endsWith('/'));
assert.deepEqual(files.sort(), expected.sort(), '安装包文件清单与标签不一致');
for (const name of files) {
  const source = run('git', ['show', ref + ':' + name]);
  const actual = run('unzip', ['-p', archive, name]);
  const sameText = /\.(js|html|json|svg)$/.test(name) &&
    actual.toString().replace(/\r\n/g, '\n') === source.toString().replace(/\r\n/g, '\n');
  assert.ok(sameText || actual.equals(source), name + ' 与标签内容不一致');
}
const manifest = JSON.parse(run('unzip', ['-p', archive, 'manifest.json']));
assert.equal(manifest.name, '语雀知识库批量导出');
assert.equal(manifest.version + '-release', tag, '扩展版本与标签不一致');
console.log(`已核对 ${tag} 的 ${files.length} 个文件，${digest}`);
