import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
async function scenario(app, assert) {
 const marker='async function load(){\n const version=++analyticsVersion;';
 const start=app.indexOf(marker);
 const scoped=app.lastIndexOf('let checklistCardsScope=null;',start);
 const from=scoped!==-1&&start-scoped<50?scoped:start;
 const end=app.indexOf(' fill("controlZone",z.data',start);
 assert.ok(start>=0&&end>start);
 const prefix=app.slice(from,end);
 const rows=['prior A card'];
 const selected={value:'a'};
 const message={};
 const elements={controlQuality:{replaceChildren(){rows.length=0;}},controlProject:selected};
 const e=id=>elements[id]??={replaceChildren(){}};
 let deferred, hold=false, writes=0;
 const sb={from(table){
  const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,
   then(done){if(table!=='sbuild_quality_checklists')return done({data:[]});
    if(hold){deferred=done;return;}
    return done({error:Error('offline')});
   },insert(){writes++;}};
  return q;
 }};
 const stubs=new Proxy({}, {get:()=>()=>{}});
 const setup=`let analyticsVersion=0,readyChecklistScope;
 const user={id:'worker'},profile={active:true,role:'worker'},projects=[{id:'a'},{id:'b'}], authEpoch=1;
 const syncChecklistCreate=()=>{},fill=()=>{},i18n={setPlainText(){},setText(){}},financeSection={},finance={};
 const internalWork=stubs,costPlan=stubs,workerProductionFinance=stubs,transportForecast=stubs,brigadeFinance=stubs,
 transportTrips=stubs,adjustment=stubs,adjustmentRules=stubs,cashProjection=stubs,estimateWorkerCosts=stubs,
 defects=stubs,ledger=stubs,availableQualityReports=new Map();
 `;
 const load=new Function('e','sb','stubs','message',setup+prefix+'\n}\nreturn load;')(e,sb,stubs,message);
 await load(); // Bind A scope; replace fixture with the previously confirmed card.
 rows.splice(0,rows.length,'prior A card');
 await load(); // An ordinary failure reading same project need not erase its cards.
 assert.deepEqual(rows,['prior A card']);
 hold=true;
 selected.value='b';
 const next=load();
 assert.deepEqual(rows,[]);
 await Promise.resolve();
 deferred({error:Error('offline in B')});
 await next;
 assert.deepEqual(rows,[]);
 assert.equal(message.textContent,'offline in B');
 assert.equal(writes,0);
}
test('a failed checklist read cannot show the previous project cards',()=>scenario(app,assert));
