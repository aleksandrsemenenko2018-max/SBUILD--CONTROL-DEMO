const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { launchBrowser } = require('./browser-fixture.cjs');

test('the estimate review table is keyboard-scrollable and figures keep their own aligned columns', async () => {
  const source = await readFile(join(__dirname, '..', 'app.html'), 'utf8');
  const region = source.match(/<div id="pdfEstimateTableRegion"[^>]*>[\s\S]*?<\/table><\/div>/)?.[0];
  const rules = source.split('\n').filter(line => line.startsWith('#pdfEstimateTableRegion')).join('\n');
  assert.ok(region && rules);
  const { translateAppText } = await import('../modules/app-language.js');
  const columnKeys = [...region.matchAll(/data-i18n="(estimateReview\.columns\.[^"]+)"/g)].map(match=>match[1]);
  assert.equal(new Set(columnKeys).size,9);
  for (const key of columnKeys) for (const locale of ['uk','ru','en'])
    assert.ok(translateAppText(locale,key));
  assert.equal(translateAppText('en','estimateReview.columns.room'),'Room from PDF');
  assert.equal(translateAppText('ru','estimateReview.columns.quantity'),'Объём');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({viewport:{width:900,height:820}});
    // No application boot, remote scripts, or backend is needed for this static
    // keyboard/column behavior. Keep the actual production markup and CSS.
    const row = '<tr>' + Array.from({length:9}, (_, index) =>
      '<td>' + ([2,4,5].includes(index) ? '<input value="12.75">' : 'QA') + '</td>').join('') + '</tr>';
    await page.setContent('<!doctype html><html><head><style>'+ rules +
      '</style></head><body>' + region.replace('</tbody>',row+'</tbody>') + '</body></html>');
    const scroller = page.getByRole('region', {name:'Таблиця перевірки кошторису'});
    assert.equal(await scroller.locator('th[scope=col]').count(), 9);
    await page.keyboard.press('Tab');
    assert.equal(await scroller.evaluate(element=>element === element.ownerDocument.activeElement &&
      element.scrollWidth > element.clientWidth), true);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('#pdfEstimateTableRegion').scrollLeft > 0);
    for (const column of [3,5,6]) {
      assert.equal(await scroller.locator('td:nth-child('+column+') input')
        .evaluate(input=>getComputedStyle(input).textAlign), 'end');
    }
  } finally {
    await browser.close();
  }
});
