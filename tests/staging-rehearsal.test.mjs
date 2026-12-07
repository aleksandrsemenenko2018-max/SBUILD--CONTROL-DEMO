import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { readStagingPlan } from '../scripts/check-staging-plan.mjs';
import { prepareStagingRehearsal } from '../scripts/rehearse-staging-schema.mjs';

const bytes = sql => Buffer.from(sql, 'utf8');
const digest = sql => createHash('sha256').update(sql).digest('hex');

test('a checked baseline binds to its hash and stages schema files in the source-plan order', async () => {
  const { plan, sources } = await readStagingPlan();
  const baseline = bytes(`
    CREATE TABLE public.example(id int);
    CREATE FUNCTION public.insert_example() RETURNS void LANGUAGE sql AS $fn$
      INSERT INTO public.example VALUES (1)
    $fn$;
  `);
  const result = prepareStagingRehearsal(baseline, digest(baseline), plan, sources);
  assert.deepEqual(result.files, plan.schema.map(item => item.file));
  assert.deepEqual(result.excluded, plan.activation.map(item => item.file));
  assert.ok(result.excluded.length > 0 && result.excluded.every(file => !result.files.includes(file)));
  assert.throws(() => prepareStagingRehearsal(baseline, 'f'.repeat(64), plan, sources), /SHA-256/);
});

test('rehearsal rejects data dumps and unsafe commands before starting PostgreSQL', async () => {
  const { plan, sources } = await readStagingPlan();
  for (const unsafe of [
    'COPY public.example FROM STDIN;',
    'INSERT INTO public.example VALUES (1);',
    'SELECT 1; INSERT INTO public.example VALUES (1);',
    '\\connect host=elsewhere',
    "SELECT 1 \\gexec",
    "SELECT cron.schedule('example','* * * * *','SELECT 1');",
    "SELECT net.http_post('https://fixture.invalid');",
  ]) {
    const baseline = bytes('CREATE TABLE public.example(id int);\n' + unsafe + '\n');
    assert.throws(() => prepareStagingRehearsal(baseline, digest(baseline), plan, sources));
  }
});
