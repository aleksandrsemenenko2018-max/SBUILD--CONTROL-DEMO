import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {mountAppLanguage,translateAppText,appLanguageStorageKey} from '../modules/app-language.js';
import {portfolioImages} from '../modules/portfolio.js';

const markup=readFileSync(new URL('../portfolio.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../modules/portfolio-ui.js',import.meta.url),'utf8');
function element(tag,text='',attrs=[]){
  const map=new Map(attrs),events=new Map();
  return {tag,textContent:text,value:'',children:[],disabled:false,
    get childElementCount(){return this.children.length;},
    setAttribute:(k,v)=>map.set(k,v),getAttribute:k=>map.get(k)??null,removeAttribute:k=>map.delete(k),
    append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},
    addEventListener:(k,f)=>events.set(k,f),fire(k,event={}){return events.get(k)(event);}};
}

test('local portfolio inherits interface language and switches feedback without re-reading or changing selected photos',async()=>{
  const bodyLeaves=[...markup.matchAll(/<(\w+)\b[^<>]*\bdata-i18n="([^"]+)"[^<>]*>([^<>]*)<\/\1>/gu)]
    .map(m=>element(m[1],m[3],[['data-i18n',m[2]]]));
  const selector=element('select');selector.matches=s=>s==='select[data-app-language]';
  assert.match(markup,/<select data-app-language>.*value="uk".*value="ru".*value="en".*<\/select>/u);
  assert.ok(markup.indexOf('<select data-app-language>')<markup.indexOf('<form>'));
  const status=element('p'),gallery=element('section');
  const galleryMarker=/<section[^<>]*data-i18n-label="([^"]+)"/u.exec(markup);
  if(galleryMarker)gallery.setAttribute('data-i18n-label',galleryMarker[1]);
  const download=bodyLeaves.find(n=>n.getAttribute('data-i18n')==='portfolioUi.download')??element('button');
  download.disabled=true;
  const title=element('input'),photos=element('input'),form=element('form');
  form.elements={title,photos};form.querySelector=()=>download;
  const store=new Map([[appLanguageStorageKey,'en']]),docEvents=new Map(),anchors=[];
  const document={documentElement:{},defaultView:{localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}},
    querySelector:s=>({'form':form,'section':gallery,'[role=status]':status})[s],
    querySelectorAll:s=>s==='select[data-app-language]'?[selector]:
      s.startsWith('[data-')?[...bodyLeaves,status,gallery].filter(n=>n.getAttribute(s.slice(1,-1))!==null):[],
    addEventListener:(k,f)=>docEvents.set(k,f),createElement:tag=>{
      const n=element(tag);
      if(tag==='a')n.click=()=>anchors.push(n);
      return n;
    }};
  let reads=0,created=0,revoked=0,exports=[];
  const synthetic=(name,bytes)=>({name,size:bytes.length,slice(start,end,type){
    if(type)return {name,type};
    reads++;return {arrayBuffer:async()=>Uint8Array.from(bytes.slice(start,end)).buffer};
  }});
  const bad=synthetic('invalid.png',[1,2,3,4]),good=synthetic('Файл QA.png',[137,80,78,71,13,10,26,10,0]);
  const URLs={createObjectURL(){created++;return 'blob:synthetic-'+created;},revokeObjectURL(){revoked++;}};
  class TestReader{readAsDataURL(){this.result='data:image/png;base64,AA==';this.onload();}}
  class TestBlob{constructor(parts){this.parts=parts;}}
  new Function('document','mountAppLanguage','translateAppText','portfolioImages','portfolioDocument','URL','FileReader','Blob','setTimeout',
    source.replace(/^import.*\n/gm,'')
  )(document,()=>mountAppLanguage({document}),translateAppText,portfolioImages,
    (value,images)=>{exports.push({value,images});return 'synthetic local HTML';},URLs,TestReader,TestBlob,()=>0);
  const text=k=>bodyLeaves.find(n=>n.getAttribute('data-i18n')===k)?.textContent;
  const choose=value=>{selector.value=value;docEvents.get('change')({target:selector});};
  assert.equal(selector.value,'en');assert.equal(document.documentElement.lang,'en');
  assert.equal(text('portfolioUi.heading'),'Project portfolio');
  assert.equal(text('portfolioUi.name'),'Portfolio title');
  assert.equal(gallery.getAttribute('aria-label'),'Photo preview');
  title.value='Назва QA';photos.files=[bad];await photos.fire('change');
  assert.equal(status.textContent,'Only valid PNG, JPEG and WebP files are supported.');
  assert.equal(download.disabled,true);
  choose('ru');assert.equal(status.textContent,'Поддерживаются только настоящие файлы PNG, JPEG и WebP.');
  assert.equal(text('portfolioUi.download'),'Скачать портфолио');
  assert.equal(reads,1);assert.equal(anchors.length,0);
  photos.files=[good];await photos.fire('change');
  assert.equal(status.textContent,'');assert.equal(download.disabled,false);
  assert.equal(gallery.children[0].children[0].alt,'Файл QA.png');
  assert.equal(gallery.children[0].children[1].textContent,'Файл QA.png');
  choose('uk');assert.equal(status.textContent,'');
  assert.equal(text('portfolioUi.heading'),'Портфоліо об’єкта');
  assert.equal(gallery.getAttribute('aria-label'),'Перегляд фотографій');
  assert.equal(title.value,'Назва QA');assert.equal(photos.files[0],good);
  assert.equal(reads,2);assert.equal(created,1);assert.equal(revoked,0);assert.equal(anchors.length,0);
  await form.fire('submit',{preventDefault(){}});
  assert.equal(status.textContent,'Портфоліо підготовлено.');
  choose('en');assert.equal(status.textContent,'The portfolio is ready.');
  assert.equal(title.value,'Назва QA');assert.deepEqual(exports,[{value:'Назва QA',images:[{name:'Файл QA.png',source:'data:image/png;base64,AA=='}]}]);
  assert.equal(anchors.length,1);assert.equal(anchors[0].download,'sbuild-portfolio.html');
  assert.equal(reads,2);assert.equal(store.get(appLanguageStorageKey),'en');
});
