import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('a recorded expense confirms the submitted receipt without clearing a newly selected file', async () => {
  const app=await readFile(new URL('../app.html',import.meta.url),'utf8');
  const start=app.indexOf('e("matExpenseForm").onsubmit=async ev=>{');
  const end=app.indexOf('\n})();',start);
  assert.ok(start>=0 && end>start);
  const mount=new Function('e','sb','FormData','hasPrivateExpenseAccess','uploadReceipt','load','writeMaterialStatus',`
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
    const paths=[],rows=[],messages=[];
    const button={disabled:false}, input={files:[fileA]};
    let resets=0;
    const form={elements:{receiptFile:input},querySelector:()=>button,reset(){resets++;input.files=[];}};
    const nodes={matExpenseForm:form,matProject:{value:'project-a'}};
    const visit=mount(id=>nodes[id],{from(table){
      assert.equal(table,'sbuild_expenses');
      return {insert(record){rows.push(record);return pendingInsert.promise;}};
    }},class extends Map{constructor(){super([['receiptFile',input.files[0]],['document_type','receipt'],
      ['amount','42.50'],['description','Synthetic materials']]);}},()=>true,
    (file,project)=>{paths.push({file,project});return pendingUpload.promise;},async()=>{},value=>messages.push(value));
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
      assert.deepEqual(messages,[]);
    } else {
      assert.equal(rows.length,1);
      assert.equal(rows[0].receipt_path,'project-a/original.png');
      assert.equal(rows[0].amount,42.5);
      assert.deepEqual(messages,['Витрату збережено. Нову чернетку не надіслано.']);
    }
  }
});
