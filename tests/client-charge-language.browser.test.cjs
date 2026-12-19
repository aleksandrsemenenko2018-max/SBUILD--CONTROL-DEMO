const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('customer charges and saved-report statuses translate while preserving a draft and leaving the archive read-only',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const dictionary='data:text/javascript;base64,'+Buffer.from(await readFile(join(root,'modules/app-language.js'))).toString('base64');
 const fragment=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a);assert.ok(a>=0&&b>a);return app.slice(a,b);};
 const form=fragment('<details id="clientReportCharges"','<details id="consumptionClientCharge"');
 const archive=fragment('<button id="clientReportSnapshot"','</button>')+'</button>';
 const handlers=fragment('function showClientCharges(','const operationPublication=')
  +fragment('clientSnapshot.onclick=','function downloadClientCsv(');
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const locale='<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>';
  await page.setContent('<!doctype html><html><body>'+locale+
   '<input id="photoProject" value="p"><input id="clientWeek" value="2026-11-23"><input id="clientEnd">'+
   '<p id="clientReportStatus" role="status"></p>'+archive+form+'</div></details></body></html>');
  await page.evaluate(async ({dictionary,handlers})=>{
   const {mountAppLanguage,translateAppText}=await import(dictionary),i18n=mountAppLanguage({storage:null});
   const launch=new Function('i18n','translateAppText',`
    const e=id=>document.getElementById(id),clientChargeForm=e('clientReportChargeForm'),
      clientChargeList=e('clientReportChargeList'),clientChargeStatus=e('clientReportChargeStatus'),
      clientStatus=e('clientReportStatus'),clientSnapshot=e('clientReportSnapshot');
    let clientVersion=1; const profile={role:'owner',active:true},clientIsOwner=()=>profile.role==='owner',
      clientChargeLabels=new Map([['material','Матеріали']]);
    const clearClientReport=()=>{clientVersion++;i18n.setPlainText(clientStatus,'');};
    window.calls=[];window.confirm=message=>{window.question=message;return false;};
    const sb={async rpc(name){window.calls.push(name);throw Error('Unexpected write');},from(name){
     return {select(){return this},eq(){return this},async maybeSingle(){window.calls.push(name);return {data:null,error:null};}};
    }};
    `+handlers+`
    showClientCharges([{id:'q',charge_date:'2026-11-23',kind:'material',description:'Суміш QA'}],'p',clientVersion);
    window.role=role=>{profile.role=role;};
    document.querySelector('#clientReportCharges').open=true;
   `);
   launch(i18n,translateAppText);
  },{dictionary,handlers});
  const panel=page.locator('#clientReportCharges'),picker=page.locator('[data-app-language]');
  await panel.getByRole('textbox',{name:'Опис для замовника'}).fill('Чернетка QA');
  await panel.getByRole('textbox',{name:'Сума для замовника, грн (якщо без деталізації)'}).fill('125,27');
  await panel.getByRole('checkbox',{name:'Погоджено для передачі замовнику'}).check();
  await picker.selectOption('en');
  assert.equal(await panel.getByRole('textbox',{name:'Description for the customer'}).inputValue(),'Чернетка QA');
  assert.equal(await panel.getByRole('textbox',{name:'Customer amount, UAH (without breakdown)'}).inputValue(),'125,27');
  assert.equal(await panel.getByRole('checkbox',{name:'Approved for sharing with the customer'}).isChecked(),true);
  assert.match(await panel.locator('li').innerText(),/Materials · Суміш QA/);
  await panel.getByRole('button',{name:'Revoke approval'}).click();
  assert.match(await page.evaluate(()=>window.question),/Saved reports will not change/);
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  await page.getByRole('button',{name:'Open saved week'}).click();
  const status=page.locator('#clientReportStatus');
  await status.getByText('No saved report for this week.').waitFor();
  await picker.selectOption('ru');
  assert.equal(await status.innerText(),'Отчёт за эту неделю ещё не сохранён.');
  await page.evaluate(()=>window.role('worker'));
  await page.getByRole('button',{name:'Открыть сохранённую неделю'}).click();
  assert.deepEqual(await page.evaluate(()=>window.calls),['sbuild_client_report_snapshots']);
 }finally{await browser.close();}
});
