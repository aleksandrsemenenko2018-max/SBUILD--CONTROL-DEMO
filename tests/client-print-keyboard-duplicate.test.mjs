import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const guard = app.indexOf('const pendingClientPrints=new Set();');
const start = guard < 0 ? app.indexOf('clientPrint.onclick=async()=>{') : guard;
const source = app.slice(start, app.indexOf('\nreturn ()=>{', start));

test('repeated keyboard activation opens one pending print per unchanged client snapshot', async () => {
  const clientPrint = {};
  const popups = [];
  const reports = [];
  const i18n = {language:'uk', translate: key => key, setPlainText() {}, setText() {}};
  const window = {open() {
    const popup = {
      closed: false, focusCount: 0, printCount: 0,
      document: {
        documentElement: {}, createElement: () => ({}), head: {append() {}},
        body: {replaceChildren() {}},
        images: [{decode: () => new Promise(resolve => { popup.ready = resolve; })}],
      },
      focus() { this.focusCount++; },
      print() { this.printCount++; },
      close() { this.closed = true; },
    };
    popups.push(popup);
    return popup;
  }};
  runInNewContext(source, {
    clientPrint, clientReport: {foreignPayments: []}, clientIsOwner: () => true,
    clientVersion: 1, clientPhotoVersion: 1, selectedClientReceipts: [], selectedPhotos: [],
    window, i18n, clientStatus: {}, setTimeout: () => 1, clearTimeout() {},
    renderClientReport: (_, __, ___, ____, language) => reports.push(language),
  });
  const first = clientPrint.onclick();
  const repeated = clientPrint.onclick();
  assert.equal(popups.length, 1);
  await repeated;

  i18n.language = 'en';
  const updated = clientPrint.onclick();
  assert.equal(popups.length, 2);
  i18n.language = 'uk';
  await clientPrint.onclick();
  assert.equal(popups.length, 2);
  i18n.language = 'en';

  popups[0].ready();
  await first;
  assert.equal(popups[0].closed, true);
  assert.equal(popups[0].focusCount, 0);
  assert.equal(popups[0].printCount, 0);
  popups[1].ready();
  await updated;
  assert.equal(popups[1].focusCount, 1);
  assert.equal(popups[1].printCount, 1);

  const closed = clientPrint.onclick();
  popups[2].close();
  const retry = clientPrint.onclick();
  assert.equal(popups.length, 4);
  popups[2].ready();
  popups[3].ready();
  await Promise.all([closed, retry]);
  assert.equal(popups[2].printCount, 0);
  assert.equal(popups[3].printCount, 1);
  assert.deepEqual(reports, ['uk', 'en', 'en', 'en']);
});
