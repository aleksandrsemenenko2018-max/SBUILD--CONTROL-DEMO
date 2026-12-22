const assert = require('node:assert/strict');
const { test } = require('node:test');
const { join } = require('node:path');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('estimate-v1 uses the official adapter and only confirmed PDF evidence', {timeout:60000}, async t => {
  const {createPlanAnalysisHandler} = await import('../supabase/functions/sbuild-plan-analysis/handler.mjs');
  const user = {id:'00000000-0000-4000-8000-000000000001',aud:'authenticated'};
  const project = {id:'00000000-0000-4000-8000-000000000010',name:'Synthetic',status:'active'};
  const config = {enabled:true,estimateEnabled:true,allowedOrigin:siteOrigin,model:'stub',apiKey:'mock',
    supabaseUrl:'https://local.invalid',publishableKey:'mock'};
  const requests=[], replies=[], claims=[];
  // No network fallback: even the provider transport is replaced here, not the handler.
  const transport = async (url,opts) => {
    if (url===config.supabaseUrl+'/auth/v1/user') return Response.json(user);
    if (url===config.supabaseUrl+'/rest/v1/rpc/sbuild_claim_estimate_review') {
      claims.push(JSON.parse(opts.body));
      return Response.json(true);
    }
    assert.equal(url,'https://api.openai.com/v1/responses');
    const req=JSON.parse(opts.body);
    requests.push(req);
    const items=JSON.parse(req.input).map(({line,text})=>({
      line,decision:text.startsWith('Primer')?'material':'work',
      ...(text.startsWith('Skirting')?{quantity:999,price:999}:{}),
    }));
    items.push({line:999,decision:'material'});
    return Response.json({status:'completed',output:[{content:[{
      type:'output_text',text:JSON.stringify({items})
    }]}]});
  };
  const handler=createPlanAnalysisHandler(config,transport);
  const request=(body,authorization)=>new Request(siteOrigin+'/review',{
    method:'POST',headers:{authorization,origin:siteOrigin,'content-type':'application/json'},body:JSON.stringify(body)
  });
  const disabled=createPlanAnalysisHandler({...config,estimateEnabled:false},transport);
  assert.equal((await disabled(request({mode:'estimate-v1',projectId:project.id,lines:[{page:1,text:'a'}]},'Bearer mock'))).status,503);
  assert.equal(claims.length,0);

  const browser=await launchBrowser();
  t.after(()=>browser.close());
  const flow=await openPage(browser,async({method,pathname,body,authorization})=>{
    if (pathname==='/auth/v1/token') return {json:{access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,user}};
    if (pathname==='/auth/v1/user') return {json:user};
    if (method==='GET' && pathname.startsWith('/rest/v1/')) return {json:
      pathname.endsWith('/sbuild_profiles') ? [{full_name:'QA',role:'owner',active:true}] :
      pathname.endsWith('/sbuild_projects') ? [project] : []};
    if (pathname==='/functions/v1/sbuild-plan-analysis') {
      const response=await handler(request(body,authorization));
      const json=await response.json();
      replies.push(json);
      return {status:response.status,json};
    }
  });
  const {page}=flow;
  await page.goto(siteOrigin+'/app.html');
  await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
  await page.locator('#email').fill('generator@example.invalid');
  await page.locator('#password').fill('mock-password');
  await page.locator('#login button').first().click();
  await page.locator('#navMenu').click();
  await page.locator('[data-tab="drawings"]:visible').first().click();
  await page.getByText('Попередній кошторис із PDF',{exact:true}).click();
  const section=page.locator('[data-estimate-generation]');
  const panel=page.locator('#pdfClassification');
  const rows=page.locator('#pdfEstimateRows tr');
  const submit=section.getByRole('button',{name:'Запропонувати рядки кошторису'});
  const apply=section.getByRole('button',{name:'Підтвердити вибране для чернетки'});
  async function read(file,expected) {
    const path=join(__dirname,'fixtures','ai-estimate',file);
    await page.locator('#pdf').setInputFiles(path);
    await page.locator('#analysePdf').click();
    await page.locator('#pdfEstimateStatus').filter({hasText:expected}).waitFor();
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  }
  async function selectBatch() {
    for(const label of await panel.locator('[data-classification-lines] label').all()){
      if (!(await label.innerText()).includes('Excluded')) await label.locator('input').check();
    }
    await section.getByLabel(/Дозволяю надіслати/).check();
    await submit.click();
    await section.locator('[data-decision]').first().waitFor();
  }
  await read('scan.pdf','немає текстового шару');
  assert.equal(await rows.count(),0);
  assert.ok(await section.isHidden());
  const hash=await read('reference.pdf','Знайдено позицій: 6');
  await panel.locator('summary').click();
  await panel.locator('select').selectOption(project.id);
  await submit.click();
  assert.equal(requests.length,0);
  await selectBatch();
  assert.equal(await section.locator('[data-decision=proposal]').count(),2);
  assert.match(await section.locator('[data-decision=proposal]').first().innerText(),/12 м².*Painting/);
  assert.equal(await section.locator('[data-decision=conflict]').count(),2);
  assert.match(await section.locator('[data-decision=missing]').innerText(),/Panel A/);
  assert.equal(await section.locator('[data-decision=ambiguous]').count(),2);
  assert.ok(await apply.isDisabled());
  const primer=rows.nth(1);
  assert.equal(await primer.locator('select').inputValue(),'work');
  await section.getByLabel(/Primer 8 l/).check();
  await apply.click();
  assert.ok((await section.innerText()).includes(hash));
  assert.match(await section.innerText(),/Дані про токени й вартість відсутні/);
  assert.equal(await primer.locator('select').inputValue(),'material');
  assert.equal(await rows.count(),6);
  assert.equal(await rows.locator('input:checked').count(),0);
  assert.deepEqual(await rows.locator('input[aria-label^="Розцінка"]').evaluateAll(ns=>ns.map(n=>n.value)),Array(12).fill(''));
  assert.equal(await primer.locator('input[aria-label^="Обсяг"]').inputValue(),'8');
  assert.equal(await primer.locator('input[aria-label^="Одиниця"]').inputValue(),'л');
  assert.match(await primer.innerText(),/С\. 1 · Primer 8 l/);
  assert.ok(!requests[0].input.includes('Excluded') && !requests[0].input.includes(hash));
  assert.equal(requests[0].text.format.name,'estimate_review_v1');
  assert.equal(requests[0].store,false);
  assert.equal(replies[0].tokens,null);
  assert.equal(replies[0].cost,null);
  assert.ok(!JSON.stringify(replies[0]).includes('999'));
  page.once('dialog',dialog=>dialog.accept());
  await read('scan-searchable.pdf','Знайдено позицій: 1');
  await selectBatch();
  assert.match(await section.locator('[data-decision=proposal]').innerText(),/15 м².*Plaster/);
  await section.getByLabel(/Plaster/).check();
  await page.getByLabel('Обсяг · 1',{exact:true}).fill('16');
  await apply.click();
  await section.getByText(/Рядки змінилися/).waitFor();
  assert.equal(await page.getByLabel('Обсяг · 1',{exact:true}).inputValue(),'16');
  assert.deepEqual(claims.map(c=>c.p_project_id),[project.id,project.id]);
  assert.ok(claims.every(c=>c.p_owner_consent===true));
  assert.equal(claims[0].p_pdf_sha256,hash);
  assert.deepEqual(flow.seen.filter(r=>r.method==='POST'&&!r.pathname.startsWith('/auth/')).map(r=>r.pathname),
    Array(2).fill('/functions/v1/sbuild-plan-analysis'));
  flow.assertClean();
  t.diagnostic('Local only. 3 exact proposals; withheld 1 missing, 2 conflict, 1 ambiguous and 1 malformed output. Image-only scan blocked. 2 stub provider calls, no measured tokens or tariff.');
});
