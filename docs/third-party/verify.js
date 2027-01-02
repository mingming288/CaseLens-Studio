'use strict';
// 专用于下列固定版本。无网络参数时只复读本地数字摘录，不访问账号或第三方服务。
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const board = 'jbilander/Amiga_DB23_video_adapter';
const key = 'mymakercorner/Phoenix_Project_No1';
const version = 'd2bd5972dfa64ecfb13d459d21b25cd03d74d51b';
const db = 'KiCad/Amiga_DB23_video_adapter.kicad_pcb';
const files = [
  ['1B',board,'e0b030e4f83d283ad0d1b3228e655aefa54593cf',db,'a77e757107e22a2fdfa8b0b4d56aa27d60bd1902cb9eafcc04c3d615de05f92c'],
  ['1C',board,'0f3a2fc066db5127701265b44acdf6ba81270c2c',db,'27d6db3345faf5b698f984ccf5bd06579f4d2eac029ab58b495ab9b7af54adc5'],
  ['S',key,version,'kicad_projects/typeS/Phoenix_Project_No1-TypeS.kicad_pcb','65e4ee1209e5853648effe809fb751da393fe210babae7a98f144368b32ab33b'],
  ['H',key,version,'kicad_projects/typeH/Phoenix_Project_No1-TypeH.kicad_pcb','7cf8bafef08b33b6e0e06a7b66b75134222394b5750144c74b05bff6625db14e']
];
function extract([name,repo,commit,file,sha256], folder) {
  const data = folder ? fs.readFileSync(path.join(folder,name+'.kicad_pcb')) :
    execFileSync('curl',['-q','-fsSL','--proto','=https','--max-time','60','--retry','2',
      'https://raw.githubusercontent.com/'+repo+'/'+commit+'/'+file], {maxBuffer:10*1024*1024});
  assert.equal(createHash('sha256').update(data).digest('hex'),sha256,'源文件摘要不符 '+name);
  const s=data.toString();
  const source='https://github.com/'+repo+'/blob/'+commit+'/'+file;
  if(repo===board){
    assert.ok(s.includes('(gr_text "Rev. '+name+'"'));
    const edges=[...s.matchAll(/\(gr_line \(start ([\d.]+) ([\d.]+)\) \(end ([\d.]+) ([\d.]+)\) \(layer Edge\.Cuts\)/g)].map(m=>m.slice(1).map(Number));
    assert.equal(edges.length,20);
    const xs=edges.flatMap(e=>[e[0],e[2]]);
    const waist=edges.filter(([x,y,u,v])=> x===u && Math.min(y,v)<62 && Math.max(y,v)>62).sort((a,b)=>a[0]-b[0]);
    assert.equal(waist.length,2);
    return {name,source,sha256,outerX:[Math.min(...xs),Math.max(...xs)],waist};
  }
  const fp=s.split('\n  (footprint ').slice(1).filter(t=>t.includes('(fp_text reference "J1"'));
  assert.equal(fp.length,1);
  const [,part,layer]=fp[0].match(/^"([^"]+)" \(layer "([^"]+)"\)/);
  const at=fp[0].match(/\n    \(at ([-.\d]+) ([-.\d]+) ([-.\d]+)\)/).slice(1).map(Number);
  return {name,source,sha256,rev:s.match(/\(rev "(\d+)"\)/)[1],
    part,layer,at,value:fp[0].match(/\(fp_text value "([^"]+)"/)[1]};
}
function check(obs) {
  const widths=[];
  for (const [i,t] of obs.entries()) {
    const [name,repo,commit,file,sha]=files[i];
    assert.deepEqual([t.name,t.sha256,t.source],[name,sha,'https://github.com/'+repo+'/blob/'+commit+'/'+file]);
    if (i<2) {
      const [left,right]=t.waist;
      for(const [x,y,u,v] of t.waist) assert.ok(x===u && y<62 && v>62);
      widths.push(Number((right[0]-left[0]).toFixed(3)));
      assert.equal(Number((t.outerX[1]-t.outerX[0]).toFixed(3)),34.6);
    } else {
      assert.deepEqual([t.rev,t.value,t.layer,t.at,t.part],['2','USB_B_Mini','B.Cu',[9.52,-2.46,180],'mymakercorner:HRO-U-M-M5DD-W-1']);
    }
  }
  assert.equal(obs.length,4);
  assert.deepEqual(widths,[20.6,19.8]);
  // 柱距取自作者对两种壳的文字说明。21.5 为近似值，不由照片量取。
  const total=space=>widths.map(w=>Number((space-w).toFixed(2)));
  assert.deepEqual(total(20),[-0.6,0.2]);
  assert.deepEqual(total(21.5),[0.9,1.7]);
  return {source:'third_party',unit:'mm',db23:{y:62,rev:['1B','1C'],widths,
    totalAt20:total(20),approxTotalAt21_5:total(21.5),tolerance:null},
    phoenix:{S_H_Rev2_J1:obs[2].at,layer:obs[2].layer},
    ownAssembly:false,measuredClearance:null,predictionError:null};
}
// 只把安装面条件传入 CaseLens 自带合成样例，绝不将示例尺寸归给键盘。
function checkGuard(folder,obs) {
  const root=path.resolve(folder);
  const {review}=require(path.join(root,'workflow.js'));
  const fixture=k=>JSON.parse(fs.readFileSync(path.join(root,'samples',k+'.json'),'utf8'));
  const a=fixture('a'),b=fixture('b'),spec=fixture('shell');
  spec.ports=spec.ports.filter(v=>v.ref==='J1');
  const top=review({a,b,spec}).current.ports[0];
  assert.equal(top.valid,true);
  for(const [i,pcb] of [a,b].entries()) {
    assert.equal(obs[i+2].layer,'B.Cu');
    pcb.parts.find(p=>p.ref==='J1').side='bottom';
  }
  const r=review({a,b,spec});
  for(const state of [r.base,r.current]) {
    assert.equal(state.ports[0].valid,false);
    assert.equal(state.ports[0].reason,'仅支持顶面接口');
  }
  assert.deepEqual(r.lock.edits,[]);
  assert.deepEqual(r.expand.edits,[]);
  return {scope:'synthetic_J1_side_only',topValid:top.valid,bottomValid:r.current.ports[0].valid,
    reason:r.current.ports[0].reason,lockEdits:r.lock.edits,expandEdits:r.expand.edits};
}
function main(args) {
  let live=false,folder,project;
  while(args.length) {
    const flag=args.shift();
    if (flag==='--fetch') live=true;
    else if (flag==='--boards' && args.length) folder=args.shift();
    else if (flag==='--caselens' && args.length) project=args.shift();
    else throw Error('用法 node verify.js [--fetch | --boards 目录] [--caselens CaseLens-Studio目录]');
  }
  assert.ok(!live || !folder);
  const saved=require('./evidence.json');
  const obs=live||folder ? files.map(f=>extract(f,folder)) : saved.boards;
  assert.deepEqual(obs,saved.boards,'提取值与归档不一致');
  const facts=check(obs);
  assert.deepEqual(facts,saved.calculation);
  console.log(live||folder?'已校验四份源文件与摘录':'仅核对离线摘录与计算');
  console.log('DB23 板腰 20.60 / 19.80 mm，20 mm 壳总宽差 −0.60 / +0.20 mm');
  console.log('M65-A 两款 Rev2 的 J1 均为底面 Mini USB，原始坐标及角度相同');
  if(project) {
    const r=checkGuard(project,obs);
    assert.deepEqual(r,saved.softwareCheck);
    console.log('CaseLens 合成样例安装面检查通过，底面暂停，两种方案均无编辑');
  }
  console.log('自有实物装配未完成，未计算实测偏差。');
}
if(require.main===module)main(process.argv.slice(2));
module.exports={check,extract,files,checkGuard};
