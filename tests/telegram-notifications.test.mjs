import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import test from 'node:test';
import { handleTelegramNotifications } from '../supabase/functions/sbuild-telegram-notifications/handler.mjs';

globalThis.crypto ??= webcrypto;
const config = {
  enabled: true, workerSecret: 'executor-secret', supabaseUrl: 'https://database.invalid',
  serviceKey: 'test-server-key', botToken: '123:synthetic_token',
};

function request(secret = config.workerSecret) {
  return new Request('https://edge.invalid', {
    method: 'POST', headers: { 'x-sbuild-worker-secret': secret },
  });
}

function simulate(provider, { version = 1, settles = true, entity = 'assignment', payload, returned = false } = {}) {
  const calls = [];
  let reserved = false;
  const fetcher = async (url, options) => {
    const target = new URL(url);
    const body = JSON.parse(options.body);
    const operation = target.pathname.split('/').at(-1);
    calls.push([operation, body]);
    if (target.hostname === 'api.telegram.org') {
      assert.equal(options.headers.Authorization, undefined);
      return provider(body);
    }
    assert.equal(target.origin, config.supabaseUrl);
    assert.equal(options.headers.Authorization, `Bearer ${config.serviceKey}`);
    switch (operation) {
      case 'sbuild_claim_telegram_notification_event':
        return Response.json([{ event_id: 'event', lease_token: 'lease', entity_type: entity, payload_version: version, payload }]);
      case 'sbuild_telegram_is_report_return': return Response.json(returned);
      case 'sbuild_reserve_telegram_notification_delivery':
        if (reserved) return Response.json([]);
        reserved = true;
        return Response.json([{ recipient_id: 'recipient', chat_id: '100000000000000001' }]);
      case 'sbuild_settle_telegram_notification_delivery': return Response.json(settles);
      case 'sbuild_defer_telegram_notification': return Response.json(settles);
      case 'sbuild_finish_telegram_notification_event': return Response.json(true);
      default: throw new Error('Unexpected request');
    }
  };
  return { fetcher, calls };
}

test('unauthorized and disabled workers make no requests', async () => {
  const fetcher = () => assert.fail('Unexpected network request');
  assert.equal((await handleTelegramNotifications(request('wrong'), config, fetcher)).status, 401);
  const disabled = await handleTelegramNotifications(request(), { ...config, enabled: false }, fetcher);
  assert.deepEqual(await disabled.json(), { enabled: false });
});

test('worker sends only a fixed notice to an authorized reserved chat', async () => {
  const { fetcher, calls } = simulate((body) => {
    assert.deepEqual(body, { chat_id: '100000000000000001', text: 'Призначення на об’єкті оновлено.' });
    return Response.json({ ok: true, result: { message_id: 7 } });
  });
  const response = await handleTelegramNotifications(request(), config, fetcher);
  assert.deepEqual(await response.json(), { sent: 1, skipped: 0, retry: 0, uncertain: 0 });
  assert.deepEqual(calls[3][1], {
    p_event_id: 'event', p_lease_token: 'lease', p_recipient_id: 'recipient', p_result: 'sent', p_message_id: 7,
  });
});

test('returned report sends a fixed reminder without private reason or financial data', async () => {
  const { fetcher, calls } = simulate(body => {
    assert.deepEqual(body, {
      chat_id: '100000000000000001',
      text: 'Звіт про роботи повернено на доопрацювання. Перегляньте його в застосунку.'
    });
    return Response.json({ ok: true, result: { message_id: 8 } });
  }, { entity: 'report', returned: true, payload: { reason: 'private', rate: 800 } });
  const response = await handleTelegramNotifications(request(), config, fetcher);
  assert.equal((await response.json()).sent, 1);
  assert.deepEqual(calls.find(([operation]) => operation === 'sbuild_telegram_is_report_return')[1], {
    p_event_id: 'event', p_lease_token: 'lease'
  });
});

test('an isolated owner digest notice does not put internal data in Telegram', async () => {
  const { fetcher, calls } = simulate(body => {
    assert.deepEqual(body, {
      chat_id: '100000000000000001',
      text: 'Щоденний звіт директора доступний у системі.',
    });
    return Response.json({ ok: true, result: { message_id: 501 } });
  }, { entity: 'owner_digest', payload: { projects: [{ name: 'PRIVATE SITE', worker_pay: 1000 }] } });
  const response = await handleTelegramNotifications(request(), config, fetcher);
  assert.deepEqual(await response.json(), { sent: 1, skipped: 0, retry: 0, uncertain: 0 });
  assert.equal(calls.filter(([operation]) => operation === 'sendMessage').length, 1);
  assert.equal(calls.at(-1)[0], 'sbuild_finish_telegram_notification_event');
});

test('procurement notifications send a fixed message without material names, prices or documents', async () => {
  const { fetcher, calls } = simulate(body => {
    assert.deepEqual(body, {
      chat_id: '100000000000000001',
      text: 'Заявку на матеріали оновлено. Перегляньте її в застосунку.',
    });
    return Response.json({ ok: true, result: { message_id: 12 } });
  }, { entity: 'material_request', payload: { material: 'Internal', price: 4218, document: 'private' } });
  const response = await handleTelegramNotifications(request(), config, fetcher);
  assert.deepEqual(await response.json(), { sent: 1, skipped: 0, retry: 0, uncertain: 0 });
  assert.equal(calls.filter(([operation]) => operation === 'sendMessage').length, 1);
});

test('the customer report notice sends no project, report or financial information', async () => {
  const { fetcher, calls } = simulate(body => {
    assert.deepEqual(body, {
      chat_id: '100000000000000001',
      text: 'У вашому кабінеті доступний звіт S-BUILD Control.',
    });
    return Response.json({ ok: true, result: { message_id: 13 } });
  }, { entity: 'customer_report', payload: { project: 'Private site', rows: [{ amount: 3000 }] } });
  const response = await handleTelegramNotifications(request(), config, fetcher);
  assert.deepEqual(await response.json(), { sent: 1, skipped: 0, retry: 0, uncertain: 0 });
  assert.equal(calls.filter(([operation]) => operation === 'sendMessage').length, 1);
});

test('customer report notice uses only an approved static cabinet link without previews', async () => {
  const safe='https://customer-preview.example.invalid/app.html';
  for(const [value,expected] of [[safe,safe],[safe+'?token=private',null],['http://example.invalid/app.html',null]]) {
    const { fetcher } = simulate(body=>{
      assert.equal(body.text, 'У вашому кабінеті доступний звіт S-BUILD Control.'+(expected?'\n'+expected:''));
      assert.deepEqual(body.link_preview_options, expected?{is_disabled:true}:undefined);
      assert.ok(!JSON.stringify(body).includes('private-report.example.invalid'));
      return Response.json({ ok:true,result:{message_id:15} });
    },{entity:'customer_report',payload:{url:'https://private-report.example.invalid',amount:199}});
    const result=await handleTelegramNotifications(request(),{...config,customerCabinetUrl:value},fetcher);
    assert.equal((await result.json()).sent,1);
  }
});

test('unknown payload versions are skipped without contacting the provider', async () => {
  const { fetcher, calls } = simulate(() => assert.fail('Unexpected provider request'), { version: 2 });
  const response = await handleTelegramNotifications(request(), config, fetcher);
  assert.equal((await response.json()).skipped, 1);
  assert.equal(calls.some(([operation]) => operation === 'sendMessage'), false);
});

test('rate limits defer retry, and indeterminate failures are never retried automatically', async () => {
  for (const [result, provider] of [
    ['retry', () => Response.json({ ok: false, error_code: 429 }, { status: 429 })],
    ['uncertain', () => { throw new Error('Timeout'); }],
    ['skipped', () => Response.json({ ok: false, error_code: 403 }, { status: 403 })],
  ]) {
    const { fetcher, calls } = simulate(provider);
    const response = await handleTelegramNotifications(request(), config, fetcher);
    assert.equal((await response.json())[result], 1);
    assert.equal(calls[3][1].p_result, result);
    assert.equal(calls.filter(([operation]) => operation === 'sendMessage').length, 1);
    assert.equal(calls.at(-1)[0], 'sbuild_finish_telegram_notification_event');
  }
});

test('lost settlement stops processing with a generic response', async () => {
  const { fetcher, calls } = simulate(
    () => Response.json({ ok: true, result: { message_id: 7 } }), { settles: false },
  );
  const response = await handleTelegramNotifications(request(), config, fetcher);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'worker_unavailable' });
  assert.equal(calls.at(-1)[0], 'sbuild_settle_telegram_notification_delivery');
});

test('Telegram retry_after is persisted while releasing the current lease atomically', async () => {
  const { fetcher, calls } = simulate(() => Response.json({
    ok: false, error_code: 429, parameters: { retry_after: 720 },
  }, { status: 429 }));
  const response = await handleTelegramNotifications(request(), config, fetcher);
  assert.deepEqual(await response.json(), { sent: 0, skipped: 0, retry: 1, uncertain: 0 });
  assert.equal(calls.filter(([operation]) => operation === 'sendMessage').length, 1);
  assert.deepEqual(calls.at(-1), ['sbuild_defer_telegram_notification', {
    p_event_id: 'event', p_lease_token: 'lease', p_recipient_id: 'recipient', p_wait_seconds: 720,
  }]);
});
