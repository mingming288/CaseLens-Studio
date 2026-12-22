'use strict';
// One workflow for the CLI and the offline viewer. Every plan starts from B.
(function (root) {
  const analyzePair = typeof module === 'object' ? require('./core').analyze : root.analyze;
  const copy = x => JSON.parse(JSON.stringify(x));
  const directions = { left: '左', right: '右', up: '上', down: '下' };
  const edges = { left: '左边', right: '右边', top: '上边', bottom: '下边' };
  const sides = { top: '上盖', bottom: '底盖' };
  const labels = { conflict: '存在冲突', incomplete: '待核实', pass: '已通过' };
  const names = { x: 'X', y: 'Y', angle: '旋转', side: '安装面', model: '型号', height: '高度' };
  const types = { synthetic: '合成样例', eda: 'EDA 采集', trial: 'EDA 副本试改' };
  const number = v => Number.isFinite(v) ? v.toFixed(6).replace(/(\.\d{2})0+$/, '$1').replace(/(\.\d{2,}?[1-9])0+$/, '$1') : '—';
  const signed = x => (x > 0 ? '+' : '') + number(x);
  const axis = p => ['top', 'bottom'].includes(p.edge) ? 'x' : 'y';
  function count(result) {
    const failed = result.ports.filter(p => p.valid && p.worst < 0).length;
    const high = result.heights.filter(p => p.margin < 0).length;
    return { failed, high, conflicts: failed + high, missing: result.unknown.length,
      blocked: result.ports.filter(p => !p.valid).length };
  }
  function unpack(data) {
    if (!data || !data.a || !data.b || !data.spec) throw new Error('请导入包含 a、b、spec 的 bundle.json');
    return {a: data.a, b: data.b, spec: data.spec};
  }
  function propose(bundle, policy, current) {
    if (!['lock', 'expand'].includes(policy)) throw new Error('无法识别的修正方式');
    const {a, b, spec} = copy(unpack(bundle));
    const edits = [], blocked = [];
    for (const p of current.ports) {
      if (!p.valid) { blocked.push({ref: p.ref, reason:p.reason}); continue; }
      if (p.worst >= 0) continue;
      const port = spec.ports.find(s => s.ref === p.ref);
      if (policy === 'lock') {
        if (!p.lock) { blocked.push({ref: p.ref, reason:p.lockReason}); continue; }
        const part = b.parts.find(c => c.ref === p.ref);
        const key = axis(port);
        const before = part[key];
        part[key] = Number((part[key] + p.lock.move).toFixed(11));
        edits.push({ref: p.ref, axis:key, delta:p.lock.move, before, after:part[key]});
      } else {
        if (!p.repair) { blocked.push({ref:p.ref, reason:p.repairReason}); continue; }
        edits.push({ref: p.ref, extra: p.extra, before:port.hole, after:p.repair});
        port.hole = copy(p.repair);
      }
    }
    return { policy, edits, blocked, result:analyzePair(a, b, spec), simulated:{a,b,spec} };
  }
  function review(bundle) {
    const {a,b,spec} = unpack(bundle);
    const current = analyzePair(a, b, spec);
    const base = analyzePair(a, a, spec);
    return { base, current, lock:propose(bundle,'lock',current), expand:propose(bundle,'expand',current) };
  }
  const extras = extra => Object.entries(directions).filter(([key]) => extra[key] > 0)
    .map(([key,label]) => '向' + label + '扩 ' + number(extra[key])).join('、') || '无需扩孔';
  function describe(edit) {
    return edit.axis
      ? edit.ref + ' 沿 ' + edit.axis.toUpperCase() + ' 轴移动 ' + signed(edit.delta) + ' mm，坐标 ' + number(edit.before) + ' → ' + number(edit.after)
      : edit.ref + ' ' + extras(edit.extra) + ' mm，孔中心 (' + number(edit.after.u) + ', ' + number(edit.after.z) + ')，宽 × 高 ' + number(edit.after.w) + ' × ' + number(edit.after.h);
  }
  function diff(change, bundle) {
    if (change.kind !== 'edit') return change.kind === 'add' ? '新增器件' : '已移除';
    const a = bundle.a.parts.find(p => p.ref === change.ref);
    const b = bundle.b.parts.find(p => p.ref === change.ref);
    function show(k,v) {
      if (v == null) return '待测';
      if (k === 'side') return v === 'top' ? '顶面' : '底面';
      if (k === 'angle') return number(v) + '°';
      return typeof v === 'number' ? number(v) : String(v);
    }
    return change.fields.map(k => (names[k] || k) + ' ' + show(k,a[k]) + ' → ' + show(k,b[k])).join('，');
  }
  function supplement(bundle, ref, height, evidence, byModel) {
    const data = copy(unpack(bundle));
    if (!Number.isFinite(height) || height < 0 || !String(evidence || '').trim()) throw new Error('请填写非负高度和测量依据');
    const target = data.b.parts.find(part => part.ref === ref);
    if (!target || target.height != null) throw new Error('仅允许补录缺少高度的器件');
    if (byModel && !canGroup(target.model)) throw new Error('型号不明，无法批量补录');
    for (const part of data.b.parts) {
      if (part.height == null && (part.ref === ref || (byModel && part.model === target.model && part.side === target.side))) {
        part.height = height;
        part.evidence = '人工补录 · ' + String(evidence).trim();
      }
    }
    analyzePair(data.a,data.b,data.spec);
    return data;
  }
  function canGroup(model) {
    return !!model && !/^(unknown|null|undefined|tbd|未指定|未知|未标注|未填写|未确认|未识别|缺失|待定|暂无|n\/?a|none|无|未提供|[-—?]+)$/i.test(model.trim()) && !!model.trim();
  }
  function missingGroups(board) {
    const groups = new Map();
    for (const p of board.parts) {
      if (p.height!==null) continue;
      const key = JSON.stringify([p.side,p.model,canGroup(p.model)?null:p.ref]);
      if (!groups.has(key)) groups.set(key,{model:p.model,side:p.side,refs:[]});
      groups.get(key).refs.push(p.ref);
    }
    return Array.from(groups.values()).sort((a,b)=>b.refs.length-a.refs.length);
  }
  function markdown(input, result = review(input)) {
    const {a,b,spec} = input;
    const text = v => String(v ?? '').replace(/[\r\n]+/g,' ').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/[\\|*_~!#[\]()>$]/g, '\\$&');
    const lines = ['# CaseLens 板壳复检报告', '', '以 mm 为单位，正数为余量，负数为干涉。数值已扣除单边公差。',''];
    for (const [tag,board] of [['基准 A',a],['待检 B',b]]) {
      lines.push('- ' + tag + '　' + text(board.name) + ' · ' + text(types[board.source.kind] || board.source.kind) + ' · ' + board.parts.length + ' 个位号 · ' + number(board.width) + ' × ' + number(board.depth));
      if (board.source.sha256) lines.push('  - 原始 PCB SHA256　' + text(board.source.sha256));
      if (board.source.change) lines.push('  - 试改记录　' + text(JSON.stringify(board.source.change)));
      if (board.source.note) lines.push('  - ' + text(board.source.note));
    }
    lines.push('- 外壳　' + text(spec.description), '- 上盖 ' + number(spec.top) + '，底盖 ' + number(spec.bottom) + '，单边公差 ' + number(spec.tolerance),
      '- 基准位号　' + (spec.anchors?.map(text).join('、') || '未指定，仅对齐板框'), '');
    function section(title, r) {
      const c = count(r);
      lines.push('## ' + title + ' · ' + labels[r.status], '', c.conflicts + ' 项冲突，' + c.missing + ' 个缺失高度，' + c.blocked + ' 个接口无法核实。', '',
        '| 接口 | 左 | 右 | 上 | 下 | 相对 A 偏移 |', '| --- | ---: | ---: | ---: | ---: | ---: |');
      for (const p of r.ports) {
        lines.push('| ' + text(p.ref) + ' | ' + (p.valid ? [...Object.keys(directions).map(k=>signed(p.margins[k])),signed(p.shift)].join(' | ') : text(p.reason) + ' | — | — | — | —') + ' |');
      }
      lines.push('');
      for (const issue of r.issues) lines.push('- ' + text(issue));
      for (const p of r.heights.filter(p => p.margin < 0)) lines.push('- ' + text(p.ref) + ' ' + sides[p.side] + '净空 ' + signed(p.margin) + '，器件高 ' + number(p.height));
      if (r.unknown.length && r.unknown.length<=10) lines.push('- 待测高度　' + r.unknown.map(text).join('、'));
      lines.push('');
    }
    section('原板 A',result.base);
    section('改版 B',result.current);
    for (const p of result.current.ports.filter(p => p.valid)) {
      lines.push('- ' + text(p.ref) + '　' + (p.lock ? '锁壳时相对 A 的允许偏移为 [' + signed(p.lock.min) + ', ' + signed(p.lock.max) + ']' : text(p.lockReason)));
    }
    lines.push('', '### 位号变化','');
    for (const ch of result.current.changes) lines.push('- ' + text(ch.ref) + '　' + text(diff(ch,input)));
    if (!result.current.changes.length) lines.push('无变化。');
    for (const [key,title] of [['lock','锁定旧壳'],['expand','允许扩孔']]) {
      const plan = result[key];
      lines.push('', '### ' + title + '建议','');
      for (const edit of plan.edits) lines.push('- ' + text(describe(edit)));
      for (const stop of plan.blocked) lines.push('- ' + text(stop.ref + '　' + stop.reason));
      if (!plan.edits.length) lines.push('未模拟任何修改。');
      lines.push('');
      section(title + '复检',plan.result);
    }
    const groups=missingGroups(b);
    if(groups.length) {
      lines.push('## B 版待测高度 · '+groups.length+' 组','','相同型号和安装面仅供安排测量。先确认装配条件一致，再决定能否共用高度。','',
        '| 型号 | 安装面 | 数量 | 位号 |','| --- | --- | ---: | --- |');
      for(const g of groups) lines.push('| '+text(g.model || '未知')+' | '+(g.side==='top'?'顶面':'底面')+' | '+g.refs.length+' | '+g.refs.map(text).join('、')+' |');
      lines.push('');
    }
    lines.push('## 高度补录依据','');
    const manual = b.parts.filter(p => /^人工补录/.test(p.evidence));
    for (const p of manual) lines.push('- ' + text(p.ref) + '　' + number(p.height) + '　' + text(p.evidence));
    if (!manual.length) lines.push('本轮未人工补录。');
    lines.push('', '各方案分别从 B 出发，只模拟所列调整，未写回 PCB。范围仅含直边矩形通孔、给定插头截面及平面净高。零余量位于公差边界。布线、强度、内部结构和真实装配需另行验证。','');
    return lines.join('\n');
  }
  const api = { review, count, number, signed, describe, diff, supplement, canGroup, missingGroups, markdown, labels, directions, edges, sides, types, axis, unpack, copy, extras };
  if (typeof module === 'object') module.exports = api;
  else root.CaseLens = api;
})(globalThis);
