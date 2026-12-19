const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

test('attendance counts days off separately and keeps the legacy two-state RPC for older schemas', async () => {
  const browser = await launchBrowser();
  try {
    const flow = await openPage(browser);
    try {
      const { page } = flow;
      await page.route(siteOrigin + '/attendance-fixture.html', route => route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<style>.hidden { display: none }</style><details><summary>Відвідуваність</summary>
          <label>Об’єкт <select id="attendanceProject"></select></label>
          <label>Тиждень <input id="attendanceWeek" type="date"></label>
          <form id="sbuildAttendanceForm">
            <label>Дата <input id="attendanceDate" type="date" required></label>
            <label>Працівник <select id="attendanceWorker"></select></label>
            <label>Статус <select id="attendancePresent"><option value="true">Присутній</option>
              <option value="false">Відсутній</option></select></label>
            <label>Примітка <input id="attendanceNotes"></label>
            <button type="submit">Зберегти</button>
          </form>
          <button id="attendanceReload">Оновити</button>
          <p id="attendanceFeedback"></p><div id="attendanceSummary"></div>
        </details>`
      }));
      await page.goto(siteOrigin + '/attendance-fixture.html');
      await page.evaluate(async () => {
        const { mountAttendance } = await import('/modules/timekeeping-payroll.js');
        const visible = [
          { worker_id: 'worker', work_date: '2025-06-09', present: true, day_off: false, notes: '' },
          { worker_id: 'worker', work_date: '2025-06-10', present: false, day_off: false, notes: '' }
        ];
        const rpcCalls = [];
        window.rpcCalls = rpcCalls;
        const panel = document.querySelector('details');
        const controller = mountAttendance({
          panel,
          getState: () => ({ user: { id: 'owner' }, profile: { active: true, role: 'owner' }, projects: [
            { id: 'staged', name: 'Новий об’єкт' }, { id: 'legacy', name: 'Старий об’єкт' }
          ] }),
          sb: {
            from() {
              let selectColumns, projectId, start, end;
              const query = {
                select(fields) { selectColumns = fields; return this; },
                eq(field, value) { projectId = value; return this; },
                gte(field, value) { start = value; return this; },
                lt(field, value) { end = value; return this; },
                order() {
                  if (projectId === 'legacy' && selectColumns.includes('day_off')) {
                    return { error: { code: '42703', message: 'Column day_off does not exist' } };
                  }
                  return { data: visible.filter(row => row.work_date >= start && row.work_date < end)
                    .map(row => projectId === 'legacy' ? { ...row, day_off: undefined } : row) };
                }
              };
              return query;
            },
            async rpc(name, params) {
              if (name === 'sbuild_work_assignment_roster') {
                return { data: [{ user_id: 'worker', full_name: 'Майстер' }] };
              }
              rpcCalls.push({ name, params });
              if (name === 'sbuild_record_daily_attendance_status') visible.push({
                worker_id: params.p_worker_id, work_date: params.p_date, present: false,
                day_off: params.p_status === 'day_off', notes: params.p_note
              });
              return { data: null };
            }
          }
        });
        controller.open('staged');
      });

      await page.locator('#attendanceWeek').fill('2025-06-09');
      const status = page.locator('#attendancePresent');
      await page.getByRole('columnheader', { name: 'Вихідні' }).waitFor();
      await page.locator('#attendanceWorker').selectOption('worker');
      await page.locator('#attendanceDate').fill('2025-06-11');
      await status.selectOption('day_off');
      await page.locator('#attendanceNotes').fill('Погоджений вихідний');
      await page.getByRole('button', { name: 'Зберегти' }).click();
      await page.getByRole('cell', { name: 'Погоджений вихідний' }).waitFor();
      assert.deepEqual(await page.locator('#attendanceSummary table').first().locator('tbody tr td').allTextContents(),
        ['Майстер', '1', '1', '1']);
      assert.equal((await page.evaluate(() => window.rpcCalls))[0].params.p_status, 'day_off');

      await page.locator('#attendanceProject').selectOption('legacy');
      await page.locator('#sbuildAttendanceForm').waitFor();
      assert.equal(await page.getByRole('columnheader', { name: 'Вихідні' }).count(), 0);
      await status.locator('option[value="day_off"]:disabled').waitFor({ state: 'attached' });
      await page.locator('#attendanceWorker').selectOption('worker');
      await status.selectOption('false');
      await page.getByRole('button', { name: 'Зберегти' }).click();
      await page.getByText('День збережено.').waitFor();
      const calls = await page.evaluate(() => window.rpcCalls);
      assert.equal(calls[0].name, 'sbuild_record_daily_attendance_status');
      assert.equal(calls[1].name, 'sbuild_record_daily_attendance');
      assert.equal(calls[1].params.p_present, false);
      assert.equal(calls[1].params.p_project_id, 'legacy');
      flow.assertClean();
    } finally {
      await flow.context.close();
    }
  } finally {
    await browser.close();
  }
});

test('late attendance acknowledgement does not move the visible weekly timesheet back',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No backend request expected');});
  try {
    const {page}=flow;
    await page.route(siteOrigin+'/qa-attendance-weeks.html',route=>route.fulfill({
      contentType:'text/html; charset=utf-8',body:`<!doctype html><style>.hidden{display:none}</style>
      <details><summary>Табель</summary><select id="attendanceProject"></select><input id="attendanceWeek" type="date">
      <form id="sbuildAttendanceForm"><input id="attendanceDate" type="date"><select id="attendanceWorker"></select>
      <select id="attendancePresent"><option value="true">Присутній</option><option value="false">Відсутній</option></select>
      <input id="attendanceNotes"><button type="submit">Зберегти</button></form><button id="attendanceReload">Оновити</button>
      <p id="attendanceFeedback"></p><div id="attendanceSummary"></div></details>`
    }));
    await page.goto(siteOrigin+'/qa-attendance-weeks.html');
    await page.evaluate(async()=>{
      const {mountAttendance}=await import('/modules/timekeeping-payroll.js');
      globalThis.readWeeks=[]; globalThis.writes=[];
      const db={
        from(){
          let start;
          return {select(){return this;},eq(){return this;},gte(_,value){start=value;return this;},lt(){return this;},
            order(){globalThis.readWeeks.push(start);return {data:[{worker_id:'qa-worker',work_date:start,
              present:true,day_off:false,notes:'Табель '+start}]};}};
        },
        async rpc(name,args){
          if(name==='sbuild_work_assignment_roster')return {data:[{user_id:'qa-worker',full_name:'QA'}]};
          if(name!=='sbuild_record_daily_attendance_status')throw Error('Unexpected request');
          globalThis.writes.push(args);
          return new Promise(resolve=>{globalThis.finishAttendance=()=>resolve({data:null});});
        }
      };
      mountAttendance({sb:db,panel:document.querySelector('details'),getState:()=>({user:{id:'owner'},
        profile:{active:true,role:'owner'},projects:[{id:'qa-project',name:'QA'}]})}).open();
    });
    const week=page.locator('#attendanceWeek'), save=page.getByRole('button',{name:'Зберегти'});
    await week.fill('2025-06-09');
    await page.getByRole('cell',{name:'Табель 2025-06-09'}).waitFor();
    await page.locator('#attendanceDate').fill('2025-06-11');
    await page.locator('#attendanceWorker').selectOption('qa-worker');
    await save.click();
    await page.waitForFunction(()=>typeof globalThis.finishAttendance==='function');
    await week.fill('2025-06-16');
    await page.getByRole('cell',{name:'Табель 2025-06-16'}).waitFor();
    const before=await page.evaluate(()=>globalThis.readWeeks.length);
    await page.evaluate(()=>globalThis.finishAttendance());
    await page.waitForFunction(()=>!document.querySelector('[type=submit]').disabled);
    assert.equal(await week.inputValue(),'2025-06-16');
    assert.equal(await page.getByRole('cell',{name:'Табель 2025-06-16'}).count(),1);
    assert.equal(await page.evaluate(()=>globalThis.readWeeks.length),before);
    assert.deepEqual(await page.evaluate(()=>globalThis.writes.map(row=>row.p_date)),['2025-06-11']);
    flow.assertClean();
  } finally {await flow.context.close();await browser.close();}
});

test('recovery into two-state attendance never silently records a selected day off as present',async()=>{
  const browser=await launchBrowser();
  const flow=await openPage(browser,()=>{throw Error('No hosted attendance expected');});
  try{
    const {page}=flow;
    const url=siteOrigin+'/qa-attendance-recovered-capability.html';
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html>
      <style>.hidden{display:none}</style><details><summary>Табель QA</summary><select id="attendanceProject"></select>
      <input id="attendanceWeek" type="date"><form id="sbuildAttendanceForm">
      <input id="attendanceDate" type="date" required><select id="attendanceWorker"></select>
      <select id="attendancePresent"><option value="true">Присутній</option><option value="false">Відсутній</option></select>
      <input id="attendanceNotes"><button type="submit">Зберегти</button></form>
      <button id="attendanceReload">Оновити</button><p id="attendanceFeedback" role="status"></p>
      <div id="attendanceSummary"></div></details>`}));
    await page.goto(url);
    await page.evaluate(async()=>{
      const {mountAttendance}=await import('/modules/timekeeping-payroll.js');
      const {mountAppLanguage}=await import('/modules/app-language.js');
      mountAppLanguage({storage:null});
      const team=[{user_id:'worker',full_name:'Майстер QA'}];
      const days=[{worker_id:'worker',work_date:'2025-06-09',present:true,day_off:false,notes:''}];
      window.oldOnly=false;window.writes=[];
      const sb={
        from(){let fields;return {select(value){fields=value;return this;},eq(){return this;},gte(){return this;},lt(){return this;},
          async order(){
            if(window.oldOnly&&fields.includes('day_off'))return {error:{code:'42703'}};
            return {data:days};
          }};},
        async rpc(name,params){
          if(name==='sbuild_work_assignment_roster')return {data:team};
          window.writes.push({name,params});
          days.push({worker_id:params.p_worker_id,work_date:params.p_date,present:params.p_present,day_off:false,notes:params.p_note});
          return {data:null};
        }
      };
      mountAttendance({sb,panel:document.querySelector('details'),getState:()=>({user:{id:'owner'},profile:{active:true,role:'owner'},
        projects:[{id:'project',name:'QA'}]})}).open('project');
    });
    await page.locator('#attendanceWeek').fill('2025-06-09');
    await page.getByRole('columnheader',{name:'Вихідні',exact:true}).waitFor();
    const selection=page.locator('#attendancePresent');
    const save=page.getByRole('button',{name:'Зберегти',exact:true});
    await page.locator('#attendanceWorker').selectOption('worker');
    await page.locator('#attendanceDate').fill('2025-06-10');
    await selection.selectOption('day_off');
    await page.locator('#attendanceNotes').fill('Узгодити статус QA');
    await page.evaluate(()=>{window.oldOnly=true;});
    await page.getByRole('button',{name:'Оновити',exact:true}).click();
    await selection.locator('option[value=day_off]:disabled').waitFor({state:'attached'});
    assert.equal(await selection.inputValue(),'day_off');
    assert.equal(await page.locator('#attendanceNotes').inputValue(),'Узгодити статус QA');
    await save.click();
    await page.getByRole('status').getByText('Вихідний не записано. Виберіть підтримуваний статус явно.',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.writes),[]);
    await selection.selectOption('false');
    await save.click();
    await page.getByRole('cell',{name:'Узгодити статус QA',exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.writes),[
      {name:'sbuild_record_daily_attendance',params:{p_project_id:'project',p_worker_id:'worker',
        p_date:'2025-06-10',p_note:'Узгодити статус QA',p_present:false}},
    ]);
    flow.assertClean();
  }finally{await flow.context.close();await browser.close();}
});
