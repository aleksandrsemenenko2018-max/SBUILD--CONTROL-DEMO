import assert from 'node:assert/strict';
import {test} from 'node:test';
import {estimateLine,materialLine,summarizeProjectFinance} from '../modules/estimate-finance.js';
test('rejects nonnumeric inputs',()=>{
 for(const quantity of [' ',true,[],null,undefined]) assert.throws(()=>estimateLine({quantity,worker_rate:10,client_rate:20}));
 assert.equal(estimateLine({quantity:'0',worker_rate:10,client_rate:20}).revenue,0);
});
test('rejects unsafe monetary amounts',()=>{
 assert.throws(()=>estimateLine({quantity:1e308,worker_rate:10,client_rate:20}));
 assert.throws(()=>materialLine({quantity:1e15,purchase_price:10,customer_price:20}));
 assert.equal(summarizeProjectFinance([{status:'owner_approved',quantity:1e308,client_rate:10,worker_rate:10}],0,[]).revenue,null);
});
