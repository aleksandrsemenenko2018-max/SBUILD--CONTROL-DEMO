const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('XLSX export is available when the dependency CDN is blocked', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => { throw Error('No Supabase calls expected'); });
  const blocked = [];
  const dir = await mkdtemp(join(tmpdir(), 'sbuild-xlsx-private-'));
  try {
    const output = join(dir, 'preview');
    const {buildStagingPreview} = await import('../scripts/build-staging-preview.mjs');
    await buildStagingPreview(output,'https://abcdefghijklmnopqrst.supabase.co','sb_publishable_synthetic_xlsx_123456');
    const manifest = JSON.parse(await readFile(join(output,'sbuild-build-manifest.json'),'utf8'));
    const path = 'modules/vendor-fflate.js';
    const vendor = await readFile(join(output,path));
    assert.deepEqual(manifest.files.find(file=>file.path === path),{path,bytes:vendor.length,sha256:createHash('sha256').update(vendor).digest('hex')});
    await flow.context.route(siteOrigin + '/fixture.html', route => route.fulfill({
      contentType:'text/html', body:'<!doctype html><title>Local XLSX regression</title>'
    }));
    await flow.context.route('https://esm.sh/**', route => {
      blocked.push(route.request().url());
      return route.abort();
    });
    await flow.page.goto(siteOrigin + '/fixture.html');
    const result = await flow.page.evaluate(async () => {
      const {spreadsheetBlob} = await import('/modules/spreadsheet.js');
      const {openEstimateZip} = await import('/modules/estimate-xlsx-zip.js');
      const workbook = await spreadsheetBlob([['Кошторис',24.5]]);
      const read = openEstimateZip(new Uint8Array(await workbook.arrayBuffer()));
      return { type:workbook.type, sheet:await read('xl/worksheets/sheet1.xml') };
    });
    assert.equal(result.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.match(result.sheet, /<c r="A1" t="inlineStr">.*Кошторис.*<c r="B1"><v>24\.5<\/v>/);
    assert.deepEqual(blocked, []);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
    await rm(dir, {recursive:true, force:true});
  }
});
