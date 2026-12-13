const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('open job keeps the written instruction, captures one interest, and refreshes the awarded assignment', async () => {
  const browser = await launchBrowser();
  try {
    const flow = await openPage(browser);
    try {
      const { page } = flow;
      await page.route(siteOrigin + '/open-jobs-fixture.html', route => route.fulfill({
        contentType: 'text/html; charset=utf-8', body: '<details data-open-jobs hidden></details>'
      }));
      await page.goto(siteOrigin + '/open-jobs-fixture.html');
      await page.evaluate(async () => {
        const { mountOpenJobs } = await import('/modules/open-jobs.js');
        const listings = [];
        const interests = [];
        const calls = [];
        const awards = [];
        const assignment = '00000000-0000-4000-8000-000000008997';
        let actor = 'manager';
        let lostPublication = true;
        let releaseForeign;
        window.setScope = (projectId, role) => {
          actor = role === 'worker' ? 'worker' : 'manager';
          return window.controller.setScope({ actor, profile: { active: true, role }, projectId });
        };
        window.startForeignRead = () => { void window.setScope('B', 'foreman'); };
        window.releaseForeignRead = () => releaseForeign();
        window.calls = calls;
        window.awards = awards;
        document.addEventListener('sbuild:open-job-awarded', event => awards.push(event.detail));
        window.controller = mountOpenJobs({
          panel: document.querySelector('details'),
          sb: {
            from(table) {
              const source = {
                sbuild_open_job_listings: listings,
                sbuild_open_job_interests: interests,
                sbuild_zones: [{ id: 'zone-a', project_id: 'A', name: 'Зона А' }, { id: 'zone-b', project_id: 'B', name: 'Зона Б' }]
              }[table];
              let rows = source.slice();
              let filterProject;
              return {
                select() { return this; },
                eq(key, value) {
                  if (key === 'project_id') filterProject = value;
                  rows = rows.filter(row => row[key] === value);
                  return this;
                },
                in(key, values) { rows = rows.filter(row => values.includes(row[key])); return this; },
                order() { return this; },
                limit() { return this; },
                then(resolve) {
                  if (table === 'sbuild_open_job_listings' && filterProject === 'B') {
                    return new Promise(done => {
                      window.foreignReadPending = true;
                      releaseForeign = () => done({ data: [{
                        id: 'foreign', title: 'Інший об’єкт', project_id: 'B'
                      }] });
                    }).then(resolve);
                  }
                  return Promise.resolve({ data: rows }).then(resolve);
                }
              };
            },
            async rpc(name, params) {
              if (name === 'sbuild_work_assignment_roster') return {
                data: [{ user_id: 'worker', full_name: 'Працівник А' }, { user_id: 'other', full_name: 'Працівник Б' }]
              };
              calls.push({ name, params });
              if (name === 'sbuild_publish_open_job') {
                if (!listings.some(row => row.id === params.p_listing_id)) listings.push({
                  id: params.p_listing_id, project_id: params.p_project_id, zone_id: params.p_zone_id,
                  title: params.p_title, instruction_text: params.p_instruction_text, due_on: params.p_due_on
                });
                if (lostPublication) {
                  lostPublication = false;
                  return { error: new Error('Synthetic acknowledgement lost') };
                }
                return { data: params.p_listing_id };
              }
              if (name === 'sbuild_express_open_job_interest') {
                interests.push({ listing_id: params.p_listing_id, worker_id: actor });
                return { data: params.p_listing_id };
              }
              if (name === 'sbuild_award_open_job') {
                const listing = listings.find(row => row.id === params.p_listing_id);
                listing.assignment_id = assignment;
                listing.selected_worker_id = params.p_worker_id;
                return { data: assignment };
              }
              throw Error('Unexpected RPC');
            }
          }
        });
        await window.setScope('A', 'foreman');
      });

      const panel = page.locator('details');
      await panel.locator('summary').click();
      await panel.getByLabel('Зона відкритого завдання').selectOption('zone-a');
      await panel.getByLabel('Назва відкритого завдання').fill('Перевірка стику');
      await panel.getByLabel('Інструкція до завдання').fill('<b>Перевірити кріплення</b>');
      const publish = panel.getByRole('button', { name: 'Опублікувати завдання' });
      await publish.click();
      await panel.getByText('Дію не підтверджено.', { exact: false }).waitFor();
      await publish.click();
      await panel.getByRole('heading', { name: 'Перевірка стику' }).waitFor();
      await panel.getByText('<b>Перевірити кріплення</b>').waitFor();
      assert.equal(await panel.locator('article b').count(), 0);
      const published = await page.evaluate(() => window.calls);
      assert.equal(published.length, 2);
      assert.deepEqual(published[0], published[1]);
      assert.equal(published[0].params.p_instruction_text, '<b>Перевірити кріплення</b>');

      await page.evaluate(() => window.setScope('A', 'worker'));
      assert.equal(await publish.isVisible(), false);
      await panel.getByRole('button', { name: 'Відгукнутися' }).click();
      await panel.locator('article').getByText('Відгук подано.').waitFor();
      assert.equal(await panel.getByRole('button', { name: 'Відгукнутися' }).count(), 0);
      assert.equal(await panel.getByText('Працівник Б').count(), 0);

      await page.evaluate(() => window.setScope('A', 'owner'));
      const picker = panel.getByLabel('Працівник, який відгукнувся');
      await picker.selectOption('worker');
      assert.deepEqual(await picker.locator('option').allTextContents(), ['Оберіть виконавця', 'Працівник А']);
      await panel.getByRole('button', { name: 'Призначити виконавця' }).click();
      await panel.getByText('Призначено: Працівник А').waitFor();
      const { calls, awards } = await page.evaluate(() => ({ calls: window.calls, awards: window.awards }));
      assert.deepEqual(calls.slice(2).map(item => item.name), ['sbuild_express_open_job_interest', 'sbuild_award_open_job']);
      assert.deepEqual(awards, [{
        projectId: 'A', listingId: published[0].params.p_listing_id,
        assignmentId: '00000000-0000-4000-8000-000000008997'
      }]);

      await page.evaluate(() => window.startForeignRead());
      await page.waitForFunction(() => window.foreignReadPending === true);
      await page.evaluate(async () => {
        await window.setScope('A', 'foreman');
        window.releaseForeignRead();
      });
      await panel.getByText('Призначено: Працівник А').waitFor();
      assert.equal(await panel.getByText('Інший об’єкт').count(), 0);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});
