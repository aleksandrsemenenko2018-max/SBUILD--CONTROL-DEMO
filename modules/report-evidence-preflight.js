const evidenceLabels = {
  has_linked_checklist: 'Пов’язаний чекліст',
  linked_checklists_approved: 'Усі пов’язані чеклісти погоджено',
  has_registered_work_photo: 'Є зареєстроване фото',
  has_unresolved_linked_defect: 'Є невиправлений пов’язаний дефект',
};

export function mountReportEvidencePreflight(sb, parent, report, canRead) {
  const panel = document.createElement('details');
  const title = document.createElement('summary');
  title.textContent = 'Комплектність доказів';
  const result = document.createElement('div');
  result.setAttribute('role', 'status');
  panel.append(title, result);
  parent.append(panel);
  let request = 0;
  panel.addEventListener('toggle', async () => {
    const current = ++request;
    result.replaceChildren();
    if (!panel.open || !canRead()) return;
    result.textContent = 'Завантаження…';
    try {
      const { data, error } = await sb.rpc('sbuild_report_evidence_preflight', {
        p_project_id: report.project_id,
        p_report_id: report.id,
      });
      if (current !== request || !panel.open || !canRead()) return;
      const facts = Array.isArray(data) && data.length === 1 ? data[0] : null;
      const entries = Object.entries(evidenceLabels);
      if (error || !facts || entries.some(([key]) => typeof facts[key] !== 'boolean') ||
          (facts.linked_checklists_approved && !facts.has_linked_checklist)) {
        result.textContent = 'Комплектність доказів недоступна. Закрийте й відкрийте розділ, щоб повторити перевірку.';
        return;
      }
      const list = document.createElement('ul');
      for (const [key, label] of entries) {
        const item = document.createElement('li');
        item.textContent = `${label} — ${facts[key] ? 'так' : 'ні'}`;
        list.append(item);
      }
      result.replaceChildren(list);
    } catch {
      if (current === request && panel.open && canRead()) {
        result.textContent = 'Комплектність доказів недоступна. Закрийте й відкрийте розділ, щоб повторити перевірку.';
      }
    }
  });
}
