const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const fixture = `<!doctype html><html lang="uk"><meta charset="utf-8"><select data-app-language><option value="uk">UA</option><option value="en">EN</option><option value="ru">RU</option></select><form id="outer"><section id="preview"></section></form>
<script type="module">
import { mountAppLanguage } from '/modules/app-language.js';
mountAppLanguage({storage:null});
import { mountDictatedWorkPreview } from '/modules/dictated-work-ui.js';
const projectA = { actor:'worker',projectId:'project-a',
  zones:[{id:'room-a',project_id:'project-a',name:'Кімната 1'},{id:'room-b',project_id:'project-a',name:'Комора'}],
  catalog:[{id:'paint',project_id:'project-a',zone_id:'room-a',name:'Фарбування',unit:'м²'},
    {id:'priming',project_id:'project-a',zone_id:'room-a',name:'Ґрунтування',unit:'м²'}] };
const projectB = { actor:'worker',projectId:'project-b', zones:[{id:'room-c',project_id:'project-b',name:'Кімната 2'}],catalog:[] };
let scope = projectA;
window.applied = [];
window.outerSubmits = 0;
document.getElementById('outer').onsubmit = event => { event.preventDefault(); window.outerSubmits++; };
const preview = mountDictatedWorkPreview({ panel:document.getElementById('preview'),getScope:()=>scope,
  onApply:data=>window.applied.push(data) });
window.selectProject = value => { scope = value === 'a' ? projectA : projectB; preview.sync(); };
preview.sync();
</script>`;

async function withPreview(run, configuration = {}) {
  const browser = await launchBrowser();
  const flow = await openPage(browser, () => undefined);
  try {
    const { page } = flow;
    await page.addInitScript(config => {
      window.probes = [];
      window.started = [];
      window.aborted = 0;
      window.instances = [];
      window.SpeechRecognition = class {
        constructor() {
          if (config.localProperty !== false) this.processLocally = false;
          window.instances.push(this);
        }
        static available(request) {
          window.probes.push(request);
          if (config.wait) return new Promise(resolve => { window.releaseProbe = resolve; });
          return Promise.resolve(config.availability || 'available');
        }
        start() {
          window.started.push({ lang:this.lang, local:this.processLocally });
        }
        stop() { this.onend?.(); }
        abort() { window.aborted++; this.onend?.(); }
        emit(text) {
          const recognized = [{ transcript: text }];
          recognized.isFinal = true;
          this.onresult?.({ resultIndex:0,results:[recognized] });
        }
        fail() { this.onerror?.({ error:'network' }); }
      };
    }, configuration);
    await page.route(siteOrigin + '/dictated-preview-test.html', route => route.fulfill({
      contentType:'text/html; charset=utf-8',body:fixture,
    }));
    await page.goto(siteOrigin + '/dictated-preview-test.html');
    await page.getByLabel('Український текст робіт').waitFor();
    await run(page);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
}

async function started(page) {
  await page.getByRole('button',{name:'Увімкнути локальне диктування'}).click();
  await page.getByRole('status').getByText(/Триває локальне диктування/).waitFor();
}

test('local dictation cannot apply until two editable work lines are confirmed in one zone', async () => {
  await withPreview(async page => {
    assert.deepEqual(await page.evaluate(() => [window.probes.length,window.started.length]),[0,0]);
    await started(page);
    assert.deepEqual(await page.evaluate(() => window.probes), [{ langs:['uk-UA'],processLocally:true }]);
    assert.deepEqual(await page.evaluate(() => window.started), [{ lang:'uk-UA',local:true }]);
    await page.evaluate(() => {
      window.instances[0].emit('Зона Кімната 1 робота Фарбування обсяг дванадцять квадратних метрів');
      window.instances[0].emit('Комора | Ґрунтування | 4 м²');
    });
    await page.getByRole('button',{name:'Зупинити диктування'}).click();
    await page.getByRole('button',{name:'Розібрати текст'}).click();
    const first = page.getByRole('group',{name:'Робота 1'});
    const second = page.getByRole('group',{name:'Робота 2'});
    const apply = page.getByRole('button',{name:'Перенести в чернетку'});
    const confirm = page.getByLabel('Підтверджую перевірені рядки');
    assert.equal(await apply.isDisabled(),true);
    await confirm.check();
    await apply.click();
    await page.getByRole('status').getByText(/виберіть одну доступну зону/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.applied),[]);

    await first.getByLabel('Обсяг').fill('12,50');
    await first.getByLabel('Обсяг').press('Enter');
    await second.getByLabel('Зона',{exact:true}).selectOption('room-a');
    await second.getByLabel('Позиція каталогу').selectOption('priming');
    assert.equal(await apply.isDisabled(),true);
    assert.equal(await page.evaluate(() => window.outerSubmits),0);
    await confirm.check();
    await apply.click();
    await page.getByRole('status').getByText(/Звіт ще не надіслано/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.applied), [{
      actor:'worker',projectId:'project-a',zoneId:'room-a',
      rows:[{description:'Фарбування',quantity:12.5,unit:'м²',catalogId:'paint'},
        {description:'Ґрунтування',quantity:4,unit:'м²',catalogId:'priming'}],
    }]);
  });
});

test('unavailable or missing local capability keeps manual text input and makes no speech request', async () => {
  for (const config of [{ availability:'downloadable' }, { localProperty:false }]) {
    await withPreview(async page => {
      await page.getByRole('button',{name:'Увімкнути локальне диктування'}).click();
      await page.getByRole('status').getByText(/Локальне диктування українською недоступне/).waitFor();
      assert.deepEqual(await page.evaluate(() => window.started),[]);
      assert.equal(await page.evaluate(() => window.probes.length),config.localProperty === false ? 0 : 1);
      await page.getByLabel('Український текст робіт').fill('Кімната 1 | Фарбування | 8 м²');
      await page.getByRole('button',{name:'Розібрати текст'}).click();
      await page.getByRole('group',{name:'Робота 1'}).waitFor();
    },config);
  }
});

test('local network failure never restarts recognition, and a stale session cannot fill the next project', async () => {
  await withPreview(async page => {
    await started(page);
    await page.evaluate(() => window.instances[0].fail());
    await page.getByRole('status').getByText(/Диктування перервано/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.started),[{ lang:'uk-UA',local:true }]);
    await started(page);
    await page.evaluate(() => {
      window.selectProject('b');
      window.instances[1].emit('Кімната 1 | Фарбування | 5 м²');
    });
    assert.equal(await page.getByLabel('Український текст робіт').inputValue(),'');
    assert.equal(await page.evaluate(() => window.aborted),2);
    assert.deepEqual(await page.evaluate(() => window.applied),[]);
  });
});

test('an old availability result does not start the microphone after scope switches', async () => {
  await withPreview(async page => {
    await page.getByRole('button',{name:'Увімкнути локальне диктування'}).click();
    await page.waitForFunction(() => typeof window.releaseProbe === 'function');
    await page.evaluate(async () => {
      window.selectProject('b');
      window.releaseProbe('available');
      await Promise.resolve();
    });
    assert.deepEqual(await page.evaluate(() => window.started),[]);
    assert.equal(await page.getByLabel('Український текст робіт').inputValue(),'');
  },{ wait:true });
});

test('a user can cancel a pending local speech probe before it starts the microphone',async()=>{
  await withPreview(async page=>{
    const start=page.getByRole('button',{name:'Увімкнути локальне диктування'});
    await page.getByLabel('Український текст робіт').fill('Робочий текст до перевірки');
    await start.click();
    await page.waitForFunction(()=>typeof window.releaseProbe==='function');
    await page.getByRole('button',{name:'Скасувати перевірку диктування'}).click({timeout:2500});
    await page.getByRole('status').getByText(/Перевірку диктування скасовано/).waitFor();
    assert.equal(await start.isEnabled(),true);
    await page.evaluate(async()=>{window.releaseProbe('available');await Promise.resolve();});
    assert.deepEqual(await page.evaluate(()=>window.started),[]);
    assert.equal(await page.getByLabel('Український текст робіт').inputValue(),'Робочий текст до перевірки');
  },{wait:true});
});


test('dictated report review fully switches language without resetting verified rows or starting speech', async()=>{
  await withPreview(async page=>{
    const selector=page.locator('[data-app-language]');
    await selector.selectOption('en');
    assert.equal(await page.getByRole('button',{name:'Review text',exact:true}).count(),1);
    const transcript=page.getByLabel('Ukrainian work text');
    const typed='Кімната 1 | Фарбування | 12 м²';
    await transcript.fill(typed);
    await page.getByRole('button',{name:'Review text',exact:true}).click();
    const row=page.getByRole('group',{name:'Work item 1'});
    await row.getByLabel('Quantity').fill('13.25');
    await page.getByLabel('I have checked the rows').check();
    await selector.selectOption('ru');
    const russianRow=page.getByRole('group',{name:'Работа 1'});
    assert.equal(await russianRow.getByLabel('Объём').inputValue(),'13.25');
    assert.equal(await russianRow.getByLabel('Зона').inputValue(),'room-a');
    assert.equal(await page.getByLabel('Украинский текст работ').inputValue(),typed);
    assert.equal(await page.getByLabel('Подтверждаю проверенные строки').isChecked(),true);
    await page.getByRole('button',{name:'Перенести в черновик',exact:true}).click();
    await page.getByRole('status').getByText('Строки перенесены в черновик. Отчёт ещё не отправлен.',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>({applied:window.applied,outer:window.outerSubmits,probes:window.probes,started:window.started})),{
      applied:[{actor:'worker',projectId:'project-a',zoneId:'room-a',rows:[{
        description:'Фарбування',quantity:13.25,unit:'м²',catalogId:'paint'
      }]}],outer:0,probes:[],started:[]
    });
  });
});

test('editing text cancels local dictation and ignores its late final result', async () => {
  await withPreview(async page => {
    await started(page);
    const transcript = page.locator('[data-transcript]');
    await transcript.fill('Виправлено вручну');
    const observed = await page.evaluate(() => {
      window.instances[0].emit('Попередній запис');
      return { text: document.querySelector('[data-transcript]').value,
        aborted: window.aborted, applied: window.applied.length };
    });
    assert.deepEqual(observed, { text:'Виправлено вручну', aborted:1, applied:0 });
    assert.equal(await page.locator('[data-start-local]').isEnabled(), true);
    assert.equal(await page.locator('[data-stop-local]').isHidden(), true);
  });
});

test('dictated lines can only be reviewed once active local capture ends', async () => {
  await withPreview(async page => {
    await started(page);
    const review = page.getByRole('button',{name:'Розібрати текст'});
    await page.evaluate(() => window.instances[0].emit('Кімната 1 | Фарбування | 8 м²'));
    assert.equal(await review.isDisabled(),true);
    await page.evaluate(() => window.instances[0].emit('Кімната 1 | Ґрунтування | 5 м²'));
    await page.getByRole('button',{name:'Зупинити диктування'}).click();
    assert.equal(await review.isEnabled(),true);
    await review.click();
    assert.equal(await page.getByRole('group',{name:'Робота 1'}).getByLabel('Обсяг').inputValue(),'8');
    assert.equal(await page.getByRole('group',{name:'Робота 2'}).getByLabel('Обсяг').inputValue(),'5');
    assert.equal(await page.getByLabel('Підтверджую перевірені рядки').isChecked(),false);
  });
});
