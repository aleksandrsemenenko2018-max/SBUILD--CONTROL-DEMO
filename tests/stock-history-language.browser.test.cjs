const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {test}=require('node:test');
const {launchBrowser}=require('./browser-fixture.cjs');

test('stock history translates without resetting its filters, changing prices or refetching',async()=>{
 const root=join(__dirname,'..'),app=await readFile(join(root,'app.html'),'utf8');
 const encode=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64');
 const read=name=>readFile(join(root,'modules',name),'utf8');
 const language=encode(await read('app-language.js'));
 const date=encode("export const todayInKyiv=()=> '2026-11-23';");
 const movements=encode((await read('inventory-movement-history.js')).replace('./app-language.js',language).replace('./timekeeping-payroll.js',date));
 const prices=encode((await read('warehouse-price-history.js')).replace('./app-language.js',language));
 const markup=app.match(/inventoryHistoryPanel[.]innerHTML='([^']+)';/)[1];
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const css=app.split('\n').filter(line=>line.startsWith('#materialMovementHistory')).join('\n');
  await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body>'+
   '<select data-app-language><option value="uk">Українська</option><option value="en">English</option><option value="ru">Русский</option></select>'+
   '<details id="materialMovementHistory">'+markup+'</details>'+
   '<details id="warehousePriceHistory" open><summary data-i18n="stockHistory.prices"></summary><div></div></details></body></html>');
  await page.evaluate(async ({language,movements,prices})=>{
   const {mountAppLanguage}=await import(language);mountAppLanguage({storage:null});
   const {mountInventoryMovementHistory}=await import(movements);
   const {mountWarehousePriceHistory}=await import(prices);
   window.calls=[];window.priceAccess=true;
   const db={async rpc(name,params,options){
    window.calls.push({name,params,options});
    const row={id:'m',project_id:'p',created_at:'2026-11-20T08:00:00Z',material_name:'Суміш QA',quantity:12.25,unit:'кг',kind:'receipt'};
    if(name==='sbuild_inventory_movement_history'||name==='sbuild_find_inventory_movements')
     return {error:null,data:[row]};
    if(name==='sbuild_owner_inventory_price_history'&&window.priceAccess)
     return {error:null,data:[{...row,purchase_price:18.27,customer_price:27.31}]};
    throw Error('Unexpected write or unauthorized price read');
   }};
   const panel=document.querySelector('#materialMovementHistory');
   mountInventoryMovementHistory(db,panel,()=>({actor:'qa',project:'p'})).sync();
   panel.open=true;
   window.priceHistory=mountWarehousePriceHistory(db,document.querySelector('#warehousePriceHistory>div'),
    ()=>({actor:window.priceAccess?'qa':null,project:'p'}));
   window.priceHistory.refresh();
  },{language,movements,prices});
  const panel=page.locator('#materialMovementHistory'),pricePanel=page.locator('#warehousePriceHistory');
  await panel.getByText('Суміш QA',{exact:false}).waitFor();
  await pricePanel.getByText('Суміш QA',{exact:false}).waitFor();
  await panel.getByRole('searchbox',{name:'Пошук матеріалу'}).fill('Суміш QA');
  await panel.getByRole('combobox',{name:'Вид руху'}).selectOption('receipt');
  await panel.getByRole('combobox',{name:'Сортування'}).selectOption('oldest');
  await panel.getByRole('button',{name:'Показати рухи'}).click();
  await panel.getByText('Суміш QA',{exact:false}).waitFor();
  const before=await page.evaluate(()=>window.calls);
  await page.locator('[data-app-language]').selectOption('en');
  assert.match(await panel.locator('li').innerText(),/Receipt · Суміш QA · 12[.]25 кг/);
  assert.match(await pricePanel.locator('li').innerText(),/Purchase price per unit: 18,27 · Customer price per unit: 27,31/);
  assert.equal(await panel.getByRole('searchbox',{name:'Search materials'}).inputValue(),'Суміш QA');
  assert.equal(await panel.getByRole('combobox',{name:'Movement type'}).inputValue(),'receipt');
  assert.equal(await panel.getByRole('combobox',{name:'Sort order'}).inputValue(),'oldest');
  await page.locator('[data-app-language]').selectOption('ru');
  assert.match(await panel.locator('li').innerText(),/Приход · Суміш QA/);
  assert.deepEqual(await page.evaluate(()=>window.calls),before);
  assert.deepEqual(before.find(({name})=>name==='sbuild_find_inventory_movements').params,
   {p_project_id:'p',p_start:'2026-10-25',p_end:'2026-11-23',p_limit:30,p_search:'Суміш QA',p_kind:'receipt',p_order:'oldest'});
  await page.evaluate(()=>{window.priceAccess=false;window.priceHistory.refresh();});
  assert.equal(await pricePanel.locator('li').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.calls),before);
 }finally{await browser.close();}
});
