import { mountPayrollCorrectionJournal } from './payroll-correction-ui.js';
import {getAppLanguage,translateAppText} from './app-language.js';

const money = new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' });
const states=new Set(['pending','reviewed','returned','approved','paid']);

export function mountPayrollReview(supabase, panel, getScope) {
  const language=getAppLanguage(panel.ownerDocument);
  function local(node,key,params){
    const token='payrollApproval.'+key;
    const defaultTranslate=(full,value)=>translateAppText('uk',full,value);
    if(language)language.setText(node,token,params);
    else node.textContent=defaultTranslate(token,typeof params==='function'?params(defaultTranslate):params);
    return node;
  }
  const plain=(node,value)=>language?language.setPlainText(node,value):(node.textContent=value);
  const rosterForm = panel.querySelector('form');
  const status = panel.querySelector(':scope > [role=status]');
  const rows = panel.querySelector('[data-payroll-review-rows]');
  let revision = 0;
  let busy = false;
  let sheetScope = null;
  let loadingScope = null;

  const params = scope => ({ p_project_id: scope.project, p_week_start: scope.week });
  const current = scope => {
    const now = getScope();
    return now.active && now.actor === scope.actor && now.project === scope.project && now.week === scope.week;
  };

  const journal = mountPayrollCorrectionJournal(supabase, panel, current);

  function reset() {
    revision++;
    busy = false;
    sheetScope = null;
    loadingScope = null;
    journal.reset();
    panel.open = false;
    rosterForm.hidden = true;
    rosterForm.elements.member.replaceChildren();
    rows.replaceChildren();
    plain(status,'');
  }

  async function load() {
    const scope = getScope();
    if (busy || !scope.active || !scope.project || !scope.week) return;
    const generation = ++revision;
    loadingScope = scope;
    sheetScope = null;
    journal.reset();
    rosterForm.hidden = true;
    rows.replaceChildren();
    local(status,'loading');
    try {
      const { data, error } = await supabase.rpc('sbuild_payroll_review_sheet', params(scope));
      if (generation !== revision || !current(scope)) return;
      if (error || !data) {
        local(status,'unavailable');
        return;
      }
      if (data.duty === 'director') {
        const roster = await supabase.rpc('sbuild_payroll_project_roster', { p_project_id: scope.project });
        if (generation !== revision || !current(scope)) return;
        rosterForm.elements.member.replaceChildren(local(new Option('',''),'chooseMember'),
          ...(roster.data??[]).map(person=>person.duty
            ?local(new Option('',person.user_id),person.duty==='accountant'?'rosterAccountant':'rosterApprover',{name:person.full_name})
            :new Option(person.full_name,person.user_id)));
        rosterForm.hidden = !!roster.error;
      }
      sheetScope = scope;
      journal.enable(scope);
      rows.replaceChildren(...data.items.map(item => render(item, data.duty)));
      data.items.length?plain(status,''):local(status,'empty');
    } catch {
      if (generation === revision && current(scope)) local(status,'loadError');
    } finally {
      if (generation === revision) loadingScope = null;
    }
  }

  async function save(operation, payload, scope) {
    if (busy || !current(scope)) return;
    const generation = revision;
    busy = true;
    try {
      const { error } = await supabase.rpc(operation, payload);
      if (generation !== revision || !current(scope)) return;
      if (error) {
        local(status,'notConfirmed');
        return;
      }
    } catch {
      if (generation === revision && current(scope)) local(status,'actionError');
      return;
    } finally {
      if (generation === revision) busy = false;
    }
    await load();
  }

  function render(item, duty) {
    const section = document.createElement('article');
    const heading = document.createElement('strong');
    const priced = item.missing_rate_count===0 || item.missing_rate_count==='0';
    const amount = item.earned_amount!=null && Number.isFinite(Number(item.earned_amount));
    local(heading,'row',t=>({name:item.full_name,message:priced && amount ? money.format(item.earned_amount) : '—',
      role:t('payrollApproval.'+(states.has(item.state)?'state.'+item.state:'unknown'))}));
    section.append(heading);
    const decisions = [];
    const payable = Number(item.earned_amount);
    const complete = priced && amount && payable>0;
    const changed = ['reviewed', 'approved'].includes(item.state)
      && item.reviewed_amount != null && Number(item.reviewed_amount) !== payable;
    if (duty === 'accountant' && (['pending', 'returned'].includes(item.state) || changed)
      && complete) {
      decisions.push(['account_review', changed?'recheck':'accountReview']);
    }
    if (['director', 'approver'].includes(duty) && ['reviewed', 'approved'].includes(item.state)
      && item.reviewed_by !== sheetScope.actor && item.worker_id !== sheetScope.actor) {
      if (complete && item.reviewed_amount!=null && !changed && item.state === 'reviewed') decisions.push(['approve','approve']);
      decisions.push(['return','return']);
    }
    if (!decisions.length) return section;
    const form = document.createElement('form');
    const note = document.createElement('input');
    note.maxLength = 1000;
    note.required = true;
    note.placeholder=translateAppText(language?.language,'payrollApproval.notePlaceholder');
    note.setAttribute('data-i18n-placeholder','payrollApproval.notePlaceholder');
    const caption=document.createElement('label');
    caption.append(local(document.createElement('span'),'note'),note);
    form.append(caption);
    for (const [decision, label] of decisions) {
      const button = document.createElement('button');
      button.value = decision;
      local(button,label);
      form.append(button);
    }
    const scope = sheetScope;
    form.onsubmit = event => {
      event.preventDefault();
      const decision = event.submitter?.value;
      if (!decision) return;
      save('sbuild_review_weekly_payroll', {
        ...params(scope), p_worker_id: item.worker_id, p_expected_revision: item.revision,
        p_decision: decision, p_note: note.value.trim() || null,
      }, scope);
    };
    section.append(form);
    return section;
  }

  rosterForm.onsubmit = event => {
    event.preventDefault();
    const scope = sheetScope;
    if (!scope) return;
    save('sbuild_set_payroll_project_access', {
      p_project_id: scope.project, p_user_id: rosterForm.elements.member.value,
      p_duty: rosterForm.elements.duty.value || null,
    }, scope);
  };
  function refreshIfOpen() {
    if (!panel.open) return;
    // The parent may emit a delayed refresh for the same selection. Do not close
    // an open corrections journal or discard its input for that duplicate event.
    if ((loadingScope && current(loadingScope)) || (sheetScope && current(sheetScope))) return;
    const scope = getScope();
    if (!scope.active || !scope.week) { reset(); return; }
    if (!scope.project) {
      // Keep the user's open panel while the first project list is loading.
      // If a prior scope is gone, discard its private rows as before.
      if (sheetScope || loadingScope) reset();
      return;
    }
    load();
  }
  panel.ontoggle = refreshIfOpen;
  panel.querySelector('[data-payroll-review-refresh]').onclick = load;
  return { reset, refreshIfOpen };
}
