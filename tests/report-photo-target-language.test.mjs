import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAppLanguage } from '../modules/app-language.js';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const fillStart = app.indexOf('const fill=(id,items,placeholder)=>{');
const fillLine = app.indexOf('\n', fillStart);
const helperStart = app.indexOf('const fillPhotoReport=', fillStart);
const helperEnd = helperStart === fillLine + 1 ? app.indexOf('\n};', helperStart) + 3 : fillLine;
const helpers = app.slice(fillStart, helperEnd);
const loadStart = app.indexOf('async function load(){\n closePhotoQuestions();');
const loadEnd = app.indexOf('\nasync function loadPhotos()', loadStart);

test('photo capture report placeholder follows UA/RU/EN without changing the chosen report', async () => {
  class Option {
    constructor(text, value) { Object.assign(this, {textContent: text, value, attrs: new Map()}); }
    setAttribute(key, value) { this.attrs.set(key, value); }
    getAttribute(key) { return this.attrs.get(key); }
    removeAttribute(key) { this.attrs.delete(key); }
  }
  const select = () => ({value: '', options: [],
    replaceChildren() { this.options = []; this.value = ''; },
    add(option) { if (!this.options.length) this.value = option.value; this.options.push(option); }
  });
  const photoProject = select();
  const photoReport = select();
  photoProject.value = 'p1';
  photoReport.value = 'r1';
  const document = {
    documentElement: {}, addEventListener() {},
    querySelectorAll: selector => selector === '[data-i18n]'
      ? photoReport.options.filter(opt => opt.getAttribute('data-i18n')) : []
  };
  const i18n = mountAppLanguage({document});
  i18n.setLanguage('en');
  let reads = 0;
  const context = {
    Option, i18n, reportRequest: 0, reports: [], projects: [{id:'p1',name:'Об’єкт'}],
    user: {id:'actor'}, profile: {active:true,role:'owner'},
    e: id => ({photoProject, photoReport, clientReportCharges: {classList:{toggle(){}}}})[id],
    closePhotoQuestions(){}, clearHiddenPhotoReminders(){}, hideSubjectRules(){},
    clientIsOwner: () => true, customerShare: {},
    customerRecheckInbox: {sync(){}}, customerRequestInbox:{sync(){}}, projectPhotoArchive:{reset(){}},
    clearClientReport(){}, clearClientChargeForm(){}, loadPhotos: async () => {},
    ruleForm:{classList:{add(){}}},
    sb:{from(){ reads++; return {
      select(){return this}, eq(){return this}, order(){return this},
      async limit(){return {data:[{id:'r1',work_date:'2026-10-01',description:'Робота',status:'submitted'}]}}
    }; }}
  };
  const load = runInNewContext(helpers + '\n' + app.slice(loadStart, loadEnd) + '\nload', context);
  await load();
  assert.equal(photoReport.options[0].textContent, 'Select work');
  assert.equal(photoReport.value, 'r1');
  i18n.setLanguage('ru');
  assert.equal(photoReport.options[0].textContent, 'Выберите работу');
  i18n.setLanguage('uk');
  assert.equal(photoReport.options[0].textContent, 'Оберіть роботу');
  assert.equal(photoReport.options[1].textContent, '2026-10-01 · Робота · submitted');
  assert.equal(photoReport.value, 'r1');
  assert.equal(reads, 1);
});
