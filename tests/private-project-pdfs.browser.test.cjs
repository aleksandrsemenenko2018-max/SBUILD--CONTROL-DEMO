const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const siteA = '00000000-0000-4000-8000-000000000801';
const siteB = '00000000-0000-4000-8000-000000000802';
const roomA = '00000000-0000-4000-8000-000000000811';
const segmentA = '00000000-0000-4000-8000-000000000812';

const html = `<!doctype html><html lang="uk"><meta charset="utf-8"><input type="file" id="local-pdf"><section id="pdfs"></section><details id="reader"><summary>PDF viewer</summary><input type="number" id="reader-page"></details>
<script type="module">
import { mountPrivateProjectPdfs } from '/modules/private-project-pdfs.js';
import { mountAppLanguage } from '/modules/app-language.js';
window.language=mountAppLanguage();
const a=${JSON.stringify(siteA)}, b=${JSON.stringify(siteB)}, room=${JSON.stringify(roomA)}, segment=${JSON.stringify(segmentA)};
const actor='internal-user';
const rooms=[{id:room,project_id:a,kind:'room',name:'Кімната 1'},
  {id:segment,project_id:a,kind:'segment',name:'Ділянка А'},
  {id:'00000000-0000-4000-8000-000000000813',project_id:b,kind:'room',name:'Інша кімната'}];
const records=[];
const files=new Map();
let snapshot={actor,role:'owner',projectId:a,rooms};
window.events={uploads:[],downloads:[],register:[],opens:[]};
window.configuration={};
window.addPdf=(projectId, suffix, title, content, overridePath) => {
  const id='00000000-0000-4000-8000-'+suffix;
  const storage_path=overridePath || projectId+'/project/'+id+'.pdf';
  const blob=new Blob([content],{type:'application/pdf'});
  records.push({id,project_id:projectId,room_id:null,storage_path,title,file_size:blob.size});
  files.set(storage_path,blob);
  return storage_path;
};
const sb={
  from(){
    let projectId, before, exact;
    return {select(_,options){exact=options?.count==='exact';return this;},eq(_,value){projectId=value;return this;},lt(_,value){before=value;return this;},order(){return this;},
      async limit(count){
        const scoped=records.filter(row=>row.project_id===projectId && (!before || window.configuration.stuckCursor || row.id<before))
          .sort((left,right)=>right.id.localeCompare(left.id));
        return {data:scoped.slice(0,Math.min(count,window.configuration.listCap??count)),
          count:exact&&!window.configuration.noCount ? window.configuration.countOverride??scoped.length : null};
      }};
  },
  storage:{ from(bucket) {return {
    async upload(path, blob, options){
      window.events.uploads.push({bucket,path,options});
      files.set(path,blob);
      if(window.configuration.loseUpload){
        window.configuration.loseUpload=false;
        return {error:{statusCode:'409'}};
      }
      return {data:{path}};
    },
    async download(path){
      window.events.downloads.push({bucket,path});
      if(window.configuration.holdPath===path){
        await new Promise(resolve=>{window.releaseDownload=resolve;});
      }
      return files.has(path) ? {data:files.get(path)} : {error:{statusCode:'404'}};
    },
  };}},
  async rpc(name,params){
    window.events.register.push({name,params});
    const id='00000000-0000-4000-8000-000000001001';
    if(!records.some(row=>row.storage_path===params.p_storage_path)) records.push({
      id,project_id:params.p_project_id,room_id:params.p_room_id,storage_path:params.p_storage_path,
      title:params.p_title,file_size:files.get(params.p_storage_path).size
    });
    if(window.configuration.loseRegister){
      window.configuration.loseRegister=false;
      return {error:{status:503}};
    }
    if(window.configuration.holdRegistration) await new Promise(resolve=>{window.releaseRegistration=resolve;});
    return {data:id};
  }
};
const cabinet=mountPrivateProjectPdfs({sb,panel:document.getElementById('pdfs'),getScope:()=>snapshot,localInput:document.getElementById("local-pdf"),
  async onOpen({blob,...record}){
    document.getElementById("local-pdf").value="";
    window.events.opens.push({...record,type:blob.type,head:await blob.slice(0,5).text()});
    document.getElementById('reader').open=true;
    return document.getElementById('reader-page');
  }});
window.setScope=async (projectId,role)=>{snapshot={actor,role,projectId,rooms};await cabinet.refresh();};
window.removeRoom=async ()=>{snapshot={...snapshot,rooms:rooms.filter(entry=>entry.id!==room)};await cabinet.refresh();};
await cabinet.refresh();
</script>`;

async function withPdfCabinet(run) {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    await page.route(siteOrigin + '/private-project-pdf-test.html', route => route.fulfill({
      contentType:'text/html; charset=utf-8',body:html,
    }));
    await page.goto(siteOrigin + '/private-project-pdf-test.html');
    await page.getByRole('heading',{name:'Приватні PDF проєкту'}).waitFor();
    await run(page);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
}

test('owner retries a privately stored PDF at the same path after interrupted upload and registration', async () => {
  await withPdfCabinet(async page => {
    const form = page.getByRole('group',{name:'Додати PDF'});
    const room = form.getByLabel('Приміщення');
    assert.deepEqual(await room.locator('option').allTextContents(), ['Об’єкт загалом','Кімната 1']);
    await room.selectOption(roomA);
    await form.getByLabel('Назва документа').fill('План поверху');
    const file = form.getByLabel('Файл PDF');
    await file.setInputFiles({ name:'not-really.pdf',mimeType:'application/pdf',buffer:Buffer.from('not PDF data') });
    await form.getByRole('button',{name:'Завантажити PDF',exact:true}).click();
    await page.getByRole('status').getByText(/Оберіть дійсний файл PDF/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.events.uploads),[]);
    await page.evaluate(() => {window.configuration.loseUpload=true;window.configuration.loseRegister=true;});
    await file.setInputFiles({ name:'plan.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n synthetic local PDF') });
    await form.getByRole('button',{name:'Завантажити PDF',exact:true}).click();
    await page.getByRole('status').getByText(/Не вдалося підтвердити PDF/).waitFor();
    await form.getByRole('button',{name:'Повторити завантаження PDF'}).click();
    await page.getByRole('status').getByText('Приватний PDF зареєстровано.').waitFor();
    const events = await page.evaluate(() => window.events);
    assert.equal(events.uploads.length,1);
    assert.equal(events.uploads[0].bucket,'sbuild-project-pdfs');
    assert.equal(events.uploads[0].options.upsert,false);
    assert.ok(events.uploads[0].path.startsWith(siteA + '/' + roomA + '/'));
    assert.deepEqual(events.downloads,[{bucket:'sbuild-project-pdfs',path:events.uploads[0].path}]);
    assert.equal(events.register.length,2);
    assert.deepEqual(events.register[0],events.register[1]);
    assert.deepEqual(events.register[0].params,{
      p_project_id:siteA,p_room_id:roomA,p_storage_path:events.uploads[0].path,p_title:'План поверху',
    });
    assert.equal(await page.getByRole('listitem').count(),1);
  });
});

test('internal member opens only scoped valid blobs and ignores late downloads after switching projects', async () => {
  await withPdfCabinet(async page => {
    await page.evaluate(async ({ siteA,siteB,segmentA }) => {
      window.configuration.holdPath=window.addPdf(siteA,'000000000901','План А','%PDF-1.4 A synthetic PDF');
      window.addPdf(siteB,'000000000902','План Б','%PDF-1.4 B synthetic PDF');
      window.addPdf(siteB,'000000000903','Пошкоджений PDF','not pdf at all');
      window.addPdf(siteA,'000000000904','Чужий шлях','%PDF-1.4 foreign PDF',
        siteB+'/project/00000000-0000-4000-8000-000000000904.pdf');
      window.addPdf(siteA,'000000000905','Недозволена ділянка','%PDF-1.4 invalid zone',
        siteA+'/'+segmentA+'/00000000-0000-4000-8000-000000000905.pdf');
      await window.setScope(siteA,'worker');
    },{ siteA,siteB,segmentA });
    assert.equal(await page.getByRole('group',{name:'Додати PDF'}).count(),0);
    assert.equal(await page.getByText('Чужий шлях',{exact:false}).count(),0);
    assert.equal(await page.getByText('Недозволена ділянка',{exact:false}).count(),0);
    await page.getByRole('listitem').filter({hasText:'План А'}).getByRole('button',{name:'Відкрити PDF'}).click();
    await page.waitForFunction(() => typeof window.releaseDownload === 'function');
    await page.evaluate(async siteB => { await window.setScope(siteB,'worker'); window.releaseDownload(); },siteB);
    await page.getByRole('listitem').filter({hasText:'Пошкоджений PDF'}).getByRole('button',{name:'Відкрити PDF'}).click();
    await page.getByRole('status').getByText('Не вдалося відкрити підтверджений PDF.').waitFor();
    assert.deepEqual(await page.evaluate(() => window.events.opens),[]);
    await page.getByRole('listitem').filter({hasText:'План Б'}).getByRole('button',{name:'Відкрити PDF'}).click();
    await page.waitForFunction(() => window.events.opens.length === 1);
    assert.deepEqual(await page.evaluate(() => window.events.opens), [{
      id:'00000000-0000-4000-8000-000000000902',projectId:siteB,roomId:null,title:'План Б',
      type:'application/pdf',head:'%PDF-',
    }]);
  });
});

test('private PDF cabinet shows older documents beyond the first hundred in the same project', async () => {
  await withPdfCabinet(async page => {
    await page.evaluate(async ({siteA,siteB}) => {
      for (let i=1;i<=101;i++) window.addPdf(siteA,String(i).padStart(12,'0'),'Документ '+i,'%PDF-1.4 synthetic local PDF');
      window.addPdf(siteB,'000000000001','Інший об’єкт','%PDF-1.4 foreign PDF');
      await window.setScope(siteA,'worker');
    },{siteA,siteB});
    assert.equal(await page.getByRole('listitem').count(),100);
    const older = page.getByText('Документ 1 ·', {exact:false});
    assert.equal(await older.count(),0);
    const next = page.getByRole('button',{name:'Показати більше PDF'});
    await next.click();
    await older.waitFor();
    assert.equal(await page.getByRole('listitem').count(),101);
    assert.equal(await page.getByText('Інший об’єкт',{exact:false}).count(),0);
    assert.equal(await next.count(),0);
  });
});

test('PDF cabinet labels and live empty status translate without resetting the owner draft', async () => {
  await withPdfCabinet(async page => {
    await page.getByText('Збережених PDF ще немає.',{exact:true}).waitFor();
    await page.getByLabel('Назва документа').fill('Креслення QA');
    await page.getByLabel('Приміщення').selectOption(roomA);
    await page.evaluate(()=>window.language.setLanguage('en'));
    await page.getByText('No PDFs have been saved.',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Document title').inputValue(),'Креслення QA');
    assert.equal(await page.getByLabel('Room').inputValue(),roomA);
    assert.deepEqual(await page.evaluate(()=>window.events.uploads),[]);
  });
});

test('changing the chosen PDF during validation never uploads the outdated selection', async () => {
  await withPdfCabinet(async page => {
    const form=page.getByRole('group',{name:'Додати PDF'});
    const title=form.getByLabel('Назва документа');
    const file=form.getByLabel('Файл PDF');
    const upload=form.getByRole('button',{name:'Завантажити PDF',exact:true});
    await page.evaluate(()=>{
      const text=Blob.prototype.text;
      Blob.prototype.text=function(){
        if (this.size!==5) return text.call(this);
        Blob.prototype.text=text;
        return new Promise(resolve=>{window.revealStalePdfHeader=()=>resolve('%PDF-');});
      };
    });
    await title.fill('Старий вибір QA');
    await file.setInputFiles({name:'old.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nold')});
    await upload.click();
    await page.waitForFunction(()=>typeof window.revealStalePdfHeader==='function');
    await title.fill('Поточний вибір QA');
    await file.setInputFiles({name:'current.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\ncurrent')});
    await page.evaluate(async()=>{
      window.revealStalePdfHeader();
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    assert.deepEqual(await page.evaluate(()=>window.events.uploads),[]);
    assert.equal(await title.inputValue(),'Поточний вибір QA');
    await upload.click();
    await page.getByText(/Поточний вибір QA/).waitFor();
    const events=await page.evaluate(()=>window.events);
    assert.equal(events.uploads.length,1);
    assert.equal(events.register.length,1);
    assert.equal(events.register[0].params.p_title,'Поточний вибір QA');
  });
});

test('a same-project list refresh cannot leave a confirmed PDF queued again in the upload form',async()=>{
  await withPdfCabinet(async page=>{
    const form=page.getByRole('group',{name:'Додати PDF'});
    const title=form.getByLabel('Назва документа');
    const file=form.getByLabel('Файл PDF');
    const status=page.getByRole('status');
    await page.evaluate(()=>{window.configuration.holdRegistration=true;});
    await title.fill('Контрольний план');
    await file.setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n local synthetic drawing')});
    await form.getByRole('button',{name:'Завантажити PDF',exact:true}).click();
    await page.waitForFunction(()=>typeof window.releaseRegistration==='function');
    await page.evaluate(site=>window.setScope(site,'owner'),siteA);
    await page.getByRole('listitem').filter({hasText:'Контрольний план'}).waitFor();
    await page.evaluate(()=>window.releaseRegistration());
    await page.waitForFunction(()=>!document.querySelector('[data-pdf-title]').disabled);
    assert.equal(await title.inputValue(),'');
    assert.equal(await file.evaluate(node=>node.files.length),0);
    await status.filter({hasText:'Приватний PDF зареєстровано.'}).waitFor();
    const events=await page.evaluate(()=>window.events);
    assert.equal(events.uploads.length,1);
    assert.equal(events.register.length,1);
    assert.equal(await page.getByRole('listitem').count(),1);
  });
});

test('a lost PDF room cannot silently turn an unsaved upload into a project-wide document',async()=>{
  await withPdfCabinet(async page=>{
    const form=page.getByRole('group',{name:'Додати PDF'});
    const room=form.getByLabel('Приміщення');
    const title=form.getByLabel('Назва документа');
    const file=form.getByLabel('Файл PDF');
    const register=form.getByRole('button',{name:'Завантажити PDF',exact:true});
    await room.selectOption(roomA);
    await title.fill('Креслення приміщення');
    await file.setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nQA')});
    await page.evaluate(()=>window.removeRoom());
    assert.equal(await room.locator('option:checked').textContent(),'Попереднє приміщення недоступне. Оберіть місце.');
    assert.equal(await title.inputValue(),'Креслення приміщення');
    assert.equal(await register.isDisabled(),true);
    await page.evaluate(()=>window.removeRoom());
    assert.equal(await register.isDisabled(),true);
    assert.deepEqual(await page.evaluate(()=>window.events.uploads),[]);
    await room.selectOption('');
    await register.click();
    await page.getByText(/Креслення приміщення · Об’єкт загалом/).waitFor();
    const actions=await page.evaluate(()=>window.events);
    assert.equal(actions.uploads.length,1);
    assert.match(actions.uploads[0].path,new RegExp('^'+siteA+'/project/'));
    assert.equal(actions.register.length,1);
    assert.equal(actions.register[0].params.p_room_id,null);
  });
});

for (const [outcome, priorBytes] of [
  ['valid older download', '%PDF-1.4 previous synthetic drawing'],
  ['invalid older download', 'invalid previous synthetic drawing'],
]) {
  test('same-project PDF keeps the latest selection after ' + outcome, async () => {
    await withPdfCabinet(async page => {
      await page.evaluate(async ({siteA, priorBytes}) => {
        window.configuration.holdPath=window.addPdf(siteA,'000000000901','Попередній план',priorBytes);
        window.addPdf(siteA,'000000000902','Новий план','%PDF-1.4 latest synthetic drawing');
        await window.setScope(siteA,'worker');
      }, {siteA,priorBytes});
      const button = title => page.getByRole('listitem').filter({hasText:title}).getByRole('button',{name:'Відкрити PDF'});
      await button('Попередній план').click();
      await page.waitForFunction(() => typeof window.releaseDownload === 'function');
      await button('Новий план').click();
      await page.waitForFunction(() => window.events.opens.length === 1);
      await page.evaluate(() => window.releaseDownload());
      await page.waitForFunction(() => {
        const control = [...document.querySelectorAll('#pdfs li')].find(row =>
          row.textContent.includes('Попередній план')).querySelector('button');
        return !control.disabled && control.getAttribute('aria-disabled') !== 'true';
      });
      assert.deepEqual(await page.evaluate(() => window.events.opens.map(row => row.title)),['Новий план']);
      assert.doesNotMatch(await page.getByRole('status').textContent(), /Не вдалося відкрити підтверджений PDF/);
      assert.equal(await page.evaluate(() => window.events.downloads.length),2);
    });
  });
}


test('an older project PDF remains reachable when the server returns short or uncounted pages',async()=>{
  await withPdfCabinet(async page=>{
    await page.evaluate(async ({siteA,siteB})=>{
      window.configuration.listCap=2;
      for(let i=1;i<=3;i++)window.addPdf(siteA,String(i).padStart(12,'0'),'Креслення QA '+i,'%PDF-1.4 synthetic');
      window.addPdf(siteB,'000000000004','Не цей об’єкт','%PDF-1.4 synthetic');
      await window.setScope(siteA,'worker');
    },{siteA,siteB});
    const older=page.getByRole('listitem').filter({hasText:'Креслення QA 1'});
    const next=page.getByRole('button',{name:'Показати більше PDF'});
    assert.equal(await page.getByRole('listitem').count(),2);
    assert.equal(await next.count(),1);
    await next.click();
    await older.waitFor();
    await older.getByRole('button').click();
    await page.waitForFunction(()=>window.events.opens.length===1);
    assert.deepEqual(await page.evaluate(()=>window.events.opens.map(({title,projectId})=>({title,projectId}))),[
      {title:'Креслення QA 1',projectId:siteA}
    ]);
    assert.equal(await next.count(),0);

    await page.evaluate(async siteA=>{window.configuration.noCount=true;await window.setScope(siteA,'worker');},siteA);
    await next.click();
    await older.waitFor();
    assert.equal(await next.count(),1);
    await next.click();
    await next.waitFor({state:'hidden'});
    assert.equal(await page.getByRole('listitem').count(),3);

    await page.evaluate(async siteA=>{
      window.configuration.noCount=false;
      window.configuration.countOverride=1;
      await window.setScope(siteA,'worker');
      window.configuration.stuckCursor=true;
    },siteA);
    assert.equal(await next.count(),1);
    await next.click();
    await next.waitFor({state:'hidden'});
    assert.match(await page.getByRole('status').textContent(),/Не вдалося.*(PDF|список)/);
    assert.equal(await page.getByRole('listitem').count(),2);
    assert.equal(await page.getByText('Не цей об’єкт').count(),0);
    assert.deepEqual(await page.evaluate(()=>window.events.uploads),[]);
  });
});

test('generic MIME with a PDF filename still requires a valid header before canonical upload', async () => {
  await withPdfCabinet(async page => {
    const form=page.getByRole('group',{name:'Додати PDF'});
    await form.getByLabel('Назва документа').fill('Синтетичне креслення');
    const file=form.getByLabel('Файл PDF');
    const submit=form.getByRole('button',{name:'Завантажити PDF',exact:true});
    await file.setInputFiles({name:'invalid.pdf',mimeType:'application/octet-stream',buffer:Buffer.from('not a PDF')});
    await submit.click();
    await page.getByRole('status').getByText(/Оберіть дійсний файл PDF/).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.events.uploads),[]);
    await file.setInputFiles({name:'qa.PDF',mimeType:'application/octet-stream',buffer:Buffer.from('%PDF-1.4\nQA')});
    await submit.click();
    await page.waitForFunction(()=>window.events.uploads.length===1);
    assert.deepEqual(await page.evaluate(()=>window.events.uploads.map(x=>x.options.contentType)),['application/pdf']);
  });
});

test('local selection supersedes a pending stored PDF, but picker cancellation does not', async () => {
  await withPdfCabinet(async page => {
    await page.evaluate(async site => {
      window.configuration.holdPath=window.addPdf(site,'000000001091','Stored PDF','%PDF-1.4 synthetic');
      await window.setScope(site,'worker');
    },siteA);
    const open=page.locator('[data-pdf-list] button');
    const local=page.locator('#local-pdf');
    async function begin() {
      await page.evaluate(() => { window.releaseDownload=undefined; });
      await open.click();
      await page.waitForFunction(() => typeof window.releaseDownload === 'function');
    }
    async function finish() {
      await page.evaluate(() => window.releaseDownload());
      await page.waitForFunction(() => {
        const control = document.querySelector('[data-pdf-list] button');
        return !control.disabled && control.getAttribute('aria-disabled') !== 'true';
      });
    }
    for (const [name,body] of [['valid.pdf','%PDF-1.4 local'],['invalid.pdf','not PDF']]) {
      await begin();
      await local.setInputFiles({name,mimeType:'application/pdf',buffer:Buffer.from(body)});
      await finish();
      assert.equal(await local.evaluate(input=>input.files[0]?.name),name);
      assert.equal(await page.evaluate(() => window.events.opens.length),0);
    }
    await begin();
    await local.evaluate(input => input.dispatchEvent(new Event('cancel')));
    await finish();
    assert.equal(await local.evaluate(input=>input.files.length),0);
    assert.equal(await page.evaluate(() => window.events.opens.length),1);
    assert.deepEqual(await page.evaluate(() => [window.events.uploads.length,window.events.register.length]),[0,0]);
  });
});


test('keyboard PDF archive open transfers focus to the reader only while the opener owns it', async () => {
  await withPdfCabinet(async page => {
    await page.evaluate(async site => {
      window.configuration.holdPath=window.addPdf(site,'000000001187','Креслення QA','%PDF-1.4 synthetic');
      await window.setScope(site,'worker');
    },siteA);
    const open = page.locator('[data-pdf-list] button');
    const readerPage = page.locator('#reader-page');
    const local = page.locator('#local-pdf');
    for (const moveFocus of [false, true]) {
      await page.evaluate(() => { window.releaseDownload=undefined; });
      await open.press('Enter');
      await page.waitForFunction(() => typeof window.releaseDownload === 'function');
      assert.equal(await open.evaluate(el => el === document.activeElement), true);
      assert.equal(await open.getAttribute('aria-disabled'), 'true');
      if (moveFocus) await local.focus();
      await page.evaluate(() => window.releaseDownload());
      const expected = moveFocus ? '#local-pdf' : '#reader-page';
      await page.waitForFunction(selector => {
        const open = document.querySelector('[data-pdf-list] button');
        return !open.disabled && open.getAttribute('aria-disabled') !== 'true' &&
          document.activeElement === document.querySelector(selector);
      }, expected);
      await readerPage.waitFor({state: 'visible'});
    }
    assert.equal(await page.evaluate(() => window.events.opens.length), 2);
  });
});
