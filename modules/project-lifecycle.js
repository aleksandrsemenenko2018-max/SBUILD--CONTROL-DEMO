export function mountProjectLifecycle(card, project, { change, refresh, isCurrent }) {
  if (!['active', 'completed'].includes(project.status)) return;
  const completing = project.status === 'active';
  const next = completing ? 'completed' : 'active';
  const button = card.ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = completing ? 'Позначити завершеним' : 'Повернути в активні';
  const feedback = card.ownerDocument.createElement('p');
  feedback.setAttribute('role', 'status');
  card.append(button, feedback);
  button.onclick = async () => {
    if (button.disabled || !isCurrent()) return;
    const message = completing ? 'Позначити об’єкт завершеним?' : 'Повернути об’єкт у список активних?';
    if (!card.ownerDocument.defaultView.confirm(message)) return;
    button.disabled = true;
    try {
      await change({ p_project_id: project.id, p_expected: project.status, p_next: next });
      if (isCurrent()) await refresh();
    } catch {
      if (isCurrent() && card.isConnected) feedback.textContent = 'Не вдалося змінити стан. Оновіть список об’єктів.';
    } finally {
      button.disabled = false;
    }
  };
}
