import assert from 'node:assert/strict';
import test from 'node:test';
import config from '../sbuild-config.json' with { type: 'json' };
import { checkStagingAvailability } from '../scripts/check-staging-availability.mjs';

test('isolated preview and Auth checks distinguish failure without leaking response data', async () => {
  const ref = 'abcdefghijklmnopqrst';
  const publishableKey = 'sb_publishable_synthetic_test_key_12345';
  const inputs = { preview: 'https://preview.example.test/private', project: 'https://' + ref + '.supabase.co', publishableKey };
  const calls = [];
  const request = async (url, options) => {
    calls.push([url, options]);
    if (url.pathname.endsWith('app.html')) return new Response('<form id="login"></form>', {
      headers: { 'content-type': 'text/html' }
    });
    if (url.pathname.endsWith('sbuild-config.json')) return Response.json({ supabase_project: ref });
    return Response.json({ version: 'test' });
  };
  assert.deepEqual((await checkStagingAvailability({ ...inputs, request })).map(row => row.code), ['OK','OK','OK']);
  assert.deepEqual(calls.map(([url]) => url.pathname), ['/private/app.html','/private/sbuild-config.json','/auth/v1/health']);
  assert.deepEqual(calls.map(([, options]) => options.headers.apikey), [undefined, undefined, publishableKey]);
  assert.ok(calls.every(([, options]) => options.redirect === 'error'));
  await assert.rejects(checkStagingAvailability({ ...inputs, project: 'https://' + config.supabase_project + '.supabase.co',
    request: () => assert.fail('Production must be rejected before requesting') }));
  const mismatch = await checkStagingAvailability({ ...inputs, request: async url => {
    if (url.pathname.endsWith('sbuild-config.json')) return Response.json({ supabase_project: config.supabase_project });
    if (url.pathname.endsWith('health')) throw new Error('synthetic sensitive response');
    return new Response('unavailable', { status: 503 });
  } });
  assert.deepEqual(mismatch, [
    { module: 'preview', code: 'UNAVAILABLE' },
    { module: 'staging_config', code: 'UNEXPECTED_RESPONSE' },
    { module: 'supabase_auth', code: 'UNAVAILABLE' }
  ]);
});
