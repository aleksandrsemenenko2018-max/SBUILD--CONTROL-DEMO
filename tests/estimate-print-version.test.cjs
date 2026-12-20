const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const test=require('node:test');

test('estimate print waits for the explicitly selected saved version but permits local drafts',()=>{
 const read=file=>readFileSync(path.join(__dirname,'../modules',file),'utf8');
 const panel=read('estimate-import-panel.js');
 const source=read('pdf-estimate-ui.js');
 const beginning=source.indexOf("for (const [id, audience] of [['printPdfWorkerEstimate'");
 const ending=source.indexOf('export function mountPlanClassification',beginning);
 const helper=panel.slice(panel.indexOf('function canPrintSelectedEstimate'),panel.indexOf('\n}',panel.indexOf('function canPrintSelectedEstimate'))+2);
 const notices=[];
 const handlers=new Map();
 let attempts=0, opening=false, selected='', importId='', active=null;
 const fixture={
  document:{getElementById:id=>({addEventListener:(_,fn)=>handlers.set(id,fn)})},
  rows:[{}],buildReviewedEstimate:()=>{attempts++;return [{}];},getAppLanguage:()=>null,output:{},buildEstimatePresentation:()=>null,
  window:{open:()=>null},status:{},statusUi:()=>({plain:(_,message)=>notices.push(message),text:(_,key)=>notices.push(key)}),
 };
 Function(...Object.keys(fixture),'getGuard',helper+
  '\nconst canPrintCurrentEstimate=()=>getGuard(canPrintSelectedEstimate);\n'+source.slice(beginning,ending))(
   ...Object.values(fixture),guard=>guard(opening,importId,selected,active));
 const print=handlers.get('printPdfCustomerEstimate');
 print();
 assert.equal(attempts,1);
 importId='QA';selected='2';active={id:'QA',version:1};
 print();
 assert.equal(attempts,1);
 assert.equal(notices.at(-1),'printOpenSelectedVersion');
 active={id:'QA',version:2};opening=true;
 print();
 assert.equal(attempts,1);
 opening=false;
 print();
 assert.equal(attempts,2);
});
