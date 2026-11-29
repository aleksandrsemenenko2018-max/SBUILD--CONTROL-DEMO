import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseMoney,addMoney,convertMoney} from '../modules/multicurrency.js';
test('currency precision and exact arithmetic',()=>{
 assert.equal(parseMoney('12.34','UAH').minor,1234n);
 assert.equal(parseMoney('12','JPY').minor,12n);
 assert.equal(parseMoney('1.234','KWD').minor,1234n);
 assert.throws(()=>parseMoney('1.2','JPY'));
 assert.throws(()=>parseMoney('1','ZZZ'));
 assert.equal(addMoney(parseMoney('0.1','EUR'),parseMoney('0.2','EUR')).minor,30n);
 assert.throws(()=>addMoney(parseMoney('1','USD'),parseMoney('1','EUR')));
});
test('explicit conversion and rounding',()=>{
 assert.equal(convertMoney(parseMoney('10','USD'),'UAH','40.25').minor,40250n);
 assert.equal(convertMoney(parseMoney('1','USD'),'JPY','150.5').minor,151n);
 assert.equal(convertMoney(parseMoney('-1','USD'),'JPY','150.5').minor,-151n);
 assert.throws(()=>convertMoney(parseMoney('1','USD'),'EUR','0'));
});
