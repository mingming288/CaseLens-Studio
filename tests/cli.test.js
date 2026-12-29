'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const entry = require.resolve('../caselens.js');
const samples = {
  a: require('../samples/a.json'),
  b: require('../samples/b.json'),
  spec: require('../samples/shell.json')
};

function sandbox(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'caselens-cli-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const file = name => path.join(cwd, name);
  const read = name => fs.readFileSync(file(name), 'utf8');
  function run(expected, ...args) {
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd, encoding: 'utf8', timeout: 10000
    });
    assert.ifError(result.error);
    assert.equal(result.status, expected, [args.join(' '), result.stdout, result.stderr].join('\n'));
    return result;
  }
  return { file, read, run };
}

test('默认演示输出四个文件，重新载入 bundle 得到相同报告，冲突在 --check 下返回 2', t => {
  const { file, read, run } = sandbox(t);
  run(0, '--demo');
  const first = 'build/demo/';
  assert.deepEqual(fs.readdirSync(file(first)).sort(),
    ['bundle.json', 'index.html', 'report.json', 'report.md']);
  assert.deepEqual(JSON.parse(read(first + 'bundle.json')), samples);
  assert.equal(JSON.parse(read(first + 'report.json')).current.status, 'conflict');
  assert.match(read(first + 'report.md'), /-0\.85/);
  run(2, '--bundle', first + 'bundle.json', '--out', '历史记录/第二 次', '--check');
  for (const name of ['bundle.json', 'report.json', 'report.md']) {
    assert.equal(read('历史记录/第二 次/' + name), read(first + name));
  }
});

test('分文件输入通过返回 0，仅缺高度返回 3，均可读取报告', t => {
  const { file, read, run } = sandbox(t);
  const a = require.resolve('../samples/a.json');
  const spec = require.resolve('../samples/shell.json');
  const args = ['--base', a, '--shell', spec, '--check'];
  run(0, ...args, '--rev', a, '--out', 'pass');
  assert.equal(JSON.parse(read('pass/report.json')).current.status, 'pass');
  const b = structuredClone(samples.a);
  b.parts.find(p => p.ref === 'U3').height = null;
  fs.writeFileSync(file('待测.json'), '\uFEFF' + JSON.stringify(b));
  run(3, ...args, '--rev', '待测.json', '--out', 'incomplete');
  const { current } = JSON.parse(read('incomplete/report.json'));
  assert.equal(current.status, 'incomplete');
  assert.deepEqual(current.unknown, ['U3']);
});

test('两版都缺少接口型号时返回 3，报告解释原因且不建议移件或扩孔', t => {
  const { read, run } = sandbox(t);
  run(3, '--bundle', require.resolve('../samples/unknown-model.json'), '--out', 'review', '--check');
  const { current, lock, expand } = JSON.parse(read('review/report.json'));
  assert.equal(current.status, 'incomplete');
  assert.equal(current.ports[0].reason, '接口型号未知');
  for (const plan of [lock, expand]) {
    assert.deepEqual(plan.edits, []);
    assert.deepEqual(plan.blocked, [{ ref: 'J1', reason: '接口型号未知' }]);
    assert.equal(plan.result.status, 'incomplete');
  }
  assert.match(read('review/report.md'), /接口型号未知/);
});

test('输出目录已存在时返回 1，原报告保留，不追加其他文件', t => {
  const { file, read, run } = sandbox(t);
  fs.mkdirSync(file('archive'));
  fs.writeFileSync(file('archive/report.json'), '原始记录');
  const result = run(1, '--demo', '--out', 'archive');
  assert.match(result.stderr, /已存在/);
  assert.deepEqual(fs.readdirSync(file('archive')), ['report.json']);
  assert.equal(read('archive/report.json'), '原始记录');
});

test('参数冲突、重复选项和附加数据损坏都在写入前失败', t => {
  const { file, run } = sandbox(t);
  fs.writeFileSync(file('valid.json'), JSON.stringify(samples));
  fs.writeFileSync(file('broken.json'), '{');
  run(1, '--demo', '--bundle', 'valid.json', '--out', 'a');
  run(1, '--demo', '--out', 'b', '--out', 'c');
  run(1, '--demo', '--extra', 'broken.json', '--out', 'd');
  assert.deepEqual(fs.readdirSync(file('.')).sort(), ['broken.json', 'valid.json']);
});

test('离线 HTML 转义两组数据中的标签字符，解码后保留原文，额外样例不影响主报告', t => {
  const { file, read, run } = sandbox(t);
  const main = structuredClone(samples);
  main.b = structuredClone(main.a);
  main.b.name = 'A & B <样板> "</script>"';
  const extra = structuredClone(samples);
  extra.spec.description = '备用 </SCRIPT> <外壳> & $&';
  fs.writeFileSync(file('main.json'), JSON.stringify(main));
  fs.writeFileSync(file('extra.json'), JSON.stringify(extra));
  run(0, '--bundle', 'main.json', '--extra', 'extra.json', '--check', '--out', 'both');
  assert.deepEqual(JSON.parse(read('both/bundle.json')), main);
  assert.equal(JSON.parse(read('both/report.json')).current.status, 'pass');
  const html = read('both/index.html');
  assert.doesNotMatch(html, /<!--(?:styles|code|data)-->/);
  const data = html.match(/<script\b[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(data, '报告应内嵌 JSON 数据');
  assert.doesNotMatch(data[1], /[<>&]/);
  assert.deepEqual(JSON.parse(data[1]), [main, extra]);
});
