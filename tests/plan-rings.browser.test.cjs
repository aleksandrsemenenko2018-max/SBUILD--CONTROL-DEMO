const assert = require('node:assert/strict');
const {join} = require('node:path');
const test = require('node:test');
const {launchBrowser,openPage,siteOrigin} = require('./browser-fixture.cjs');

test('two independent page scales, hole, second area and manually verified raster', async t=>{
  const browser = await launchBrowser();
  t.after(()=>browser.close());
  const flow = await openPage(browser,()=>undefined,{viewport:{width:1440,height:1400}});
  const {page} = flow;
  const url = siteOrigin+'/geometry.html';
  await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`
    <!doctype html><input type="file" id="pdf"><input type="number" id="number">
    <button id="open">Open</button><p id="message"></p><div id="preview"></div>
    <script type="module">
      import {bindPdfPagePreview} from './modules/pdf-page-preview.js';
      import {mountPdfMeasure} from './modules/pdf-measure.js';
      const el = id=>document.getElementById(id);
      window.saved=[];
      bindPdfPagePreview({input:el('pdf'),number:el('number'),button:el('open'),output:el('preview'),
        status:el('message'),onPageRendered(view){
          mountPdfMeasure({...view,nextId:()=> 'M'+view.page+'.1',
            marks:()=>window.saved.filter(m=>m.page===view.page),append:(row,mark)=>window.saved.push({...row,...mark})});
        }});
    </script>`}));
  await page.goto(url);
  await page.locator('#pdf').setInputFiles(join(__dirname,'fixtures','plan-rings-scan.pdf'));
  const panel = page.locator('#pdfMeasure');
  const field = name=>panel.locator('[name='+name+']');
  const status = panel.getByRole('status');
  const svg = page.locator('#preview svg');
  async function open(n) {
    await page.locator('#number').fill(String(n));
    await page.locator('#open').click();
    await panel.locator('summary').click();
    await svg.waitFor();
  }
  async function mark(...points) {
    await svg.evaluate(el=>el.scrollIntoView({block:'center'}));
    const box = await svg.boundingBox();
    for(const [x,y] of points)
      await page.mouse.click(box.x+box.width*x/320,box.y+box.height*y/240);
  }
  async function measure(mode) {
    await field('mode').selectOption(mode);
    await mark([30,80],[130,80],[130,180],[30,180]);
    await field('hole').click();
    await mark([50,100],[70,100],[70,120],[50,120]);
    await field('area').click();
    await mark([170,130],[230,130],[230,180],[170,180]);
    await field('label').fill(mode);
    assert.ok(!await field('verified').isChecked());
  }

  await open(1);
  assert.equal(await field('sourceType').inputValue(),'plan');
  await mark([30,40],[130,40]);
  await field('length').fill('10');
  await field('scale').click();
  await measure('area');
  assert.equal(await status.innerText(),'126 м²');
  await field('verified').check();
  await field('add').click();
  assert.equal(await svg.locator('polygon').count(),3);
  await open(2);
  assert.equal(await field('sourceType').inputValue(),'scan');
  assert.ok(await field('mode').isDisabled());
  assert.ok(await field('sourceType').locator('option[value=plan]').evaluate(option=>option.disabled));
  await field('sourceType').selectOption('unknown');
  assert.ok(await field('scale').isDisabled());
  assert.match(await status.innerText(),/Неможливо виміряти/);
  await field('sourceType').selectOption('scan');
  await field('flat').check();
  await mark([30,40],[130,40]);
  await field('length').fill('5');
  await field('scale').click();
  assert.ok(await field('mode').isDisabled());
  await mark([265,40],[265,100]);
  await field('length').fill('4');
  assert.ok(await field('scale').isDisabled());
  assert.match(await status.innerText(),/Розбіжність/);
  await field('length').fill('3');
  await field('scale').click();
  await measure('volume');
  assert.ok(await field('add').isDisabled());
  await field('depth').fill('0.2');
  await field('depthOK').check();
  assert.equal(await status.innerText(),'6.3 м³');
  await field('verified').check();
  await field('add').click();
  const saved = await page.evaluate(()=>window.saved);
  assert.deepEqual(saved.map(m=>[m.page,m.quantity,m.unit,m.scale.metres,m.rings.map(r=>r.type)]),[
    [1,126,'м²',10,['hole','area']], [2,6.3,'м³',5,['hole','area']]]);
  assert.equal(saved[1].scale.scanCheck.metres,3);
  assert.equal(saved[1].depthMetres,0.2);
  flow.assertClean();
  t.diagnostic('p1 100 - 4 + 30 = 126 m²; p2 (25 - 1 + 7.5) × 0.2 = 6.3 m³; perspective mode and inconsistent scan references blocked');
});
