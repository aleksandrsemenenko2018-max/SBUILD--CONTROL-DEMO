import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
const pdfs=readFileSync(new URL('../modules/private-project-pdfs.js',import.meta.url),'utf8');

async function scenario(app,pdfs,eq) {
 const start=app.indexOf('  onOpen({blob,id,projectId,title}){');
 const callback=app.slice(start,app.indexOf('\n});',start)).trim().replace(/^onOpen/,'function');
 const project='00000000-0000-4000-8000-000000000001';
 const other='00000000-0000-4000-8000-000000000002';
 const a='00000000-0000-4000-8000-000000000010';
 const b='00000000-0000-4000-8000-000000000011';
 const makeRow=(id,project_id)=>({id,project_id,room_id:null,title:id,
  storage_path:project_id+'/project/'+id+'.pdf',file_size:60});
 const scope={actor:'worker',role:'worker',projectId:project};
 const nodes={page:{value:'1',get valueAsNumber(){return Number(this.value);}},drawingOpenedName:{},
  openPdf:{closest:()=>({})}};
 const onOpen=new Function('$','privateDrawingScope',`
  let storedDrawing,storedDrawingProject;
  const setStoredPdf=()=>{storedDrawing=null;storedDrawingProject=null;};
  return ${callback};
 `)(id=>nodes[id],()=>scope);
 function element(){
  const attributes=new Map();
  return {children:[],options:[],value:'',files:[],
   setAttribute(name,value){attributes.set(name,String(value));},
   getAttribute(name){return attributes.get(name)??null;},
   removeAttribute(name){attributes.delete(name);},addEventListener(){},prepend(){},
   append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;this.options=items;},
   get childElementCount(){return this.children.length;}};
 }
 const doc={createElement:element};
 const elements=new Map();
 const panel={ownerDocument:doc,addEventListener(){},querySelector(key){
  if(!elements.has(key))elements.set(key,element());return elements.get(key);
 }};
 let offline=false;
 const attempts=[];
 const sb={from(){const query={select:()=>query,eq:()=>query,order:()=>query,limit:async()=>{
  const data=scope.projectId===project?[makeRow(a,project),makeRow(b,project)]:[makeRow(a,other)];
  return {data,count:data.length};
 }};return query;},storage:{from:()=>({download:async path=>{
   attempts.push(path);
   if(offline)throw Error('temporary offline');
   return {data:new Blob([new Uint8Array(60)])};
 }})}};
 const mount=new Function('Blob','document','Option','localizedUi','isStorageObjectPath','pdfPreviewBlob','getAppLanguage','translateAppText',
  pdfs.replace(/^import.*\n/gm,'').replace(/^export /gm,'')+'\nreturn mountPrivateProjectPdfs;')(
  Blob,doc,function(_label,value){this.value=value;},()=>({text(n,v){n.textContent=v;},clear(n){n.textContent='';}}),
  ()=>true,blob=>blob,()=>null,(_locale,key)=>key.split('.').at(-1));
 const view=mount({sb,panel,getScope:()=>scope,onOpen});
 const open=index=>panel.querySelector('[data-pdf-list]').children[index].children.at(-1).onclick();
 await view.refresh();
 await open(0);
 nodes.page.value='3';
 offline=true;
 await open(0);
 eq(nodes.page.value,'3');
 eq(panel.querySelector('[data-pdf-status]').textContent,'openFailed');
 offline=false;
 await open(0);
 eq(nodes.page.value,'3');
 eq(attempts.length,3);
 eq(attempts[0],attempts[2]);
 nodes.page.value='0';
 await open(0);
 eq(nodes.page.value,'1');
 nodes.page.value='5';
 await open(1);
 eq(nodes.page.value,'1');
 nodes.page.value='4';
 scope.projectId=other;
 await view.refresh(); await open(0);
 eq(nodes.page.value,'1');
}

test('successful explicit retry of the same private PDF retains its current valid page',()=>scenario(app,pdfs,assert.equal));
