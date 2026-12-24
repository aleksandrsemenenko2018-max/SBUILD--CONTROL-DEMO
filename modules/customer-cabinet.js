import { mountCustomerRequests } from "./customer-requests.js";
import { customerHiddenPhotoBlob } from "./customer-hidden-archive.js";
import { appendCustomerRechecks } from "./customer-volume-recheck.js";
import { readClientReportSnapshot, renderClientReport } from './client-report.js';
import { getAppLanguage, localizedUi } from './app-language.js';

const quantityFormats = Object.fromEntries(Object.entries({ uk: 'uk-UA', ru: 'ru-RU', en: 'en-GB' })
  .map(([language, locale]) => [language, new Intl.NumberFormat(locale, { maximumFractionDigits: 6 })]));

function renderPublishedProgress(doc, reports, ui) {
  const section = doc.createElement('section');
  const title = doc.createElement('h3');
  ui.text(title, 'publishedProgress');
  const list = doc.createElement('ol');
  for (const report of reports) {
    const amounts = new Map();
    for (const [, rows] of report.groups) for (const row of rows) {
      if (!/^\d+(?:[.,]\d+)?$/.test(row.quantity) || !row.unit.trim()) continue;
      const quantity = Number(row.quantity.replace(',', '.'));
      const sum = (amounts.get(row.unit) ?? 0) + quantity;
      if (Number.isFinite(sum)) amounts.set(row.unit, sum);
    }
    if (!amounts.size) continue;
    const item = doc.createElement('li');
    ui.text(item, 'publishedProgressRow', () => {
      const format = quantityFormats[getAppLanguage(doc)?.language] ?? quantityFormats.uk;
      return { message: [report.period.start + ' — ' + report.period.end,
        ...Array.from(amounts, ([unit, quantity]) => format.format(quantity) + ' ' + unit)].join(' · ') };
    });
    list.append(item);
  }
  if (!list.childElementCount) return doc.createDocumentFragment();
  section.append(title, list);
  return section;
}

export function mountCustomerCabinet({ db, panel, getActor, getEpoch = () => null, membershipTimeoutMs = 12_000, contentTimeoutMs = 12_000 }) {
  const ui = localizedUi(panel.ownerDocument, 'customer');
  const select = panel.querySelector('select');
  const status = panel.querySelector('[role=status]');
  const result = panel.querySelector('[data-customer-reports]');
  const membershipNotice = panel.ownerDocument.createElement('p');
  membershipNotice.setAttribute('role','status');
  membershipNotice.hidden = true;
  status.after(membershipNotice);
  const archive = panel.querySelector('[data-customer-archive]');
  const archiveList = archive.querySelector('[data-archive-photos]');
  const archiveNotice = panel.ownerDocument.createElement('p');
  archiveNotice.setAttribute('role', 'status');
  archiveNotice.hidden = true;
  archive.before(archiveNotice);
  let requestProjects = new Set();
  let confirmedArchiveProjects = new Set();
  const customerRequests = mountCustomerRequests(db, panel.querySelector('[data-customer-requests]'), () => {
    const actor = getActor();
    return actor && requestProjects.has(select.value) ? { actor, project: select.value, epoch: getEpoch() } : null;
  });
  let urls = [];
  let generation = 0;
  let selectionIntent = null;
  let unattachedRequestDraft;

  function clearArchive() {
    archive.hidden = true;
    archive.open = false;
    archiveList.replaceChildren();
    archiveNotice.hidden = true;
    ui.clear(archiveNotice);
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
  }

  function clearCabinet() {
    generation++;
    selectionIntent = null;
    panel.hidden = true;
    clearArchive();
    select.replaceChildren();
    requestProjects = new Set();
    confirmedArchiveProjects = new Set();
    customerRequests.sync();
    ui.clear(status);
    membershipNotice.hidden = true;
    ui.clear(membershipNotice);
    result.replaceChildren();
  }

  function reset() {
    unattachedRequestDraft = undefined;
    clearCabinet();
  }

  async function loadReports() {
    const actor = getActor();
    const project = select.value;
    customerRequests.sync();
    if (unattachedRequestDraft?.epoch === getEpoch() && customerRequests.restoreUnsentDraft(unattachedRequestDraft)) {
      unattachedRequestDraft = undefined;
    }
    clearArchive();
    const request = ++generation;
    result.replaceChildren();
    ui.clear(status);
    if (!actor || !project) return;
    const current = () => generation === request && getActor() === actor && select.value === project;
    ui.text(status, 'loadingReports');
    void (async () => {
      try {
        const { data, error } = await boundedCustomerRead('sbuild_customer_hidden_work_archive', { p_project_id: project }, contentTimeoutMs);
        if (!current()) return;
        if (error || !Array.isArray(data)) throw new Error();
        if (!data.length) return;
        const images = [];
        for (const row of data) {
          try {
            images.push({ blob: customerHiddenPhotoBlob(row.image_base64), time: row.granted_at });
          } catch {
            // A malformed copy must not hide the other photos returned for this project.
          }
        }
        if (!images.length) throw new Error('No readable archive copies');
        if (images.length !== data.length) {
          archiveNotice.hidden = false;
          ui.text(archiveNotice, 'someArchivePhotosUnavailable');
        }
        for (const { blob, time } of images) {
          const item = panel.ownerDocument.createElement('figure');
          const image = panel.ownerDocument.createElement('img');
          const caption = panel.ownerDocument.createElement('figcaption');
          const date = String(time).slice(0, 10);
          ui.text(caption, 'hiddenWorkCaption', { date });
          const src = URL.createObjectURL(blob);
          urls.push(src);
          image.addEventListener('error', () => {
            if (!current()) return;
            // A valid PNG signature does not guarantee decodable image bytes.
            item.remove();
            URL.revokeObjectURL(src);
            urls = urls.filter(url => url !== src);
            const hasCopies = archiveList.childElementCount !== 0;
            if (!hasCopies) clearArchive();
            archiveNotice.hidden = false;
            ui.text(archiveNotice, hasCopies ? 'someArchivePhotosUnavailable' : 'archiveUnavailable');
          }, { once: true });
          image.loading = 'lazy';
          image.src = src;
          image.alt = 'Прихована робота · ' + date;
          getAppLanguage(panel.ownerDocument)?.setLabel(image, 'customer.hiddenWorkCaption', { date });
          image.style.maxWidth = '100%';
          item.append(image, caption);
          archiveList.append(item);
        }
        archive.hidden = false;
      } catch {
        if (!current()) return;
        clearArchive();
        if (confirmedArchiveProjects.has(project)) {
          archiveNotice.hidden = false;
          ui.text(archiveNotice, 'archiveUnavailable');
        }
      }
    })();
    try {
      const { data, error } = await boundedCustomerRead('sbuild_customer_report_snapshots', { p_project_id: project }, contentTimeoutMs);
      if (!current()) return;
      if (error || !Array.isArray(data)) throw new Error();
      const verifiedReports = [];
      let unavailable = false;
      for (const snapshot of data) {
        let clean;
        try {
          const { week_start, report } = snapshot;
          let knownTotal = 0;
          let unpricedCount = 0;
          for (const [, rows] of report.groups) {
            for (const row of rows) {
              if (row.subtotal === null) unpricedCount++;
              else knownTotal += row.subtotal;
            }
          }
          clean = readClientReportSnapshot({
            project: report.project, period: report.period, groups: report.groups, knownTotal, unpricedCount
          }, week_start);
        } catch {
          unavailable = true;
          continue;
        }
        verifiedReports.push(clean);
        const details = panel.ownerDocument.createElement('details');
        const summary = panel.ownerDocument.createElement('summary');
        summary.textContent = clean.period.start + ' — ' + clean.period.end;
        details.append(summary, renderClientReport(panel.ownerDocument, clean));
        appendCustomerRechecks({ db, container: details, report: clean, project, isCurrent: current });
        result.append(details);
      }
      result.prepend(renderPublishedProgress(panel.ownerDocument, verifiedReports, ui));
      if (unavailable) ui.text(status, verifiedReports.length ? 'someReportsUnavailable' : 'reportsUnavailable');
      else if (!data.length) ui.text(status, 'noReports');
      else ui.clear(status);
    } catch {
      if (current()) {
        result.replaceChildren();
        ui.text(status, 'reportsUnavailable');
      }
    }
  }

  async function boundedCustomerRead(name, fields, timeoutMs) {
    const controller = new AbortController();
    let timer;
    try {
      const query = db.rpc(name, fields, { get: true });
      const response = typeof query?.abortSignal === 'function' ? query.abortSignal(controller.signal) : query;
      return await Promise.race([
        response,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('Customer read timed out'));
          }, timeoutMs);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function open() {
    const actor = getActor();
    const epoch = getEpoch();
    const intent = selectionIntent?.actor === actor ? selectionIntent : { actor, project: '', explicit: false };
    if (!actor || unattachedRequestDraft?.actor !== actor || unattachedRequestDraft?.epoch !== epoch) {
      unattachedRequestDraft = undefined;
    }
    const draft = customerRequests.getUnsentDraft();
    if (draft?.actor === actor && draft?.epoch === epoch) unattachedRequestDraft = draft;
    clearCabinet();
    if (!actor) return;
    selectionIntent = intent;
    const request = generation;
    panel.hidden = false;
    ui.text(status, 'loadingProjects');
    try {
      const results = await Promise.allSettled([
        'sbuild_customer_visible_projects',
        'sbuild_customer_hidden_work_projects',
        'sbuild_customer_request_projects',
      ].map(name => boundedCustomerRead(name, {}, membershipTimeoutMs)));
      if (request !== generation || getActor() !== actor || getEpoch() !== epoch) return;
      const [reportProjects, archiveProjects, requestMemberships] = results.map(result => {
        const response = result.status === 'fulfilled' ? result.value : null;
        return !response?.error && Array.isArray(response?.data) ? response.data : null;
      });
      if (reportProjects === null && archiveProjects === null && requestMemberships === null) throw new Error();
      const incomplete = [reportProjects, archiveProjects, requestMemberships].some(rows => rows === null);
      if (incomplete) {
        membershipNotice.hidden = false;
        ui.text(membershipNotice, 'partialMembership');
      }
      const visible = new Map((reportProjects ?? []).map(row => [row.project_id, row]));
      for (const row of archiveProjects ?? []) {
        visible.set(row.project_id, row);
        confirmedArchiveProjects.add(row.project_id);
      }
      for (const row of requestMemberships ?? []) {
        visible.set(row.project_id, row);
        requestProjects.add(row.project_id);
      }
      if (requestMemberships && unattachedRequestDraft && !requestProjects.has(unattachedRequestDraft.project)) {
        unattachedRequestDraft = undefined;
      }
      const data = [...visible.values()];
      select.replaceChildren(...data.map(row => new Option(row.name, row.project_id)));
      if (intent.project) {
        if (visible.has(intent.project)) select.value = intent.project;
        else { intent.project = ''; intent.explicit = true; }
      }
      if (!data.length) { if (incomplete) ui.clear(status); else ui.text(status, 'noProjects'); return; }
      if (intent.explicit) {
        const placeholder = new Option('', '');
        placeholder.disabled = true;
        ui.text(placeholder, 'chooseProject');
        select.prepend(placeholder);
        select.value = '';
        ui.text(status, 'selectionUnavailable');
        return;
      }
      intent.project = select.value;
      await loadReports();
    } catch {
      if (request === generation && getActor() === actor) ui.text(status, 'projectsUnavailable');
    }
  }

  select.addEventListener('change', () => {
    if (selectionIntent && selectionIntent.actor === getActor() && select.value) {
      selectionIntent.project = select.value;
      selectionIntent.explicit = false;
    }
    if (unattachedRequestDraft && select.value !== unattachedRequestDraft.project) unattachedRequestDraft = undefined;
    void loadReports();
  });
  panel.querySelector('[data-customer-refresh]').addEventListener('click', open);
  return { open, reset };
}
