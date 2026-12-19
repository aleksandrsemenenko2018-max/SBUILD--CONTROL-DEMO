import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';
import { mountChecklistPhotoLinks } from '../modules/checklist-photo-links.js';

test('checklist photo reads distinguish empty from unavailable after language switches and reopen', async () => {
  const nodes = [];
  const doc = {documentElement:{}, addEventListener(){},
    querySelectorAll: selector => selector === '[data-i18n]' ? nodes.filter(node=>node.getAttribute('data-i18n')) : [],
    createElement() {
      const attrs=new Map();
      const node={children:[], value:'', textContent:'', isConnected:true,
        setAttribute:(name,value)=>attrs.set(name,value), getAttribute:name=>attrs.get(name),
        removeAttribute:name=>attrs.delete(name), addEventListener(name,cb){this[name]=cb;},
        append(...items){this.children.push(...items);}, replaceChildren(...items){this.children=items;},
        get options(){return this.children;}, get childElementCount(){return this.children.length;}};
      nodes.push(node);return node;
    }};
  const i18n=mountAppLanguage({document:doc, storage:null});
  const host=doc.createElement();host.ownerDocument=doc;
  let reads=0, failed=false;
  const sb={from(){reads++;const query={select:()=>query,eq:()=>query,order:()=>query,
    then:(resolve,reject)=>Promise.resolve(failed?{error:Error('unavailable')}:{data:[]}).then(resolve,reject)};
    return query;},rpc(){assert.fail('read-only');}};
  mountChecklistPhotoLinks({sb,host,checklist:{id:'c',report_id:'r'},items:[],editable:false,isCurrent:()=>true});
  const panel=host.children[0], status=panel.children[3];
  const reopen=async()=>{if(panel.open){panel.open=false;panel.toggle();}panel.open=true;panel.toggle();await new Promise(resolve=>setImmediate(resolve));};
  i18n.setLanguage('en');await reopen();
  assert.equal(status.textContent,'No photos have been linked yet.');
  i18n.setLanguage('ru');assert.equal(status.textContent,'Привязанных фото пока нет.');
  assert.equal(reads,2);
  failed=true;await reopen();
  assert.equal(status.textContent,'Фото по пунктам недоступны. Попробуйте открыть этот раздел снова.');
  i18n.setLanguage('uk');assert.equal(status.textContent,'Фото за пунктами недоступні. Спробуйте знову відкрити цей розділ.');
  i18n.setLanguage('en');assert.equal(status.textContent,'Checklist item photos are unavailable. Try reopening this section.');
  assert.equal(reads,4);
  failed=false;await reopen();
  assert.equal(status.textContent,'No photos have been linked yet.');
  assert.equal(reads,6);
});
