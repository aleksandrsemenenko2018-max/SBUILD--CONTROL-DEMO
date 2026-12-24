const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('desktop stock remains readable and keyboard-scrollable with long values at a 200%-equivalent CSS viewport', async () => {
  const browser=await launchBrowser();
  const user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated'};
  const project={id:'00000000-0000-4000-8000-000000000010',name:'Synthetic stock project',status:'active'};
  const zone={id:'00000000-0000-4000-8000-000000000011',name:'Synthetic zone'};
  const stock=Array.from({length:40},(_,i)=>({
    material_name:'QA '+String(i+1).padStart(2,'0')+' '+('ДовгаНазваМатеріалу'.repeat(3)),
    quantity:'123456789012.'+String(i).padStart(3,'0'),
    unit:'умовна_одиниця_комплекту_складського_матеріалу'
  }));
  let flow;
  try {
    flow=await openPage(browser,({method,pathname})=>{
      if(method==='POST'&&pathname==='/auth/v1/token')return {json:{access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,user}};
      if(pathname==='/auth/v1/user')return {json:user};
      if(method==='GET'&&pathname.startsWith('/rest/v1/')){
        if(pathname.endsWith('/sbuild_profiles'))return {json:[{full_name:'QA owner',role:'owner',active:true}]};
        if(pathname.endsWith('/sbuild_projects'))return {json:[project]};
        if(pathname.endsWith('/sbuild_zones'))return {json:[zone]};
        if(pathname.endsWith('/sbuild_inventory_balances'))return {json:stock};
        return {json:[]};
      }
    },{viewport:{width:1600,height:900}});
    const {page}=flow;
    await page.goto(siteOrigin+'/app.html');
    await page.waitForFunction(()=>typeof document.querySelector('#login').onsubmit==='function');
    await page.locator('#email').fill('stock-zoom@example.invalid');
    await page.locator('#password').fill('mock-password');
    await page.locator('#login button').first().click();
    await page.locator('nav button[data-tab="reports"]').first().click();
    await page.locator('#sbuildMaterials > summary').click();
    const region=page.locator('#matStock');
    const dataRows=region.locator('tbody tr');
    await dataRows.last().waitFor({state:'attached'});
    // 1600x900 at 200% page zoom has roughly an 800x450 CSS viewport.
    // This tests responsive layout, not browser zoom or physical hardware.
    await page.setViewportSize({width:800,height:450});
    await region.focus();
    const before=await region.evaluate(el=>({
      focused:el.ownerDocument.activeElement===el, vertical:el.scrollHeight>el.clientHeight+20,
      width:el.clientWidth,scrollWidth:el.scrollWidth,
    }));
    assert.ok(before.focused&&before.vertical&&before.width>0);
    assert.ok(before.scrollWidth<=before.width+1,'wrapping should avoid horizontal clipping');
    await page.keyboard.press('PageDown');
    await page.waitForFunction(()=>document.getElementById('matStock').scrollTop>20);
    const heading=await region.evaluate(el=>{
      const header=el.querySelector('thead th').getBoundingClientRect(),view=el.getBoundingClientRect();
      return {top:header.top-view.top,bottom:header.bottom-view.top,height:el.clientHeight,
        focused:el.ownerDocument.activeElement===el};
    });
    assert.ok(heading.focused&&heading.top>=-2&&heading.bottom<=heading.height+2,'column heading stays inside the scrolled region');
    for(let i=0;i<70;i++){
      const end=await region.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<3);
      if(end)break;
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(40);
    }
    await page.waitForFunction(()=>{const el=document.getElementById('matStock');return el.scrollHeight-el.clientHeight-el.scrollTop<3;});
    const last=dataRows.last();
    assert.equal(await dataRows.count(),stock.length);
    assert.deepEqual(await last.locator('th,td').allTextContents(),[stock.at(-1).material_name,stock.at(-1).quantity,stock.at(-1).unit]);
    assert.ok(await last.evaluate(row=>{
      const region=row.closest('#matStock'), bounds=region.getBoundingClientRect();
      return row.getBoundingClientRect().bottom<=bounds.bottom+2&&Array.from(row.cells).every(cell=>{
        const range=document.createRange();range.selectNodeContents(cell);
        const box=cell.getBoundingClientRect();
        return Array.from(range.getClientRects()).every(rect=>rect.left>=box.left-1&&rect.right<=box.right+1);
      });
    }), 'last row and all wrapped glyph ranges remain available');
    // At 1366x768 / 200%, the CSS viewport crosses the 750px layout boundary;
    // the document scrolls instead of forcing a small nested vertical pane.
    await page.setViewportSize({width:683,height:384});
    await last.scrollIntoViewIfNeeded();
    assert.ok(await region.evaluate(el=>{
      const last=el.querySelector('tbody tr:last-child');
      return el.scrollWidth<=el.clientWidth+1&&Array.from(last.cells).every(cell=>{
        const box=cell.getBoundingClientRect();
        const range=document.createRange();range.selectNodeContents(cell);
        return Array.from(range.getClientRects()).every(rect=>rect.left>=box.left-1&&rect.right<=box.right+1);
      });
    }), 'narrow viewport keeps text within all stock columns');
    assert.equal(await last.getByRole('rowheader').textContent(),stock.at(-1).material_name);
    flow.assertClean();
  } finally {
    if(flow)await flow.context.close();
    await browser.close();
  }
});
