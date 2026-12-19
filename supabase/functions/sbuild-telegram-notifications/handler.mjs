const notices = Object.freeze({
  assignment: 'Призначення на об’єкті оновлено.',
  report: 'Статус звіту про роботи оновлено.',
  problem: 'Звернення щодо проблеми на об’єкті оновлено.',
  material_request: 'Заявку на матеріали оновлено. Перегляньте її в застосунку.',
  customer_report: 'У вашому кабінеті доступний звіт S-BUILD Control.',
  owner_digest: 'Щоденний звіт директора доступний у системі.',
});

function reply(status, body) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function authorized(expected, supplied) {
  if (!expected || !supplied) return false;
  const encoder = new TextEncoder();
  const digests = await Promise.all(
    [expected, supplied].map((value) => crypto.subtle.digest('SHA-256', encoder.encode(value))),
  );
  const [left, right] = digests.map((digest) => new Uint8Array(digest));
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]), 0) === 0;
}

function signedInCustomerCabinet(raw) {
  if(typeof raw!=='string' || raw.length>512) return null;
  try {
    const url=new URL(raw);
    if(url.protocol!=='https:' || url.username || url.password || url.port || url.search || url.hash ||
       url.pathname!=='/app.html') return null;
    return url.href;
  } catch { return null; }
}

async function notify(fetcher, botToken, chatId, message, suppressPreview = false) {
  try {
    const response = await fetcher(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: message,
        ...(suppressPreview ? { link_preview_options: { is_disabled:true } } : {}) }),
    });
    const body = await response.json();
    const messageId = body?.result?.message_id;
    if (response.ok && body?.ok === true && Number.isSafeInteger(messageId) && messageId > 0) {
      return { result: 'sent', messageId };
    }
    if (body?.ok === false && body.error_code === response.status) {
      if (response.status === 429) {
        const seconds = body.parameters?.retry_after;
        return { result: 'retry', retryAfter: Number.isInteger(seconds) && seconds > 0 && seconds <= 2147483647
          ? seconds : null };
      }
      if ([400, 403].includes(response.status)) return { result: 'skipped' };
    }
  } catch {
    // The provider may have accepted the message before the connection failed.
  }
  return { result: 'uncertain' };
}

export async function handleTelegramNotifications(request, config, fetcher = fetch) {
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  if (!await authorized(config.workerSecret, request.headers.get('x-sbuild-worker-secret'))) {
    return reply(401, { error: 'unauthorized' });
  }
  if (!config.enabled) return reply(200, { enabled: false });
  if (!config.supabaseUrl || !config.serviceKey || !/^\d+:[A-Za-z0-9_-]+$/.test(config.botToken ?? '')) {
    return reply(503, { error: 'worker_unavailable' });
  }

  const rpc = async (operation, parameters = {}) => {
    const response = await fetcher(new URL(`/rest/v1/rpc/sbuild_${operation}`, config.supabaseUrl), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        'Content-Type': 'application/json',
        apikey: config.serviceKey,
        Authorization: `Bearer ${config.serviceKey}`,
      },
      body: JSON.stringify(parameters),
    });
    if (!response.ok) throw new Error('RPC failed');
    return response.json();
  };

  try {
    const [event] = await rpc('claim_telegram_notification_event');
    const counts = { sent: 0, skipped: 0, retry: 0, uncertain: 0 };
    if (!event) return reply(200, counts);
    const lease = { p_event_id: event.event_id, p_lease_token: event.lease_token };
    let message = event.payload_version === 1 && Object.hasOwn(notices, event.entity_type)
      ? notices[event.entity_type]
      : null;
    if (message && event.entity_type === 'report' && await rpc('telegram_is_report_return', lease) === true) {
      message = 'Звіт про роботи повернено на доопрацювання. Перегляньте його в застосунку.';
    }
    const cabinet=message && event.entity_type==='customer_report'
      ? signedInCustomerCabinet(config.customerCabinetUrl) : null;
    if (cabinet) message += '\n' + cabinet;
    for (let index = 0; index < 8; index += 1) {
      const [recipient] = await rpc('reserve_telegram_notification_delivery', lease);
      if (!recipient) break;
      const delivery = message && /^[1-9]\d{0,18}$/.test(typeof recipient.chat_id === "string" ? recipient.chat_id : "")
        ? await notify(fetcher, config.botToken, recipient.chat_id, message, Boolean(cabinet))
        : { result: 'skipped' };
      if (delivery.retryAfter != null) {
        const deferred = await rpc('defer_telegram_notification', {
          ...lease,
          p_recipient_id: recipient.recipient_id,
          p_wait_seconds: delivery.retryAfter,
        });
        if (deferred !== true) throw new Error('Delivery lease expired');
        counts.retry += 1;
        return reply(200, counts);
      }
      const settled = await rpc('settle_telegram_notification_delivery', {
        ...lease,
        p_recipient_id: recipient.recipient_id,
        p_result: delivery.result,
        p_message_id: delivery.messageId ?? null,
      });
      if (settled !== true) throw new Error('Delivery lease expired');
      counts[delivery.result] += 1;
      if (delivery.result === 'retry') break;
    }
    if (await rpc('finish_telegram_notification_event', lease) !== true) throw new Error('Event lease expired');
    return reply(200, counts);
  } catch {
    return reply(503, { error: 'worker_unavailable' });
  }
}
