import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as builder from '../scripts/build-staging-preview.mjs';

test('staging metadata rejects unapproved fields before static serialization', () => {
  const config = {
    app:'S-BUILD Control', version:'1.2.3', modules:['projects','reports'],
    supabase_project:'aaaaaaaaaaaaaaaaaaaa',
  };
  const publicRef='bbbbbbbbbbbbbbbbbbbb';
  const marker='SYNTHETIC_INVALID_MARKER_ONLY';
  const { publicStagingConfig }=builder;
  assert.throws(()=>publicStagingConfig({...config,providerConfig:{value:marker}},publicRef),
    error=>error.message==='Unsupported public staging configuration' && !error.message.includes(marker));
  const emitted=publicStagingConfig(config,publicRef);
  assert.deepEqual(JSON.parse(emitted),{...config,supabase_project:publicRef});
  assert.equal(emitted.includes(marker),false);
});
