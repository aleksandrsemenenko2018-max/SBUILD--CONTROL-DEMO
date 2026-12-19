import assert from 'node:assert/strict';
import {test} from 'node:test';
import {evaluateCl51TilingHandoff} from '../modules/material-reference.js';

test('CL 51 Express Ukrainian handoff never clears an early or unconfirmed tiling start',()=>{
 const confirmed={exact:true,inspected:true,conditions:true,elapsed:16};
 for(const input of [
  {...confirmed,exact:false,elapsed:80},
  {...confirmed,inspected:false,elapsed:80},
  {...confirmed,conditions:false,elapsed:80},
  {...confirmed,elapsed:2},
  {...confirmed,elapsed:15},
  {...confirmed,elapsed:NaN},
  {...confirmed,elapsed:'16'},
 ]) assert.equal(evaluateCl51TilingHandoff(input).state,'hold');
 const ready=evaluateCl51TilingHandoff(confirmed);
 assert.equal(ready.state,'review');
 assert.match(ready.text,/не автоматичне приймання/);
 assert.equal(new URL(ready.source).pathname,'/CERESIT-CL-51-uk_UA.pdf');
});
