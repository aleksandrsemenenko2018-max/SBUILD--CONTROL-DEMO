import test from 'node:test';
import { guidanceForDefect } from '../modules/defect-guidance.js';

test('Topcem Pronto work joint guidance requires exact unbonded condition', () => {
  const lookup = guidanceForDefect;
  const item = lookup('topcem-pronto-unbonded-unverified-work-joint');
  for (const id of ['topcem', 'topcem-pronto-bonded-unverified-work-joint', 'topcem-pronto-unbonded']) {
    if (lookup(id) !== null) throw new Error('Unexpected guidance for ' + id);
  }
  if (item?.product !== 'Mapei Topcem Pronto' || item.source !== 'https://cdnmedia.mapei.com/docs/librariesprovider57/products-documents/1_00209_topcem-pronto_en_5c131bd0c38e4a01bab21ddf791e0175.pdf?sfvrsn=e2828a21_0#page=3' ||
      !item.condition.includes('Незчеплена стяжка') || !item.action.includes('цей лист не підтверджує')) {
    throw new Error('Missing scoped Topcem Pronto guidance');
  }
});
