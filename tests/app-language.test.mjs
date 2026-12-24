import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appLanguageKeys, appLanguageOptions, appLanguageStorageKey,
  getAppLanguage, localizedUi, mountAppLanguage, translateAppText } from '../modules/app-language.js';

import { mountProjectMembershipRevocation } from '../modules/project-membership-revocation.js';

function element(markers = {}, options = {}) {
  const attributes = new Map(Object.entries(markers));
  return {
    childElementCount: 0,
    textContent: 'unchanged',
    getAttribute: name => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: name => attributes.delete(name),
    matches: selector => selector === 'select[data-app-language]' && attributes.has('data-app-language'),
    ...options,
  };
}

function documentFixture(elements, getStorage) {
  const listeners = new Map();
  const document = {
    documentElement: { lang: '' },
    defaultView: { get localStorage() { return getStorage(); } },
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: name => listeners.delete(name),
    querySelectorAll(selector) {
      if (selector === 'select[data-app-language]') return elements.filter(item => item.matches(selector));
      return elements.filter(item => item.getAttribute(selector.slice(1, -1)) !== null);
    },
  };
  return { document, change: target => listeners.get('change')?.({ target }) };
}

test('every semantic UI key has Ukrainian, Russian and English text', () => {
  const languages = appLanguageOptions.map(option => option.code);
  assert.deepEqual(languages, ['uk', 'ru', 'en']);
  for (const key of appLanguageKeys) {
    for (const language of languages) {
      const message = translateAppText(language, key, {
        name: '<b>', role: 'QA', count: 0, message: 'test', start: '01.02.2026', end: '02.02.2026',
        date: '02.02.2026', quantity: '7.5', unit: 'м²',
        description: 'QA report', outcome: 'Approved', approved: 1, total: 2, limit: 25, project: 'QA project',
        page: 1, pages: 2, priority: 'Urgent', state: 'Planned', skipped: '',
        kind: 'Drying', duration: 600, reference: 'QA source', time: '11:00:00', x: 24, y: 65,
      });
      assert.match(message, /\S/);
      assert.doesNotMatch(message, /\{[a-z]+\}/i, key+' ('+language+')');
    }
  }
  assert.equal(translateAppText('zz', 'nav.home'), 'Головна');
  assert.equal(translateAppText('en', 'unknown'), undefined);
  assert.equal(translateAppText('en', 'toString'), undefined);
  assert.equal(translateAppText('en', 'dashboard.greeting', { name: '<b>QA</b>' }), 'Welcome, <b>QA</b>!');
});

test('language changes repaint marked UI and accessibility attributes without modifying controls or unmarked content', () => {
  const saved = new Map([['sample-unrelated-key', 'untouched']]);
  const storage = {
    getItem: key => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
  };
  const nav = element({ 'data-i18n': 'nav.home' });
  const unknown = element({ 'data-i18n': 'unknown' });
  const wrapper = element({ 'data-i18n': 'nav.reports' }, { childElementCount: 1, textContent: 'keep icon and label' });
  const button = element({ 'data-i18n-label': 'nav.myProfile', 'data-i18n-title': 'nav.myProfile' });
  const select = element({ 'data-app-language': '' }, { value: '' });
  const password = element({ 'data-i18n-placeholder': 'auth.password' }, { value: 'synthetic-test-value' });
  const content = element({}, { textContent: 'Синтетичний об’єкт' });
  const { document, change } = documentFixture([nav, unknown, wrapper, button, select, password, content]);
  const i18n = mountAppLanguage({ document, storage });
  assert.equal(getAppLanguage(document), i18n);
  assert.equal(document.documentElement.lang, 'uk');
  assert.equal(select.value, 'uk');
  assert.equal(nav.textContent, 'Головна');

  select.value = 'en';
  change(select);
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(nav.textContent, 'Home');
  assert.equal(button.getAttribute('aria-label'), 'My profile');
  assert.equal(button.getAttribute('title'), 'My profile');
  assert.equal(password.getAttribute('placeholder'), 'Password');
  assert.equal(password.value, 'synthetic-test-value');
  assert.equal(wrapper.textContent, 'keep icon and label');
  assert.equal(unknown.textContent, 'unchanged');
  assert.equal(content.textContent, 'Синтетичний об’єкт');
  assert.deepEqual([...saved], [['sample-unrelated-key', 'untouched'], [appLanguageStorageKey, 'en']]);

  const session = mountAppLanguage({ document: documentFixture([]).document, storage });
  assert.equal(session.language, 'en');
  assert.equal(i18n.setLanguage('ru'), true);
  assert.equal(nav.textContent, 'Главная');
  assert.equal(i18n.setLanguage('es'), false);
  assert.equal(document.documentElement.lang, 'ru');
  i18n.destroy();
  assert.equal(getAppLanguage(document), undefined);
  select.value = 'en';
  change(select);
  assert.equal(document.documentElement.lang, 'ru');
});

test('dynamic role and status bindings update without persistent account data, even when storage is blocked', () => {
  const identity = element();
  const status = element();
  const { document } = documentFixture([identity, status], () => { throw new Error('Storage forbidden'); });
  const i18n = mountAppLanguage({ document });
  const name = '<img src=x>';
  assert.equal(i18n.setText(identity, 'account.identity', t => ({ name, role: t('account.role.worker') })), true);
  assert.equal(i18n.setText(status, 'dashboard.pendingReports', { count: 3 }), true);
  assert.equal(identity.textContent, name + ' · Працівник');
  assert.equal(i18n.setLanguage('en'), true);
  assert.equal(identity.textContent, name + ' · Worker');
  assert.equal(status.textContent, 'Reports awaiting approval: 3');
  i18n.setPlainText(status, 'Untranslated external detail');
  i18n.setLanguage('ru');
  assert.equal(status.textContent, 'Untranslated external detail');
  assert.equal(status.getAttribute('data-i18n'), null);
  i18n.destroy();
});

test('approval and extra work labels use the shared language switch', () => {
  const route = element({ 'data-i18n': 'approvalControl.route' });
  const confirm = element({ 'data-i18n': 'extraWork.submit' });
  const content = element({}, { textContent: 'Пропозиція QA', value: 'Пропозиція QA' });
  const { document } = documentFixture([route,confirm,content]);
  const i18n = mountAppLanguage({document});
  i18n.setLanguage('en');
  assert.equal(route.textContent, 'Approval route for new reports');
  assert.equal(confirm.textContent, 'Submit additional work');
  i18n.setLanguage('ru');
  assert.equal(confirm.textContent, 'Подать дополнительные работы');
  assert.equal(content.value, 'Пропозиція QA');
  i18n.destroy();
});

test('customer progress heading and archive caption repaint together without changing the date', () => {
  const heading = element();
  const caption = element();
  const { document } = documentFixture([heading, caption]);
  const i18n = mountAppLanguage({ document });
  const ui = localizedUi(document, 'customer');
  ui.text(heading, 'publishedProgress');
  ui.text(caption, 'hiddenWorkCaption', { date: '2026-11-15' });
  for (const [language, title, label] of [
    ['uk', 'Хід робіт за доступними звітами', 'Прихована робота'],
    ['ru', 'Ход работ по доступным отчётам', 'Скрытая работа'],
    ['en', 'Work progress from available reports', 'Concealed work'],
  ]) {
    i18n.setLanguage(language);
    assert.equal(heading.textContent, title);
    assert.equal(caption.textContent, label + ' · 2026-11-15');
  }
  i18n.destroy();
});

test('report issue draft labels switch together without clearing the unsent title or description', () => {
  const markup = readFileSync(new URL('../app.html', import.meta.url), 'utf8')
    .match(/<fieldset id="reportDraftIssueFields"[^>]*>.*?<\/fieldset>/s)[0];
  const labels = [...markup.matchAll(/data-i18n="(reportEditor\.issue\w+)"/g)].map(match => element({'data-i18n':match[1]}));
  assert.equal(labels.length, 4);
  const title = element({}, {value:'Назва від працівника'});
  const description = element({}, {value:'Незбережений опис'});
  const { document } = documentFixture([...labels,title,description]);
  const i18n = mountAppLanguage({document});
  for (const [locale, expected] of [["uk",["Проблема для виконроба після подання звіту","Назва проблеми у звіті","Опис проблеми у звіті","До надсилання ці поля є частиною чернетки й не показуються керівнику."]],["ru",["Проблема для прораба после отправки отчёта","Название проблемы в отчёте","Описание проблемы в отчёте","До отправки эти поля остаются частью черновика и не видны руководителю."]],["en",["Issue for the foreman after report submission","Issue title in report","Issue description in report","Until you submit, these fields stay in the draft and are not visible to the manager."]]]) {
    i18n.setLanguage(locale);
    assert.deepEqual(labels.map(node=>node.textContent),expected);
    assert.deepEqual([title.value,description.value],['Назва від працівника','Незбережений опис']);
  }
  i18n.destroy();
});


test('report replacement asks in the active language before a populated draft can be replaced', () => {
  const markup = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
  const source = markup.match(/^function canReplaceReportFields\(form\)\{.*?^\}/ms)?.[0];
  assert.ok(source);
  const applyFlows = markup.match(/^const reportVoice=mountDictatedWorkPreview\(\{.*?^function canReplaceReportFields/ms)?.[0]
    .replace(/\nfunction canReplaceReportFields$/, '');
  assert.ok(applyFlows);
  const { document } = documentFixture([]);
  const i18n = mountAppLanguage({ document });
  const values = new Map([['description', ['Незбережений звіт']], ['quantity', ['7,5']]]);
  const formData = class { constructor(form) { this.form = form; } getAll(key) { return this.form.get(key) ?? []; } };
  const prompts = [];
  let response = false;
  const window = { confirm: message => { prompts.push(message); return response; } };
  const scope = { actor: 'worker', projectId: 'site', zoneId: 'room' };
  let replacements = 0;
  const controls = id => id === 'reportForm' ? values : { value: 'room', addEventListener() {} };
  const { check, reportVoice, workCatalog } = new Function(
    'FormData', 'window', 'i18n', '$', 'maxReportMeasures', 'getReportSubmissionScope',
    'reportVoiceZones', 'reportEstimateLink', 'fillNewReportFields',
    'mountDictatedWorkPreview', 'mountWorkCatalog',
    source + '\n' + applyFlows + '\nreturn { check: canReplaceReportFields, reportVoice, workCatalog };'
  )(formData, window, i18n, controls, 30, () => scope,
    [{ id: 'room', project_id: 'site' }], { dataForChoice: () => null }, () => { replacements++; },
    options => options, options => options);
  for (const [locale, expected] of [
    ['uk', 'Замінити дані поточного звіту? Збережену чернетку можна відновити окремо.'],
    ['ru', 'Заменить данные текущего отчёта? Сохранённый черновик можно восстановить отдельно.'],
    ['en', 'Replace the current report data? You can restore a saved draft separately.'],
  ]) {
    i18n.setLanguage(locale);
    assert.equal(reportVoice.onApply({ ...scope, rows: [{ description: 'Диктування', quantity: 3, unit: 'м²' }] }), false);
    assert.equal(prompts.pop(), expected);
    assert.equal(workCatalog.onApply({ ...scope, description: 'Каталог', quantity: 3, unit: 'м²' }), false);
    assert.equal(prompts.pop(), expected);
    assert.equal(replacements, 0);
    assert.deepEqual([...values.values()], [['Незбережений звіт'], ['7,5']]);
  }
  assert.equal(check(new Map()), true);
  assert.equal(prompts.length, 0);
  response = true;
  assert.equal(check(values), true);
  assert.equal(prompts.length, 1);
  i18n.destroy();
});


test('PDF page and reopen controls switch language without changing the chosen page', () => {
  const markup=readFileSync(new URL('../app.html', import.meta.url),'utf8');
  const output=markup.match(/<label>(?:(?!<\/label>).)*<input id="page"[^>]*><\/label><button id="openPdf"[^>]*>[^<]*<\/button><button id="openPdfNative"[^>]*>[^<]*<\/button>/s)?.[0];
  assert.ok(output);
  const markers=[...output.matchAll(/data-i18n="(pdfPreview\.[a-zA-Z]+)"/g)];
  const labels=markers.map(m=>element({'data-i18n':m[1]}));
  assert.equal(labels.length,3);
  const page=element({}, {value:'7'}), {document}=documentFixture([...labels,page]);
  const i18n=mountAppLanguage({document});
  for (const [locale,names] of [
    ['uk',['Номер сторінки','Відкрити сторінку','Відкрити PDF в окремому вікні']],
    ['ru',['Номер страницы','Открыть страницу','Открыть PDF в отдельном окне']],
    ['en',['Page number','Open page','Open PDF in a separate window']],
  ]) {
    i18n.setLanguage(locale);
    assert.deepEqual(labels.map(node=>node.textContent),names);
    assert.equal(page.value,'7');
  }
  i18n.destroy();
});


test('mixed estimate import announces the full rejected count and the same line numbers in all languages',()=>{
  const source=readFileSync(new URL('../modules/pdf-estimate-ui.js', import.meta.url),'utf8');
  const handler=source.match(/^csvImport\.addEventListener\('click'.*?(?=^function disposePdfRead)/ms)?.[0];
  const output=handler?.match(/^    drawRows\(\);\n([^\r]+?statusUi\(\)\.text\(status,'imported',.*?)(?=^  \} catch \(error\))/ms)?.[1];
  assert.ok(output);
  const status=element({}, {role:'status'});
  const {document}=documentFixture([status]);
  const language=mountAppLanguage({document});
  const issues=Array.from({length:14},(_,index)=>index+2);
  const imported={rows:[{label:'Valid',quantity:12}],issues};
  new Function('status','statusUi','imported',output)(status,()=>localizedUi(document,'estimateAnalysis'),imported);
  for(const [locale,accepted,skipped] of [
    ['uk','Імпортовано позицій: 1','Пропущено записів: 14 (№ '],
    ['ru','Импортировано позиций: 1','Пропущено записей: 14 (№ '],
    ['en','Imported lines: 1','Skipped records: 14 (Nos. '],
  ]){
    language.setLanguage(locale);
    assert.ok(status.textContent.startsWith(accepted));
    assert.ok(status.textContent.endsWith(skipped+issues.slice(0,12).join(', ')+').'));
    assert.equal(status.role,'status');
  }
  assert.deepEqual(imported.rows,[{label:'Valid',quantity:12}]);
  assert.deepEqual(imported.issues,Array.from({length:14},(_,index)=>index+2));
  language.destroy();
});

test('pending and unavailable participant list follows the language without losing selection', async () => {
  const status = element();
  const { document } = documentFixture([status], () => null);
  const i18n = mountAppLanguage({ document, storage: null });
  const option = globalThis.Option;
  globalThis.Option = class { constructor(text, value) { Object.assign(this, element({}, { text, textContent: text, value })); } };
  try {
    const project = { value: '', replaceChildren() {} };
    const member = { replaceChildren() {}, add() {} };
    const button = {};
    const form = { elements: { project, member, reason: { value: '' } }, reset() {}, querySelector: () => button };
    const panel = { ownerDocument: document, open: false, querySelector: selector => selector === 'form' ? form : status };
    let resolve;
    let calls = 0;
    const sb = { rpc(name, params) {
      assert.equal(name, 'sbuild_project_revocation_candidates');
      assert.equal(params.p_project_id, 'sample-project');
      calls++;
      return new Promise(done => { resolve = done; });
    }};
    const scope = { actor: 'sample-owner', projects: [{ id: 'sample-project', name: 'QA' }] };
    const roster = mountProjectMembershipRevocation(sb, panel, () => scope);
    await roster.sync();
    panel.open = true;
    project.value = 'sample-project';
    const loading = roster.sync();
    assert.equal(status.textContent, 'Завантажуємо учасників…');
    i18n.setLanguage('en');
    assert.equal(status.textContent, 'Loading participants…');
    i18n.setLanguage('ru');
    assert.equal(status.textContent, 'Загружаем участников…');
    assert.equal(project.value, 'sample-project');
    assert.equal(calls, 1);
    resolve({ data: [{ full_name: 'QA member', member_id: 'sample-member' }] });
    await loading;
    i18n.setLanguage('en');
    assert.equal(status.textContent, '');
    assert.equal(calls, 1);
    const unavailable = roster.sync();
    resolve({ error: Error('synthetic roster unavailable') });
    await unavailable;
    assert.equal(status.textContent, 'Could not load participants.');
    i18n.setLanguage('ru');
    assert.equal(status.textContent, 'Не удалось загрузить участников.');
    i18n.setLanguage('uk');
    assert.equal(status.textContent, 'Не вдалося завантажити учасників.');
    assert.equal(project.value, 'sample-project');
    assert.equal(calls, 2);
  } finally {
    if (option === undefined) delete globalThis.Option;
    else globalThis.Option = option;
  }
});
