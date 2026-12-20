import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('a recorded expense confirms the submitted receipt without clearing a newly selected file', async () => {
  const app=await readFile(new URL('../app.html',import.meta.url),'utf8');
  const start=app.indexOf('e("matExpenseForm").onsubmit=async ev=>{');
  const end=app.indexOf('\n})();',start);
  assert.ok(start>=0 && end>start);
  const languageSource=await readFile(new URL('../modules/app-language.js',import.meta.url),'utf8');
  const {mountAppLanguage}=await import('data:text/javascript;base64,'+Buffer.from(languageSource).toString('base64'));
  const helperStart=app.indexOf('const writeMaterialStatus=(text,readFailure=false)=>{');
  const helperEnd=app.indexOf('const fill=',helperStart);
  assert.ok(helperStart>=0&&helperEnd>helperStart);
  const mount=new Function('e','sb','FormData','hasPrivateExpenseAccess','uploadReceipt','load','i18n','m',`
    ${app.slice(helperStart,helperEnd)}
    const user={id:'synthetic-owner'},authEpoch=1;
    let materialRequestVisit=0;
    function visit(project) { materialRequestVisit++;e('matProject').value=project; }
    ${app.slice(start,end)}
    return visit;
  `);
  for (const revisit of [false,true]) {
    const pendingUpload=Promise.withResolvers(), pendingInsert=Promise.withResolvers();
    const fileA={size:3,type:'image/png',name:'receipt.png'};
    const fileB={...fileA};
    const paths=[],rows=[],attrs=new Map();
    const status={textContent:'',setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k),removeAttribute:k=>attrs.delete(k)};
    const i18n=mountAppLanguage({document:{documentElement:{},addEventListener(){},
      querySelectorAll:selector=>selector==='[data-i18n]'&&attrs.has('data-i18n')?[status]:[]}});
    const button={disabled:false}, input={files:[fileA]};
    let resets=0;
    const form={elements:{receiptFile:input},querySelector:()=>button,reset(){resets++;input.files=[];}};
    const nodes={matExpenseForm:form,matProject:{value:'project-a'}};
    const visit=mount(id=>nodes[id],{from(table){
      assert.equal(table,'sbuild_expenses');
      return {insert(record){rows.push(record);return pendingInsert.promise;}};
    }},class extends Map{constructor(){super([['receiptFile',input.files[0]],['document_type','receipt'],
      ['amount','42.50'],['description','Synthetic materials']]);}},()=>true,
    (file,project)=>{paths.push({file,project});return pendingUpload.promise;},async()=>{},i18n,status);
    const submitted=form.onsubmit({preventDefault(){},currentTarget:form});
    assert.deepEqual(paths,[{file:fileA,project:'project-a'}]);
    if(revisit){visit('project-b');visit('project-a');}
    pendingUpload.resolve('project-a/original.png');
    await Promise.resolve();
    input.files=[fileB];
    pendingInsert.resolve({error:null});
    await submitted;
    assert.equal(input.files[0],fileB);
    assert.equal(resets,0);
    if(revisit) {
      assert.deepEqual(rows,[]);
      assert.equal(status.textContent,'');
    } else {
      assert.equal(rows.length,1);
      assert.equal(rows[0].receipt_path,'project-a/original.png');
      assert.equal(rows[0].amount,42.5);
      assert.equal(status.textContent,'Витрату збережено. Нову чернетку не надіслано.');
      for(const [locale,expected] of [['ru','Расход сохранён. Новый черновик не отправлен.'],
        ['en','Expense saved. The newer draft has not been sent.'],['uk','Витрату збережено. Нову чернетку не надіслано.']]){
        i18n.setLanguage(locale);
        assert.equal(status.textContent,expected);
        assert.equal(input.files[0],fileB);
        assert.equal(rows.length,1);
        assert.equal(resets,0);
      }
    }
  }
});

test('an expense transport failure preserves the receipt and asks to check the ledger before retry',async()=>{
 const app=await readFile(new URL('../app.html',import.meta.url),'utf8');
 const start=app.indexOf('e("matExpenseForm").onsubmit=async ev=>{');
 const end=app.indexOf('\n})();',start);
 assert.ok(start>=0&&end>start);
 const languageSource=await readFile(new URL('../modules/app-language.js',import.meta.url),'utf8');
 const {mountAppLanguage}=await import('data:text/javascript;base64,'+Buffer.from(languageSource).toString('base64'));
 const helperStart=app.indexOf('const writeMaterialStatus=(text,readFailure=false)=>{');
 const helperEnd=app.indexOf('const fill=',helperStart);
 assert.ok(helperStart>=0&&helperEnd>helperStart);
 for(const mode of ['rejected','status-zero','server-rejected','upload-failed']){
  const file={size:3},button={disabled:false},attrs=new Map();
  const status={textContent:'',setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k),removeAttribute:k=>attrs.delete(k)};
  const i18n=mountAppLanguage({document:{documentElement:{},addEventListener(){},
   querySelectorAll:selector=>selector==='[data-i18n]'&&attrs.has('data-i18n')?[status]:[]}});
  let writes=0,resets=0,reads=0;
  const form={elements:{receiptFile:{files:[file]}},querySelector:()=>button,reset(){resets++;}};
  const fields={'receiptFile':file,'document_type':'receipt','description':'synthetic','amount':'42'};
  const sb={from:()=>({async insert(){writes++;if(mode==='rejected')throw new Error('Failed to fetch');
   return {status:mode==='status-zero'?0:400,error:{message:'explicit result error'}};}})};
  new Function('e','sb','FormData','hasPrivateExpenseAccess','uploadReceipt','load','i18n','m',
   'const user={id:"qa"},authEpoch=1,materialRequestVisit=1;'+app.slice(helperStart,helperEnd)+app.slice(start,end))(
    id=>id==='matExpenseForm'?form:{value:'project-a'},sb,class extends Map{constructor(){super(Object.entries(fields));}},
    ()=>true,async()=>{if(mode==='upload-failed')throw new Error('upload failed');return 'synthetic';},
    async()=>{reads++;},i18n,status);
  await form.onsubmit({preventDefault(){},currentTarget:form});
  const unknown=mode==='rejected'||mode==='status-zero';
  assert.equal(status.textContent,mode==='server-rejected'?'explicit result error':mode==='upload-failed'?'upload failed':'Не вдалося підтвердити збереження. Перевірте журнал витрат перед повтором.');
  for (const [locale, expected] of [
   ['ru','Не удалось подтвердить сохранение. Проверьте журнал расходов перед повторной попыткой.'],
   ['en','Could not confirm the save. Check the expense log before retrying.'],
   ['uk','Не вдалося підтвердити збереження. Перевірте журнал витрат перед повтором.'],
  ]) {
   const previous=status.textContent;
   i18n.setLanguage(locale);
   assert.equal(status.textContent,unknown?expected:previous);
  }
  assert.equal(writes,mode==='upload-failed'?0:1);
  assert.equal(reads+resets,0);
  assert.equal(form.elements.receiptFile.files[0],file);
  assert.equal(button.disabled,false);
 }
});
