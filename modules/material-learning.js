import { localizedUi } from './app-language.js';
import { checkMaterialPair, materialReference } from './material-reference.js';

const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('uk')
  .replace(/[’ʼ']/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const index = materialReference.map(product => {
  const { id, name, type, note, consumptionExamples = [] } = product;
  return { product, text: normalize([id, name, type, note, ...consumptionExamples.map(example => example.condition)].join(' ')),
    compactName: normalize(name).replaceAll(' ', '') };
});

export function searchMaterialReference(query) {
  const tokens = normalize(query).split(' ').filter(Boolean);
  return index.filter(({ text, compactName }) =>
    tokens.every(token => text.includes(token) || compactName.includes(token))).map(({ product }) => product);
}

const material = id => materialReference.find(product => product.id === id);

export const materialLessons = [
  {
    id: 'cl51-use',
    title: 'Гідроізоляція під облицювання',
    question: 'Для якого застосування підходить CL 51 за карткою?',
    answers: [
      { id: 'pool', label: 'Для басейну' },
      { id: 'wet-room', label: 'Під облицювання у вологому приміщенні' },
    ],
    correct: 'wet-room',
    evidence: () => ({ state: 'documented', text: material('cl51').note, source: material('cl51').technicalSheet }),
  },
  {
    id: 'documented-pair',
    title: 'Сумісність у межах системи',
    question: 'Яка роль CL 152 у системі CL 51?',
    answers: [
      { id: 'tape', label: 'Стрічка для примикань, кутів і швів' },
      { id: 'primer', label: 'Ґрунтівка для всієї поверхні' },
    ],
    correct: 'tape',
    evidence: () => checkMaterialPair('cl152', 'cl51'),
  },
  {
    id: 'unknown-pair',
    title: 'Перевірка непідтвердженої пари',
    question: 'Що робити, якщо в довіднику немає підтвердження для обраної пари?',
    answers: [
      { id: 'assume', label: 'Вважати матеріали сумісними за схожою назвою' },
      { id: 'verify', label: 'Перевірити технічні листи та застосовність до проєкту' },
    ],
    correct: 'verify',
    evidence: () => checkMaterialPair('rotband', 'cl51'),
  },
];

export function reviewMaterialLesson(id, choice) {
  const lesson = materialLessons.find(candidate => candidate.id === id);
  if (!lesson?.answers.some(answer => answer.id === choice)) return null;
  return { correct: lesson.correct === choice, ...lesson.evidence() };
}

export function mountMaterialLearning(root) {
  const doc = root.ownerDocument;
  const ui = localizedUi(doc,'materialLearning');
  const add = (parent, tag, text = '') => {
    const node = doc.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  const localized = (parent,tag,key,params) => { const node=add(parent,tag); ui.text(node,key,params); return node; };
  const sourceLink = (parent, url, title) => {
    const link = localized(parent, 'a', title);
    link.href = url;
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
  };
  const search = add(root, 'section');
  localized(search, 'h3', 'title');
  const searchLabel = add(search, 'label');
  localized(searchLabel,'span','searchLabel');
  const input = add(searchLabel, 'input');
  input.type = 'search';
  const status = add(search, 'p');
  status.setAttribute('role', 'status');
  const results = add(search, 'ul');
  input.addEventListener('input', renderSearch);

  function renderSearch() {
    const products = searchMaterialReference(input.value);
    results.replaceChildren();
    ui.text(status, products.length ? 'found' : 'empty', {count:products.length});
    for (const product of products) {
      const item = add(results, 'li');
      const details = add(item, 'details');
      add(details, 'summary', product.name + ' · ' + product.type);
      add(details, 'p', product.note);
      sourceLink(details, product.technicalSheet || product.source,
        product.technicalSheet ? 'technicalSheet' : 'manufacturer');
    }
  }
  renderSearch();

  const lessons = add(root, 'section');
  localized(lessons, 'h3', 'lessons');
  for (const lesson of materialLessons) {
    const details = add(lessons, 'details');
    add(details, 'summary', lesson.title);
    const form = add(details, 'form');
    const answers = add(form, 'fieldset');
    add(answers, 'legend', lesson.question);
    for (const answer of lesson.answers) {
      const label = add(answers, 'label');
      const choice = add(label, 'input');
      choice.name = 'answer';
      choice.type = 'radio';
      choice.value = answer.id;
      choice.required = true;
      label.append(answer.label);
    }
    const button = localized(form, 'button', 'check');
    button.type = 'submit';
    const feedback = add(form, 'p');
    feedback.setAttribute('role', 'status');
    form.addEventListener('change', () => { ui.clear(feedback); });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const choice = form.querySelector('input:checked');
      const result = reviewMaterialLesson(lesson.id, choice?.value);
      if (!result) return;
      ui.clear(feedback);
      localized(feedback,'span',result.correct ? 'correct' : 'retry');
      feedback.append(result.text);
      if (result.source) {
        feedback.append(' ');
        sourceLink(feedback, result.source, 'source');
      }
    });
  }
}
