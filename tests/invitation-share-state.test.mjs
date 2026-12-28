import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { translateAppText } from '../modules/app-language.js';

function inviteLanguage(nodes, notice=()=>{}, error=message=>assert.fail(String(message))) {
  nodes.status={};
  const translate=(key,params)=>translateAppText('uk',key,params);
  return {translate,setPlainText(node,text){node.textContent=text;},setText(node,key,params){
    node.textContent=translate(key,typeof params==='function'?params(translate):params);
    if(node===nodes.status)(key==='status.error'?error:notice)(node.textContent);
  }};
}

async function verifyInviteFlow(app, assert) {
  const marker = '$("inviteForm").onsubmit=';
  const end = '$("redeemForm").onsubmit=';
  const start = app.indexOf(marker);
  assert.ok(start >= 0 && app.indexOf(end) > start);
  const sequence = app.lastIndexOf('let inviteCreateSequence=0;', start);
  const handlers = app.slice(sequence >= 0 ? sequence : start, app.indexOf(end));
  const hidden = new Set(['hidden']);
  const nodes = {
    inviteForm: {}, inviteProject: { value: 'synthetic-project' },
    inviteLink: { value: '' }, inviteResult: { textContent: '' },
    inviteShare: { classList: { add: key => hidden.add(key), remove: key => hidden.delete(key) } },
    copyInvite: {}, sendTelegram: {},
  };
  const notices = [], errors = [], clipboard = [], opened = [], requests = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const sb = { functions: { invoke(_name, args) {
    requests.push(args.body);
    return requests.length === 1 ? Promise.resolve({ data: { code: 'SYNTHETIC', token: 'mock-only' } }) : pending;
  } } };
  const location = { origin: 'https://example.invalid', pathname: '/app.html' };
  const inputs = { preventDefault() {}, target: { role: 'worker',term:'permanent' } };
  const FormData = class { constructor(target) { this.target = target; } get(key) { return this.target[key]; } };
  new Function('$', 'sb', 'status', 'err', 'location', 'FormData', 'navigator', 'window', 'i18n', handlers)(
    id => nodes[id], sb, x => notices.push(x), x => errors.push(x), location, FormData,
    { clipboard: { writeText: x => clipboard.push(x) } }, { open: (...args) => opened.push(args) }, inviteLanguage(nodes,x=>notices.push(x),x=>errors.push(x)),
  );
  await nodes.inviteForm.onsubmit(inputs);
  assert.equal(nodes.inviteLink.value, 'https://example.invalid/app.html#invite=mock-only');
  assert.ok(!hidden.has('hidden'));
  const second = nodes.inviteForm.onsubmit(inputs);
  try {
    assert.equal(nodes.inviteLink.value, '');
    assert.equal(nodes.inviteResult.textContent, '');
    assert.ok(hidden.has('hidden'));
    await nodes.copyInvite.onclick();
    nodes.sendTelegram.onclick();
  } finally {
    finish({ error: { context: { json: async () => ({ error: 'Синтетична відмова створення' }) } } });
    await second;
  }
  await nodes.copyInvite.onclick();
  nodes.sendTelegram.onclick();
  assert.ok(!clipboard.length && !opened.length);
  assert.equal(nodes.inviteLink.value, '');
  assert.ok(hidden.has('hidden'));
  assert.equal(errors.at(-1), 'Синтетична відмова створення');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].project_id, 'synthetic-project');
  assert.equal(requests[1].role, 'worker');
}

test('a pending or refused Telegram invitation does not leave the previous link available to share', async () => {
  await verifyInviteFlow(readFileSync(new URL('../app.html', import.meta.url), 'utf8'), assert);
});

async function verifyRoleChangeInvalidatesInvite(app, assert) {
  const handlers = app.slice(app.indexOf('let inviteCreateSequence=0;'), app.indexOf('$("redeemForm").onsubmit='));
  const hidden = new Set(['hidden']);
  const nodes = {
    inviteForm: {}, inviteProject: { value: 'same-project' },
    inviteLink: { value: '' }, inviteResult: { textContent: '' },
    inviteShare: { classList: { add: key => hidden.add(key), remove: key => hidden.delete(key) } },
    copyInvite: {}, sendTelegram: {},
  };
  const requests = [], notices = [], opened = [];
  let resolveOld;
  const oldResponse = new Promise(resolve => { resolveOld = resolve; });
  const sb = { functions: { invoke(_name, request) {
    requests.push(request.body);
    return requests.length === 1 ? oldResponse : Promise.resolve({ data: { code: 'NEW', token: 'mock-new-role' } });
  } } };
  const fields = { role: 'worker',term:'permanent' };
  const FormData = class { constructor(target) { this.target = target; } get(key) { return this.target[key]; } };
  new Function('$','sb','status','err','location','FormData','navigator','window','i18n',handlers)(
    id => nodes[id], sb, x => notices.push(x), x => assert.fail(String(x)),
    { origin: 'https://example.invalid', pathname: '/app.html' }, FormData,
    {}, { open: (...args) => opened.push(args) }, inviteLanguage(nodes,x=>notices.push(x)),
  );
  const submit = () => nodes.inviteForm.onsubmit({ preventDefault() {}, target: fields });
  const first = submit();
  fields.role = 'foreman';
  nodes.inviteForm.onchange?.({ target: { name: 'role' } });
  nodes.inviteProject.value = 'another-project';
  nodes.inviteForm.onchange?.({ target: nodes.inviteProject });
  nodes.inviteProject.value = 'same-project';
  nodes.inviteForm.onchange?.({ target: nodes.inviteProject });
  resolveOld({ data: { code: 'OLD', token: 'mock-old-role' } });
  await first;
  nodes.sendTelegram.onclick();
  assert.equal(nodes.inviteLink.value, '');
  assert.equal(nodes.inviteResult.textContent, '');
  assert.equal(hidden.has('hidden'), true);
  assert.equal(opened.length, 0);
  assert.equal(notices.some(x => x.startsWith('Запрошення створено.')), false);
  await submit();
  assert.deepEqual(requests.map(({ role, project_id }) => [role, project_id]), [
    ['worker', 'same-project'], ['foreman', 'same-project'],
  ]);
  assert.equal(
    nodes.inviteLink.value, 'https://example.invalid/app.html#invite=mock-new-role',
  );
  assert.equal(hidden.has('hidden'), false);

  // Inspect the composer destination through the stub; never navigate or send.
  nodes.sendTelegram.onclick();
  assert.equal(opened.length, 1);
  const [target, disposition, features] = opened[0];
  const composer = new URL(target);
  assert.equal(composer.origin + composer.pathname, 'https://t.me/share/url');
  assert.equal(composer.searchParams.get('url'), nodes.inviteLink.value);
  const recipientLink = new URL(composer.searchParams.get('url'));
  assert.equal(new URLSearchParams(recipientLink.hash.slice(1)).get('invite'), 'mock-new-role');
  assert.equal(disposition, '_blank');
  assert.equal(features, 'noopener');
}

test('returning to the original project after changing invitation role cannot publish the old response', async () => {
  await verifyRoleChangeInvalidatesInvite(readFileSync(new URL('../app.html', import.meta.url), 'utf8'), assert);
});

async function verifyInviteScopeOnProjectRefresh(app, assert) {
  const inviteStart = app.indexOf('let inviteCreateSequence=0;');
  const inviteEnd = app.indexOf('$("redeemForm").onsubmit=', inviteStart);
  const marker = 'for(const id of ["reportProject","inviteProject"])';
  const refreshStart = app.indexOf(marker);
  const refreshEnd = app.indexOf('\n', refreshStart);
  assert.ok(inviteStart >= 0 && inviteEnd > inviteStart && refreshStart >= 0 && refreshEnd > refreshStart);
  const invite = app.slice(inviteStart,inviteEnd);
  // The last closing brace belongs to the enclosing project list renderer.
  const scopeRefresh = app.slice(refreshStart,refreshEnd).slice(0,-1);
  const hidden = new Set(['hidden']);
  const inviteForm = {};
  const inviteProject = {
    value: 'project-a',
    querySelectorAll: () => [{remove() { inviteProject.value = ''; }}],
    append() {},
    dispatchEvent: event => { if(event.type === 'change' && event.bubbles) inviteForm.onchange(event); },
  };
  const nodes = {
    inviteForm, inviteProject,
    reportProject: {value:'',querySelectorAll:()=>[],append(){}},
    inviteLink: {value:''}, inviteResult: {textContent:''},
    inviteShare: {classList:{add:key=>hidden.add(key),remove:key=>hidden.delete(key)}},
    copyInvite:{}, sendTelegram:{},
  };
  const requests = [];
  const sb = {functions:{async invoke(_name, args) {
    requests.push(args.body);
    return {data:{code:'SYNTHETIC',token:'mock-project-a'}};
  }}};
  const harness = new Function('$','sb','status','err','location','FormData','Option','Event','i18n',`
    ${invite}
    return {refresh:projects=>{${scopeRefresh}}};
  `)(
    id=>nodes[id],sb,()=>{},e=>assert.fail(String(e)),
    {origin:'https://example.invalid',pathname:'/app.html'},
    class {get(key){return ({role:'worker',term:'permanent'})[key];}},
    class {dataset={};},class {constructor(type, options){this.type=type;this.bubbles=options?.bubbles;}},inviteLanguage(nodes),
  );
  await inviteForm.onsubmit({preventDefault(){},target:inviteForm});
  assert.equal(nodes.inviteLink.value,'https://example.invalid/app.html#invite=mock-project-a');
  harness.refresh([{id:'project-a',name:'A'},{id:'project-b',name:'B'}]);
  assert.equal(nodes.inviteLink.value,'https://example.invalid/app.html#invite=mock-project-a');
  harness.refresh([{id:'project-b',name:'B'}]);
  assert.equal(inviteProject.value,'');
  assert.equal(nodes.inviteLink.value,'');
  assert.equal(nodes.inviteResult.textContent,'');
  assert.equal(hidden.has('hidden'),true);
  assert.deepEqual(requests,[{action:'create',role:'worker',project_id:'project-a'}]);
}

test('a refreshed project list clears the invitation preview if its selected project disappears',async()=>{
  await verifyInviteScopeOnProjectRefresh(readFileSync(new URL('../app.html',import.meta.url),'utf8'),assert);
});
