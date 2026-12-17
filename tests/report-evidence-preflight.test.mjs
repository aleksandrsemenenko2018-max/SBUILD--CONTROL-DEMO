import assert from 'node:assert/strict';
import test from 'node:test';
import { mountReportEvidencePreflight } from '../modules/report-evidence-preflight.js';

function element() {
  return { children:[], textContent:'', handlers:{}, setAttribute(){},
    addEventListener(type, callback){ this.handlers[type]=callback; },
    append(...nodes){ this.children.push(...nodes); },
    replaceChildren(...nodes){ this.textContent=''; this.children=nodes; } };
}
async function evidence(facts) {
  const saved=globalThis.document;
  globalThis.document={createElement:element};
  try {
    const parent=element();
    mountReportEvidencePreflight({rpc:async()=>({data:[facts],error:null})},parent,
      {id:'report', project_id:'project'},()=>true);
    const panel=parent.children[0];
    panel.open=true;
    await panel.handlers.toggle();
    return panel.children[1];
  } finally { globalThis.document=saved; }
}
test('preflight rejects approved checklists when the report has no linked checklist', async () => {
  const facts={has_linked_checklist:false,linked_checklists_approved:true,
    has_registered_work_photo:false,has_unresolved_linked_defect:false};
  const contradiction=await evidence(facts);
  assert.match(contradiction.textContent,/недоступна/);
  assert.equal(contradiction.children.length,0);
  const valid=await evidence({...facts,linked_checklists_approved:false});
  assert.match(valid.children[0].children[1].textContent,/ — ні$/);
});
