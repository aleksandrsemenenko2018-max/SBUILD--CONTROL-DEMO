import { checkMaterialPair, materialReference } from './material-reference.js';
import { httpsUrl } from './upload-safety.js';
import { manufacturerDocumentationForQuery } from './manufacturer-documentation-directory.js';
import { localizedUi } from './app-language.js';

const finance = /(?:^|[^\p{L}\p{N}])(?:ціна|ціни|ціну|цен\p{L}*|вартіст\p{L}*|стоимост\p{L}*|зарплат\p{L}*|заробітк\p{L}*|оплат\p{L}*|виплат\p{L}*|выплат\p{L}*|борг\p{L}*|долг\p{L}*|прибут\p{L}*|прибыл\p{L}*|марж\p{L}*|бюджет\p{L}*|кошторис\p{L}*|смет(?:а|ы|е|у|ой|ный|ная|ные|ных)|розцін\p{L}*|расцен\p{L}*|скільки\s+коштує|сколько\s+стоит|аванс\p{L}*|ставк\p{L}*|рахунк\p{L}*|грош\p{L}*|грн|uah|usd|eur|pln|price\p{L}*|cost\p{L}*|profit\p{L}*|salary|wages?|payment\p{L}*|payout\p{L}*|payroll|down\s+payment|budget\p{L}*|invoice\p{L}*|estimate\s+total)(?=[^\p{L}\p{N}]|$)|[€$₴]/iu;
const compatibility = /сумісн|совместим|compatib/iu;
// Extra material, substrate, or work conditions are not covered by a documented pair.
const pairQuestionWord = /^(?:чи|сумісн(?:і|ий|а|е|ість)|і|й|та|з|із|зі|совместим(?:ы|ый|ая|ое|ость)|ли|и|с|со|is|are|compatible|compatibility|and|with)$/u;

const sourceQuestion = /^(?:(?:як|как) (?:можна |можно )?(?:застосувати|використати|використовувати|применять|применить|использовать)|how to (?:apply|use)|(?:технічний лист|технический лист|technical data sheet|technical sheet)(?: для| for)?)?$/u;

function words(text) {
  return text.normalize('NFKC').toLocaleLowerCase('uk').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const productNames = materialReference.map(product => ({
  product,
  aliases: [...new Set([words(product.name), words(product.id), words(product.id.replace(/([a-z])(\d)/g, '$1 $2')),
    words(product.name.split(' ')[0] + ' ' + product.id),
    words(product.name.split(' ')[0] + ' ' + product.id.replace(/([a-z])(\d)/g, '$1 $2'))])],
}));

export function localConstructionAnswer(query) {
  const text = query.trim().normalize('NFKC');
  if (finance.test(text)) return { kind: 'blocked' };
  const key = ' ' + words(text) + ' ';
  // This lighter product is not covered by the standard MPI 25 profile.
  if (/\bmpi ?25 ?[lл](?=\s)/iu.test(key)) return { kind: 'unknown' };
  const products = productNames.filter(({ aliases }) => aliases.some(alias => key.includes(' ' + alias + ' ')))
    .map(({ product }) => product);
  if (compatibility.test(text) && products.length === 2) {
    let remainder = key;
    for (const { product, aliases } of productNames) {
      if (!products.includes(product)) continue;
      const alias = [...aliases].sort((left, right) => right.length - left.length)
        .find(value => remainder.includes(' ' + value + ' '));
      if (!alias) return { kind: 'unknown' };
      remainder = remainder.replace(' ' + alias + ' ', ' ');
    }
    if (!remainder.trim().split(/\s+/u).filter(Boolean).every(word => pairQuestionWord.test(word))) {
      return { kind: 'unknown' };
    }
    const pair = checkMaterialPair(products[0].id, products[1].id);
    return pair.state === 'documented' ? { kind: 'source', text: pair.text, href: pair.source } : { kind: 'unknown' };
  }
  if (!compatibility.test(text)) {
    const exact = productNames.filter(({ aliases }) => aliases.some(alias => {
      const suffix = ' ' + alias + ' ';
      return key.endsWith(suffix) && sourceQuestion.test(key.slice(0, -suffix.length).trim());
    }));
    if (exact.length !== 1) {
      if (products.length === 0) {
        const request = words(text).match(/^(?:технічний лист|технический лист|technical data sheet|technical sheet)(?: для| for)?\s+(\S+)\s+(\S(?:.*\S)?)$/u);
        if (request) {
          const first = manufacturerDocumentationForQuery(request[1]);
          const portal = manufacturerDocumentationForQuery(text);
          if (first && portal && first.url === portal.url && !manufacturerDocumentationForQuery(request[2])) {
            return { kind: 'portal', text: 'Точний продукт не підтверджено в локальному довіднику. Офіційний каталог виробника; це не перевірений технічний лист.', href: portal.url };
          }
        }
      }
      return { kind: 'unknown' };
    }
    const [{ product }] = exact;
    return { kind: 'source', text: product.name + ' · ' + product.note, href: product.technicalSheet ?? product.source };
  }
  return { kind: 'unknown' };
}

export function mountLocalConstructionHelper(db, panel, getScope, setRoleCue = () => {}) {
  const form = panel.querySelector('form');
  const question = form.elements.question;
  const answer = panel.querySelector('[data-helper-answer]');
  const ui = localizedUi(answer.ownerDocument, 'constructionHelper');
  const ownerLog = panel.querySelector('[data-helper-owner-log]');
  const recent = ownerLog.querySelector('ol');
  const logStatus = ownerLog.querySelector('[role=status]');
  let scope;
  let revision = 0;
  let auditRequest = 0;

  function reset() {
    revision++;
    auditRequest++;
    scope = undefined;
    panel.hidden = true;
    setRoleCue(null);
    panel.open = false;
    ownerLog.open = false;
    question.value = '';
    answer.replaceChildren();
    recent.replaceChildren();
    logStatus.textContent = '';
  }

  function sync() {
    const next = getScope();
    if (next?.actor !== scope?.actor || next?.project !== scope?.project || next?.owner !== scope?.owner) reset();
    scope = next;
    panel.hidden = !scope;
    ownerLog.hidden = !scope?.owner;
    const role = scope?.role;
    setRoleCue(role === 'worker' ? 'worker' :
      ['foreman', 'brigadier'].includes(role) ? 'foreman' :
      ['owner', 'technical_director', 'commercial_director'].includes(role) ? 'director' : null);
  }

  function current(ticket) {
    const live = getScope();
    return ticket === revision && panel.open && scope && live?.actor === scope.actor &&
      live.project === scope.project && live.owner === scope.owner;
  }

  async function loadLog() {
    const ticket = revision;
    const attempt = ++auditRequest;
    const valid = () => current(ticket) && ownerLog.open && attempt === auditRequest;
    if (!scope?.owner || !valid()) return;
    const project = scope.project;
    logStatus.textContent = 'Завантажуємо записи…';
    recent.replaceChildren();
    try {
      const { data, error } = await db.rpc('sbuild_owner_financial_question_blocks', { p_project_id: project }, { get: true });
      if (!valid()) return;
      if (error || !Array.isArray(data) || data.some(row => row.project_id !== project)) throw new Error();
      for (const row of data) {
        const entry = recent.ownerDocument.createElement('li');
        const time = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Kyiv' })
          .format(new Date(row.event_minute));
        entry.textContent = time + ' · Фінансове запитання заблоковано';
        recent.append(entry);
      }
      logStatus.textContent = data.length ? '' : 'Записів немає.';
    } catch {
      if (valid()) logStatus.textContent = 'Не вдалося завантажити записи.';
    }
  }

  question.addEventListener('input', () => { answer.replaceChildren(); });

  form.onsubmit = event => {
    event.preventDefault();
    const ticket = ++revision;
    if (!current(ticket)) return;
    const text = question.value.trim();
    if (!text || text.length > 300) return;
    const result = localConstructionAnswer(text);
    answer.replaceChildren();
    if (result.kind === 'blocked') {
      answer.textContent = 'Фінансові дані доступні у фінансовому кабінеті відповідно до повноважень.';
      question.value = '';
      const project = scope.project;
      void (async () => {
        try {
          const { error } = await db.rpc('sbuild_record_blocked_financial_question', { p_project_id: project });
          if (current(ticket) && scope.owner && ownerLog.open && !error) await loadLog();
        } catch {
          // The refusal still applies when the audit endpoint is unavailable.
        }
      })();
      return;
    }
    if (result.kind === 'unknown') {
      answer.textContent = 'У довіднику немає перевіреної відповіді для цього запиту.';
      return;
    }
    if (result.kind === 'portal') {
      const notice = answer.ownerDocument.createElement('span');
      ui.text(notice, 'portalNotice');
      answer.append(notice);
    } else answer.textContent = result.text;
    const href = httpsUrl(result.href);
    if (href) {
      const link = answer.ownerDocument.createElement('a');
      link.href = href;
      if (result.kind === 'portal') ui.text(link, 'portalLink');
      else link.textContent = 'Джерело';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      answer.append(' ', link);
    }
  };
  panel.ontoggle = () => {
    if (!panel.open) {
      revision++;
      question.value = '';
      answer.replaceChildren();
      ownerLog.open = false;
    }
  };
  ownerLog.ontoggle = () => { if (ownerLog.open) void loadLog(); };
  return { sync, reset };
}
