const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('a late submission confirmation cannot clear a newly saved identical draft', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => { throw Error('No server request expected'); });
  try {
    await flow.context.route(siteOrigin + '/fixture.html', route => route.fulfill({
      contentType:'text/html; charset=utf-8', body:`<!doctype html><form>
        <select id="reportProject"><option value="qa-project">Проєкт</option></select>
        <select id="reportZone"><option value="">Без зони</option></select>
        <input name="description" value="Робота QA">
        <div id="measures"><div class="measure-row"><input name="quantity" value="2"><input name="unit" value="м²"><input name="measureDescription"></div></div>
        <input name="worker_rate"><input name="client_rate">
        <button type="button" id="save">Зберегти</button>
        <button type="button" id="restore">Відновити</button>
        <button type="button" id="remove">Видалити</button>
        <p id="status"></p>
      </form>`
    }));
    await flow.page.goto(siteOrigin + '/fixture.html');
    const state = await flow.page.evaluate(async () => {
      const {mountReportDraft}=await import('/modules/report-draft.js');
      const $=id=>document.getElementById(id);
      const draft=mountReportDraft({
        form:document.querySelector('form'),measureBox:$('measures'),
        save:$('save'),restore:$('restore'),remove:$('remove'),status:$('status'),
        addMeasure() { throw Error('Only one synthetic row'); },loadZones:async()=>{}
      });
      draft.setActor('synthetic-worker');
      $('save').click();
      const submitted=draft.beginSubmission();
      $('save').click();
      const second=sessionStorage.getItem(submitted.id);
      draft.finishSubmission(submitted);
      draft.finishStoredSubmission(submitted.scope,submitted.saved);
      return { prior: JSON.parse(submitted.saved), second: JSON.parse(second),
        kept: sessionStorage.getItem(submitted.id) === second, visible:!$('restore').hidden };
    });
    assert.equal(state.prior.description, state.second.description);
    assert.equal(state.prior.measures[0].quantity, state.second.measures[0].quantity);
    assert.equal(state.kept, true);
    assert.equal(state.visible, true);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});
