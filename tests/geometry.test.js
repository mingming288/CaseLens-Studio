'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { analyze } = require('../core.js');

function part(ref, x = 20, y = 20) {
  return { ref, x, y, model: 'IO6', angle: 0, side: 'top', height: 2, evidence: '测试尺寸' };
}

function port(ref, u = 20) {
  return {
    ref, edge: 'bottom', offset: 0, z: 1.5, w: 6, h: 3,
    hole: { u, z: 1.5, w: 8.5, h: 4.5 }
  };
}

// Nominal spare room = ±1 mm along U, ±0.5 mm along Z after tolerance.
function fixture(...centres) {
  if (!centres.length) centres = [20];
  const a = {
    name: '测试板', source: { kind: 'synthetic' }, width: 80, depth: 44, radius: 3,
    parts: centres.map((u, i) => part('J' + (i + 1), u))
  };
  const b = structuredClone(a);
  const spec = {
    top: 3, bottom: 1, tolerance: 0.25, anchors: [],
    ports: centres.map((u, i) => port('J' + (i + 1), u))
  };
  return { a, b, spec };
}

function freezeAll(obj) {
  if (!obj || typeof obj !== 'object') return;
  Object.freeze(obj);
  Object.values(obj).forEach(freezeAll);
}

test('浏览器脚本和 CommonJS 入口一致，冻结输入后重复计算可复现', () => {
  const { a, b, spec } = fixture(20, 30);
  b.parts[0].x = 22;
  freezeAll({ a, b, spec });
  const result = analyze(a, b, spec);
  assert.deepEqual(analyze(a, b, spec), result);
  const browser = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('../core.js'), 'utf8'), browser);
  assert.equal(JSON.stringify(browser.analyze(a, b, spec)), JSON.stringify(result));
});

test('双接口样例分别移动 PCB 接口和扩孔复验，仍保留超高与缺测', () => {
  const a = require('../samples/a.json');
  const b = structuredClone(require('../samples/b.json'));
  const spec = structuredClone(require('../samples/shell.json'));
  assert.equal(analyze(a, a, spec).status, 'pass');
  const original = analyze(a, b, spec);
  assert.equal(original.changes.length, 5);
  const [j1, j2] = original.ports;
  assert.deepEqual(j1.margins, { left: 1.55, right: -0.85, up: 0.35, down: 0.35 });
  assert.equal(j1.shift, 1.2);
  assert.deepEqual(j1.lock, { min: -0.35, max: 0.35, move: -0.85 });
  assert.deepEqual(j1.repair, { u: 48.685, z: 1.8, w: 12.05, h: 5.2 });
  assert.equal(j2.worst, 0.45);

  const moved = structuredClone(b);
  moved.parts.find(p => p.ref === 'J1').x += j1.lock.move;
  const cut = structuredClone(spec);
  cut.ports[0].hole = j1.repair;
  for (const result of [analyze(a, moved, spec), analyze(a, b, cut)]) {
    assert.equal(result.ports[0].worst, 0);
    assert.equal(result.ports[0].lock.move, 0);
    assert.equal(result.status, 'conflict');
    assert.deepEqual(result.unknown, ['U3']);
    assert.deepEqual(result.heights[0], { ref: 'SW1', side: 'top', height: 3.15, margin: -0.4 });
  }
  moved.parts.find(p => p.ref === 'SW1').height = 2.75;
  assert.equal(analyze(a, moved, spec).status, 'incomplete');
  moved.parts.find(p => p.ref === 'U3').height = 1.15;
  assert.equal(analyze(a, moved, spec).status, 'pass');
});

for (const [edge, axis, normal] of [
  ['top', 'x', 'y'], ['bottom', 'x', 'y'], ['left', 'y', 'x'], ['right', 'y', 'x']
]) {
  test(edge + ' 板边按正向坐标投影，考虑非零接口偏心和非对称位移区间', () => {
    const { a, b, spec } = fixture();
    const p = spec.ports[0];
    p.edge = edge;
    p.offset = 1.75;
    p.hole.u = 22.25;
    for (const [shift, move] of [[-2, 1.5], [-0.5, 0], [0, 0], [1.5, 0], [2, -0.5]]) {
      b.parts[0][axis] = 20 + shift;
      const result = analyze(a, b, spec);
      const q = result.ports[0];
      assert.equal(q.origin, 21.75);
      assert.equal(q.center, 21.75 + shift);
      assert.equal(q.shift, shift);
      assert.deepEqual(q.lock, { min: -0.5, max: 1.5, move });
      assert.equal(result.status, move ? 'conflict' : 'pass');
      b.parts[0][axis] += move;
      assert.equal(analyze(a, b, spec).status, 'pass');
    }
    b.parts[0][normal] += 0.001;
    const result = analyze(a, b, spec);
    assert.equal(result.status, 'incomplete');
    assert.match(result.ports[0].reason, /法向/);
  });
}

test('零宽度位移区间仍有唯一解，基准接口本身也可能不在允许区间内', () => {
  const { a, b, spec } = fixture();
  spec.ports[0].hole = { u: 20.7, z: 1.5, w: 6.5, h: 3.5 };
  const q = analyze(a, b, spec).ports[0];
  assert.deepEqual(q.lock, { min: 0.7, max: 0.7, move: 0.7 });
  b.parts[0].x += q.lock.move;
  const moved = analyze(a, b, spec);
  assert.equal(moved.status, 'pass');
  assert.deepEqual(moved.ports[0].margins, { left: 0, right: 0, up: 0, down: 0 });
});

test('宽度与高度同时不足时四边分别外扩，不会通过平移解决', () => {
  const { a, b, spec } = fixture();
  const p = spec.ports[0];
  p.hole = { u: 20, z: 1.75, w: 5, h: 2 };
  const q = analyze(a, b, spec).ports[0];
  assert.equal(q.lock, null);
  assert.match(q.lockReason, /宽度.*竖向/);
  assert.deepEqual(q.extra, { left: 0.75, right: 0.75, up: 0.5, down: 1 });
  assert.deepEqual(q.repair, { u: 20, z: 1.5, w: 6.5, h: 3.5 });
  p.hole = q.repair;
  assert.equal(analyze(a, b, spec).status, 'pass');
});

test('Z 偏高或偏低时只扩一条边，新孔中心随扩孔移动一半', () => {
  for (const direction of [-1, 1]) {
    const { a, b, spec } = fixture();
    const p = spec.ports[0];
    p.z += direction * 1.5;
    const q = analyze(a, b, spec).ports[0];
    assert.equal(q.lock, null);
    assert.match(q.lockReason, /竖向/);
    assert.equal(q.extra.up, direction > 0 ? 1 : 0);
    assert.equal(q.extra.down, direction < 0 ? 1 : 0);
    assert.deepEqual(q.repair, { u: 20, z: 1.5 + direction * 0.5, w: 8.5, h: 5.5 });
    p.hole = q.repair;
    assert.equal(analyze(a, b, spec).status, 'pass');
  }
});

test('连续扫描左右偏移，验证最小切削量和最小位移，按原始数值复验', () => {
  const { a, b, spec } = fixture();
  spec.ports[0].hole.w = 8.25;
  spec.ports[0].hole.z = 1.4142135623730951;
  spec.ports[0].hole.h = 4.123456789123456;
  for (let i = -75; i <= 75; i++) {
    const shift = i / 17;
    b.parts[0].x = 20 + shift;
    const p = analyze(a, b, spec).ports[0];
    const deficit = Math.max(0, Math.abs(shift) - 0.875);
    assert.ok(Math.abs(p.lock.move + Math.sign(shift) * deficit) < 1e-9);
    assert.ok(Math.abs(p.repair.w - 8.25 - deficit) < 1e-9);
    assert.ok(Math.abs(p.repair.u - 20 - Math.sign(shift) * deficit / 2) < 1e-9);
    assert.equal(p.repair.z, spec.ports[0].hole.z);
    assert.equal(p.repair.h, spec.ports[0].hole.h);
    const cut = structuredClone(spec);
    cut.ports[0].hole = p.repair;
    const recheck = analyze(a, b, cut);
    assert.equal(recheck.status, 'pass');
    assert.deepEqual(recheck.ports[0].repair, p.repair);
    b.parts[0].x += p.lock.move;
    assert.equal(analyze(a, b, spec).status, 'pass');
  }
});

test('框线和指定基准必须一致，基准本身不建议移动', () => {
  for (const field of ['radius', 'width', 'depth']) {
    const { a, b, spec } = fixture();
    b[field] += 0.01;
    const result = analyze(a, b, spec);
    assert.equal(result.status, 'incomplete');
    assert.match(result.ports[0].reason, /板框/);
  }
  const { a, b, spec } = fixture();
  spec.anchors = ['J1'];
  assert.deepEqual(analyze(a, b, spec).ports[0].lock, { min: 0, max: 0, move: 0 });
  spec.ports[0].hole.u += 1.1;
  assert.match(analyze(a, b, spec).ports[0].lockReason, /固定/);
  spec.anchors = ['H1'];
  assert.match(analyze(a, b, spec).ports[0].reason, /缺少.*H1/);
  a.parts.push(part('H1'));
  b.parts.push(part('H1', 20.1));
  b.parts[1].height = 3;
  const result = analyze(a, b, spec);
  assert.match(result.ports[0].reason, /H1.*偏移/);
  assert.equal(result.status, 'conflict');
});

test('缺少接口、换料、转向、翻面和未知型号均不可直接复用接口截面', () => {
  const cases = [
    ({ a }) => a.parts.pop(),
    ({ b }) => b.parts.pop(),
    ({ b }) => { b.parts[0].angle = 90; },
    ({ b }) => { b.parts[0].model = 'IO8'; },
    ({ b }) => { b.parts[0].side = 'bottom'; },
    ({ a, b }) => { a.parts[0].side = b.parts[0].side = 'bottom'; }
  ];
  for (const model of ['未知', '未提供', 'UNKNOWN', '', 'N/A', '?', '未知型号', '型号未知',
    '无型号', '未填写型号', '待测', '？', ' Ｎ／Ａ ', 'Unknown Model']) {
    cases.push(({ a, b }) => { a.parts[0].model = b.parts[0].model = model; });
  }
  for (const change of cases) {
    const input = fixture();
    change(input);
    const { a, b, spec } = input;
    spec.bottom = 3;
    const result = analyze(a, b, spec);
    assert.equal(result.status, 'incomplete');
    assert.equal(result.ports[0].valid, false);
    assert.ok(result.ports[0].reason);
    assert.equal(result.ports[0].repair, null);
    assert.equal(result.ports[0].lock, null);
  }
});

test('真实料号按原文比对，保留包含占位词的型号与全半角差异', () => {
  const { a, b, spec } = fixture();
  for (const model of ['NA-01', 'TBD-123', 'ＩＯ６']) {
    a.parts[0].model = b.parts[0].model = model;
    assert.equal(analyze(a, b, spec).status, 'pass');
  }
  b.parts[0].model = 'IO6';
  assert.match(analyze(a, b, spec).ports[0].reason, /接口型号变化/);
});

test('缺少一个接口不会掩盖其他接口的冲突，空清单也不能通过', () => {
  const { a, b, spec } = fixture(20, 40);
  b.parts.pop();
  b.parts[0].x += 1.5;
  const result = analyze(a, b, spec);
  assert.equal(result.status, 'conflict');
  assert.equal(result.ports[0].worst, -0.5);
  assert.equal(result.ports[1].valid, false);
  spec.ports = [];
  assert.equal(analyze(a, b, spec).status, 'incomplete');
});

test('直线段端点允许相切，原孔超限不可核算，扩孔超限仍可尝试移接口', () => {
  const { a, b, spec } = fixture(7.25);
  assert.equal(analyze(a, b, spec).status, 'pass');
  b.parts[0].x -= 1.1;
  const q = analyze(a, b, spec).ports[0];
  assert.equal(q.repair, null);
  assert.match(q.repairReason, /直线段/);
  assert.equal(q.lock.move, 0.1);
  spec.ports[0].edge = 'right';
  spec.ports[0].hole.u = 36.76;
  assert.match(analyze(a, a, spec).ports[0].reason, /直线段/);
});

test('同侧原孔相交或相接均不可核算，不同侧或上下分离的孔独立', () => {
  for (const u of [27, 28.5]) {
    const { a, b, spec } = fixture(20, u);
    const result = analyze(a, b, spec);
    assert.equal(result.status, 'incomplete');
    assert.ok(result.ports.every(p => !p.valid && /重叠/.test(p.reason)));
    spec.ports[1].edge = 'top';
    assert.equal(analyze(a, b, spec).status, 'pass');
    spec.ports[1].edge = 'bottom';
    spec.ports[1].hole.z = spec.ports[1].z = 6.01;
    assert.equal(analyze(a, b, spec).status, 'pass');
  }
});

test('扩孔触及旧孔时拒绝切削，即使相邻接口数据缺失也保留孔位约束', () => {
  const { a, b, spec } = fixture(20, 30);
  b.parts[0].x += 2.5;
  for (const remove of [false, true]) {
    if (remove) b.parts.pop();
    const [q, other] = analyze(a, b, spec).ports;
    assert.equal(q.repair, null);
    assert.match(q.repairReason, /J2.*原孔/);
    assert.equal(q.lock.move, -1.5);
    if (!remove) assert.deepEqual(other.repair, spec.ports[1].hole);
  }
});

test('两孔单独扩孔均安全，但同时扩孔重叠时拒绝两个建议', () => {
  const { a, b, spec } = fixture(20, 30);
  b.parts[0].x += 1.8;
  b.parts[1].x -= 1.8;
  const result = analyze(a, b, spec);
  assert.equal(result.status, 'conflict');
  for (const p of result.ports) {
    assert.equal(p.repair, null);
    assert.match(p.repairReason, /同时扩孔/);
    assert.equal(Math.abs(p.lock.move), 0.8);
  }
  b.parts[1].x += 0.2;
  assert.ok(analyze(a, b, spec).ports.every(p => p.repair));
});

test('连锁碰撞不依赖处理先后，首尾提案都必须拒绝', () => {
  const { a, b, spec } = fixture(20, 30, 40);
  b.parts[0].x += 1.5;
  b.parts[2].x -= 1.5;
  spec.ports[1].w = 10.2;
  for (const reverse of [false, true]) {
    if (reverse) spec.ports.reverse();
    const result = analyze(a, b, spec);
    assert.ok(result.ports.every(p => p.repair === null && /同时扩孔/.test(p.repairReason)));
  }
});

test('逐面验高，按余量升序，不以零代替未知高度，角度整圈等价', () => {
  const { a, b, spec } = fixture();
  a.parts.push(part('U1'), part('R1'));
  a.parts[0].angle = -90;
  b.parts[0].angle = 270;
  b.parts[0].height = 2.75;
  b.parts.push({ ...part('U1', 21, 19), side: 'bottom', angle: 45, model: 'M', height: 0.76 });
  b.parts.push({ ...part('U2'), height: null }, { ...part('C1'), height: 0 });
  const result = analyze(a, b, spec);
  assert.equal(result.status, 'conflict');
  assert.deepEqual(result.heights.map(h => [h.ref, h.margin]), [['U1', -0.01], ['J1', 0], ['C1', 2.75]]);
  assert.deepEqual(result.unknown, ['U2']);
  assert.deepEqual(result.changes, [
    { ref: 'J1', kind: 'edit', fields: ['height'] },
    { ref: 'U1', kind: 'edit', fields: ['x', 'y', 'angle', 'side', 'model', 'height'] },
    { ref: 'R1', kind: 'remove', fields: [] },
    { ref: 'U2', kind: 'add', fields: [] },
    { ref: 'C1', kind: 'add', fields: [] }
  ]);
});

test('所有数值字段拒绝非有限值、布尔值、空缺和数字文本', () => {
  const { a, b, spec } = fixture();
  for (const [obj, keys] of [
    [a, ['width', 'depth', 'radius']], [b.parts[0], ['x', 'y', 'angle', 'height']],
    [spec, ['top', 'bottom', 'tolerance']], [spec.ports[0], ['offset', 'z', 'w', 'h']],
    [spec.ports[0].hole, ['u', 'z', 'w', 'h']]
  ]) {
    for (const key of keys) {
      const original = obj[key];
      for (const bad of [NaN, Infinity, -Infinity, undefined, false, '1.2', null]) {
        if (key === 'height' && bad === null) continue;
        obj[key] = bad;
        assert.throws(() => analyze(a, b, spec), /有限数值/);
      }
      obj[key] = original;
    }
  }
});

test('异常结构、非物理尺寸及重号抛出中文错误', () => {
  for (const mutate of [
    ({ a }) => { a.name = ''; },
    ({ a }) => { a.source = {}; },
    ({ a }) => { a.width = 0; },
    ({ b }) => { b.radius = 23; },
    ({ b }) => { b.parts = null; },
    ({ b }) => { b.parts[0].side = 'left'; },
    ({ b }) => { b.parts[0].height = -1; },
    ({ b }) => { b.parts[0].model = {}; },
    ({ b }) => { delete b.parts[0].evidence; },
    ({ b }) => b.parts.push(part('J1')),
    ({ spec }) => { spec.tolerance = -0.1; },
    ({ spec }) => { spec.top = -1; },
    ({ spec }) => { spec.anchors = ['H1', 'H1']; },
    ({ spec }) => { spec.ports[0].hole = null; },
    ({ spec }) => { spec.ports[0].hole.w = 0; },
    ({ spec }) => { spec.ports[0].h = -1; },
    ({ spec }) => { spec.ports[0].edge = 'east'; },
    ({ spec }) => spec.ports.push(port('J1', 50))
  ]) {
    const input = fixture();
    mutate(input);
    assert.throws(() => analyze(input.a, input.b, input.spec), /[\u4e00-\u9fff]/);
  }
});
