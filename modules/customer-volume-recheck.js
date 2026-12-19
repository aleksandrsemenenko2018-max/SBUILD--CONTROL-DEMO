import { localizedUi } from './app-language.js';

export function appendCustomerRechecks({ db, container, report, project, isCurrent }) {
  const doc = container.ownerDocument;
  const ui = localizedUi(doc, 'customerRecheck');
  const section = doc.createElement('details');
  const summary = doc.createElement('summary');
  ui.text(summary, 'title');
  section.append(summary);
  for (const [groupIndex, [zone, rows]] of report.groups.entries()) {
    for (const [lineIndex, row] of rows.entries()) {
      const label = doc.createElement('p');
      label.textContent = [zone, row.description, row.quantity + ' ' + row.unit].join(' · ');
      const button = doc.createElement('button');
      button.type = 'button';
      ui.text(button, 'submit');
      const status = doc.createElement('span');
      status.setAttribute('role', 'status');
      let pending = false;
      let submitted = false;
      button.onclick = async () => {
        if (pending || submitted || button.disabled || !isCurrent()) return;
        pending = true;
        if (doc.activeElement === button) button.setAttribute('aria-disabled', 'true');
        else button.disabled = true;
        try {
          const { data, error } = await db.rpc('sbuild_request_customer_volume_recheck', {
            p_project_id: project, p_week_start: report.period.start,
            p_group_number: groupIndex + 1, p_line_number: lineIndex + 1
          });
          if (!isCurrent()) return;
          if (error || data !== true) throw new Error();
          submitted = true;
          ui.text(status, 'submitted');
        } catch {
          if (isCurrent()) ui.text(status, 'notConfirmed');
        } finally {
          pending = false;
          if (isCurrent()) {
            if (submitted && doc.activeElement === button) button.setAttribute('aria-disabled', 'true');
            else {
              button.removeAttribute('aria-disabled');
              button.disabled = submitted;
            }
          }
        }
      };
      label.append(' ', button, ' ', status);
      section.append(label);
    }
  }
  if (section.childElementCount > 1) container.append(section);
}

export function mountCustomerRecheckInbox({ db, panel, getScope }) {
  const ui = localizedUi(panel.ownerDocument, 'customerRecheck');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('[role=status]');
  let revision = 0;
  function reset() {
    revision++;
    panel.open = false;
    list.replaceChildren();
    ui.clear(status);
  }
  panel.addEventListener('toggle', async () => {
    const request = ++revision;
    const scope = getScope();
    list.replaceChildren();
    ui.clear(status);
    if (!panel.open || !scope) return;
    const current = () => {
      const active = getScope();
      return panel.open && request === revision && active?.actor === scope.actor && active.project === scope.project;
    };
    try {
      const { data, error } = await db.rpc('sbuild_customer_volume_rechecks', { p_project_id: scope.project }, { get: true });
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      for (const row of data) {
        const item = panel.ownerDocument.createElement('li');
        const source = row.source_line;
        item.textContent = [row.week_start, source.description, source.quantity + ' ' + source.unit, row.requested_at].join(' · ');
        list.append(item);
      }
      if (!data.length) ui.text(status, 'empty');
    } catch {
      if (current()) ui.text(status, 'unavailable');
    }
  });
  return { reset, sync() { panel.hidden = !getScope(); } };
}
