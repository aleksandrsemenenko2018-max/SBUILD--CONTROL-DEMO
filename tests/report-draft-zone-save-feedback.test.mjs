import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../modules/report-draft.js', import.meta.url), 'utf8');

async function scenario(mountReportDraft, check, storageFails) {
  const id = 'sbuild:report-draft:v1:worker:project';
  const original = JSON.stringify({ description: 'Original draft', zone: 'z1',
    measures: [{ unit: 'м²', quantity: '2' }] });
  let stored = original;
  const sessionStorage = {
    getItem: key => key === id ? stored : null,
    setItem: (_key, value) => {
      if (storageFails) throw Error('QuotaExceededError');
      stored = value;
    }
  };
  class FormData {
    get() { return ''; }
    getAll(name) { return {unit: ['м²'], quantity: [quantity.value], measureDescription: ['']}[name]; }
  }
  const quantity = {};
  const row = { querySelector: selector => selector === '[name=quantity]' ? quantity : {} };
  const project = { value: 'project', addEventListener() {} };
  const zone = { value: '', options: [], addEventListener() {} };
  const form = {
    elements: { description: {}, worker_rate: {}, client_rate: {} },
    querySelector: selector => selector === '#reportProject' ? project : zone,
    addEventListener() {}
  };
  const measureBox = { children: [row], querySelectorAll: selector => selector === '.measure-row' ? [row] : [] };
  const status = {}, save = {}, restore = {};
  let resolve;
  const zones = new Promise(done => { resolve = done; });
  const crypto = { randomUUID: () => 'synthetic' };
  const draft = mountReportDraft({ sessionStorage, FormData, crypto }, {
    form, measureBox, save, restore, remove: {}, status, loadZones: () => zones
  });
  draft.setActor('worker');
  const restoring = restore.onclick();
  form.elements.description.value = 'New unsaved text';
  quantity.value = '3';
  save.onclick();
  const message = 'Браузер не дозволив зберегти чернетку.';
  if (storageFails) check(status.textContent, message);
  else {
    check(JSON.parse(stored).description, 'New unsaved text');
    check(draft.beginSubmission(), null);
    check(status.textContent.includes('ще не підтверджено'), true);
  }
  zone.options = [{ value: 'z1' }];
  resolve();
  await restoring;
  check(zone.value, 'z1');
  check(form.elements.description.value, 'New unsaved text');
  check(quantity.value, '3');
  if (storageFails) {
    check(sessionStorage.getItem(id), original);
    check(status.textContent, message);
  } else {
    check(JSON.parse(stored).zone, 'z1');
    check(status.textContent.includes('Зону чернетки підтверджено'), true);
  }
}

const mount = (globals, props) => new Function('sessionStorage', 'FormData', 'crypto',
  source.replace(/^export /gm, '') + '\nreturn mountReportDraft;')(
    globals.sessionStorage, globals.FormData, globals.crypto)(props);

test('late zone confirmation does not hide a failed save of the edited report draft', () =>
  scenario(mount, assert.equal, true));
test('late zone confirmation replaces the blocked-submit notice after a successful draft save', () =>
  scenario(mount, assert.equal, false));
