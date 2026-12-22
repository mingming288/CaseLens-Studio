'use strict';
// Optional integration test for the synthetic sample, using a local Playwright installation.
const { chromium } = require('playwright');
const { html, load }=require('../caselens');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {pathToFileURL}=require('node:url');

async function test(){
  const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER || undefined});
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'caselens-ui-'));
  try {
    const main=load({demo:true});
    // Include a second data set to verify grouping, metadata escaping and isolation.
    const extra=structuredClone(main);
    extra.b.name='测试 </script> <b> &';
    for(const part of extra.b.parts.filter(p=>/^P[1-8]$/.test(p.ref))) {
      Object.assign(part,{model:'PAD-X',height:null,evidence:'缺测'});
    }
    const file=path.join(dir,'test.html');
    fs.writeFileSync(file,html([main,extra]));
    const page=await browser.newPage({viewport:{width:1360,height:900}});
    const errors=[];
    page.on('pageerror',err=>errors.push(String(err)));
    page.on('request',req=>{if(/^https?:/.test(req.url())) errors.push(req.url());});
    page.setDefaultTimeout(3000);
    await page.goto(pathToFileURL(file).href);
    const click=(doWhat,val)=>page.click('[data-do="'+doWhat+'"]'+(val?'[data-val="'+val+'"]':''));
    const read=sel=>page.innerText(sel);
    assert.match(await read('.metric'),/-0.85/);
    await click('policy','expand');
    assert.match(await read('.fix'),/12.05/);
    await click('run');
    assert.match(await read('.metric'),/0.00/);
    assert.doesNotMatch(await read('#rows'),/开孔干涉/);
    assert.match(await read('#rows'),/SW1/);
    await click('height','SW1');
    assert.match(await read('.drawing'),/-0.40/);
    await click('view','board');
    assert.match(await read('.drawing'),/44 个位号/);
    await click('view','face');
    await page.selectOption('#drawing-ref','1');
    assert.match(await read('.metric'),/\+0.45/);
    await click('policy','lock');
    await click('run');
    assert.match(await read('#messages'),/48.61/);
    await click('fill','U3');
    await page.fill('#height','1.15');
    await click('saveHeight');
    assert.match(await read('#error'),/依据/);
    await page.fill('#evidence','测试样例，模拟值');
    await click('saveHeight');
    await page.fill('#top','3.40');
    await page.locator('#top').blur();
    await click('run');
    assert.match(await read('#summary'),/已通过/);
    await click('aperture');
    await page.fill('#hw','-5');await click('savePort');
    assert.match(await read('#error'),/有效/);
    await page.fill('#hw','13.50');await click('savePort');
    assert.match(await read('.metric'),/\+0.30/);
    await click('export');
    const [download]=await Promise.all([page.waitForEvent('download'),click('save','bundle')]);
    const saved=await download.path();
    const bundle=JSON.parse(fs.readFileSync(saved,'utf8'));
    assert.equal(bundle.b.parts.find(p=>p.ref==='U3').height,1.15);
    await click('switch');await click('set','1');
    assert.equal(await page.locator('h1 b').count(),0);
    assert.match(await read('#rows'),/2 组/);
    await click('fill','P1');
    await page.fill('#height','0.2');await page.fill('#evidence','模拟');
    await page.check('#group');await click('saveHeight');
    assert.match(await read('#rows'),/U3/);
    assert.doesNotMatch(await read('#rows'),/PAD-X/);
    await click('import');await page.setInputFiles('#upload',saved);await click('read');await page.locator('#modal').waitFor({state:'hidden'});
    assert.match(await read('#summary'),/已通过/);
    await click('import');await page.setInputFiles('#upload',['a','b','shell'].map(f=>path.resolve(__dirname,'../samples/'+f+'.json')));await click('read');await page.locator('#modal').waitFor({state:'hidden'});
    assert.match(await read('.metric'),/-0.85/);
    for(const width of [1440,1024,834,768,390,320]){
      await page.setViewportSize({width,height:850});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'页面溢出 '+width);
    }
    assert.deepEqual(errors,[]);
    console.log('离线浏览器验收通过。已检查复检、视图、尺寸和依据、批量补录、导入导出、断网及 6 种宽度。');
  } finally{
    await browser.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
