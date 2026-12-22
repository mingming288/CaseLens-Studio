'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { review, supplement } = require('../workflow');

const samples = {
  a: require('../samples/a.json'),
  b: require('../samples/b.json'),
  spec: require('../samples/shell.json')
};
const byRef = (rows, ref) => rows.find(row => row.ref === ref);

test('A → A 全部通过，两个方案都不提出修改', () => {
  const { a, spec } = structuredClone(samples);
  const { base, current, lock, expand } = review({ a, b: a, spec });
  assert.equal(current.status, 'pass');
  assert.deepEqual(current, base);
  assert.deepEqual(current.changes, []);
  assert.equal(current.heights.length, 44);
  const tightest = Math.min(...current.heights.map(h => h.margin));
  assert.equal(tightest, 0.15);
  assert.deepEqual(current.heights.filter(h => h.margin === tightest).map(h => h.ref).sort(),
    ['C10', 'C9', 'J1']);
  for (const plan of [lock, expand]) {
    assert.deepEqual(plan.edits, []);
    assert.deepEqual(plan.blocked, []);
    assert.deepEqual(plan.result, current);
  }
});

test('A → B 同时报出接口偏移、按键超高和缺失高度，保留五处变更', () => {
  const input = structuredClone(samples);
  const { base, current } = review(input);
  assert.deepEqual(input, samples);
  assert.equal(base.status, 'pass');
  assert.equal(current.status, 'conflict');
  assert.deepEqual(Object.fromEntries(current.changes.map(c => [c.ref, c.fields])), {
    J1: ['x'], SW1: ['model', 'height'], U3: ['height'], C5: ['y'], C6: ['y']
  });
  const port = byRef(current.ports, 'J1');
  assert.equal(port.shift, 1.2);
  assert.deepEqual(port.margins, { left: 1.55, right: -0.85, up: 0.35, down: 0.35 });
  assert.deepEqual(byRef(current.ports, 'J2'), byRef(base.ports, 'J2'));
  assert.equal(byRef(current.ports, 'J2').worst, 0.45);
  assert.equal(byRef(current.heights, 'SW1').margin, -0.4);
  assert.deepEqual(current.unknown, ['U3']);
});

test('锁壳只回移 J1，扩孔只改右边界，分别复检后仍有 SW1 和 U3', () => {
  const input = structuredClone(samples);
  const { lock, expand } = review(input);
  const locked = structuredClone(samples);
  byRef(locked.b.parts, 'J1').x = 48.61;
  assert.deepEqual(lock.simulated, locked);
  assert.deepEqual(lock.edits, [{ ref: 'J1', axis: 'x', delta: -0.85, before: 49.46, after: 48.61 }]);

  const expanded = structuredClone(samples);
  byRef(expanded.spec.ports, 'J1').hole = { u: 48.685, z: 1.8, w: 12.05, h: 5.2 };
  assert.deepEqual(expand.simulated, expanded);
  assert.equal(expand.edits.length, 1);
  assert.equal(expand.edits[0].ref, 'J1');
  assert.deepEqual(expand.edits[0].extra, { left: 0, right: 0.85, up: 0, down: 0 });

  for (const { result, simulated, blocked } of [lock, expand]) {
    assert.deepEqual(blocked, []);
    assert.deepEqual(result, review(simulated).current);
    assert.equal(result.status, 'conflict');
    assert.equal(byRef(result.ports, 'J1').worst, 0);
    assert.equal(byRef(result.ports, 'J2').worst, 0.45);
    assert.deepEqual(result.heights.filter(h => h.margin < 0).map(h => h.ref), ['SW1']);
    assert.deepEqual(result.unknown, ['U3']);
  }
  assert.deepEqual(input, samples);
});

test('独立薄壳样例，上盖 1.90、按键 2.00、单边公差 0.30，净空为 −0.40 mm', () => {
  const { a, spec } = structuredClone(samples);
  a.parts = a.parts.filter(p => ['H1', 'H2', 'J1', 'SW1'].includes(p.ref));
  spec.ports = [byRef(spec.ports, 'J1')];
  spec.top = 1.9;
  spec.tolerance = 0.3;
  byRef(a.parts, 'J1').height = 1.5;
  byRef(a.parts, 'SW1').height = 1.5;
  const b = structuredClone(a);
  byRef(b.parts, 'SW1').height = 2;
  const { base, current, lock, expand } = review({ a, b, spec });
  assert.equal(base.status, 'pass');
  for (const result of [current, lock.result, expand.result]) {
    assert.equal(result.status, 'conflict');
    assert.equal(byRef(result.heights, 'SW1').margin, -0.4);
  }
});

test('两方案恢复矮按键后仍需核实，补录 U3 并保留依据后通过', () => {
  const { lock, expand } = review(structuredClone(samples));
  for (const { simulated } of [lock, expand]) {
    const input = structuredClone(simulated);
    Object.assign(byRef(input.b.parts, 'SW1'), { model: 'KEY-LOW', height: 2 });
    assert.equal(review(input).current.status, 'incomplete');
    assert.throws(() => supplement(input, 'U3', 1.15, '  '));
    const revised = supplement(input, 'U3', 1.15, '验收样例的预设值');
    assert.equal(byRef(input.b.parts, 'U3').height, null);
    assert.match(byRef(revised.b.parts, 'U3').evidence, /验收样例的预设值/);
    const { current } = review(revised);
    assert.equal(current.status, 'pass');
    assert.deepEqual(current.unknown, []);
    assert.equal(byRef(current.heights, 'U3').margin, 1.6);
  }
});
