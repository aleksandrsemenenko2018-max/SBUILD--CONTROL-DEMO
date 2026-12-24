const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('keyboard Back restores the previous workspace control, or the section if that control no longer exists', async () => {
  const browser=await launchBrowser();
  const actor={id:'10000000-0000-4000-8000-000000000021',aud:'authenticated'};
  const flow=await openPage(browser,({method,pathname})=>{
    if(method==='POST'&&pathname==='/auth/v1/token')return {json:{access_token:'qa',refresh_token:'qa',expires_in:3600,user:actor}};
    if(method==='GET'&&pathname==='/auth/v1/user')return {json:actor};
    if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'QA',role:'owner',active:true}]};
    return {json:[]};
  });
  try{
    const {page}=flow;
    await page.setViewportSize({width:390,height:844});
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('qa@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('#identity').filter({hasText:'QA'}).waitFor({state:'attached'});
    const nav=id=>page.locator('nav [data-tab='+id+']');
    await nav('reports').press('Enter');
    const list=page.locator('#reports summary').filter({hasText:/^Звіти та погодження$/});
    if (!await list.evaluate(node=>node.closest('details').open)) await list.press('Enter');
    const field=page.locator('#reportListSearch');
    await field.fill('Незбережений пошук');
    await field.focus();
    assert.equal(await field.evaluate(node=>document.activeElement===node),true);
    const back=page.locator('#sectionBack');
    await nav('projects').press('Enter');
    await back.press('Enter');
    assert.equal(await field.evaluate(node=>node===document.activeElement),true);
    assert.equal(await field.inputValue(),'Незбережений пошук');
    await nav('projects').press('Enter');
    await field.evaluate(node=>node.remove());
    await back.press('Enter');
    assert.equal(await page.locator('#reports').evaluate(node=>node===document.activeElement && node.tabIndex===-1),true);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
