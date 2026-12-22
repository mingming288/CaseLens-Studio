'use strict';
(function(root) {
  const {number:n, signed, sides} = root.CaseLens;
  const escape = value => String(value ?? '').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
  const mint = '#84f4d1', ice = '#e2eafb', muted = '#99afc8', red = '#ff8269', gold = '#ffd376';
  function canvas(title, content) {
    return `<svg viewBox="0 0 760 310" role="img" aria-label="${escape(title)}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="7" height="7" fill="#ef694b" opacity=".5"/><path d="M0 0V7" stroke="#ffb39e" stroke-width="3"/></pattern>
        <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".8" fill="#a4cfeb" opacity=".25"/></pattern>
        <linearGradient id="metal" x2="0" y2="1"><stop stop-color="#486079"/><stop offset=".25" stop-color="#354c66"/><stop offset="1" stop-color="#20334b"/></linearGradient>
        <linearGradient id="mask" x2="1" y2="1"><stop stop-color="#145558"/><stop offset="1" stop-color="#0c343e"/></linearGradient>
        <marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto-start-reverse"><path d="M0 0L6 3L0 6Z" fill="${muted}"/></marker>
      </defs>${content}</svg>`;
  }
  const line = (x,y,u,v,color,attr='') => `<line x1="${x}" y1="${y}" x2="${u}" y2="${v}" stroke="${color}" ${attr}/>`;
  const rect = (x,y,w,h,fill,stroke='none',attr='') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" ${attr}/>`;
  const text = (x,y,title,color=ice,size=14,anc='middle') => `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anc}">${escape(title)}</text>`;
  const dash='stroke-dasharray="5 4"';
  const arrow='marker-start="url(#arrow)" marker-end="url(#arrow)"';
  function dimension(start,end,y,base,title,color) {
    return line(start,base,start,y + Math.sign(y-base)*7,muted) + line(end,base,end,y + Math.sign(y-base)*7,muted) +
      line(start,y,end,y,muted,arrow) + rect((start+end)/2-61,y-13,122,26,'#142335','none','rx="4"') + text((start+end)/2,y+5,title,color,15);
  }
  function face(p, param, tolerance, old) {
    if (!p?.valid) return `<div class="no-drawing">${escape(p?.reason || '未配置接口')}<small>请核对数据后重新计算</small></div>`;
    const h=param.hole, w=param.w, height=param.h;
    const xmin=Math.min(h.u-h.w/2,p.center-w/2-tolerance);
    const xmax=Math.max(h.u+h.w/2,p.center+w/2+tolerance);
    const zmin=Math.min(h.z-h.h/2,param.z-height/2-tolerance);
    const zmax=Math.max(h.z+h.h/2,param.z+height/2+tolerance);
    const scale=Math.min(492/(xmax-xmin),184/(zmax-zmin));
    const x=val=>380+(val-(xmax+xmin)/2)*scale;
    const y=val=>155-(val-(zmax+zmin)/2)*scale;
    const hx=x(h.u-h.w/2),hy=y(h.z+h.h/2),hw=h.w*scale,hh=h.h*scale;
    const px=x(p.center-w/2),py=y(param.z+height/2),pw=w*scale,ph=height*scale;
    const t=tolerance*scale;
    let g=rect(hx,hy,hw,hh,'#071321') + rect(hx,hy,hw,hh,'url(#dots)');
    g+=line(hx-36,y(h.z),hx+hw+36,y(h.z),'#7791ac',dash);
    g+=line(x(h.u),hy-19,x(h.u),hy+hh+19,'#7791ac',dash);
    g+=rect(px,py,pw,ph,'url(#metal)',ice,'stroke-width="1.6"');
    if (pw>92 && ph>54) {
      const r=Math.min(11,ph/8);
      g+=rect(px+9,py+9,pw-18,ph-18,'#16273b','#72859c',`rx="${r}"`);
      const bar=pw*.75;
      g+=rect(x(p.center)-bar/2,y(param.z)-ph*.11,bar,ph*.22,'#344761','#6c819a','rx="3"');
      for(let i=0;i<12;i++) {
        const xx=x(p.center)-bar/2+(i+1)*bar/13;
        for(const dy of [-.1,.025]) g+=rect(xx-bar*.018,y(param.z)+ph*dy,bar*.036,ph*.075,'#efc778','none','rx="1.1"');
      }
    }
    // Draw only the portion of the tolerance envelope that falls outside the aperture.
    const ax=px-t, ay=py-t, bx=px+pw+t, by=py+ph+t;
    const clash=(x1,y1,x2,y2)=>x2-x1>1e-6 && y2-y1>1e-6 ? rect(x1,y1,x2-x1,y2-y1,'url(#hatch)',red):'';
    g+=clash(ax,ay,Math.min(hx,bx),by)+clash(Math.max(ax,hx+hw),ay,bx,by);
    g+=clash(Math.max(hx,ax),ay,Math.min(bx,hx+hw),Math.min(hy,by)) + clash(Math.max(ax,hx),Math.max(ay,hy+hh),Math.min(bx,hx+hw),by);
    g+=rect(ax,ay,bx-ax,by-ay,'none',gold,dash);
    g+=rect(hx,hy,hw,hh,'none',mint,'stroke-width="2.2"');
    for (const cx of [hx,hx+hw]) for (const cy of [hy,hy+hh]) {
      g+=rect(cx-2.7,cy-2.7,5.4,5.4,mint);
    }
    if (old && old.hole.w !== h.w) {
      const a=old.hole;
      g+=rect(x(a.u-a.w/2),y(a.z+a.h/2),a.w*scale,a.h*scale,'none','#8eb2cb',dash);
    }
    g+=dimension(hx,hx+hw,29,hy-5,'孔宽 '+n(h.w),mint);
    g+=dimension(px,px+pw,281,py+ph+4,'插头 '+n(w),ice);
    const sideY=155;
    for (const [key,anchor,pos,sign] of [['left',Math.min(ax,hx),70,-1],['right',Math.max(bx,hx+hw),690,1]]) {
      const m=p.margins[key], color=m<0 ? red : mint;
      g+=line(anchor+sign*4,sideY,pos-sign*39,sideY,color);
      g+=text(pos,sideY-11,key==='left'?'左余量':'右余量',muted,13);
      g+=text(pos,sideY+13,signed(m),color,19);
    }
    return canvas('接口与开孔正投影，四边余量均已扣除公差',g);
  }
  function board(bundle,result,focus) {
    const {b,spec}=bundle;
    const scale=Math.min(634/b.width,252/b.depth);
    const w=b.width*scale,h=b.depth*scale,x0=380-w/2,y0=153-h/2;
    const X=p=>x0+p.x*scale,Y=p=>y0+h-p.y*scale;
    const conflicts=new Set([...result.heights.filter(p=>p.margin<0),...result.ports.filter(p=>p.valid&&p.worst<0)].map(p=>p.ref));
    const unknown=new Set([...result.unknown,...result.ports.filter(p=>!p.valid).map(p=>p.ref)]);
    const changed=new Set(result.changes.map(p=>p.ref));
    let g=rect(x0,y0,w,h,'url(#mask)',mint,`rx="${b.radius*scale}" stroke-width="1.8"`);
    g+=rect(x0,y0,w,h,'url(#dots)');
    g+=text(380,301,n(b.width)+' × '+n(b.depth)+' mm    ·    '+b.parts.length+' 个位号',muted);
    const dense=b.parts.length>100;
    for (const p of b.parts) {
      const x=X(p),y=Y(p),color=conflicts.has(p.ref)?red:unknown.has(p.ref)?gold:changed.has(p.ref)?ice:'#76beaf';
      const mount=spec.anchors.includes(p.ref), small=dense || /^[RC]/i.test(p.ref);
      const dim=small?3:6;
      let obj=rect(-dim,-dim,dim*2,dim*2,'#112637',color,'rx="1" stroke-width="1.5"');
      if (mount) obj=`<circle r="8" fill="#0d1a29" stroke="${color}" stroke-width="2"/><circle r="3" fill="${color}"/>`;
      else if (!dense && /^U/.test(p.ref)) {
        obj=rect(-12,-12,24,24,'#0d2231',color,'rx="2"');
        for(let i=-8;i<=8;i+=4) for(const d of [-1,1]) obj+=line(i,d*12,i,d*15,color)+line(d*12,i,d*15,i,color);
      }
      g+=`<g transform="translate(${x} ${y}) rotate(${-p.angle})"><title>${escape(p.ref+' · '+p.model+' · '+(p.height==null?'待测':n(p.height)+' mm'))}</title>${obj}</g>`;
      if (!dense && (conflicts.has(p.ref)||unknown.has(p.ref)||mount) && focus!==p.ref) g+=text(x,y-18,p.ref,color,12);
    }
    const target=b.parts.find(p=>p.ref===focus);
    if(target) {
      const x=X(target),y=Y(target),sign=x>380?-1:1;
      const label=Math.max(32,Math.min(255,y-37));
      g+=`<circle cx="${x}" cy="${y}" r="12" fill="none" stroke="white" stroke-width="2"/>`;
      g+=line(x,y,x+sign*48,label,'white') + rect(x+sign*77-29,label-12,58,24,ice,'none','rx="4"') + text(x+sign*77,label+5,focus,'#11243c');
    }
    return canvas('器件锚点分布，符号大小不代表封装尺寸',g);
  }
  function section(bundle, focus) {
    const p=bundle.b.parts.find(v=>v.ref===focus);
    if (!p || p.height==null) return '<div class="no-drawing">请选择已知高度的器件</div>';
    const limit=bundle.spec[p.side],t=bundle.spec.tolerance, scale=175/Math.max(limit,p.height+t,.001);
    const y=249, lid=y-limit*scale, top=y-p.height*scale;
    const deficit=limit-p.height-t;
    let g=rect(94,y,572,14,'#215655',mint)+text(380,286,p.side==='top'?'PCB 顶面':'PCB 底面',muted);
    g+=rect(264,top,232,p.height*scale,'url(#metal)',ice)+rect(264,top-t*scale,232,t*scale,'none',gold,dash);
    if(deficit<0) g+=rect(264,top-t*scale,232,-deficit*scale,'url(#hatch)',red);
    g+=line(94,lid,666,lid,mint,'stroke-width="3"');
    g+=text(380,35,sides[p.side]+'净空 '+signed(Number(deficit.toFixed(9)))+' mm',deficit<0?red:mint,19);
    g+=text(176,158,sides[p.side]+' '+n(limit),mint);
    g+=text(581,158,'高度 '+n(p.height),ice);
    g+=text(380,Math.min(235,top+36),focus,ice,18);
    return canvas('自板面向外的净高剖面',g);
  }
  root.Drawing={face,board,section,escape};
})(globalThis);
