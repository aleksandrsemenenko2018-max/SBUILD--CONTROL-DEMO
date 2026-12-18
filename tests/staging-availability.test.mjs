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

test('monitor accepts the exact private app URL and checks its sibling configuration', async () => {
  const ref = 'abcdefghijklmnopqrst';
  const paths = [];
  const rows = await checkStagingAvailability({
    preview: 'https://preview.example.invalid/reviews/owner/app.html',
    project: 'https://' + ref + '.supabase.co',
    publishableKey: 'sb_publishable_synthetic_test_key_12345',
    request: async (url, options) => {
      paths.push(url.href);
      assert.equal(options.redirect, 'error');
      if (url.pathname === '/reviews/owner/app.html') return new Response('<form id="login"></form>', {
        headers:{'content-type':'text/html'}
      });
      if (url.pathname === '/reviews/owner/sbuild-config.json') return Response.json({supabase_project:ref});
      if (url.pathname === '/auth/v1/health') return Response.json({version:'synthetic'});
      return new Response(null,{status:404});
    }
  });
  assert.deepEqual(paths, [
    'https://preview.example.invalid/reviews/owner/app.html',
    'https://preview.example.invalid/reviews/owner/sbuild-config.json',
    'https://' + ref + '.supabase.co/auth/v1/health'
  ]);
  assert.ok(rows.every(row => row.code === 'OK'));
});

test('availability never reports partial preview or non-JSON and empty health replies as healthy', async () => {
  const ref='abcdefghijklmnopqrst';
  const inputs={
    preview:'https://preview.example.invalid/private/app.html',
    project:'https://' + ref + '.supabase.co',
    publishableKey:'sb_publishable_synthetic_test_key_12345'
  };
  const invalidReply = [
    [new Response('{"version":"test"}', { headers:{'content-type':'text/html'} }), 'UNEXPECTED_RESPONSE'],
    [Response.json({version:'  '}), 'UNEXPECTED_RESPONSE'],
    [Response.json(null), 'UNEXPECTED_RESPONSE'],
    [new Response('{oops', {headers:{'content-type':'application/json'}}), 'UNEXPECTED_RESPONSE'],
    [new Response(null,{status:503}),'UNAVAILABLE'],
  ];
  for (const [health,healthCode] of invalidReply) {
    const observed=await checkStagingAvailability({...inputs,request:async url=>{
      if (url.pathname.endsWith('app.html')) return new Response('<form id="login"></form>', {
        status:206,headers:{'content-type':'text/html'}
      });
      if (url.pathname.endsWith('sbuild-config.json')) {
        return new Response(JSON.stringify({supabase_project:ref}),{headers:{'content-type':'text/plain'}});
      }
      assert.equal(url.pathname,'/auth/v1/health');
      return health;
    }});
    assert.deepEqual(observed,[
      {module:'preview',code:'UNEXPECTED_RESPONSE'},
      {module:'staging_config',code:'UNEXPECTED_RESPONSE'},
      {module:'supabase_auth',code:healthCode},
    ]);
  }
});

test('preview outage HTML with a commented-out login form is not healthy', async () => {
  const ref = 'abcdefghijklmnopqrst';
  const result = await checkStagingAvailability({
    preview: 'https://preview.example.invalid/private/app.html',
    project: 'https://' + ref + '.supabase.co',
    publishableKey: 'sb_publishable_synthetic_test_key_12345',
    request: async url => {
      if (url.pathname.endsWith('app.html')) return new Response(
        '<h1>Maintenance</h1><!-- <form id="login"></form> -->',
        {headers: {'content-type': 'text/html'}},
      );
      if (url.pathname.endsWith('sbuild-config.json')) return Response.json({supabase_project: ref});
      return Response.json({version: 'synthetic'});
    },
  });
  assert.deepEqual(result, [
    {module: 'preview', code: 'UNEXPECTED_RESPONSE'},
    {module: 'staging_config', code: 'OK'},
    {module: 'supabase_auth', code: 'OK'},
  ]);
});
