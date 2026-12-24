import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountWorkerReportIssues } from '../modules/worker-report-issues.js';

test('worker issue reconnect retries only a failed read in the same open scope', async () => {
  function fixture(fail) {
    class Node {
      constructor() { this.children=[]; this.textContent=''; }
      replaceChildren(...children) { this.children=children; }
      append(...children) { this.children.push(...children); }
      addEventListener() {}
      setAttribute() {}
    }
    const list=new Node(), status=new Node(), panel=new Node();
    panel.open=true;
    panel.ownerDocument={createElement:()=>new Node()};
    panel.querySelector=selector=>selector==='[role=status]' ? status : list;
    let scope={actor:'worker-a',projectId:'project-a'};
    let failed=fail;
    const calls=[];
    const db={async rpc(name,args) {
      calls.push([name,args]);
      assert.equal(name,'sbuild_worker_report_issues');
      return failed ? {error:{message:'Failed to fetch'},status:0} : {data:[{id:'issue-1',title:'Open issue'}]};
    }};
    const view=mountWorkerReportIssues({panel,db,getScope:()=>scope});
    return {view,calls,list,panel, recover(){failed=false;}, change(next){scope={...scope,...next};}};
  }

  const flow=fixture(true);
  await flow.view.sync();
  assert.equal(flow.list.children.length,0);
  flow.recover();
  await Promise.all([flow.view.retryFailedList?.(),flow.view.retryFailedList?.()]);
  assert.equal(flow.list.children.length,1);
  assert.equal(flow.list.children[0].children[0].textContent,'Open issue');
  await flow.view.retryFailedList();
  const expected=['sbuild_worker_report_issues',{p_project_id:'project-a'}];
  assert.deepEqual(flow.calls,[expected,expected]);

  const healthy=fixture(false);
  await healthy.view.sync();
  await healthy.view.retryFailedList();
  assert.deepEqual(healthy.calls,[expected]);

  for (const invalidate of [
    f=>f.change({projectId:'project-b'}),
    f=>f.change({actor:'worker-b'}),
    f=>{f.panel.open=false;},
  ]) {
    const changed=fixture(true);
    await changed.view.sync();
    changed.recover();
    invalidate(changed);
    await changed.view.retryFailedList();
    assert.deepEqual(changed.calls,[expected]);
  }
});
