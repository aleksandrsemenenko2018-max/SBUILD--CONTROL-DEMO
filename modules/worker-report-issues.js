let panelCount = 0;

export function mountWorkerReportIssues({ panel, db, getScope }) {
  const list=panel.querySelector('[data-worker-report-issues]'), status=panel.querySelector('[role=status]');
  const element=(tag,text) => { const node=panel.ownerDocument.createElement(tag); if (text) node.textContent=text; return node; };
  let epoch=0, visit=0;
  const pending = new Set();
  const headingPrefix='sbuild-worker-issue-'+ ++panelCount +'-';
  const drafts = new Map();
  let draftScope;
  function clearView(scope) {
    epoch++;
    list.replaceChildren(); status.textContent='';
    panel.hidden=!scope;
  }
  function reset() {
    visit++;
    drafts.clear();
    draftScope=undefined;
    clearView(getScope());
  }
  async function sync() {
    const scope=getScope();
    if (!scope?.projectId || scope.actor!==draftScope?.actor || scope.projectId!==draftScope?.projectId) {
      drafts.clear();
      visit++;
    }
    draftScope=scope ? { actor:scope.actor, projectId:scope.projectId } : undefined;
    clearView(scope);
    const snapshot=epoch;
    if (!panel.open || !scope?.projectId) return;
    const scopedVisit=visit;
    const sameView=()=>panel.open && visit===scopedVisit && getScope()?.projectId===scope.projectId && getScope()?.actor===scope.actor;
    const current=()=>epoch===snapshot && sameView();
    status.textContent='Завантажуємо питання…';
    try {
      const { data, error }=await db.rpc('sbuild_worker_report_issues',{p_project_id:scope.projectId});
      if (!current()) return;
      if (error || !Array.isArray(data)) throw Error();
      status.textContent=data.length ? '' : 'Відкритих питань, що стосуються вас, немає.';
      for (const [index, issue] of data.entries()) {
        const row=element('section'), title=element('h4',issue.title), label=element('label','Як вирішили питання');
        const note=element('textarea'), resolve=element('button','Позначити вирішеним');
        title.id=headingPrefix+index;
        note.setAttribute('aria-describedby',title.id);
        resolve.setAttribute('aria-describedby',title.id);
        resolve.type='button'; note.maxLength=1000;
        note.value=drafts.get(issue.id) || '';
        const key=JSON.stringify([scope.actor,scope.projectId,issue.id]);
        note.disabled=resolve.disabled=pending.has(key);
        note.oninput=()=>{
          if (!current()) return;
          if (note.value) drafts.set(issue.id,note.value);
          else drafts.delete(issue.id);
        };
        label.append(note); row.append(title,label,resolve); list.append(row);
        resolve.onclick=async()=>{
          const resolution=note.value.trim();
          if (!current() || pending.has(key) || !resolution) return;
          pending.add(key);
          note.disabled=resolve.disabled=true;
          let confirmed=false;
          try {
            const result=await db.rpc('sbuild_worker_resolve_report_issue',{
              p_project_id:scope.projectId,p_issue_id:issue.id,p_resolution:resolution,
            });
            if (result.error || result.data!==issue.id) throw Error();
            confirmed=true;
            if (visit===scopedVisit) drafts.delete(issue.id);
            if (!current()) return;
            row.remove();
            status.textContent='Питання позначено вирішеним.';
          } catch { if (current()) status.textContent='Не вдалося підтвердити вирішення питання.'; }
          finally {
            pending.delete(key);
            if (current()) note.disabled=resolve.disabled=false;
            else if (panel.open && getScope()?.projectId===scope.projectId && getScope()?.actor===scope.actor) {
              const nextEpoch=epoch+1;
              await sync();
              if (!confirmed && visit===scopedVisit && epoch===nextEpoch && sameView()) {
                status.textContent='Не вдалося підтвердити вирішення питання.';
              }
            }
          }
        };
      }
    } catch { if (current()) status.textContent='Не вдалося завантажити питання.'; }
  }
  panel.addEventListener('toggle',sync);
  return { sync, reset };
}
