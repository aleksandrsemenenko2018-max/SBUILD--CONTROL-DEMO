import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

async function verifyAnsweredQuestionPreserved(app, assert) {
  const start = app.indexOf('async function sbuildSendTelegramQuestion(');
  const end = app.indexOf('async function sbuildQuestionMessage(',start);
  assert.ok(start >= 0 && end > start);
  const question = {id:'synthetic-question',status:'draft'};
  const answer = { ...question, status:'answered' };
  const notices = [], requests = [];
  const sendStates = new Map();
  let release;
  const result = new Promise(resolve => { release = resolve; });
  const fakeFetch = async (_url, request) => {
    requests.push(JSON.parse(request.body));
    return result;
  };
  const make = new Function('user','sbuildTelegramSends','sb','fetch','status','sbuildRenderQuestions',
    'AbortController','setTimeout','clearTimeout','question',`
    let sbuildQuestions=[question];
    ${app.slice(start,end)}
    return {
      send:sbuildSendTelegramQuestion,
      receive:answer=>{sbuildQuestions=[answer];},
      read:()=>sbuildQuestions[0],
    };`);
  const harness = make({id:'synthetic-owner'},sendStates,
    {auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}},
    fakeFetch,x=>notices.push(x),async()=>{},class {signal = {}},()=>0,()=>{},question);
  const pending = harness.send(question);
  await Promise.resolve();
  assert.deepEqual(requests,[{question_id:question.id}]);
  // The replies refresh has authoritative answered status while the send route still sends attachments.
  harness.receive(answer);
  notices.push('Отримано відповідь з Telegram');
  release({ok:true,json:async()=>({ok:true,telegram_message_id:17,attachments_sent:1})});
  await pending;
  assert.equal(harness.read().status,'answered');
  assert.equal(notices.at(-1),'Отримано відповідь з Telegram');
  await harness.send(question);
  assert.equal(requests.length,1);
}

test('a late Telegram send confirmation does not replace an already received answer or retry',async()=>{
  await verifyAnsweredQuestionPreserved(readFileSync(new URL('../app.html', import.meta.url),'utf8'),assert);
});
