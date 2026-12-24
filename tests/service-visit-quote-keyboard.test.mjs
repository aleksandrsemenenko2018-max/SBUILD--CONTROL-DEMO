import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import { translateAppText } from '../modules/app-language.js';

const file = readFileSync(new URL('../modules/service-visit-rates.js', import.meta.url), 'utf8');
const source = file.slice(file.indexOf('  async function submit('), file.indexOf('\n  rateForm.', file.indexOf('  async function submit(')));

test('keyboard quote acceptance keeps focus during retry and before settled history refresh', async () => {
  for (const outcome of ['error', 'accepted', 'moved']) {
    const document = {};
    const outside = {};
    const attrs = new Map();
    const button = {
      get disabled() { return this.value; },
      set disabled(value) { this.value = value; if (value && document.activeElement === this) document.activeElement = null; },
      setAttribute: (key,value) => attrs.set(key,value),
      removeAttribute: key => attrs.delete(key)
    };
    const visitSelect = {value:'visit-a', focus(){ document.activeElement = this; }};
    document.activeElement = button;
    let finish, writes = 0, refreshes = 0;
    const announcements = [];
    const submit = runInNewContext(source + '\nsubmit', {
      scope:{actor:'owner',projectId:'project-a'}, panel:{ownerDocument:document,open:true},
      visitSelect, accepting:new Map(), pending:new Map(), acceptanceKey:()=>'scoped acceptance',
      status:{textContent:''}, ui:{plain:(_,message)=>announcements.push(message),
        text:(_,key)=>announcements.push(translateAppText('uk','serviceVisitRates.'+key))},
      sb:{rpc:()=>{writes++; return new Promise(resolve=>{finish=resolve;});}},
      refresh:async()=>{refreshes++; if (document.activeElement === button) document.activeElement = null;}
    });
    const accept = () => submit(button,'sbuild_accept_service_visit_quote',
      {p_visit_id:'visit-a',p_quote_id:'quote-a'},null,'quoteAccepted','visit-a');
    const current = accept();
    assert.equal(document.activeElement,button,outcome);
    assert.equal(attrs.get('aria-disabled'),'true');
    await accept();
    assert.equal(writes,1);
    if (outcome === 'moved') document.activeElement = outside;
    finish(outcome === 'error' ? {error:new Error('denied')} : {data:'quote-a'});
    await current;
    assert.equal(attrs.has('aria-disabled'),false);
    assert.equal(button.disabled,false);
    assert.equal(refreshes,outcome === 'error' ? 0 : 1);
    assert.equal(document.activeElement,outcome === 'error' ? button : outcome === 'accepted' ? visitSelect : outside);
    assert.equal(announcements.at(-1),outcome === 'error' ? 'Зміни не підтверджено. Повторіть ті самі дані.' : 'Кошторис погоджено.');
  }
});
