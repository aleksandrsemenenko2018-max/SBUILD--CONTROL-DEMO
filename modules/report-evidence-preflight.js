import { localizedUi } from './app-language.js';

const evidenceLabels = {
  has_linked_checklist: 'checklist',
  linked_checklists_approved: 'approved',
  has_registered_work_photo: 'photo',
  has_unresolved_linked_defect: 'defect',
};

export function mountReportEvidencePreflight(sb, parent, report, canRead) {
  const ui = localizedUi(parent.ownerDocument ?? document, 'reportEvidence');
  const panel = document.createElement('details');
  const title = document.createElement('summary');
  ui.text(title, 'heading');
  const result = document.createElement('div');
  result.setAttribute('role', 'status');
  panel.append(title, result);
  parent.append(panel);
  let request = 0;
  panel.addEventListener('toggle', async () => {
    const current = ++request;
    result.replaceChildren();
    ui.clear(result);
    if (!panel.open || !canRead()) return;
    ui.text(result, 'loading');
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
        ui.text(result, 'unavailable');
        return;
      }
      const list = document.createElement('ul');
      for (const [key, label] of entries) {
        const item = document.createElement('li');
        ui.text(item, 'line', translate => ({ name:translate('reportEvidence.'+label),
          message:translate('reportEvidence.'+(facts[key] ? 'yes' : 'no')) }));
        list.append(item);
      }
      ui.clear(result);
      result.replaceChildren(list);
    } catch {
      if (current === request && panel.open && canRead()) {
        ui.text(result, 'unavailable');
      }
    }
  });
}
