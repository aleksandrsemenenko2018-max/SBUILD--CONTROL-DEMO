import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCn69Handoff } from '../modules/cn69-specification.js';

test('CN 69 ceramic handoff refuses a wet room without confirmed additional waterproofing', () => {
  const tile = {conditions:true,thickness:8,hours:48,next:'ceramic'};
  assert.match(checkCn69Handoff({...tile,ceramicRoom:'wet-unconfirmed'}),/потрібна підтверджена додаткова гідроізоляція/u);
  assert.match(checkCn69Handoff(tile),/уточніть.*високим зволоженням/u);
  for (const ceramicRoom of ['normal','wet-confirmed'])
    assert.match(checkCn69Handoff({...tile,ceramicRoom}),/Строк.*огляд/u);
});
