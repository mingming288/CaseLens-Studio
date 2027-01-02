'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {verify} = require('../scripts/verify-openai');
const [complete, missing, explain] = require('../scripts/openai-cases');
const archive = path.join(__dirname,'../samples/openai');
const reply = task => JSON.parse(fs.readFileSync(path.join(archive,task.id+'.json'),'utf8'));

test('离线复核三项 OpenAI 实测，验证模型、输入输出、复算及解释事实', () => {
  const record = verify();
  assert.equal(record.cases.length,3);
  assert.equal(record.cases[1].verified.reviewed,false);
});

test('孔宽缺失时输入不含答案，不接受猜值或遗漏待测项', () => {
  assert.ok(!missing.prompt().includes('11.2'));
  assert.throws(() => missing.check(reply(complete)));
  assert.throws(() => missing.check({spec:null,missing:[]}));
});

test('提取值被预扣公差、单位换错或多加接口均不能通过', () => {
  const wrong = reply(complete);
  wrong.spec.ports[0].hole.w = 10.7;
  assert.throws(() => complete.check(wrong));
  const units = reply(complete);
  units.spec.ports[0].w = 1;
  assert.throws(() => complete.check(units));
  const extra = reply(complete);
  extra.spec.ports.push(extra.spec.ports[0]);
  assert.throws(() => complete.check(extra));
});

test('复检解释不得丢失未测项、净高冲突或把整板判为通过', () => {
  for (const patch of [{measureHeight:[]},{heightMargins:{}},{boardPass:true},{rightAfter:[-0.85,0]}]) {
    assert.throws(() => explain.check({...reply(explain),...patch}));
  }
  assert.throws(() => explain.check({...reply(explain),
    explanation:'J1、SW1、U3 都已合格，0.4 mm 没有问题，整板通过'}));
  assert.throws(() => explain.check({...reply(explain),
    explanation:'J1 已修正，SW1 超高 0.4 mm，U3 待测，整板通过'}));
});

test('实测记录拒绝覆盖、改写输出、更换模型和伪造复算值', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'caselens-verify-'));
  t.after(() => fs.rmSync(dir,{force:true,recursive:true}));
  fs.cpSync(archive,dir,{recursive:true});
  assert.throws(() => verify(dir,true),{code:'EEXIST'});
  const filename = path.join(dir,'run.json');
  const original = fs.readFileSync(filename,'utf8');
  const run = JSON.parse(original);
  run.cases[0].settings[0] = 'model: other';
  fs.writeFileSync(filename,JSON.stringify(run));
  assert.throws(() => verify(dir),/other/);
  const altered = JSON.parse(original);
  altered.cases[0].verified.lock.J1.right = 20;
  fs.writeFileSync(filename,JSON.stringify(altered));
  assert.throws(() => verify(dir),/归档不符/);
  fs.writeFileSync(filename,original);
  fs.appendFileSync(path.join(dir,'01-complete.json'),' ');
  assert.throws(() => verify(dir),/输出摘要不符/);
});
