const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('technical proposal is retried, returned by its independent reviewer and revised in the same question', async () => {
  const browser = await launchBrowser();
  try {
    const flow = await openPage(browser);
    try {
      const { page } = flow;
      await page.route(siteOrigin + '/technical-fixture.html', route => route.fulfill({
        contentType: 'text/html; charset=utf-8', body: '<section></section>'
      }));
      await page.goto(siteOrigin + '/technical-fixture.html');
      await page.evaluate(async () => {
        const { mountTechnicalDecisions } = await import('/modules/technical-decisions.js');
        const proposals = [];
        const reviews = [];
        const calls = [];
        const pending = new Map();
        let loseReply = true;
        let controller;
        let actor = 'author';
        let role = 'worker';
        let projectId = 'project-a';
        const sb = {
          from(table) {
            let rows = (table === 'sbuild_technical_decision_proposals' ? proposals : reviews).slice();
            return {
              select() { return this; },
              eq(key, value) { rows = rows.filter(row => row[key] === value); return this; },
              in(key, values) { rows = rows.filter(row => values.includes(row[key])); return this; },
              order() { return this; },
              limit() { return this; },
              then(resolve) { return Promise.resolve({ data: rows }).then(resolve); }
            };
          },
          async rpc(method, params) {
            if (method === 'sbuild_technical_decision_reviewers') return {
              data: [{ user_id: 'checker', full_name: 'Виконроб А', role: 'foreman' },
                { user_id: 'owner', full_name: 'Власник', role: 'owner' }]
            };
            calls.push({ method, params });
            if (method === 'sbuild_propose_technical_decision') {
              if (!proposals.some(item => item.id === params.p_id)) proposals.unshift({
                id: params.p_id, project_id: params.p_project_id, question_id: params.p_question_id,
                previous_proposal_id: params.p_previous_id, proposed_by: actor,
                reviewer_id: params.p_reviewer_id, proposal: params.p_proposal
              });
              if (loseReply) {
                loseReply = false;
                return { error: new Error('Synthetic acknowledgement loss') };
              }
              return { data: params.p_id };
            }
            if (method === 'sbuild_review_technical_decision') {
              reviews.push({ proposal_id: params.p_proposal_id, outcome: params.p_outcome, reason: params.p_reason });
              return { data: true };
            }
            throw Error('Unexpected write');
          }
        };
        window.calls = calls;
        window.showCard = (userId = 'author', userRole = 'worker', questionId = 'question-a') => {
          actor = userId;
          role = userRole;
          controller?.dispose();
          const panel = document.createElement('details');
          document.querySelector('section').replaceChildren(panel);
          controller = mountTechnicalDecisions({
            sb, panel, question: { id: questionId, project_id: projectId }, pending,
            getState: () => ({ user: { id: actor }, profile: { role, active: true }, projectId })
          });
        };
        window.showCard();
      });

      const card = page.locator('details');
      await card.locator('summary').click();
      const reviewer = card.getByLabel('Хто розгляне пропозицію');
      const text = card.getByLabel('Текст технічного рішення');
      const submit = card.getByRole('button', { name: 'Подати технічне рішення' });
      await reviewer.selectOption('checker');
      await text.fill('<img src="unexpected"> Змінити кріплення');
      await submit.click();
      await card.getByText('Зміни не підтверджено.', { exact: false }).waitFor();
      await submit.click();
      await card.getByText('<img src="unexpected"> Змінити кріплення', { exact: true }).waitFor();
      assert.equal(await card.locator('img').count(), 0);
      assert.equal(await card.getByRole('button', { name: 'Погодити технічне рішення' }).count(), 0);
      let calls = await page.evaluate(() => window.calls);
      assert.deepEqual(calls[0], calls[1]);

      await page.evaluate(() => window.showCard('owner', 'owner'));
      await card.locator('summary').click();
      await card.getByText('Очікує розгляду').waitFor();
      assert.equal(await card.getByRole('button', { name: 'Погодити технічне рішення' }).count(), 0);
      await page.evaluate(() => window.showCard('checker', 'foreman'));
      await card.locator('summary').click();
      const returnButton = card.getByRole('button', { name: 'Повернути на доопрацювання' });
      await returnButton.click();
      await card.getByText('Вкажіть причину повернення.').waitFor();
      await card.getByLabel('Причина рішення').fill('Потрібні точні розміри');
      await returnButton.click();
      await card.getByText('Повернено', { exact: true }).waitFor();

      await page.evaluate(() => window.showCard());
      await card.locator('summary').click();
      await card.getByLabel('Попередня пропозиція').selectOption(calls[0].params.p_id);
      await reviewer.selectOption('checker');
      await text.fill('Додано точні розміри');
      await submit.click();
      await card.getByText('Додано точні розміри', { exact: true }).waitFor();
      calls = await page.evaluate(() => window.calls);
      assert.equal(calls[3].params.p_previous_id, calls[0].params.p_id);
      assert.deepEqual(calls.map(item => item.method), [
        'sbuild_propose_technical_decision', 'sbuild_propose_technical_decision',
        'sbuild_review_technical_decision', 'sbuild_propose_technical_decision'
      ]);

      await page.evaluate(() => window.showCard('viewer', 'client'));
      assert.equal(await card.isVisible(), false);
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});
