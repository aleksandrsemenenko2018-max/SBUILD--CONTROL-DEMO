import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');

test('a cabinet navigation stuck before headers times out, then can be retried', async () => {
  const scope = 'https://preview.example.invalid/private/';
  const handlers = new Map();
  const timers = new Map();
  let retry = false;
  let call;
  let aborted = false;
  runInNewContext(source, {
    self: { registration: { scope }, addEventListener: (name, fn) => handlers.set(name, fn) },
    URL, Response, AbortController,
    setTimeout(fn, ms) {
      const id = Symbol();
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    fetch(request, options) {
      call = { request, options };
      if (retry) return Promise.resolve(new Response('Cabinet restored'));
      return new Promise((_, reject) => {
        options.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(options.signal.reason);
        }, { once: true });
      });
    },
  });
  function navigate() {
    let response;
    const request = { mode: 'navigate', method: 'GET', url: scope + 'app.html' };
    handlers.get('fetch')({ request, respondWith(value) { response = value; } });
    assert.equal(call.request, request);
    assert.equal(call.options.cache, 'no-store');
    return response;
  }
  const pending = navigate();
  assert.equal(timers.size, 1, 'a stalled navigation must not wait indefinitely');
  const [deadline] = timers.values();
  assert.equal(deadline.ms, 15_000);
  deadline.fn();
  const fallback = await pending;
  assert.equal(aborted, true);
  assert.equal(fallback.status, 503);
  assert.equal(fallback.headers.get('cache-control'), 'no-store');
  const html = await fallback.text();
  assert.match(html, /З’єднання надто повільне/);
  assert.match(html, /<a href="\.\/app\.html">Відкрити кабінет<\/a>/);
  assert.equal(timers.size, 0);

  retry = true;
  assert.equal(await (await navigate()).text(), 'Cabinet restored');
  assert.equal(timers.size, 0, 'successful retry must clear its timer');
});
