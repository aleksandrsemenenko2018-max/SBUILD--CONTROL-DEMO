import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountPrivateProjectPdfs } from '../modules/private-project-pdfs.js';

async function runUploadRefresh(mountPrivateProjectPdfs, assert, refreshDuringValidation = false) {
  class Node {
    constructor(value = '') { this.value = value; this.textContent = ''; this.children = []; this.files = []; }
    get childElementCount() { return this.children.length; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener() {}
  }
  const doc = { createElement: () => new Node() };
  const globals = { document: globalThis.document, Option: globalThis.Option };
  globalThis.document = doc;
  globalThis.Option = class extends Node { constructor(text, value) { super(value); this.textContent = text; } };
  try {
    const panel = new Node();
    panel.ownerDocument = doc;
    const nodes = new Map();
    panel.querySelector = selector => {
      if (!nodes.has(selector)) nodes.set(selector, new Node());
      return nodes.get(selector);
    };
    const projectId = '00000000-0000-4000-8000-000000000001';
    const docId = '00000000-0000-4000-8000-000000000002';
    const pdf = new Blob(['%PDF-1.4 synthetic'], { type: 'application/pdf' });
    let finishValidation;
    if (refreshDuringValidation) {
      const slice = pdf.slice.bind(pdf);
      pdf.slice = (start, end, type) => start === 0 && end === 5
        ? {text: () => new Promise(resolve => {finishValidation = resolve;})}
        : slice(start, end, type);
    }
    const reads = [], uploads = [], registrations = [];
    const sb = {
      from() {
        return { select(){ return this; }, eq(column, value){ reads.push([column,value]); return this; },
          order(){ return this; }, async limit(){
            if (reads.length === (refreshDuringValidation ? 3 : 2)) return { error: new Error('Synthetic catalog outage') };
            const data = registrations.length ? [{ id:docId, project_id:projectId, room_id:null,
              storage_path:uploads[0], title:'План QA', file_size:pdf.size }] : [];
            return { count:data.length, data };
          } };
      },
      storage: { from() { return { async upload(path) { uploads.push(path); return {}; } }; } },
      async rpc(_name, params) { registrations.push(params); return { data:docId }; },
    };
    let selectedProject = projectId;
    const view = mountPrivateProjectPdfs({ sb, panel, getScope:() => ({ actor:'synthetic',role:'owner',projectId:selectedProject,rooms:[] }),
      onOpen() { throw new Error('List refresh must not open any PDF'); } });
    await view.refresh();
    const status = nodes.get('[data-pdf-status]');
    nodes.get('[data-pdf-title]').value = 'План QA';
    nodes.get('[data-pdf-file]').files = [pdf];
    const registration = nodes.get('[data-pdf-register]').onclick();
    if (refreshDuringValidation) {
      assert.equal(typeof finishValidation,'function');
      await view.refresh();
      assert.equal(uploads.length,0);
      assert.equal(registrations.length,0);
      finishValidation('%PDF-');
    }
    await registration;
    assert.match(status.textContent, /Приватний PDF зареєстровано.*Не вдалося оновити список/);
    const retryList = nodes.get('[data-pdf-refresh-list]');
    assert.equal(retryList.hidden,false);
    assert.equal(nodes.get('[data-pdf-retry]').hidden,true);
    await retryList.onclick();
    assert.equal(retryList.hidden,true);
    assert.equal(nodes.get('[data-pdf-list]').childElementCount,1);
    assert.equal(uploads.length,1);
    assert.equal(registrations.length,1);
    assert.equal(registrations[0].p_project_id,projectId);
    assert.deepEqual(reads, Array(refreshDuringValidation ? 4 : 3).fill(['project_id',projectId]));
    if (refreshDuringValidation) {
      nodes.get('[data-pdf-title]').value = 'План QA';
      const abandoned = nodes.get('[data-pdf-register]').onclick();
      selectedProject = docId;
      await view.refresh();
      selectedProject = projectId;
      await view.refresh();
      nodes.get('[data-pdf-title]').value = 'План QA';
      nodes.get('[data-pdf-file]').files = [pdf];
      finishValidation('%PDF-');
      await abandoned;
      assert.equal(uploads.length,1);
      assert.equal(registrations.length,1);
    }
  } finally {
    for (const [name,value] of Object.entries(globals)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  }
}

test('confirmed PDF registration keeps a failed catalog reload actionable without repeating writes', async () => {
  await runUploadRefresh(mountPrivateProjectPdfs, assert);
});

test('same-scope PDF catalog refresh does not silently cancel a selected upload during validation', async () => {
  await runUploadRefresh(mountPrivateProjectPdfs, assert, true);
});
