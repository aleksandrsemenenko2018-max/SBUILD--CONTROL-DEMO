import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const start = app.indexOf('$("reportForm").onsubmit=async e=>{');
const source = app.slice(start, app.indexOf('\nlet inviteCreateSequence', start));

test('worker report issue validation focuses the editable title without discarding the draft', async () => {
  const document = {};
  const submit = {};
  const title = {value: ' А ', focus() { document.activeElement = this; }};
  const values = { description: 'Збережена чернетка роботи',
    worker_rate: '', client_rate: '', report_issue_body: 'Виявив пошкодження покриття' };
  const form = {elements: {report_issue_title: title}};
  const fields = {reportForm: form, reportZone: {value: 'zone'}, reportMeasures: {children: [{}]}};
  const ticket = {scope: 'project'};
  const submissions = [];
  const errors = [];
  let busyChanges = 0;
  const ctx = {
    $: id => fields[id],
    user: {id: 'worker'}, reportSubmitting: false,
    reportDraft: {beginSubmission: () => ticket, isCurrentSubmission: candidate => candidate === ticket},
    reportEstimateLink: {dataFor: () => ({})},
    findReportMeasureLink: () => ({}),
    err: value => errors.push(value),
    updateReportSubmitButton() {
      busyChanges++;
      if (document.activeElement === submit) document.activeElement = null;
    },
    FormData: class {
      get(key) { return key === 'report_issue_title' ? title.value : values[key]; }
      getAll(key) { return {unit: ['м²'], quantity: ['7.5'], measureDescription: ['']}[key]; }
    },
    reportSubmission: {submit(rows, candidate, issue) {
      submissions.push({description: rows[0].description, quantity: rows[0].quantity, candidate, issue});
      return {legacy: false};
    }}
  };
  runInNewContext(source, ctx);
  const event = {preventDefault() {}, target: form};
  document.activeElement = submit;
  await form.onsubmit(event);
  assert.equal(document.activeElement, title);
  assert.equal(title.value, ' А ');
  assert.equal(busyChanges, 0);
  assert.equal(submissions.length, 0);
  assert.equal(errors.at(-1), 'Вкажіть назву проблеми від трьох символів.');

  title.value = 'Дефект';
  await form.onsubmit(event);
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].candidate, ticket);
  assert.equal(submissions[0].description, values.description);
  assert.equal(submissions[0].quantity, 7.5);
  assert.equal(submissions[0].issue.title, 'Дефект');
  assert.equal(submissions[0].issue.description, values.report_issue_body);
});
