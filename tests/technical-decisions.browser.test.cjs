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

test('technical decision review switches languages without resetting a typed reason or repeating requests',async()=>{
 const browser=await launchBrowser();
 const flow=await openPage(browser,()=>{throw Error('No live backend');});
 try{
  const {page}=flow;
  const url=siteOrigin+'/qa-decision-language.html';
  await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:
    '<!doctype html><select data-app-language><option value="uk">UA</option><option value="ru">RU</option><option value="en">EN</option></select><details></details>'}));
  await page.goto(url);
  await page.evaluate(async()=>{
   const {mountAppLanguage}=await import('/modules/app-language.js');
   const {mountTechnicalDecisions}=await import('/modules/technical-decisions.js');
   mountAppLanguage({storage:null});
   window.decisionReads=0;
   window.decisionWrites=[];
   let outcome;
   const db={
    from(name){
     ++window.decisionReads;
     const query={
      select(){return this;},eq(){return this;},order(){return this;},
      async limit(){return {data:[{id:'proposal',proposal:'Синтетична пропозиція',reviewer_id:'owner',proposed_by:'worker'}]};},
      async in(){if(name!=='sbuild_technical_decision_reviews')throw Error('Unexpected relation');
       return {data:outcome?[{proposal_id:'proposal',outcome,reason:'Потрібне уточнення'}]:[]};},
     };
     return query;
    },
    async rpc(name,params){
     if(name==='sbuild_technical_decision_reviewers'){++window.decisionReads;return {data:[]};}
     window.decisionWrites.push({name,params});
     outcome=params.p_outcome;
     return {data:'proposal'};
    },
   };
   mountTechnicalDecisions({sb:db,panel:document.querySelector('details'),question:{id:'question',project_id:'project'},
    getState:()=>({user:{id:'owner'},profile:{active:true,role:'owner'},projectId:'project'})});
  });
  await page.locator('summary').click();
  const proposal=page.getByRole('listitem');
  await proposal.getByText('Очікує розгляду',{exact:true}).waitFor();
  let reads=await page.evaluate(()=>window.decisionReads);
  const language=page.locator('[data-app-language]');
  await language.selectOption('en');
  assert.equal(await proposal.getByText('Pending review',{exact:true}).count(),1);
  await proposal.getByRole('button',{name:'Return for revision'}).click();
  await page.getByRole('status').filter({hasText:'Enter the reason for returning this decision.'}).waitFor();
  await proposal.getByLabel('Decision reason').fill('Потрібне уточнення');
  await language.selectOption('ru');
  assert.equal(await proposal.getByLabel('Причина решения').inputValue(),'Потрібне уточнення');
  assert.equal(await page.evaluate(()=>window.decisionReads),reads);
  assert.deepEqual(await page.evaluate(()=>window.decisionWrites),[]);
  await proposal.getByRole('button',{name:'Вернуть на доработку'}).click();
  await proposal.getByText('Возвращено',{exact:true}).waitFor();
  await language.selectOption('uk');
  await proposal.getByText('Повернено',{exact:true}).waitFor();
  assert.match(await proposal.innerText(),/Синтетична пропозиція[\s\S]*Потрібне уточнення/);
  assert.deepEqual(await page.evaluate(()=>window.decisionWrites),[{
   name:'sbuild_review_technical_decision',
   params:{p_proposal_id:'proposal',p_outcome:'returned',p_reason:'Потрібне уточнення'},
  }]);
  flow.assertClean();
 }finally{await flow.context.close();await browser.close();}
});

test('a technical revision recovers from a failed read without losing its confirmed parent or reviewer',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No hosted requests expected');});
  try{
    const {page}=flow;
    const url=siteOrigin+'/qa-technical-revision-recovery.html';
    await page.route(url,r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><details></details>'}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountAppLanguage}=await import('/modules/app-language.js');
      const {mountTechnicalDecisions}=await import('/modules/technical-decisions.js');
      mountAppLanguage({storage:null});
      window.mode='healthy';window.writes=[];
      const proposals=[{id:'returned',proposal:'Перша пропозиція QA',proposed_by:'worker',reviewer_id:'foreman'}];
      const sb={
        from(){
          return {select(){return this;},eq(){return this;},order(){return this;},
            async limit(){return window.mode==='offline' ? {error:new Error('Synthetic read interruption')} : {data:proposals};},
            async in(){return {data:[{proposal_id:'returned',outcome:window.mode==='withdrawn'?'approved':'returned',reason:'Уточнення QA'}]};}};
        },
        async rpc(name,payload){
          if(name==='sbuild_technical_decision_reviewers')return {data:[{user_id:'foreman',full_name:'Виконроб QA',role:'foreman'}]};
          window.writes.push({name,payload});
          proposals.push({id:payload.p_id,proposal:payload.p_proposal,proposed_by:'worker',reviewer_id:'foreman',
            previous_proposal_id:payload.p_previous_id});
          return {data:payload.p_id};
        }
      };
      const controller=mountTechnicalDecisions({sb,panel:document.querySelector('details'),
        question:{id:'question',project_id:'project'},
        getState:()=>({user:{id:'worker'},profile:{active:true,role:'worker'},projectId:'project'})});
      window.reloadDecision=async mode=>{window.mode=mode;await controller.refresh();};
    });
    await page.locator('summary').click();
    const previous=page.locator('select[name=previous]'), reviewer=page.locator('select[name=reviewer]');
    const draft=page.locator('textarea[name=proposal]'), form=page.locator('form');
    await previous.selectOption('returned');
    await reviewer.selectOption('foreman');
    await draft.fill('Уточнений текст QA');
    await page.evaluate(()=>window.reloadDecision('offline'));
    assert.equal(await form.isVisible(),false);
    assert.deepEqual(await page.evaluate(()=>window.writes),[]);
    await page.evaluate(()=>window.reloadDecision('healthy'));
    assert.equal(await previous.inputValue(),'returned');
    assert.equal(await reviewer.inputValue(),'foreman');
    assert.equal(await draft.inputValue(),'Уточнений текст QA');
    await page.evaluate(()=>window.reloadDecision('withdrawn'));
    assert.equal(await previous.inputValue(),'returned');
    assert.equal(await previous.locator('option:checked').evaluate(option=>option.disabled),true);
    await page.getByRole('button',{name:'Подати технічне рішення'}).click();
    assert.deepEqual(await page.evaluate(()=>window.writes),[]);
    assert.equal(await draft.inputValue(),'Уточнений текст QA');
    await page.evaluate(()=>window.reloadDecision('healthy'));
    await page.getByRole('button',{name:'Подати технічне рішення'}).click();
    await page.getByText('Уточнений текст QA',{exact:true}).waitFor();
    const writes=await page.evaluate(()=>window.writes);
    assert.equal(writes.length,1);
    assert.equal(writes[0].name,'sbuild_propose_technical_decision');
    const {p_id,...payload}=writes[0].payload;
    assert.match(p_id,/^[0-9a-f-]{36}$/);
    assert.deepEqual(payload,{p_project_id:'project',p_question_id:'question',p_reviewer_id:'foreman',
      p_previous_id:'returned',p_proposal:'Уточнений текст QA'});
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
