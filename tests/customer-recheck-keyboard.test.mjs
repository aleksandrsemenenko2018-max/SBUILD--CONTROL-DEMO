import assert from 'node:assert/strict';
import test from 'node:test';
import { appendCustomerRechecks } from '../modules/customer-volume-recheck.js';

test('customer can continue by keyboard after a recheck reply without repeating a request', async () => {
  const document = {createElement: tag => element(tag)};
  function element(tag) {
    return {
      tag, ownerDocument: document, children: [], attrs: new Map(),
      get childElementCount() { return this.children.length; },
      append(...items) { this.children.push(...items); },
      setAttribute(name, value) { this.attrs.set(name, value); },
      removeAttribute(name) { this.attrs.delete(name); },
      getAttribute(name) { return this.attrs.get(name); },
      get disabled() { return Boolean(this.nativeDisabled); },
      set disabled(value) {
        this.nativeDisabled = value;
        if (value && document.activeElement === this) document.activeElement = null;
      },
      focus() { document.activeElement = this; },
    };
  }
  const requests = [];
  const responses = [];
  const container = element('article');
  appendCustomerRechecks({
    db: {rpc(name, args) {
      requests.push({name, args});
      return new Promise(resolve => responses.push(resolve));
    }},
    container,
    report: {period: {start: '2026-12-07'},
      groups: [['Зона А', Array.from({length:18}, (_, i) =>
        ({description:'Робота '+(i+1), quantity:7.5, unit:'м²'}))]]},
    project: 'project-1', isCurrent: () => true,
  });
  const rows = container.children[0].children.slice(1);
  const rowControls = row => {
    const [, request, , status] = row.children;
    return {request, status};
  };
  const first = rowControls(rows[0]);
  const second = rowControls(rows[1]);

  first.request.focus();
  const declined = first.request.onclick();
  assert.equal(document.activeElement, first.request);
  assert.equal(first.request.getAttribute('aria-disabled'), 'true');
  await first.request.onclick();
  assert.equal(requests.length, 1);
  responses.shift()({data:false, error:null});
  await declined;
  assert.equal(document.activeElement, first.request);
  assert.equal(first.request.getAttribute('aria-disabled'), undefined);
  assert.equal(first.request.disabled, false);
  assert.equal(first.status.textContent, 'Запит не підтверджено. Спробуйте ще раз.');

  const confirmed = first.request.onclick();
  responses.shift()({data:true,error:null});
  await confirmed;
  assert.equal(document.activeElement, first.request);
  assert.equal(first.request.getAttribute('aria-disabled'), 'true');
  await first.request.onclick();
  assert.equal(requests.length, 2);
  assert.equal(first.status.textContent, 'Запит подано.');

  second.request.focus();
  const pending = second.request.onclick();
  const next = rowControls(rows[2]).request;
  next.focus();
  responses.shift()({data:true,error:null});
  await pending;
  assert.equal(document.activeElement, next);
  assert.equal(second.request.disabled,true);
  assert.deepEqual(requests, [1,1,2].map(line => ({
    name:'sbuild_request_customer_volume_recheck',
    args:{p_project_id:'project-1',p_week_start:'2026-12-07',p_group_number:1,p_line_number:line},
  })));
});
