import assert from 'node:assert/strict';
import {test} from 'node:test';
import {expenseEvidenceRequest} from '../modules/client-report-expense-evidence.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('one exact owner-confirmed expense/charge pair and explicit currency, with no amounts in mutation',()=>{
  const scope={projectId:id(1),reportId:id(2)};
  const context={...scope,status:'available',expenses:[{expenseId:id(3),actualCents:'12025',sourceVersion:'exact-source',hasReceipt:false}],
    charges:[{chargeId:id(4),chargeCents:'15000'}]};
  const chosen={scope,context,expenseId:id(3),chargeId:id(4),currency:'EUR',operationId:id(5),confirmed:true};
  for(const fields of [{}, {noReceiptReason:' '},{currency:'',noReceiptReason:'No slip'},
    {chargeId:[id(4),id(6)],noReceiptReason:'No slip'},{confirmed:false,noReceiptReason:'No slip'},
    {scope:{...scope,reportId:id(6)},noReceiptReason:'No slip'}])
    assert.equal(expenseEvidenceRequest({...chosen,...fields}),null);
  const expected={p_project_id:id(1),p_report_id:id(2),p_charge_id:id(4),p_expense_id:id(3),p_source_version:'exact-source',
    p_actual_currency:'EUR',p_no_receipt_reason:'No slip',p_operation_id:id(5),p_confirm:true};
  assert.deepEqual(expenseEvidenceRequest({...chosen,noReceiptReason:' No slip '}),expected);
  const hasReceipt={...context,expenses:context.expenses.map(x=>({...x,hasReceipt:true}))};
  assert.equal(expenseEvidenceRequest({...chosen,context:hasReceipt,noReceiptReason:'No slip'}),null);
  assert.deepEqual(expenseEvidenceRequest({...chosen,context:hasReceipt}),{...expected,p_no_receipt_reason:null});
});
