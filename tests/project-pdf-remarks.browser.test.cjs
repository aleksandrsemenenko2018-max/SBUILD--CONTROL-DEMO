const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('PDF marks stay page-scoped after resize, lost acknowledgement and account change', { timeout: 35_000 }, async () => {
  const browser = await launchBrowser();
  const pdfId = '00000000-0000-4000-8000-000000000001';
  const projectId = '00000000-0000-4000-8000-000000000002';
  const zoneId = '00000000-0000-4000-8000-000000000003';
  const delayedId = '00000000-0000-4000-8000-000000000004';
  const delayed = Promise.withResolvers();
  const delayedStarted = Promise.withResolvers();
  const saved = new Map();
  const writes = [];
  try {
    const flow = await openPage(browser, () => {});
    const { page } = flow;
    await page.exposeFunction('mockRemarksRead', async filters => {
      if (filters.page_number === 2) {
        delayedStarted.resolve();
        await delayed.promise;
        return { data: [{ id: delayedId, pdf_id: pdfId, page_number: 2, x: 0.2, y: 0.2,
          note: 'Зауваження попередньої сторінки', width: null, height: null, zone_id: null }] };
      }
      return { data: [...saved.values()].filter(row => row.pdf_id === filters.pdf_id && row.page_number === filters.page_number) };
    });
    await page.exposeFunction('mockRemarksWrite', (name, payload) => {
      assert.equal(name, 'sbuild_add_project_pdf_remark');
      writes.push(payload);
      const { p_remark_id: id, p_pdf_id: pdf_id, p_page_number: page_number,
        p_x: x, p_y: y, p_width: width, p_height: height, p_note: note, p_zone_id: zone_id } = payload;
      saved.set(id, { id, pdf_id, page_number, x, y, width, height, note, zone_id });
      return writes.length === 1 ? { error: { message: 'Lost confirmation after commit' } } : { data: id };
    });
    await page.route(siteOrigin + '/pdf-remarks-test.html', route => route.fulfill({ contentType: 'text/html', body: `
      <!DOCTYPE html><meta charset="utf-8">
      <div id="frame" style="width:200px;height:200px"><canvas width="200" height="200"></canvas></div>
      <section id="panel" hidden></section>
      <script type="module">
        import { mountProjectPdfRemarks } from '/modules/project-pdf-remarks.js';
        const frame = document.querySelector('#frame');
        const projectId = ${JSON.stringify(projectId)};
        let actor = 'manager';
        let role = 'owner';
        window.finishedReads = [];
        const db = {
          from() {
            const filters = {};
            const query = { select: () => query, order: () => query, limit: () => query, gt: () => query,
              eq(key, value) { filters[key] = value; return query; },
              then(resolve, reject) {
                window.mockRemarksRead(filters).then(value => {
                  resolve(value);
                  window.finishedReads.push(filters.page_number);
                }, reject);
              },
            };
            return query;
          },
          rpc: window.mockRemarksWrite,
        };
        const remarks = mountProjectPdfRemarks({ db, panel: document.querySelector('#panel'),
          getScope: () => ({ actor, role, projectId,
            zones: [{ id: ${JSON.stringify(zoneId)}, name: 'Кімната', project_id: projectId }],
          }), });
        window.openPlanPage = number => remarks.attach({ frame, page: number, pdfId: ${JSON.stringify(pdfId)}, projectId });
        window.switchAccount = () => {
          remarks.reset();
          actor = 'worker';
          role = 'worker';
        };
        await window.openPlanPage(1);
      </script>` }));
    await page.goto(siteOrigin + '/pdf-remarks-test.html');
    const panel = page.locator('#panel');
    const frame = page.locator('#frame');
    const canvasBefore = await frame.locator('canvas').evaluate(canvas => canvas.toDataURL());
    const status = panel.getByRole('status');
    await status.filter({ hasText: 'ще немає зауважень' }).waitFor();
    await panel.locator('[data-remark-place]').click();
    await frame.click({ position: { x: 50, y: 100 } });
    await panel.locator('[data-remark-note]').fill('<b>Контрольний текст</b>');
    await panel.locator('[data-remark-zone]').selectOption(zoneId);
    assert.equal(writes.length, 0);
    await panel.locator('[data-remark-save]').click();
    await status.filter({ hasText: 'Не вдалося підтвердити' }).waitFor();
    assert.deepEqual(writes[0], {
      p_remark_id: writes[0].p_remark_id, p_pdf_id: pdfId, p_page_number: 1,
      p_x: 0.25, p_y: 0.5, p_width: null, p_height: null, p_note: '<b>Контрольний текст</b>', p_zone_id: zoneId,
    });

    await page.evaluate(() => { void window.openPlanPage(2); });
    await delayedStarted.promise;
    assert.equal(await panel.locator('[data-remark-retry]').isVisible(), false);
    await page.evaluate(() => window.openPlanPage(3));
    delayed.resolve();
    await page.waitForFunction(() => window.finishedReads.includes(2));
    assert.equal(await panel.getByText('Зауваження попередньої сторінки').count(), 0);

    await page.evaluate(() => window.openPlanPage(1));
    await panel.locator('[data-remark-retry]').click();
    await page.waitForFunction(() => document.querySelector('[data-remark-status]').textContent === '');
    assert.deepEqual(writes[1], writes[0]);
    assert.equal(saved.size, 1);
    assert.equal(await panel.locator('li').textContent(), 'Кімната · <b>Контрольний текст</b>');
    assert.equal(await panel.locator('li b').count(), 0);
    const mark = frame.locator('[data-pdf-remark-overlay] span').first();
    assert.equal(await mark.evaluate(node => node.style.left), '25%');

    await frame.evaluate(node => { node.style.width = '400px'; });
    assert.ok(Math.abs(await mark.evaluate(node => node.getBoundingClientRect().left + 6 -
      node.parentElement.getBoundingClientRect().left) - 100) < 1);
    await panel.locator('[data-remark-kind]').selectOption('area');
    await panel.locator('[data-remark-place]').click();
    await frame.click({ position: { x: 300, y: 150 } });
    await frame.click({ position: { x: 160, y: 100 } });
    await panel.locator('[data-remark-zone]').selectOption(zoneId);
    await panel.locator('[data-remark-note]').fill('Межа ділянки');
    await panel.locator('[data-remark-save]').click();
    await panel.getByText('Межа ділянки').waitFor();
    const { p_x, p_y, p_width, p_height } = writes[2];
    assert.deepEqual({ p_x, p_y, p_width, p_height }, { p_x: 0.4, p_y: 0.5, p_width: 0.35, p_height: 0.25 });
    assert.equal(writes[2].p_zone_id, zoneId);
    const boundary = frame.locator('[data-pdf-zone-boundary]');
    assert.equal(await boundary.textContent(), 'Кімната');
    assert.equal(await boundary.evaluate(node => node.style.width), '35%');
    assert.equal(await frame.locator('canvas').evaluate(canvas => canvas.toDataURL()), canvasBefore);

    await page.evaluate(() => window.switchAccount());
    assert.equal(await panel.isVisible(), false);
    assert.equal(await frame.locator('[data-pdf-remark-overlay]').count(), 0);
    await page.evaluate(() => window.openPlanPage(1));
    assert.equal(await panel.getByText('Межа ділянки').count(), 1);
    assert.equal(await panel.locator('[data-remark-editor]').isVisible(), false);
    assert.equal(await panel.locator('[data-remark-retry]').isVisible(), false);
    assert.equal(writes.length, 3);
    flow.assertClean();
    await flow.context.close();
  } finally {
    delayed.resolve();
    await browser.close();
  }
});
