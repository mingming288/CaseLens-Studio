#!/usr/bin/env node
'use strict';
// 默认离线。只有 --live 才会在独立的空目录启动 Codex，输入固定为三个合成案例。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const cases = require('./openai-cases');

const model = 'gpt-6.3-astra';
const args = ['exec','--ignore-user-config','--no-read-memories','--no-subagents',
  '--skip-git-repo-check','--ephemeral','--sandbox','read-only','--web-search','disabled',
  '--color','never','--model',model,'--effort','low','-'];
const archive = path.join(__dirname, '../samples/openai');
const digest = s => createHash('sha256').update(s).digest('hex');
const save = (file, value) => fs.writeFileSync(file, value, {flag:'wx', mode:0o600});
const read = file => fs.readFileSync(file, 'utf8');
const usage = 'node scripts/verify-openai.js --replay [记录目录] 或 --live 新目录';

function callCodex(input) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'caselens-'));
  try {
    const startedAt = new Date().toISOString();
    const run = spawnSync('codex',args,{cwd, input, encoding:'utf8', timeout:180000, maxBuffer:4*1024*1024});
    const finishedAt = new Date().toISOString();
    if (run.error) throw run.error;
    if (run.status !== 0) throw Error('Codex 调用失败，请检查 codex login status、模型权限、网络及 CLI 版本。退出码 ' + run.status);
    // 仅保留 CLI 的版本、运行配置和计量。原始 stderr 可能含主目录和会话标识。
    const header = run.stderr.split(/^user\r?$/m,1)[0];
    const version = header.match(/^OpenAI Codex v[\w.+-]+$/m)?.[0];
    const settings = header.match(/^(?:model|provider|sandbox|reasoning effort): [\w.-]+$/gm);
    const tokens = run.stderr.match(/^tokens used\r?\n([\d,]+)$/m)?.[1];
    return {raw:run.stdout, evidence:{startedAt, finishedAt, exitCode:run.status,
      version, settings, tokens:tokens ? Number(tokens.replaceAll(',','')) : null}};
  } finally {
    fs.rmSync(cwd, {force:true, recursive:true});
  }
}

function checkRun(record, input, raw) {
  assert.equal(record.exitCode, 0);
  assert.match(record.version, /^OpenAI Codex v[\w.+-]+$/);
  assert.deepEqual(record.settings, ['model: '+model,'provider: openai','sandbox: read-only','reasoning effort: low']);
  assert.ok(Date.parse(record.finishedAt) >= Date.parse(record.startedAt), '运行时间无效');
  assert.equal(record.inputSHA256, digest(input), '输入摘要不符');
  assert.equal(record.outputSHA256, digest(raw), '输出摘要不符');
}

function verify(folder = archive, live = false) {
  const filename = path.join(folder,'run.json');
  let run;
  if (live) {
    fs.mkdirSync(path.dirname(folder), {recursive:true});
    fs.mkdirSync(folder, {mode:0o700}); // 已存在则停止，保留之前的实测结果
    run = {provider:'OpenAI', model, node:process.version, command:['codex',...args], cases:[]};
  } else {
    run = JSON.parse(read(filename));
    assert.equal(run.provider,'OpenAI');
    assert.equal(run.model,model);
    assert.deepEqual(run.command,['codex',...args]);
    assert.deepEqual(run.cases.map(c => c.id),cases.map(c => c.id));
  }
  let report;
  for (const [index, task] of cases.entries()) {
    const prefix = path.join(folder,task.id);
    const input = task.prompt(report);
    let raw, entry;
    if (live) {
      save(prefix+'.txt',input);
      const result = callCodex(input);
      raw = result.raw;
      save(prefix+'.json',raw);
      entry = {id:task.id, ...result.evidence, inputSHA256:digest(input), outputSHA256:digest(raw)};
      run.cases.push(entry);
    } else {
      assert.equal(read(prefix+'.txt'),input,'归档提示词与当前试题不符');
      raw = read(prefix+'.json');
      entry = run.cases[index];
    }
    checkRun(entry,input,raw);
    const actual = task.check(JSON.parse(raw));
    if (index === 0) report = actual; // 第三个提示词只接收检测器的实际复算摘要
    if (live) entry.verified = actual;
    else assert.deepEqual(entry.verified,actual,'检测结果与归档不符');
    console.log('通过', task.id);
  }
  if (live) save(filename,JSON.stringify(run,null,2)+'\n');
  return run;
}

if (require.main === module) {
  try {
    const [mode = '--replay', folder, ...extra] = process.argv.slice(2);
    if (extra.length || !['--replay','--live'].includes(mode) || (mode === '--live' && !folder)) throw Error(usage);
    const live = mode === '--live';
    const result = verify(folder,live);
    console.log(live ? '在线实测' : '离线复核',result.provider,result.model,result.cases.length + '/'+cases.length);
  } catch (error) {
    console.error('验证未通过，' + error.message);
    process.exitCode = 1;
  }
}
module.exports = {verify};
