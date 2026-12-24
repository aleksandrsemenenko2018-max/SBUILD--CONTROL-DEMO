import { localizedUi } from './app-language.js';

export function mountProjectLifecycle(card, project, { change, refresh, isCurrent }) {
  if (!['active', 'completed'].includes(project.status)) return;
  const ui = localizedUi(card.ownerDocument, 'projectLifecycle');
  const completing = project.status === 'active';
  const next = completing ? 'completed' : 'active';
  const button = card.ownerDocument.createElement('button');
  button.type = 'button';
  ui.text(button, completing ? 'complete' : 'reactivate');
  const feedback = card.ownerDocument.createElement('p');
  feedback.setAttribute('role', 'status');
  const reload = card.ownerDocument.createElement('button');
  reload.type = 'button';
  ui.text(reload, 'refresh');
  reload.hidden = true;
  card.append(button, feedback, reload);

  async function refreshConfirmed() {
    if (!isCurrent() || !button.isConnected || reload.disabled) return;
    reload.disabled = true;
    reload.hidden = true;
    ui.text(feedback, 'refreshing');
    try { await refresh(); }
    catch { /* The write is already confirmed. Only the read may be retried. */ }
    finally {
      if (isCurrent() && button.isConnected) {
        ui.text(feedback, 'refreshFailed');
        reload.hidden = false;
        reload.disabled = false;
      }
    }
  }

  reload.onclick = refreshConfirmed;
  button.onclick = async () => {
    if (button.disabled || !isCurrent()) return;
    const message = ui.translate(completing ? 'confirmComplete' : 'confirmReactivate');
    if (!card.ownerDocument.defaultView.confirm(message)) return;
    button.disabled = true;
    try {
      await change({ p_project_id: project.id, p_expected: project.status, p_next: next });
    } catch {
      if (isCurrent() && button.isConnected) {
        ui.text(feedback, 'changeUnconfirmed');
        button.disabled = false;
      }
      return;
    }
    await refreshConfirmed();
  };
}
