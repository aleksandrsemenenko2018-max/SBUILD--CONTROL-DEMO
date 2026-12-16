let panelCount = 0;

export function mountWorkerReportIssues({ panel, db, getScope }) {
  const list=panel.querySelector('[data-worker-report-issues]'), status=panel.querySelector('[role=status]');
  const element=(tag,text) => { const node=panel.ownerDocument.createElement(tag); if (text) node.textContent=text; return node; };
  let epoch=0;
  const headingPrefix='sbuild-worker-issue-'+ ++panelCount +'-';
  const drafts = new Map();
  let draftScope;
  function clearView(scope) {
    epoch++;
    list.replaceChildren(); status.textContent='';
    panel.hidden=!scope;
  }
  function reset() {
    drafts.clear();
    draftScope=undefined;
    clearView(getScope());
  }
  async function sync() {
    const scope=getScope();
    if (!scope?.projectId || scope.actor!==draftScope?.actor || scope.projectId!==draftScope?.projectId) drafts.clear();
    draftScope=scope ? { actor:scope.actor, projectId:scope.projectId } : undefined;
    clearView(scope);
    const snapshot=epoch;
    if (!panel.open || !scope?.projectId) return;
    const current=()=>panel.open && epoch===snapshot && getScope()?.projectId===scope.projectId && getScope()?.actor===scope.actor;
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
        note.oninput=()=>{
          if (!current()) return;
          if (note.value) drafts.set(issue.id,note.value);
          else drafts.delete(issue.id);
        };
        label.append(note); row.append(title,label,resolve); list.append(row);
        resolve.onclick=async()=>{
          const resolution=note.value.trim();
          if (!current() || resolve.disabled || !resolution) return;
          resolve.disabled=true;
          try {
            const result=await db.rpc('sbuild_worker_resolve_report_issue',{
              p_project_id:scope.projectId,p_issue_id:issue.id,p_resolution:resolution,
            });
            if (!current()) return;
            if (result.error || result.data!==issue.id) throw Error();
            drafts.delete(issue.id);
            row.remove();
            status.textContent='Питання позначено вирішеним.';
          } catch { if (current()) status.textContent='Не вдалося підтвердити вирішення питання.'; }
          finally { if (current()) resolve.disabled=false; }
        };
      }
    } catch { if (current()) status.textContent='Не вдалося завантажити питання.'; }
  }
  panel.addEventListener('toggle',sync);
  return { sync, reset };
}
