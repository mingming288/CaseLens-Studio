// All distances are in mm. U increases with board X on horizontal walls and
// with board Y on vertical walls, regardless of the outside viewing direction.
(function () {
  'use strict';

  function requireValue(condition, message) {
    if (!condition) throw new TypeError(message);
  }

  function record(value, label) {
    requireValue(value !== null && typeof value === 'object' && !Array.isArray(value),
      label + '必须是对象');
  }

  function nonempty(value, label) {
    requireValue(typeof value === 'string' && value.trim() !== '', label + '必须是非空文本');
  }

  function uniqueRef(value, refs, label) {
    nonempty(value, label + '位号');
    requireValue(value === value.trim(), label + '位号首尾不能含空格');
    requireValue(!refs.has(value), label + '位号重复 ' + value);
    refs.add(value);
  }

  function numbers(obj, keys, label) {
    for (const key of keys) {
      requireValue(Number.isFinite(obj[key]), label + '.' + key + '必须是有限数值');
    }
  }

  function readBoard(board, label) {
    record(board, label);
    nonempty(board.name, label + '名称');
    record(board.source, label + '来源');
    nonempty(board.source.kind, label + '来源类型');
    numbers(board, ['width', 'depth', 'radius'], label);
    requireValue(board.width > 0 && board.depth > 0, label + '板框长宽必须大于零');
    requireValue(board.radius >= 0 && board.radius <= Math.min(board.width, board.depth) / 2,
      label + '圆角半径须在零与短边一半之间');
    requireValue(Array.isArray(board.parts), label + '器件清单必须是数组');
    const refs = new Set();
    const parts = new Map();
    for (const p of board.parts) {
      record(p, label + '器件');
      uniqueRef(p.ref, refs, label);
      const name = label + ' ' + p.ref;
      numbers(p, ['x', 'y', 'angle'], name);
      requireValue(p.side === 'top' || p.side === 'bottom', name + '安装面须为 top 或 bottom');
      requireValue(p.height === null || (Number.isFinite(p.height) && p.height >= 0),
        name + '高度须为非负有限数值，未知请填 null');
      requireValue(typeof p.model === 'string', name + '型号须为文本');
      requireValue(typeof p.evidence === 'string', name + '高度依据须为文本');
      parts.set(p.ref, p);
    }
    return parts;
  }

  function readConstraints(spec) {
    record(spec, '外壳约束');
    numbers(spec, ['top', 'bottom', 'tolerance'], '外壳');
    requireValue(spec.top >= 0 && spec.bottom >= 0 && spec.tolerance >= 0, '板面限高与公差不能为负');
    requireValue(Array.isArray(spec.anchors), '定位基准必须是位号数组');
    const anchors = new Set();
    for (const ref of spec.anchors) uniqueRef(ref, anchors, '定位基准');
    requireValue(Array.isArray(spec.ports), '接口清单必须是数组');
    const refs = new Set();
    for (const p of spec.ports) {
      record(p, '接口');
      uniqueRef(p.ref, refs, '接口');
      requireValue(['left', 'right', 'top', 'bottom'].includes(p.edge), p.ref + '所在板边无效');
      numbers(p, ['offset', 'z', 'w', 'h'], p.ref + '接口');
      record(p.hole, p.ref + '原孔');
      numbers(p.hole, ['u', 'z', 'w', 'h'], p.ref + '原孔');
      requireValue(p.w > 0 && p.h > 0 && p.hole.w > 0 && p.hole.h > 0,
        p.ref + '接口与开孔宽高必须大于零');
    }
    return anchors;
  }

  // Remove floating-point noise at contact. Keep an extra digit on centres and
  // dimensions so that rechecking a repaired opening cannot create a new clash.
  function clean(value) {
    requireValue(Number.isFinite(value), '几何计算超出数值范围，请检查输入单位');
    return Number(value.toFixed(11)) || 0;
  }

  function gap(value) {
    return Math.abs(value) < 1e-10 ? 0 : clean(value);
  }

  function changed(a, b) {
    return gap(a - b) !== 0;
  }

  function rotated(a, b) {
    return changed((a % 360 + 360) % 360, (b % 360 + 360) % 360);
  }

  function changedParts(before, after) {
    const changes = [];
    for (const [ref, old] of before) {
      const part = after.get(ref);
      if (!part) {
        changes.push({ ref, kind: 'remove', fields: [] });
        continue;
      }
      const fields = ['x', 'y', 'angle', 'side', 'model', 'height'].filter(key => {
        if (key === 'angle') return rotated(old.angle, part.angle);
        if (typeof old[key] === 'number' && typeof part[key] === 'number') {
          return changed(old[key], part[key]);
        }
        return old[key] !== part[key];
      });
      if (fields.length) changes.push({ ref, kind: 'edit', fields });
    }
    for (const ref of after.keys()) {
      if (!before.has(ref)) changes.push({ ref, kind: 'add', fields: [] });
    }
    return changes;
  }

  function registration(a, b, before, after, anchors) {
    const errors = [];
    if (changed(a.width, b.width) || changed(a.depth, b.depth) || changed(a.radius, b.radius)) {
      errors.push('两版板框尺寸或圆角半径不同，无法沿用原孔坐标');
    }
    for (const ref of anchors) {
      const old = before.get(ref);
      const part = after.get(ref);
      if (!old || !part) errors.push('缺少定位基准 ' + ref);
      else if (changed(old.x, part.x) || changed(old.y, part.y)) errors.push('定位基准 ' + ref + ' 发生偏移');
    }
    return errors;
  }

  function horizontal(edge) {
    return edge === 'top' || edge === 'bottom';
  }

  function outside(board, edge, rect) {
    const length = horizontal(edge) ? board.width : board.depth;
    return gap(rect.u - rect.w / 2 - board.radius) < 0 ||
      gap(length - board.radius - rect.u - rect.w / 2) < 0;
  }

  // Distinct apertures need a positive strip of material between them. This
  // check concerns holes on one wall, not contact of a connector with a hole.
  function meet(a, b) {
    return gap(Math.abs(a.u - b.u) - (a.w + b.w) / 2) <= 0 &&
      gap(Math.abs(a.z - b.z) - (a.h + b.h) / 2) <= 0;
  }

  function neighbour(ports, p, rect) {
    return ports.find(q => p !== q && p.edge === q.edge && meet(rect, q.hole));
  }

  const unknownModel = /^(?:[-—–?]+|(?:型号)?(?:未知|未标注|未填写|未指定|未确认|未识别|未提供|无|缺失|待定|暂无|待测|待确认|不明|不详)(?:型号)?|unknown(?: model)?|null|undefined|n\/?a|none|tbd)$/i;

  function isKnownModel(model) {
    if (typeof model !== 'string') return false;
    // Fold full-width placeholders only. Actual part numbers must match verbatim.
    const label = model.normalize('NFKC').trim();
    return label.length > 0 && !unknownModel.test(label);
  }

  function invalidReason(board, ports, p, old, part) {
    if (outside(board, p.edge, p.hole)) return '原孔超出板边直线段';
    const hit = neighbour(ports, p, p.hole);
    if (hit) return '原孔与 ' + hit.ref + ' 开孔相接或重叠';
    if (!old || !part) return !old ? '基准版缺少此位号' : '待检版缺少此位号';
    if (old.side !== part.side) return '接口安装面发生变化';
    if (part.side !== 'top') return '仅支持顶面接口';
    if (!isKnownModel(old.model) || !isKnownModel(part.model)) return '接口型号未知';
    if (old.model !== part.model) return '接口型号变化，需重新确认截面';
    if (rotated(old.angle, part.angle)) return '接口朝向变化，需重新确认截面';
    const normal = horizontal(p.edge) ? 'y' : 'x';
    if (changed(old[normal], part[normal])) return '接口沿板边法向移动，需核实伸出量';
    return '';
  }

  function fit(board, spec, p, old, part, anchored) {
    const { ref, edge, hole } = p;
    const axis = horizontal(edge) ? 'x' : 'y';
    const origin = clean(old[axis] + p.offset);
    const center = clean(part[axis] + p.offset);
    const shift = gap(center - origin);
    const du = center - hole.u;
    const dz = p.z - hole.z;
    const roomU = (hole.w - p.w) / 2 - spec.tolerance;
    const roomZ = (hole.h - p.h) / 2 - spec.tolerance;
    const margins = {
      left: gap(roomU + du), right: gap(roomU - du),
      up: gap(roomZ - dz), down: gap(roomZ + dz)
    };
    const worst = Math.min(...Object.values(margins));

    // Project B's displacement onto the feasible interval, expressed from A.
    let lock = null;
    const reasons = [];
    if (gap(roomU) < 0) reasons.push('原孔宽度不足');
    if (margins.up < 0 || margins.down < 0) reasons.push('沿板边移动无法消除竖向干涉');
    if (anchored && worst < 0) reasons.push('接口兼作定位基准，位置已固定');
    if (!reasons.length) {
      const min = anchored ? 0 : gap(hole.u - origin - roomU);
      const max = anchored ? 0 : gap(hole.u - origin + roomU);
      const move = gap(Math.max(min, Math.min(max, shift)) - shift);
      lock = { min, max, move };
    }

    // Each edge moves independently. The new centre follows the midpoint of
    // the retained and extended edges, even when only one edge needs cutting.
    const extra = {};
    for (const side of Object.keys(margins)) extra[side] = Math.max(0, -margins[side]);
    const repair = {
      u: extra.right === extra.left ? hole.u : clean(hole.u + (extra.right - extra.left) / 2),
      z: extra.up === extra.down ? hole.z : clean(hole.z + (extra.up - extra.down) / 2),
      w: extra.left || extra.right ? clean(hole.w + extra.left + extra.right) : hole.w,
      h: extra.down || extra.up ? clean(hole.h + extra.down + extra.up) : hole.h
    };
    let repairReason = '';
    const hit = neighbour(spec.ports, p, repair);
    if (outside(board, edge, repair)) repairReason = '扩孔将超出板边直线段';
    else if (hit) repairReason = '扩孔将接触或侵入 ' + hit.ref + ' 原孔';
    return {
      ref, valid: true, reason: '', origin, center, shift, margins, worst, extra,
      repair: repairReason ? null : repair, lock, lockReason: reasons.join('，'), repairReason
    };
  }

  function checkTogether(ports, constraints) {
    // Compare the whole candidate set before discarding any proposal. This
    // catches chains such as A touching B and B touching C in either order.
    const blocked = new Map();
    for (let i = 0; i < ports.length; i++) {
      if (!ports[i].repair) continue;
      for (let j = i + 1; j < ports.length; j++) {
        if (constraints[i].edge !== constraints[j].edge || !ports[j].repair) continue;
        if (meet(ports[i].repair, ports[j].repair)) {
          blocked.set(i, ports[j].ref);
          blocked.set(j, ports[i].ref);
        }
      }
    }
    for (const [i, other] of blocked) {
      ports[i].repair = null;
      ports[i].repairReason = '同时扩孔将与 ' + other + ' 的新孔相接或重叠';
    }
  }

  function analyze(a, b, spec) {
    const before = readBoard(a, '基准版');
    const after = readBoard(b, '待检版');
    const anchors = readConstraints(spec);
    const issues = registration(a, b, before, after, anchors);
    const blocked = issues.join('，');
    if (!before.size || !after.size) issues.push('器件清单为空，无法完成复检');
    if (!spec.ports.length) issues.push('尚未指定接口与开孔');
    const ports = spec.ports.map(p => {
      const old = before.get(p.ref);
      const part = after.get(p.ref);
      const reason = blocked || invalidReason(b, spec.ports, p, old, part);
      if (reason) {
        if (!blocked) issues.push(p.ref + ' ' + reason);
        return { ref: p.ref, valid: false, reason, lock: null, repair: null };
      }
      return fit(b, spec, p, old, part, anchors.has(p.ref));
    });
    checkTogether(ports, spec.ports);

    const heights = [];
    const unknown = [];
    for (const { ref, side, height } of after.values()) {
      if (height === null) unknown.push(ref);
      else heights.push({ ref, side, height, margin: gap(spec[side] - height - spec.tolerance) });
    }
    heights.sort((x, y) => x.margin - y.margin);
    if (unknown.length) issues.push('待检版有 ' + unknown.length + ' 个器件高度未知');
    const conflict = heights.some(h => h.margin < 0) || ports.some(p => p.valid && p.worst < 0);
    const status = conflict ? 'conflict' : issues.length ? 'incomplete' : 'pass';
    return { status, issues, ports, heights, unknown, changes: changedParts(before, after) };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { analyze, isKnownModel };
  else Object.assign(globalThis, { analyze, isKnownModel });
})();
