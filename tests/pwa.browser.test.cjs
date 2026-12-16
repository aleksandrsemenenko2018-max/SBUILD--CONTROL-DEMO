const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('the installed shell works offline and updates without losing the draft', async t => {
  const assets = new Map([
    ['app.html', 'text/html'],
    ['manifest.webmanifest', 'application/manifest+json'],
    ['service-worker.js', 'text/javascript'],
    ['modules/pwa.js', 'text/javascript'],
    ['icons/sbuild-192.png', 'image/png'],
    ['icons/sbuild-512.png', 'image/png']
  ]);
  const prefix = '/SBUILD--CONTROL-DEMO/';
  const appCookies = [];
  const fallbackRequests = [];
  let workerVersion = 1;
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const file = path.startsWith(prefix) && path.slice(prefix.length);
    if (file === 'bootstrap.html') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Setup</title>');
    if (file === 'offline.html') {
      fallbackRequests.push(req.headers.cookie);
      return res.writeHead(302, { Location: './app.html' }).end();
    }
    if (file === 'app.html') appCookies.push(req.headers.cookie);
    const type = assets.get(file);
    if (!type) return res.writeHead(404).end();
    try {
      const source = await readFile(resolve(__dirname, '..', file));
      const body = file === 'service-worker.js' ? source.toString() + '\n// Version ' + workerVersion : source;
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
    } catch {
      res.writeHead(500).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_TEST_CHROMIUM });
  t.after(() => browser.close());
  const context = await browser.newContext();
  // Block external requests including any Supabase traffic. The worker handles only local navigation.
  await context.route(url => url.origin !== origin, route => route.abort());
  await context.addInitScript(() => {
    const realNow = Date.now;
    Date.now = () => realNow() + (window.foregroundClockAdvance ?? 0);
    const serviceWorker = navigator.serviceWorker;
    const register = serviceWorker.register.bind(serviceWorker);
    serviceWorker.register = async (...args) => {
      const registration = await register(...args);
      window.pwaRegistered = true;
      return registration;
    };
  });
  const page = await context.newPage();
  const appUrl = origin + prefix + 'app.html';
  await page.goto(origin + prefix + 'bootstrap.html');
  await page.evaluate(async () => {
    const old = await caches.open('sbuild-offline:/SBUILD--CONTROL-DEMO/:1');
    await old.put('offline.html', new Response('Expired local fallback'));
    await caches.open('different-app-cache');
  });
  await context.addCookies([{ name: 'preview-session', value: 'synthetic', url: origin }]);
  await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifestUrl = new URL(manifestHref, appUrl);
  const manifest = await (await context.request.get(manifestUrl.href)).json();
  assert.equal(new URL(manifest.start_url, manifestUrl).href, appUrl);
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const response = await context.request.get(new URL(icon.src, manifestUrl).href);
    const [width, height] = icon.sizes.split('x').map(Number);
    const body = await response.body();
    assert.equal(response.headers()['content-type'], 'image/png');
    assert.equal(body.readUInt32BE(16), width);
    assert.equal(body.readUInt32BE(20), height);
  }
  assert.deepEqual(await page.evaluate(() => caches.keys()), ['different-app-cache']);
  assert.deepEqual(fallbackRequests, []);
  await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
  assert.match(appCookies.at(-1), /preview-session=synthetic/);
  await context.setOffline(true);
  const offline = await page.goto(appUrl + '?invite=synthetic', { waitUntil: 'domcontentloaded' });
  assert.equal(offline.status(), 503);
  assert.equal(await page.locator('h1').textContent(), 'Немає з’єднання');
  assert.deepEqual(await page.evaluate(() => caches.keys()), ['different-app-cache']);
  assert.deepEqual(fallbackRequests, []);
  await context.setOffline(false);
  await page.getByRole('link', { name: 'Відкрити кабінет' }).click();
  assert.equal(page.url(), appUrl);
  assert.match(await page.title(), /Кабінет/);

  // Publish a changed worker while the cabinet remains open.
  await page.waitForFunction(() => window.pwaRegistered && Boolean(navigator.serviceWorker.controller));
  workerVersion = 2;
  await page.evaluate(() => {
    const draftKey = 'sbuild:report-draft:v1:synthetic-worker:synthetic-project';
    sessionStorage.setItem(draftKey, 'Чернетка до оновлення');
    window.workerBeforeForeground = navigator.serviceWorker.controller;
    window.foregroundClockAdvance = 300_001;
  });
  await page.waitForFunction(() => {
    if (!window.workerBeforeForeground) return false;
    const controller = navigator.serviceWorker.controller;
    if (controller && controller !== window.workerBeforeForeground) return true;
    document.dispatchEvent(new Event('visibilitychange'));
    return false;
  });
  assert.equal(await page.evaluate(() =>
    sessionStorage.getItem('sbuild:report-draft:v1:synthetic-worker:synthetic-project')), 'Чернетка до оновлення');
  assert.equal(page.url(), appUrl);
});

test('the private cabinet recovers from a transient gateway response without masking access denial',async t=>{
 const prefix='/preview/', worker=await readFile(resolve(__dirname,'../service-worker.js'));
 let gateway=200;
 const server=createServer((req,res)=>{
   if(req.url===prefix+'service-worker.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(worker);
   if(req.url===prefix+'setup')return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>QA setup</title>');
   if(req.url===prefix+'app.html')return res.writeHead(gateway,{'Content-Type':'text/html','Cache-Control':'no-store'})
     .end(gateway===200?'<h1>Confirmed private cabinet</h1>':'<h1>Gateway response '+gateway+'</h1>');
   res.writeHead(404).end();
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>server.close());
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.BROWSER_TEST_CHROMIUM});
 t.after(()=>browser.close());
 const context=await browser.newContext();
 await context.route(url=>url.origin!==origin,route=>route.abort());
 const page=await context.newPage();
 await page.goto(origin+prefix+'setup');
 await page.evaluate(()=>navigator.serviceWorker.register('./service-worker.js'));
 await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
 const app=origin+prefix+'app.html';
 await page.goto(app);
 gateway=503;
 const unavailable=await page.goto(app);
 assert.equal(unavailable.status(),503);
 assert.equal(await page.locator('h1').textContent(),'Кабінет тимчасово недоступний');
 assert.equal(unavailable.headers()['cache-control'],'no-store');
 assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
 gateway=200;
 await page.getByRole('link',{name:'Відкрити кабінет'}).click();
 assert.equal(page.url(),app);
 assert.equal(await page.locator('h1').textContent(),'Confirmed private cabinet');
 gateway=403;
 const denied=await page.goto(app);
 assert.equal(denied.status(),403);
 assert.equal(await page.locator('h1').textContent(),'Gateway response 403');
});
