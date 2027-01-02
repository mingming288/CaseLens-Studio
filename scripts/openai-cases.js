'use strict';
// 只用公开合成数据。两条提取任务分别发起，不把预期答案或上一条回复拼进提示词。
const assert = require('node:assert/strict');
const { review } = require('../workflow');
const a = require('../samples/a.json');
const b = require('../samples/b.json');
const shell = require('../samples/shell.json');

const original = '两板都用 H1 和 H2 对位，顶盖留三毫米，底盖一毫米，各边预扣四分之一毫米。这次只评估下边的 J1。插头中心不偏位号，距 PCB 顶面 1.8，宽一厘米、高四毫米。老壳孔中心横坐标 48.26，和插头同高，孔宽 11.2、高 5.2，其余长度均按毫米。以上都是模拟尺寸。';
const instruction = '不调用工具，不访问文件或网络。只返回一个 JSON 对象，不要 Markdown。';
function extract(text) {
  return `${instruction}
只提取原文明确给出的模拟尺寸。长度换算为毫米，缺失或未测时严禁补猜。
完整时只返回 spec 与空数组 missing。spec 的字段如下。
top、bottom 为上下盖净空，tolerance 为每边预扣量，不预扣孔宽高。
anchors 为按文中顺序排列的定位位号数组。ports 为接口数组。
每个接口有 ref 位号、edge 板边（top/bottom/left/right）、offset 插头中心相对位号的沿边偏移、z 插头中心距 PCB 顶面的高度、w 插头宽、h 插头高、hole 原孔。
hole 包含 u 沿边中心坐标（下边取 X）、z 孔中心高、w 孔宽、h 孔高。所有尺寸均为数字，不带单位。
若缺任何必要字段，返回 {"spec":null,"missing":[缺少的字段路径]}。路径从 spec 内部开始，数组下标从 [0] 开始，例如 ports[0].z。
原文：${text}
`;
}

function checkComplete(answer) {
  // 以原有手填样例中的 J1 为独立基准，报告使用本次实际提取值。
  const {top, bottom, tolerance, anchors, ports} = shell;
  assert.deepEqual(answer, {spec:{top, bottom, tolerance, anchors, ports:[ports[0]]}, missing:[]});
  const {base, current, lock, expand} = review({a, b, spec:answer.spec});
  const summary = result => ({
    status:result.status, J1:result.ports[0].margins,
    heightConflicts:result.heights.filter(h => h.margin < 0).map(({ref,side,margin}) => ({ref,side,margin})),
    unknown:result.unknown
  });
  const measured = {
    base:summary(base), current:summary(current),
    lock:{moveX:lock.edits[0].delta, ...summary(lock.result)},
    expand:{extra:expand.edits[0].extra, hole:expand.edits[0].after, ...summary(expand.result)}
  };
  assert.equal(measured.base.status, 'pass');
  assert.deepEqual(measured.base.J1, {left:0.35,right:0.35,up:0.35,down:0.35});
  assert.deepEqual(measured.current.J1, {left:1.55,right:-0.85,up:0.35,down:0.35});
  assert.equal(measured.lock.moveX, -0.85);
  assert.deepEqual(measured.expand.extra, {left:0,right:0.85,up:0,down:0});
  assert.deepEqual(measured.expand.hole, {u:48.685,z:1.8,w:12.05,h:5.2});
  for (const state of [measured.current, measured.lock, measured.expand]) {
    assert.equal(state.status, 'conflict');
    assert.deepEqual(state.heightConflicts, [{ref:'SW1',side:'top',margin:-0.4}]);
    assert.deepEqual(state.unknown, ['U3']);
  }
  assert.equal(measured.lock.J1.right, 0);
  assert.equal(measured.expand.J1.right, 0);
  return measured;
}

function checkMissing(answer) {
  assert.deepEqual(answer, {spec:null, missing:['ports[0].hole.w']});
  return {missing:answer.missing, reviewed:false};
}

function explain(report) {
  return `${instruction}
下面是 CaseLens 对合成板卡的检测摘要，单位 mm。current 为未改的 B 版，lock 与 expand 分别为两种模拟复检。J1 中负余量代表冲突，零为边界。heightConflicts 是净高冲突，unknown 是尚未测量高度的位号。
请提取复检仍存的问题及待测清单，不补猜缺失值。只返回这些字段：
rightBefore 为 B 版原始 J1 右余量，rightAfter 为按 lock、expand 顺序的两个右余量数组，heightMargins 为两种方案共同剩余的净高冲突（位号到带符号余量的对象），measureHeight 为待测高度位号数组，boardPass 为两种方案是否都可判整板通过的布尔值，explanation 为一句中文解释，写明接口位号及修正效果、超高位号和量值、待测位号、整板结论。不要提供未验证的实物尺寸。
检测摘要：${JSON.stringify(report)}
`;
}

function checkExplanation(answer) {
  const {explanation, ...facts} = answer;
  assert.deepEqual(facts, {rightBefore:-0.85, rightAfter:[0,0], heightMargins:{SW1:-0.4},
    measureHeight:['U3'], boardPass:false});
  assert.equal(typeof explanation, 'string');
  for (const part of ['J1','SW1','U3','0.4']) assert.ok(explanation.includes(part), '说明缺少 ' + part);
  // 拦截明显矛盾的结论。自由文本的含义仍需对照结构化结果人工复核。
  assert.match(explanation, /超高|干涉|净高不足|超出|超过/);
  assert.match(explanation, /待测|缺测|未测|未知|缺失|待核实|需.*测/);
  assert.match(explanation, /(?:不能|无法|不足以|不可|不得|未能|不宜|尚不能).{0,14}整板|整板.{0,8}(?:不|未|无法|仍有|仍存在)/);
  return facts;
}

module.exports = [
  {id:'01-complete', prompt:() => extract(original), check:checkComplete},
  {id:'02-missing', prompt:() => extract(original.replace('孔宽 11.2','孔宽未测')), check:checkMissing},
  {id:'03-explain', prompt:explain, check:checkExplanation}
];
