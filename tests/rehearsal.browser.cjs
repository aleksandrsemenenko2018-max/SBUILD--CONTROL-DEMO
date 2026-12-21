const {chromium} = require('playwright');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const assert = require('node:assert/strict');
const {join} = require('node:path');
const test = require('node:test');

test('S-BUILD local rehearsal startup gate', {timeout:60000}, async t => {
  const zip = process.argv[2];
  assert.ok(zip);
  const browser = await chromium.launch({executablePath:process.env.BROWSER_TEST_CHROMIUM});
  t.after(() => browser.close());
  for (const [name, args, reason] of [
    ['missing', [zip,'--target','rehearsal'], /Конфігурація відсутня/],
    ['wrong-target', [zip,'--target','different','--profile','rehearsal'], /ціль не дозволена/],
    ['local', [join(__dirname,'rehearsal-worker.py'),zip], null],
  ]) {
    const server = spawn('python3',args,{stdio:['ignore','pipe','inherit']});
    const context = await browser.newContext();
    try {
      const url = String((await Promise.race([
        once(server.stdout,'data'),
        once(server,'exit').then(()=>{throw Error('Server exited');}),
      ]))[0]).trim();
      const origin = new URL(url).origin;
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const requests = [], unexpected = [], errors = [];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('websocket',ws=>unexpected.push(ws.url()));
      await context.route('**/*', route => {
        const req = route.request();
        const u = new URL(req.url());
        if (u.origin !== origin || req.method() !== 'GET' ||
            !/^\/(app\.html|previous|old\.js|boot\.js|application\.js|local-client\.js|modules\/[\w.-]+\.js)$/.test(u.pathname)) {
          unexpected.push(u.href);
          return route.abort();
        }
        requests.push(u.pathname);
        return route.continue();
      });
      if (reason) {
        await page.goto(url);
        assert.match(await page.getByRole('alert').innerText(),reason);
        assert.deepEqual(requests,['/app.html']);
        assert.equal(await page.locator('script,#login').count(),0);
      } else {
        await page.goto(origin+'/previous');
        await page.evaluate(async()=>{
          await navigator.serviceWorker.register('/old.js');
          await navigator.serviceWorker.ready;
        });
        await page.waitForFunction(()=>navigator.serviceWorker.controller !== null);
        assert.equal(await page.evaluate(async()=>(await (await fetch('/config.json')).json()).target),'old');
        await page.goto(url);
        await page.getByText(/без попереднього service worker/).waitFor();
        assert.ok(!requests.includes('/application.js'));
        t.diagnostic('Stale worker served old config on probe. Application blocked before import.');
        await page.evaluate(async()=>{for(const reg of await navigator.serviceWorker.getRegistrations()) await reg.unregister();});
        await page.goto('about:blank');
        await page.goto(url);
        await page.locator('#login:visible').waitFor();
        assert.equal(await page.locator('html').getAttribute('data-session'),'local-anonymous');
        assert.ok(await page.locator('#screen').evaluate(el=>el.inert));
        assert.ok(requests.includes('/local-client.js'));
        assert.ok(!requests.includes('/modules/vendor-supabase.js'));
      }
      assert.deepEqual(unexpected,[]);
      assert.deepEqual(errors,[]);
      t.diagnostic(name+': '+(reason?'blocked, 0 client imports':'real app login visible, local anonymous stub')+', 0 service or external requests');
    } finally {
      server.kill();
      await context.close();
    }
  }
});
