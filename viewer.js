'use strict';
(() => {
  const {review, count, number:n, signed, describe, diff, supplement, canGroup, missingGroups, markdown,
    labels, directions, edges, sides, types, axis, unpack, copy, extras} = window.CaseLens;
  const {face, board, section, escape:e} = window.Drawing;
  const $=id=>document.getElementById(id);
  const sets=JSON.parse($('bundle').textContent);
  const modal=$('modal');
  let index=0,data,report,mode,policy,active,tab,portIndex,partRef,timer,edited;
  const button=(cmd,value,title,cls='',attr='')=>`<button type="button" data-do="${cmd}" data-val="${e(value)}" class="${cls}" ${attr}>${title}</button>`;
  const switcher=(cmd,choices,key)=>`<div class="segments">${Object.entries(choices).map(([val,label])=>button(cmd,val,label,key===val?'on':'',`aria-pressed="${key===val}"`)).join('')}</div>`;
  const badge=status=>`<span class="pill ${status}">${labels[status]}</span>`;
  const source=board=>Object.hasOwn(types,board.source.kind)?types[board.source.kind]:'自定义快照';
  const title=b=>b.b.name.replace(/ · Rev [AB]$/i,'');
  const keyval=(label,value,cls='')=>`<div><span>${e(label)}</span><b class="${cls}">${e(value)}</b></div>`;
  const margin=v=>typeof v==='number'?(v<0?'hot':'good'):'warn';
  const units=v=>n(v)+' mm';
  function display() { return active ? report[policy].result : report.current; }
  function currentData() { return active ? report[policy].simulated : data; }
  function selectData(i) {
    const test=unpack(sets[i]);
    const initial=review(test);
    index=i;data=copy(test);report=initial;
    policy='lock'; active=false; edited=false; tab='faults'; $('filter').value='';
    portIndex=Math.max(0,report.current.ports.findIndex(p=>!p.valid || p.worst<0));
    mode=data.spec.ports.length?'face':'board';
    partRef=report.current.heights[0]?.ref || '';
    if (!count(report.current).conflicts && report.current.status==='pass') tab='ports';
    render();
  }
  function update(candidate, keepFields=false) {
    const r=review(candidate);
    data=candidate;report=r;active=false;edited=true;
    if(!data.spec.ports[portIndex]) portIndex=0;
    if(!data.spec.ports.length && mode==='face') mode='board';
    render(keepFields);
  }
  function summary() {
    const r=display(), c=count(r), {b,spec}=data;
    const metric=(label,value,cls='')=>`<div class="stat"><span>${label}</span><b class="${cls}">${String(value).padStart(2,'0')}</b></div>`;
    $('summary').innerHTML=`<div>
      <div class="chooser"><h1>${e(title(data))} <span style="font-weight:450;color:#738295">A → B</span></h1>
      ${badge(r.status)}${sets.length>1?button('switch','','切换样例 ⌄'):''}</div>
      <div class="meta"><span>${source(b)}${edited?' · 已调整':''}</span><span>${n(b.width)} × ${n(b.depth)} mm</span><span>${b.parts.length} 个位号</span><span>${spec.ports.length} 个接口</span>${button('source','','查看来源','link')}</div></div>
      <div class="stats">${metric('位号变化',r.changes.length)}${metric('冲突项',c.conflicts,c.conflicts?'hot':'good')}${metric('缺少高度',c.missing,c.missing?'warn':'good')}</div>`;
  }
  function visual() {
    const bundle=currentData(), {b,spec}=bundle, r=display(), p=r.ports[portIndex], param=spec.ports[portIndex];
    const metric=(label,value,cls='')=>`<div>${e(label)}<strong class="${cls}">${e(value)}</strong></div>`;
    const options=(items,selected)=>items.map(([key,label])=>`<option value="${e(key)}" ${String(selected)===String(key)?'selected':''}>${e(label)}</option>`).join('');
    let svg,legend,metrics,selector;
    if(mode==='face') {
      selector=options(spec.ports.map((p,i)=>[i,p.ref+' · '+edges[p.edge]]),portIndex);
      svg=face(p,param,spec.tolerance,active && policy==='expand'?data.spec.ports[portIndex]:null);
      legend=`<span><i></i>${active&&policy==='expand'?'复检开孔':'旧壳开孔'}</span><span><i class="plug"></i>插头截面</span><span><i class="tol"></i>公差边界</span><span><i class="bad"></i>干涉区</span>`;
      metrics=Object.keys(directions).map(key=>{
        const v=p?.margins?.[key];
        return metric(directions[key]+'余量 · mm',signed(v),margin(v));
      }).join('');
    } else {
      const height=mode==='height';
      const list=height?r.heights:b.parts;
      if(!list.some(p=>p.ref===partRef)) partRef=list[0]?.ref||'';
      selector=options(list.map(p=>[p.ref,p.ref+' · '+(height?sides[p.side]:p.side==='top'?'顶面':'底面')]),partRef);
      svg=height?section(bundle,partRef):board(bundle,r,partRef);
      legend=height?'沿板面法线向外量取 · 虚线为公差边界':'红色为冲突，黄色待核实 · 符号仅表示锚点位置';
      const part=b.parts.find(p=>p.ref===partRef);
      const row=r.heights.find(p=>p.ref===partRef);
      metrics=(height ?
        metric('板面限高 · mm',n(spec[part?.side]))+metric('单边公差 · mm',n(spec.tolerance)) :
        metric('X · mm',n(part?.x))+metric('Y · mm',n(part?.y)))+
        metric('器件高 · mm',n(part?.height))+metric('净空 · mm',signed(row?.margin),margin(row?.margin));
    }
    $('visual').innerHTML=`<div class="blueprint">
      <div class="row">${switcher('view',{face:'开孔截面',board:'器件分布',height:'净高剖面'},mode)}
      <select aria-label="定位图中位号" id="drawing-ref">${selector}</select></div>
      <div class="drawing">${svg}</div><div class="legend">${legend}</div></div>
      <div class="metric">${metrics}</div>`;
  }
  function guidance() {
    const plan=report[policy], p=report.current.ports[portIndex], param=data.spec.ports[portIndex], isLock=policy==='lock';
    const after=plan.result.ports[portIndex], edit=plan.edits.find(x=>x.ref===p?.ref);
    const c=count(plan.result);
    let recommendation, facts='';
    if (!p?.valid) {
      recommendation=`<p>${e(p?.reason || '请先指定需检查的开孔。')}</p>`;
    } else {
      const line=isLock ? p.lock ? '相对 A 允许偏移 '+signed(p.lock.min)+' 至 '+signed(p.lock.max)+' mm' : p.lockReason :
        p.repair ? '新孔 '+n(p.repair.w)+' × '+n(p.repair.h)+' mm，中心 U = '+n(p.repair.u) : p.repairReason;
      let action='本接口无需修正';
      if (edit && isLock) {
        const direction=edit.axis==='x'?(edit.delta<0?'左':'右'):(edit.delta<0?'下':'上');
        action=`向${direction}回移 <b>${n(Math.abs(edit.delta))}</b><small>mm</small>`;
      } else if (edit) {
        const keys=Object.keys(edit.extra).filter(k=>edit.extra[k]>0);
        action=keys.length===1 ? `向${directions[keys[0]]}扩孔 <b>${n(edit.extra[keys[0]])}</b><small>mm</small>` : e(extras(edit.extra))+' mm';
      } else if (p.worst<0) action='当前方案不可行';
      recommendation=`<div class="hint">${e(p.ref)} · ${p.worst<0?(isLock?'最小位置调整':'最小开孔调整'):'四边余量合格'}</div>
        <div class="big">${action}</div><p>${e(line)}</p>`;
      const k=axis(param).toUpperCase();
      facts=keyval('中心 '+k+' · A → B',n(p.origin)+' → '+n(p.center)+' mm')+
        keyval('改版偏移量',signed(p.shift)+' mm')+
        keyval('原始最小余量',signed(p.worst)+' mm',margin(p.worst))+
        keyval('复检最小余量',signed(after?.worst)+' mm',margin(after?.worst));
    }
    const scope=plan.edits.length===1 ? e(plan.edits[0].ref) : plan.edits.length+' 个接口';
    const note=plan.edits.length?`复检后 ${c.conflicts} 项冲突 · ${c.missing} 个高度待测${c.blocked?' · '+c.blocked+' 个接口待核实':''}`:'当前没有可模拟的接口调整';
    $('guide').innerHTML=`<div class="row"><h2>接口修正</h2><small>${active?'正在预览复检':'模拟计算 · mm'}</small></div>
      ${switcher('policy',{lock:'锁定旧壳',expand:'允许扩孔'},policy)}
      <div class="fix">${recommendation}</div><div class="kvs">${facts}</div>
      <div class="end">${button('run','', active?'↶　返回原始 B 版':plan.edits.length?'模拟修改 '+scope+' 并复检　→':'无可执行调整',active?'run alt':'run',!plan.edits.length?'disabled':'')}
      <div class="hint">${note}</div></div>`;
    const alerts=[];
    if (active) alerts.push(`<div class="info">正在查看${isLock?'锁定旧壳':'允许扩孔'}复检结果。${plan.edits.map(edit=>e(describe(edit))).join('。')}。未写回工程。</div>`);
    const issues=display().issues.filter(s=>!s.match(/^待检版有 \d+ 个器件高度未知$/));
    if (issues.length) alerts.push(`<div>${issues.map(e).join('。')}</div>`);
    $('messages').innerHTML=alerts.join('');
  }
  function input(key,label,value,minimum='',step='any') {
    return `<label>${e(label)}<input id="${key}" type="number" required min="${minimum}" step="${step}" value="${e(value)}"></label>`;
  }
  function settings() {
    const s=data.spec;
    $('settings').innerHTML=`<div class="row"><h2>外壳参数 <small> · mm</small></h2>${button('reset','','恢复初始值','link')}</div>
      <div class="fields">${input('top','上盖净高',s.top,0)}${input('bottom','底盖净高',s.bottom,0)}${input('tolerance','单边公差',s.tolerance,0)}</div>
      ${button('aperture','',s.ports.length?'调整 '+e(s.ports[portIndex].ref)+' 开孔与插头尺寸':'尚未指定开孔','btn',s.ports.length?'':'disabled')}
      <p class="hint">${e(s.description)} 修改参数会重新计算 A、B 两版，并退出复检预览。零余量表示刚好达到公差边界。</p>`;
  }
  function renderRecords() {
    const r=display(), bundle=currentData(), query=$('filter').value.trim().toLowerCase();
    const parts=new Map(bundle.b.parts.map(p=>[p.ref,p]));
    const high=r.heights.filter(p=>p.margin<0), failed=r.ports.filter(p=>!p.valid || p.worst<0);
    const choices={faults:['需处理',high.length+failed.length+r.unknown.length],ports:['接口',r.ports.length],changes:['变更',r.changes.length],heights:['器件高度',parts.size]};
    $('tabs').innerHTML=Object.entries(choices).map(([key,[label,total]])=>button('tab',key,`${label}<small>${total}</small>`,key===tab?'on':'')).join('');
    const rows=[];
    const add=(ref,type,flag,main,detail,cmd,action,value=ref)=>{
      if(query && !(ref+' '+(parts.get(ref)?.model||'')).toLowerCase().includes(query)) return;
      rows.push(`<div class="entry"><strong>${e(ref)}</strong><span class="pill ${type}">${e(flag)}</span><div class="content">${e(main)}<small>${e(detail)}</small></div>${cmd?button(cmd,value,action,'link'):''}</div>`);
    };
    if (tab==='faults'||tab==='ports') {
      for(const p of tab==='faults'?failed:r.ports) {
        const base=report.base.ports.find(v=>v.ref===p.ref);
        const sides=Object.keys(directions).filter(k=>p.margins?.[k]<0).map(k=>directions[k]+'侧缺 '+units(-p.margins[k]));
        add(p.ref,!p.valid?'incomplete':p.worst<0?'conflict':'pass',!p.valid?'待核实':p.worst<0?'开孔干涉':'开孔通过',
          !p.valid?p.reason:sides.join('，')||'最小余量 '+signed(p.worst)+' mm',
          p.valid?'相对 A 偏移 '+signed(p.shift)+' mm · A 版最小余量 '+signed(base?.worst)+' mm':'请复核基准和接口规格','port','看截面');
      }
    }
    if(tab==='faults'||tab==='heights') {
      for(const p of tab==='faults'?high:r.heights) {
        const part=parts.get(p.ref);
        add(p.ref,p.margin<0?'conflict':'pass',p.margin<0?'器件超高':'净高通过',sides[p.side]+(p.margin<0?'缺 '+units(-p.margin):'余 '+units(p.margin))+' · 器件高 '+units(p.height),part.model+' · '+part.evidence,'height','看剖面');
      }
      const groupRows=tab==='faults' && !query && r.unknown.length>5;
      if(groupRows) {
        const groups=missingGroups(bundle.b);
        rows.push('<div class="batch">待测高度按型号和安装面分为 '+groups.length+' 组。查找位号可单独补录。</div>');
        for(const g of groups) {
          const refs=g.refs.slice(0,4).join('、')+(g.refs.length>4?' 等':'');
          add(g.refs.length>1?g.refs.length+' 个':g.refs[0],'incomplete','缺少高度',
            (g.model||'未提供型号')+' · '+(g.side==='top'?'顶面':'底面'),refs,'fill','补录高度',g.refs[0]);
        }
      }
      if(!groupRows) for(const ref of r.unknown) {
        const part=parts.get(ref);
        add(ref,'incomplete','缺少高度',part.model+' · '+(part.side==='top'?'顶面':'底面'),part.evidence || '需要器件或装配尺寸','fill','补录高度');
      }
    }
    if(tab==='changes') for(const ch of r.changes) {
      const part=parts.get(ch.ref);
      add(ch.ref,'',({edit:'有修改',add:'新增',remove:'移除'})[ch.kind],diff(ch,bundle),part?.model||'',part?'locate':'','定位');
    }
    $('rows').innerHTML=rows.join('')||`<div class="empty">${query?'没有符合条件的位号':r.issues.length&&tab==='faults'?'请核对上方提示':'当前列表为空'}</div>`;
  }
  function render(keepFields=false) { summary();visual();guidance();if(!keepFields)settings();renderRecords(); }
  function popup(title,content) {
    modal.innerHTML=`<div class="row"><h2 id="modal-title">${e(title)}</h2>${button('close','','×','close','aria-label="关闭"')}</div>
      <div class="stack">${content}</div><p role="alert" id="error" class="hot" style="margin-top:10px"></p>`;
    if(!modal.open) modal.showModal();
  }
  function toast(message) {
    if(modal.open) { $('error').textContent=message; return; }
    clearTimeout(timer);$('toast').textContent=message;$('toast').hidden=false;
    timer=setTimeout(()=>$('toast').hidden=true,3400);
  }
  function editPort() {
    const p=data.spec.ports[portIndex],h=p.hole;
    popup(p.ref+' · 尺寸设置（mm）',`<p class="hint">${edges[p.edge]}接口。U 沿 ${axis(p).toUpperCase()} 正方向，Z 自板顶面向上。</p>
      <h3>旧壳开孔</h3><div class="fields">${input('hu','中心 U',h.u)}${input('hz','中心 Z',h.z)}${input('hw','孔宽',h.w,0)}${input('hh','孔高',h.h,0)}</div>
      <h3>插头通过截面</h3><div class="fields">${input('po','沿 U 偏置',p.offset)}${input('pz','中心 Z',p.z)}${input('pw','插头宽',p.w,0)}${input('ph','插头高',p.h,0)}</div>
      ${button('savePort','','更新尺寸并计算','btn primary')}`);
  }
  function value(id) {
    if(!$(id).checkValidity()) throw Error('请填写有效的'+$(id).parentElement.textContent.trim());
    return $(id).valueAsNumber;
  }
  function fill(ref) {
    const p=data.b.parts.find(p=>p.ref===ref);
    const group=data.b.parts.filter(q=>q.model===p.model && q.side===p.side && q.height===null);
    popup('补录 B 版 · '+ref,`<p>${e(p.model)} · ${p.side==='top'?'顶面':'底面'}</p>
      ${input('height','自所在板面向外的高度（mm）','',0)}
      <label>测量或规格书依据<input id="evidence" placeholder="填写测量日期、图纸编号或规格书页码" maxlength="200"></label>
      ${group.length>1 && canGroup(p.model)?`<label class="check"><input id="group" type="checkbox">已确认装配方式一致，同步补齐同型号同面共 ${group.length} 个器件</label>`:''}
      <small>仅更新本次复检数据。确认型号、封装、安装条件和高度基准后再录入。</small>
      ${button('saveHeight',ref,'补录并重新计算','btn primary')}`);
  }
  function save(kind) {
    const isMD=kind==='md';
    const payload=isMD?markdown(data,report):JSON.stringify(kind==='bundle'?data:report,null,2);
    const url=URL.createObjectURL(new Blob([payload],{type:isMD?'text/markdown;charset=utf-8':'application/json'}));
    const a=document.createElement('a');
    a.href=url;a.download=isMD?'CaseLens-report.md':'CaseLens-'+kind+'.json';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);modal.close();
  }
  async function openFile() {
    const files=Array.from($('upload').files);
    if(files.length!==1 && files.length!==3) throw Error('请选择 1 个数据包或 A、B、外壳共 3 个文件');
    const parse=async f=>JSON.parse((await f.text()).replace(/^\uFEFF/,''));
    let candidate;
    if(files.length===1) candidate=unpack(await parse(files[0]));
    else {
      const names=['a.json','b.json','shell.json'];
      const list=names.map(name=>files.find(f=>f.name.toLowerCase()===name));
      if(list.some(f=>!f)) throw Error('请将三个文件分别命名为 a.json、b.json 和 shell.json');
      const [a,b,spec]=await Promise.all(list.map(parse));
      candidate={a,b,spec};
    }
    review(candidate);
    sets.push(candidate);selectData(sets.length-1);modal.close();toast('已在本机载入，未上传文件');
  }
  function handle(cmd,val) {
    if (cmd==='close') return modal.close();
    if (cmd==='switch') return popup('切换数据',sets.map((item,i)=>button('set',i,e(title(item))+(i===index?' · 当前':'')+`<small>${source(item.b)} · ${item.b.parts.length} 个位号<br>${e(item.spec.description)}</small>`,'item')).join('')+'<small>切换会重置临时修改，需保留时请先导出数据包。</small>');
    if (cmd==='set') { if(Number(val)!==index)selectData(Number(val));modal.close();return; }
    if (cmd==='source') return popup('输入与测量依据',[data.a,data.b].map((b,i)=>`<div><h3>${i?'待检 B':'基准 A'} · ${e(b.name)}</h3><small>${source(b)} · ${b.parts.length} 个位号 · ${n(b.width)} × ${n(b.depth)} mm · R${n(b.radius)}<br>${e(b.source.note || (b.source.version?'嘉立创 EDA '+b.source.version:''))}${b.source.change?'<br>'+e(b.source.change.ref+' 试改位移 '+signed(b.source.change.delta)+' mm'):''}</small></div>`).join('')+`<div><h3>外壳与定位</h3><small>${e(data.spec.description)}<br>核对位号　${e(data.spec.anchors.join('、')||'仅板框')}</small></div><p>原板 A　${badge(report.base.status)}　改版 B　${badge(report.current.status)}</p>`);
    if (cmd==='import') return popup('导入本地数据',`<p>载入一个 <b>bundle.json</b>，或同时选择 <b>a.json</b>、<b>b.json</b> 和 <b>shell.json</b>。</p><input aria-label="选择数据文件" type="file" id="upload" multiple accept=".json"><small>导入后将切换到新数据。当前临时修改请先导出保存。所有计算都在本地完成。</small>${button('read','','校验并载入','btn primary')}`);
    if (cmd==='read') return openFile().catch(err=>toast(err.message));
    if (cmd==='export') return popup('导出本轮结果',button('save','md','复检报告 · Markdown<small>两版差异、两种修正建议和复检后仍需处理的位号</small>','item')+button('save','bundle','输入数据包 · JSON<small>含当前外壳参数与人工补录，可重新导入。不包含模拟位移。</small>','item')+button('save','report','计算明细 · JSON<small>原始结果、两套调整后的参数和复检数据</small>','item')+'<small>文件可能包含完整位号、布局和型号，请依工程权限保管。</small>');
    if (cmd==='save') return save(val);
    if (cmd==='view') { mode=val;visual();return; }
    if (cmd==='policy') { policy=val;active=false; }
    if (cmd==='run') { active=!active; if(active && !report[policy].edits.some(edit=>edit.ref===report.current.ports[portIndex]?.ref)) portIndex=report.current.ports.findIndex(p=>p.ref===report[policy].edits[0]?.ref);tab='faults';$('filter').value='';mode='face'; }
    if (cmd==='reset') {
      if (!edited) return selectData(index);
      return popup('恢复初始值','<p>本次修改的尺寸和补录高度会被清除。可先导出数据包保留记录。</p>'+button('resetOK','','确认恢复','btn primary'));
    }
    if (cmd==='resetOK') { selectData(index);modal.close();return; }
    if (cmd==='tab') {tab=val;renderRecords();$('rows').scrollTop=0;return;}
    if (cmd==='aperture') return editPort();
    if (cmd==='savePort') {
      const next=copy(data), p=next.spec.ports[portIndex];
      Object.assign(p,{w:value('pw'),h:value('ph'),offset:value('po'),z:value('pz'),hole:{u:value('hu'),z:value('hz'),w:value('hw'),h:value('hh')}});
      update(next);modal.close();return;
    }
    if (cmd==='fill') return fill(val);
    if (cmd==='saveHeight') {
      update(supplement(data,val,value('height'),$('evidence').value,$('group')?.checked));
      modal.close();toast('高度已补录，已重新计算 B 版');return;
    }
    if (['locate','height','port'].includes(cmd)) {
      if (cmd==='port') portIndex=data.spec.ports.findIndex(p=>p.ref===val);
      partRef=val;mode=cmd==='port'?'face':cmd==='locate'?'board':'height';
      $('visual').scrollIntoView({block:'center',behavior:'smooth'});
    }
    render();
  }
  document.addEventListener('click',event=>{
    const target=event.target.closest('button[data-do]');
    if(!target)return;
    try { handle(target.dataset.do,target.dataset.val); } catch(err){toast(err.message);}
  });
  document.addEventListener('change',event=>{
    const {id,value:v}=event.target;
    if(id==='drawing-ref') {
      if(mode==='face')portIndex=Number(v);else partRef=v;
      visual();guidance();settings();
    }
    if(['top','bottom','tolerance'].includes(id)) {
      try {
        const next=copy(data);next.spec[id]=value(id);update(next,true);
      } catch(err) {toast(err.message);settings();}
    }
  });
  $('filter').addEventListener('input',renderRecords);
  selectData(0);
})();
