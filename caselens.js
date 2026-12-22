#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {review, unpack, count, markdown, labels} = require('./workflow');

const usage = [
  'CaseLens 0.1.0  ·  两版 PCB 对照与旧壳复检',
  '  node caselens.js --demo [--out build/demo]',
  '  node caselens.js --base A.json --rev B.json --shell shell.json --out 新目录',
  '  node caselens.js --bundle bundle.json --out 新目录',
  '  可附加 --extra 第二套bundle.json，在交互报告中切换数据。',
  '  --check 用于自动验收，通过返回 0，冲突返回 2，资料不足返回 3，运行失败返回 1。',
  '  默认只在运行失败时返回非零。输出目录必须尚不存在，避免覆盖先前记录。'
].join('\n');

function parse(args) {
  const o = {};
  while (args.length) {
    const key = args.shift();
    if (!/^--(demo|base|rev|shell|bundle|out|extra|check|help)$/.test(key)) throw Error('未知参数 ' + key);
    if (Object.hasOwn(o, key.slice(2))) throw Error('重复参数 ' + key);
    if (['--demo','--check','--help'].includes(key)) o[key.slice(2)] = true;
    else {
      if (!args.length || !args[0] || args[0].startsWith('--')) throw Error(key + ' 缺少文件名');
      o[key.slice(2)] = args.shift();
    }
  }
  if (o.help) return o;
  const parts = [o.base,o.rev,o.shell].filter(Boolean).length;
  if ((parts && parts !== 3) || [o.demo,o.bundle,parts].filter(Boolean).length !== 1) throw Error(usage);
  if (o.demo) o.out ||= 'build/demo';
  if (!o.out) throw Error('请指定 --out 新目录');
  return o;
}
const read = file => fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
function readJSON(file) {
  try { return JSON.parse(read(file)); }
  catch (error) { throw Error(file + ' 读取失败，' + error.message); }
}
function load(o) {
  if (o.bundle) return unpack(readJSON(o.bundle));
  const file = (key, fallback) => readJSON(o.demo ? path.join(__dirname,'samples',fallback) : o[key]);
  return {a:file('base','a.json'),b:file('rev','b.json'),spec:file('shell','shell.json')};
}
function html(bundles) {
  const src = file => read(path.join(__dirname,file));
  const assets = {
    data: JSON.stringify(bundles).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026'),
    styles: src('styles.css'),
    code: ['core.js','workflow.js','draw.js','viewer.js'].map(src).join('\n;\n')
  };
  return src('view.html').replace(/<!--(data|styles|code)-->/g,(_,name)=>assets[name]);
}
function cli(args) {
  const opts = parse(args);
  if (opts.help) { console.log(usage); return 0; }
  const input = load(opts);
  const report = review(input);
  const sets = [input];
  if (opts.extra) {
    const extra = unpack(readJSON(opts.extra));
    review(extra);
    sets.push(extra);
  }
  const pretty = data => JSON.stringify(data,null,2) + '\n';
  const files = {
    'index.html':html(sets), 'report.json':pretty(report), 'bundle.json':pretty(input),
    'report.md':markdown(input,report)
  };
  const folder = path.resolve(opts.out);
  fs.mkdirSync(path.dirname(folder),{recursive:true});
  try { fs.mkdirSync(folder,{mode:0o700}); }
  catch(error) {
    if (error.code === 'EEXIST') throw Error('目录已存在，请用 --out 指定新目录以保留历史报告');
    throw error;
  }
  for (const [file,content] of Object.entries(files)) {
    fs.writeFileSync(path.join(folder,file),content,{flag:'wx',mode:0o600});
  }
  for (const [title,r] of [['基准 A',report.base],['改版 B',report.current],['锁定旧壳',report.lock.result],['允许扩孔',report.expand.result]]) {
    const c = count(r);
    console.log(title + '　' + labels[r.status] + '　冲突 ' + c.conflicts + ' 项，缺高度 ' + c.missing + ' 个，待核实接口 ' + c.blocked + ' 个');
  }
  console.log(path.join(folder,'index.html'));
  return opts.check ? ({pass:0,conflict:2,incomplete:3})[report.current.status] : 0;
}
if (require.main === module) {
  try { process.exitCode = cli(process.argv.slice(2)); }
  catch(error) { console.error('CaseLens　' + error.message); process.exitCode = 1; }
}
module.exports = {html, parse, load};
