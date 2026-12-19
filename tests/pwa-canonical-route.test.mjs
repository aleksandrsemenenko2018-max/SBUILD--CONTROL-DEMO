import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('extensionless hosted cabinet navigation retains the offline fallback', async () => {
  const scope = 'https://preview.invalid/private/';
  let handle;
  let lastFetch;
  const source = await readFile(new URL('../service-worker.js', import.meta.url), 'utf8');
  runInNewContext(source, {
    self: { registration: { scope }, addEventListener(name, handler) { if (name === 'fetch') handle = handler; } },
    URL, Response, AbortController, setTimeout, clearTimeout,
    fetch: async (request, options) => { lastFetch = [request, options]; throw new Error('offline'); }
  });
  function navigation(path, options = {}) {
    let response;
    const request = { url: new URL(path, scope).href, method: 'GET', mode: 'navigate', ...options };
    handle({ request, respondWith(value) { response = value; } });
    return response;
  }

  const offline = navigation('app');
  assert.ok(offline, 'canonical app route should be handled');
  const response = await offline;
  assert.equal(response.status, 503);
  assert.match(await response.text(), /Немає з’єднання/);
  assert.equal(lastFetch[0].url, scope + 'app');
  assert.equal(lastFetch[1].cache, 'no-store');
  assert.equal(navigation('password-reset'), undefined);
  assert.equal(navigation('app', { method: 'POST' }), undefined);
  assert.equal(navigation('app', { mode: 'cors' }), undefined);
  assert.equal(navigation('/other/app'), undefined);
});
