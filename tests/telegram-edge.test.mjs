import assert from 'node:assert/strict';
import test from 'node:test';
import { createTelegramHandler, legacyWebhookSecret } from '../supabase/functions/sbuild-telegram/handler.mjs';
import { createTelegramClient } from '../supabase/functions/sbuild-telegram/telegram.mjs';

const questionId = 'aa100000-0000-4000-8000-000000000001';
const contactId = 'aa100000-0000-4000-8000-000000000002';
const projectId = 'aa100000-0000-4000-8000-000000000003';
const linkCode = 'aa100000-0000-4000-8000-000000000004';
const webhookSecret = 'local-webhook-test';
const webhookUrl = 'https://example.invalid/functions/v1/sbuild-telegram';

function request(action, body, headers = {}) {
  return new Request(webhookUrl + (action ? '?action=' + action : ''), {
    method: 'POST',
    body: JSON.stringify(body),
    headers,
  });
}
const send = () => request('send', { question_id: questionId }, { authorization: 'Bearer mock-owner' });
const webhook = body => request('', { message: body }, { 'x-telegram-bot-api-secret-token': webhookSecret });

function fixture() {
  const question = { id: questionId, project_id: projectId, recipient_contact_id: contactId, kind: 'problem', description: 'Test problem', status: 'draft' };
  const contact = { id: contactId, project_id: projectId, telegram_chat_id: '12' };
  let claim, delivery;
  let links = 1;
  const calls = [], answers = new Set();
  const gateway = {
    authorize: async request => request.headers.get('authorization') === 'Bearer mock-owner',
    question: async () => question,
    contact: async () => contact,
    projectName: async () => 'Test project',
    priorDelivery: async () => delivery,
    claimSend: async (_id, attempt) => {
      if (claim) return false;
      claim = { attempt, state: 'sending' };
      return true;
    },
    sendClaim: async () => claim,
    releaseSend: async (_id, attempt) => { if (claim.attempt === attempt) claim = undefined; },
    markSendUncertain: async (_id, attempt) => { if (claim.attempt === attempt) claim.state = 'uncertain'; },
    finishSend: async (_id, attempt, _contact, _chat, messageId) => {
      assert.equal(claim.attempt, attempt);
      claim.state = 'sent';
      claim.telegram_message_id = messageId;
      question.status = 'sent';
      delivery = claim;
    },
    attachments: async () => [],
    bindContact: async code => {
      if (code !== linkCode || !links) return null;
      links--;
      return contact;
    },
    replyAlreadyRecorded: async (chat, message) => answers.has(chat + '/' + message),
    contactsForChat: async () => [contact],
    deliveryForChat: async (_chat, message) => message === 7 ? { question_id: questionId, contact_id: contactId } : null,
    saveReply: async ({ chat, messageId }) => {
      const id = chat + '/' + messageId;
      if (answers.has(id)) return false;
      answers.add(id);
      question.status = 'answered';
      return true;
    },
  };
  const telegram = {
    call: async (method, payload) => {
      calls.push({ method, payload });
      return { message_id: 7 };
    },
  };
  const handle = createTelegramHandler({ gateway, telegram, webhookUrl, webhookSecret });
  return { handle, calls, gateway, telegram, question, contact, answers };
}

test('rejects unverified owner requests and webhooks before provider calls', async () => {
  const { handle, calls } = fixture();
  const invalidOwner = await handle(request('send', { question_id: questionId }));
  const invalidSignature = await handle(request('', { message: { chat: { id: 12 }, message_id: 7 } }));
  const badMethod = await handle(new Request(webhookUrl));
  assert.equal(invalidOwner.status, 403);
  assert.equal(invalidSignature.status, 403);
  assert.equal(badMethod.status, 405);
  assert.deepEqual(calls, []);
});

test('allows one provider send for concurrent requests and preserves existing delivery', async () => {
  const { handle, calls } = fixture();
  const results = await Promise.all([handle(send()), handle(send())]);
  assert.equal(results.filter(response => response.status === 200).length, 1);
  assert.equal(results.filter(response => response.status === 409).length, 1);
  assert.deepEqual(await (await handle(send())).json(), {
    ok: true, already_sent: true, telegram_message_id: 7, attachments_sent: 0,
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].payload.text, /Проблема: Test problem/);
});

test('only a definitive Telegram refusal allows another provider attempt', async () => {
  const { handle, telegram } = fixture();
  let attempts = 0;
  telegram.call = async () => {
    attempts++;
    if (attempts === 1) throw Object.assign(new Error(), { definitiveTelegramRejection: true, status: 429 });
    throw new Error('unknown transport result');
  };
  assert.equal((await handle(send())).status, 429);
  assert.equal((await handle(send())).status, 502);
  assert.equal((await handle(send())).status, 409);
  assert.equal(attempts, 2);
});

test('persistence errors after a confirmed provider send cannot send a duplicate', async () => {
  const { handle, gateway, calls } = fixture();
  gateway.finishSend = async () => { throw new Error('database unavailable'); };
  assert.equal((await handle(send())).status, 500);
  assert.equal((await handle(send())).status, 409);
  assert.equal(calls.length, 1);
});

test('prevents sending a question to an out-of-project contact', async () => {
  const { handle, contact, calls } = fixture();
  contact.project_id = contactId;
  assert.equal((await handle(send())).status, 400);
  assert.deepEqual(calls, []);
});

test('a valid webhook archives a reply once and acknowledges it once', async () => {
  const { handle, question, answers, calls } = fixture();
  const answer = { chat: { id: 12, type: 'private' }, from: { id: 12, is_bot: false }, message_id: 8, text: 'Test answer', reply_to_message: { message_id: 7 } };
  const results = await Promise.all([handle(webhook(answer)), handle(webhook(answer))]);
  assert.ok(results.every(response => response.status === 200));
  assert.equal(question.status, 'answered');
  assert.equal(answers.size, 1);
  assert.equal(calls.length, 1);
});

test('requires the received reply to belong to a delivery of the current chat', async () => {
  const { handle, question, answers, calls } = fixture();
  const answer = { chat: { id: 12, type: 'private' }, from: { id: 12, is_bot: false }, message_id: 8, text: 'Test answer', reply_to_message: { message_id: 999 } };
  assert.equal((await handle(webhook(answer))).status, 200);
  assert.equal(question.status, 'draft');
  assert.equal(answers.size, 0);
  assert.match(calls[0].payload.text, /Натисніть/);
});

test('supports the existing webhook secret and a single use link', async () => {
  const { handle, calls } = fixture();
  const link = { chat: { id: 12, type: 'private' }, from: { id: 12, is_bot: false }, message_id: 1, text: '/start ' + linkCode };
  assert.equal((await handle(webhook(link))).status, 200);
  assert.equal((await handle(webhook(link))).status, 200);
  assert.match(calls[0].payload.text, /підключено/);
  assert.match(calls[1].payload.text, /вже використане/);
  assert.equal(await legacyWebhookSecret('test-only'), 'bb310ae75eb4a77421ea0d52b9db9a10d93be149');
});

test('external link and question delivery require a private human chat', async () => {
  const { handle, gateway, contact, calls } = fixture();
  gateway.bindContact = async () => assert.fail('Private link must not be consumed');
  const link = { chat: { id: 12, type: 'private' }, from: { id: 12, is_bot: false }, message_id: 1, text: '/start ' + linkCode };
  for (const message of [
    { ...link, chat: { id: -12, type: 'group' } },
    { ...link, from: { id: 13, is_bot: false } },
    { ...link, from: { id: 12, is_bot: true } },
  ]) {
    assert.equal((await handle(webhook(message))).status, 200);
  }
  contact.telegram_chat_id = '-12';
  assert.equal((await handle(send())).status, 400);
  assert.deepEqual(calls, []);
});

test('provider client treats gateway errors as uncertain and limits streamed attachments', async () => {
  const gatewayFailure = createTelegramClient('test-token', async () =>
    Response.json({ ok: false, error_code: 502 }, { status: 502 }));
  await assert.rejects(() => gatewayFailure.call('sendMessage', {}), error => !error.definitiveTelegramRejection);

  const oversized = createTelegramClient('test-token', async url => {
    if (url.endsWith('/getFile')) return Response.json({ ok: true, result: { file_path: 'docs/example.pdf' } });
    return new Response(new Uint8Array(5));
  }, 4);
  await assert.rejects(() => oversized.download('fake-file-id'), /too large/);
});

test('personal linking accepts only an authenticated private user update and sends no reply', async () => {
  const { handle, gateway, calls } = fixture();
  const code = 'a'.repeat(32);
  const redemptions = [];
  gateway.redeemOwnerLink = async (...arguments_) => {
    redemptions.push(arguments_);
    return false;
  };
  const valid = {
    chat: { id: 12, type: 'private' },
    from: { id: 12, is_bot: false },
    message_id: 7,
    text: '/start sbuild_owner_' + code,
  };
  const invalidSignature = await handle(request('', { message: valid }));
  assert.equal(invalidSignature.status, 403);

  for (const message of [
    { ...valid, chat: { id: 12, type: 'group' } },
    { ...valid, from: { id: 34, is_bot: false } },
    { ...valid, from: { id: 12, is_bot: true } },
    { ...valid, text: '/start sbuild_owner_bad-code' },
    { ...valid, text: undefined, caption: valid.text },
  ]) assert.equal((await handle(webhook(message))).status, 200);
  assert.deepEqual(redemptions, []);

  const response = await handle(webhook(valid));
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(redemptions, [[code, '12']]);

  const memberRedemptions = [];
  gateway.redeemMemberLink = async (...values) => memberRedemptions.push(values);
  const member = { ...valid, text: '/start sbuild_member_' + code };
  assert.equal((await handle(request('', { message: member }))).status, 403);
  assert.equal((await handle(webhook({ ...member, chat: { id: 12, type: 'group' } }))).status, 200);
  assert.equal((await handle(webhook({ ...member, text: undefined, caption: member.text }))).status, 200);
  assert.deepEqual(memberRedemptions, []);
  assert.deepEqual(await (await handle(webhook(member))).json(), { ok: true });
  assert.deepEqual(memberRedemptions, [[code, '12']]);
  assert.deepEqual(redemptions, [[code, '12']]);
  assert.deepEqual(calls, []);
});

test('routes a project question with a photo and PDF to its linked external designer once', async () => {
  const { handle, gateway, question, contact, calls } = fixture();
  question.kind = 'question';
  question.description = 'Потрібне рішення щодо вузла';
  const designerChat = '812';
  contact.telegram_chat_id = designerChat;
  const photoPath = 'synthetic/request/photo.jpg';
  const pdfPath = 'synthetic/request/drawing.pdf';
  const signedUrls = new Map([
    [photoPath, 'https://files.example.invalid/signed/photo.jpg'],
    [pdfPath, 'https://files.example.invalid/signed/drawing.pdf'],
  ]);
  gateway.attachments = async id => {
    assert.equal(id, questionId);
    return [
      { media_path: photoPath, media_type: 'image/jpeg' },
      { media_path: pdfPath, media_type: 'application/pdf' },
    ];
  };
  gateway.attachmentUrl = async path => signedUrls.get(path);

  assert.deepEqual(await (await handle(send())).json(), {
    ok: true, telegram_message_id: 7, attachments_sent: 2,
  });
  assert.deepEqual(calls.map(({ method }) => method), ['sendMessage', 'sendPhoto', 'sendDocument']);
  assert.equal(calls[0].payload.chat_id, designerChat);
  assert.match(calls[0].payload.text, /Питання: Потрібне рішення щодо вузла/);
  assert.deepEqual(calls.slice(1).map(({ payload }) => payload), [
    { chat_id: designerChat, photo: signedUrls.get(photoPath), reply_to_message_id: 7 },
    { chat_id: designerChat, document: signedUrls.get(pdfPath), reply_to_message_id: 7 },
  ]);

  assert.deepEqual(await (await handle(send())).json(), {
    ok: true, already_sent: true, telegram_message_id: 7, attachments_sent: 0,
  });
  assert.equal(calls.length, 3);
});

test('counts only outgoing attachments with a valid provider message ID', async () => {
  const { handle, gateway, telegram, calls } = fixture();
  gateway.attachments = async () => [
    { media_path: 'synthetic/photo.jpg', media_type: 'image/jpeg' },
    { media_path: 'synthetic/drawing.pdf', media_type: 'application/pdf' },
  ];
  gateway.attachmentUrl = async path => 'https://files.example.invalid/' + path;
  const sendTelegram = telegram.call;
  telegram.call = async (method, payload) => {
    const result = await sendTelegram(method, payload);
    return method === 'sendPhoto' ? {} : result;
  };
  const response = await handle(send());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).attachments_sent, 1);
  assert.deepEqual(calls.map(({ method }) => method), ['sendMessage', 'sendPhoto', 'sendDocument']);
});

test('records the external designer’s photo and PDF replies against the original project question', async () => {
  const { handle, gateway, telegram, contact, question, calls } = fixture();
  const designerChat = 812;
  contact.telegram_chat_id = String(designerChat);
  const saved = [], downloads = [], stored = [];
  const savedReply = gateway.saveReply;
  gateway.saveReply = async reply => {
    saved.push(reply);
    return savedReply(reply);
  };
  gateway.contactsForChat = async chat => chat === contact.telegram_chat_id ? [contact] : [];
  gateway.deliveryForChat = async (chat, message) => chat === contact.telegram_chat_id && message === 7
    ? { question_id: questionId, contact_id: contactId } : null;
  telegram.maxBytes = 64;
  const bytes = new Uint8Array([1, 2, 3]);
  telegram.download = async id => {
    downloads.push(id);
    return { bytes, filename: id === 'designer-photo' ? 'detail.jpg' : 'revision.pdf' };
  };
  gateway.storeReplyMedia = async (path, content, type) => {
    stored.push({ path, content, type });
    return true;
  };
  const reply = {
    chat: { id: designerChat, type: 'private' },
    from: { id: designerChat, is_bot: false },
    reply_to_message: { message_id: 7 },
  };
  const photo = { ...reply, message_id: 8, photo: [{ file_id: 'small' }, { file_id: 'designer-photo', file_size: 3 }] };
  const pdf = {
    ...reply, message_id: 9, caption: 'Виправлений вузол',
    document: { file_id: 'designer-pdf', mime_type: 'application/pdf', file_size: 3 },
  };

  assert.equal((await handle(webhook({ ...photo, chat: { id: 999 } }))).status, 200);
  assert.equal((await handle(webhook({ ...pdf, reply_to_message: { message_id: 99 } }))).status, 200);
  assert.deepEqual(downloads, []);
  assert.deepEqual(saved, []);
  calls.length = 0;

  for (const message of [photo, pdf, photo, pdf]) {
    assert.equal((await handle(webhook(message))).status, 200);
  }
  assert.equal(question.status, 'answered');
  assert.deepEqual(downloads, ['designer-photo', 'designer-pdf']);
  assert.deepEqual(stored, [
    { path: `telegram/${questionId}/8-detail.jpg`, content: bytes, type: 'image/jpeg' },
    { path: `telegram/${questionId}/9-revision.pdf`, content: bytes, type: 'application/pdf' },
  ]);
  assert.deepEqual(saved, [
    {
      questionId, contactId, chat: String(designerChat), messageId: 8, text: null,
      mediaPath: stored[0].path, mediaType: 'image/jpeg',
    },
    {
      questionId, contactId, chat: String(designerChat), messageId: 9, text: 'Виправлений вузол',
      mediaPath: stored[1].path, mediaType: 'application/pdf',
    },
  ]);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ method, payload }) => method === 'sendMessage' && payload.chat_id === String(designerChat)));
});

test('selects the best eligible smaller photo in a designer reply when the last variant exceeds the limit', async () => {
  const { handle, gateway, telegram, contact, question } = fixture();
  const designerChat = Number(contact.telegram_chat_id);
  const downloads = [], stored = [];
  telegram.maxBytes = 64;
  telegram.download = async id => {
    downloads.push(id);
    return { bytes: new Uint8Array(24), filename: 'detail.jpg' };
  };
  gateway.storeReplyMedia = async (path, content, type) => {
    stored.push([path, content.byteLength, type]);
    return true;
  };
  const reply = {
    chat: { id: designerChat, type: 'private' },
    from: { id: designerChat, is_bot: false },
    reply_to_message: { message_id: 7 },
  };
  assert.equal((await handle(webhook({
    ...reply, message_id: 8, photo: [
      { file_id: 'thumb', file_size: 8 },
      { file_id: 'fitting-detail', file_size: 24 },
      { file_id: 'oversize', file_size: 65 },
    ],
  }))).status, 200);
  assert.equal(question.status, 'answered');
  assert.equal((await handle(webhook({
    ...reply, message_id: 9, photo: [{ file_id: 'still-oversize', file_size: 65 }],
  }))).status, 200);
  assert.deepEqual(downloads, ['fitting-detail']);
  assert.deepEqual(stored, [[`telegram/${questionId}/8-detail.jpg`, 24, 'image/jpeg']]);
});
