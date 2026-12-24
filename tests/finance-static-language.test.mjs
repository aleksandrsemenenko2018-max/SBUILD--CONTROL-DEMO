import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translateAppText } from '../modules/app-language.js';

const html=readFileSync(new URL('../app.html',import.meta.url),'utf8');
test('finance template captions have exact three-language bindings without changing input or option identifiers',()=>{
 const expected={"financeStatic.journalNote":["Заносьте погоджені нарахування та фактичні платежі. Нарахування не додаються автоматично із звітів про роботи. Транспорт у цьому журналі не змінює маржу вище.","Вносите согласованные начисления и фактические платежи. Начисления не добавляются автоматически из отчётов о работах. Транспорт в этом журнале не изменяет маржу выше.","Enter approved charges and actual payments. Charges are not added automatically from work reports. Transport in this ledger does not change the margin above."],"financeStatic.consumptionHeading":["Нарахування за використаними матеріалами","Начисления за использованные материалы","Charges for consumed materials"],"financeStatic.consumptionLoad":["Завантажити використані матеріали","Загрузить использованные материалы","Load consumed materials"],"financeStatic.consumptionSource":["Запис фактичного використання","Запись фактического использования","Actual consumption record"],"financeStatic.consumptionPrice":["Ціна замовника за одиницю, грн","Цена заказчика за единицу, грн","Customer unit price, UAH"],"financeStatic.consumptionConfirm":["Погоджено нарахування за цим записом","Начисление по этой записи согласовано","Charge for this record approved"],"financeStatic.consumptionApprove":["Погодити використаний матеріал","Согласовать использованный материал","Approve consumed material"],"financeStatic.consumptionMargin":["Звірити маржу виданих матеріалів","Сверить маржу выданных материалов","Reconcile issued material margin"],"financeStatic.otherExpenses":["Інші витрати","Прочие расходы","Other expenses"],"financeStatic.documentType":["Тип документа","Тип документа","Document type"],"financeStatic.receipt":["Чек","Чек","Receipt"],"financeStatic.invoice":["Рахунок","Счёт","Invoice"],"financeStatic.deliveryNote":["Накладна","Накладная","Delivery note"],"financeStatic.amount":["Сума","Сумма","Amount"],"financeStatic.receiptLink":["Чек або посилання","Чек или ссылка","Receipt or link"],"financeStatic.saveExpense":["Зберегти витрату","Сохранить расход","Save expense"],"financeStatic.budgetHeading":["Бюджет матеріалів і витрат","Бюджет материалов и расходов","Materials and expenses budget"],"financeStatic.budgetLimit":["Ліміт витрат на об’єкт, грн","Лимит расходов на объект, грн","Project expense limit, UAH"],"financeStatic.saveLimit":["Зберегти ліміт","Сохранить лимит","Save limit"],"financeStatic.expenses":["Витрати","Расходы","Expenses"],"financeStatic.brigadeHeading":["Розподіл заробітку бригади","Распределение заработка бригады","Team earnings allocation"],"financeStatic.brigadeWeek":["Початок тижня","Начало недели","Start of week"],"financeStatic.brigadeName":["Назва бригади","Название бригады","Team name"],"financeStatic.brigadeLead":["Бригадир","Бригадир","Team leader"],"financeStatic.brigadeMembers":["Члени бригади","Члены бригады","Team members"],"financeStatic.brigadeCreate":["Створити бригаду","Создать бригаду","Create team"],"financeStatic.payrollNote":["Нарахування враховують остаточно затверджені роботи. Директор фіксує здійснену виплату після закриття тижня.","Начисления учитывают окончательно утверждённые работы. Директор фиксирует произведённую выплату после закрытия недели.","Earnings include finally approved work. The director records the actual payment after the week is closed."]};
 const rendered=Array.from(html.matchAll(/data-i18n="(financeStatic\.[^"]+)"[^>]*>([^<]*)</g),m=>[m[1],m[2]]);
 const placeholders=Array.from(html.matchAll(/placeholder="([^"]*)" data-i18n-placeholder="(financeStatic\.[^"]+)"/g),m=>[m[2],m[1]]);
 assert.deepEqual([...rendered,...placeholders].map(([key])=>key).sort(),Object.keys(expected).sort());
 for(const [key,source] of [...rendered,...placeholders]){
   assert.equal(source,expected[key][0]);
   for(const [index,language] of ['uk','ru','en'].entries())assert.equal(translateAppText(language,key),expected[key][index]);
 }
 const controls=[
  '<select name="source" required><option value="">Оберіть запис використання</option>',
  '<input name="price" inputmode="decimal" maxlength="17" required>',
  '<input name="confirmed" type="checkbox" required>',
  '<button type="submit" disabled data-i18n="financeStatic.consumptionApprove">',
  '<option value="receipt" data-i18n="financeStatic.receipt">',
  '<option value="invoice" data-i18n="financeStatic.invoice">',
  '<option value="delivery_note" data-i18n="financeStatic.deliveryNote">',
  '<input name="amount" type="number" min="0" step=".01" placeholder="Сума" data-i18n-placeholder="financeStatic.amount" required>',
  '<input name="budget" type="number" min="0" step=".01" required>',
  '<form id="brigadeTeamForm" class="hidden">',
  '<select id="brigadeProject"></select>',
  '<input id="brigadeWeek" type="date">',
  '<input name="name" maxlength="120" required>',
  '<select name="lead_id" required>',
  '<input name="description" placeholder="Опис" data-i18n-placeholder="ledgerEntry.description" required>',
  '<span data-i18n="materialForms.receiptFile">Фото чека / PDF</span><input name="receiptFile"',
  '<button type="button" id="matReload" data-i18n="operations.reload">',
  '<h3 data-i18n="materialForms.moveHeading">Рух матеріалів</h3><div id="matHistory"',
  '<span data-i18n="attendanceUi.project">Об’єкт</span><select id="brigadeProject">',
  '<button id="brigadePayReload" type="button" data-i18n="operations.reload">'
 ];
 for(const control of controls)assert.ok(html.includes(control),control);
});
