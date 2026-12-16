export function mountProjectLifecycle(card, project, { change, refresh, isCurrent }) {
  if (!['active', 'completed'].includes(project.status)) return;
  const completing = project.status === 'active';
  const next = completing ? 'completed' : 'active';
  const button = card.ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = completing ? 'Позначити завершеним' : 'Повернути в активні';
  const feedback = card.ownerDocument.createElement('p');
  feedback.setAttribute('role', 'status');
  const reload = card.ownerDocument.createElement('button');
  reload.type = 'button';
  reload.textContent = 'Оновити список об’єктів';
  reload.hidden = true;
  card.append(button, feedback, reload);

  async function refreshConfirmed() {
    if (!isCurrent() || !button.isConnected || reload.disabled) return;
    reload.disabled = true;
    reload.hidden = true;
    feedback.textContent = 'Стан об’єкта змінено. Оновлюємо список…';
    try { await refresh(); }
    catch { /* The write is already confirmed. Only the read may be retried. */ }
    finally {
      if (isCurrent() && button.isConnected) {
        feedback.textContent = 'Стан об’єкта змінено, але список не оновлено.';
        reload.hidden = false;
        reload.disabled = false;
      }
    }
  }

  reload.onclick = refreshConfirmed;
  button.onclick = async () => {
    if (button.disabled || !isCurrent()) return;
    const message = completing ? 'Позначити об’єкт завершеним?' : 'Повернути об’єкт у список активних?';
    if (!card.ownerDocument.defaultView.confirm(message)) return;
    button.disabled = true;
    try {
      await change({ p_project_id: project.id, p_expected: project.status, p_next: next });
    } catch {
      if (isCurrent() && button.isConnected) {
        feedback.textContent = 'Не вдалося підтвердити зміну стану. Оновіть список об’єктів.';
        button.disabled = false;
      }
      return;
    }
    await refreshConfirmed();
  };
}
