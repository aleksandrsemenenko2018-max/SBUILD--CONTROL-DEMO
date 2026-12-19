const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { extname, resolve } = require('node:path');
const { chromium, webkit } = require('playwright');

const siteOrigin = 'http://localhost:4173';
const projectRoot = resolve(__dirname, '..');
const supabaseHost = 'nwwrxisppqarulclufaf.supabase.co';

function launchBrowser(engine = 'chromium') {
  const proxy = process.env.BROWSER_TEST_PROXY;
  const spki = process.env.BROWSER_TEST_PROXY_SPKI;
  const isWebKit = engine === 'webkit';
  return (isWebKit ? webkit : chromium).launch({
    executablePath: isWebKit ? undefined : process.env.BROWSER_TEST_CHROMIUM,
    proxy: proxy ? { server: proxy } : undefined,
    args: !isWebKit && spki ? ['--ignore-certificate-errors-spki-list=' + spki] : [],
  });
}

async function openPage(browser, mockSupabase, contextOptions = {}) {
  const context = await browser.newContext({ ...contextOptions, serviceWorkers: 'block' });
  const seen = [];
  const unexpected = [];
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const { origin, hostname, pathname, searchParams } = url;

    if (origin === siteOrigin && method === 'GET' && /^\/(?:[\w-]+\.html|modules\/[\w-]+\.js|sbuild-config\.json|manifest\.webmanifest|icons\/sbuild-(?:192|512)\.png)$/.test(pathname)) {
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
      const body = await readFile(resolve(projectRoot, '.' + pathname)).catch(() => null);
      return route.fulfill(body ? { contentType: types[extname(pathname)], body } : { status: 404 });
    }
    if (origin === 'https://esm.sh' && method === 'GET') return route.continue();
    if (origin === 'https://images.unsplash.com' && request.resourceType() === 'image') return route.abort();
    if (origin === 'https://' + supabaseHost) {
      const contentType = request.headers()['content-type'] ?? '';
      const rawBody = request.postDataBuffer();
      const body = rawBody && contentType.includes('json') ? request.postDataJSON() : null;
      const response = await mockSupabase({ method, pathname, searchParams, body, rawBody, contentType, authorization: request.headers().authorization });
      const versionProbe = pathname === '/rest/v1/rpc/sbuild_work_report_submission_version';
      const mocked = versionProbe && (!response || (Array.isArray(response.json) && !response.json.length))
        ? { status: 404, json: { code: 'PGRST202', message: 'Work report submission RPC is absent on this test server' } }
        : response;
      seen.push({ method, pathname, body });
      const headers = { 'access-control-allow-origin': siteOrigin };
      if (mocked?.abort) return route.abort(mocked.abort);
      if (mocked) return route.fulfill({ ...mocked, headers: { ...headers, ...mocked.headers } });
    }
    unexpected.push({ method, hostname, pathname });
    return route.abort();
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.stack));
  page.setDefaultTimeout(15000);
  return {
    context, page, seen, unexpected, errors,
    assertClean() {
      assert.deepEqual(unexpected, [], 'Unexpected network requests were blocked');
      assert.deepEqual(errors, [], 'Uncaught browser errors');
    },
  };
}

module.exports = { launchBrowser, openPage, siteOrigin };
