import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activationPattern, readStagingPlan, validateStagingPlan } from './check-staging-plan.mjs';

const database = 'sbuild_schema_rehearsal';
const image = 'postgres:17-bookworm';

export function prepareStagingRehearsal(baseline, expectedSha, plan, sources) {
  validateStagingPlan(plan, sources);
  const sha = createHash('sha256').update(baseline).digest('hex');
  if (!/^[0-9a-f]{64}$/.test(expectedSha ?? '') || sha !== expectedSha) {
    throw new Error('The reviewed baseline SHA-256 does not match.');
  }
  const sql = new TextDecoder('utf-8', { fatal: true }).decode(baseline);
  if (!sql.trim() || sql.includes('\0') || !/\bcreate\s+(?:table|schema)\b/i.test(sql)) {
    throw new Error('Supply a reviewed, plain UTF-8 schema-only SQL file.');
  }
  // Function bodies can legitimately contain writes. Inspect top-level dump statements.
  const schemaStatements = sql
    .replace(/^\s*\\(?:un)?restrict [A-Za-z0-9]+[ \t]*$/gm, '')
    .replace(/--[^\n]*|\/\*[\s\S]*?\*\/|(\$(?:[A-Za-z_]\w*)?\$)[\s\S]*?\1|'(?:''|[^'])*'|"(?:[^"]|"")*"/g, ' ');
  if (/(?:^|;)\s*(?:copy\b|insert\s+into\b)/i.test(schemaStatements) || schemaStatements.includes('\\')) {
    throw new Error('The baseline contains a data-load statement or an unsupported psql command.');
  }
  if (activationPattern.test(sql) || /\bcron\s*\.\s*job\b/i.test(sql)) {
    throw new Error('Remove scheduler or outbound activation from the baseline.');
  }
  return { sha, files: plan.schema.map(item => item.file), excluded: plan.activation.map(item => item.file) };
}

const verifyEmpty = `
do $check$
declare
  relation record;
  has_rows boolean;
begin
  for relation in
    select schemaname, tablename from pg_catalog.pg_tables
    where schemaname in ('public', 'auth', 'storage', 'sbuild_private')
  loop
    execute format('select exists (select 1 from %I.%I)', relation.schemaname, relation.tablename)
      into has_rows;
    if has_rows then
      raise exception 'Schema-only baseline contains rows in %.%', relation.schemaname, relation.tablename;
    end if;
  end loop;
end
$check$;
`;

function rehearse(baseline, files, sources, catalogCheck) {
  const container = 'sbuild-schema-rehearsal-' + randomUUID();
  const { DOCKER_CONTEXT, DOCKER_HOST, ...dockerEnv } = process.env;
  const docker = (args, options = {}) => execFileSync('docker',
    ['--host', 'unix:///var/run/docker.sock', ...args],
    { env: dockerEnv, timeout: 120_000, stdio: ['pipe', 'inherit', 'inherit'], ...options });

  const psql = (sql, label) => {
    console.log('Applying: ' + label);
    docker(['exec', '-i', container, 'psql', '-X', '--no-password', '-U', 'postgres', '-d', database,
      '-v', 'ON_ERROR_STOP=1'], { input: sql });
  };

  try {
    docker(['run', '--pull', 'never', '--rm', '--detach', '--network', 'none', '--name', container,
      '--pids-limit', '128', '--memory', '2g', '--tmpfs', '/var/lib/postgresql/data:rw,nosuid,size=1g',
      '--env', 'POSTGRES_HOST_AUTH_METHOD=trust', '--env', 'POSTGRES_DB=' + database, image,
      '-c', "listen_addresses=''", '-c', 'statement_timeout=30s', '-c', 'lock_timeout=10s']);
    let ready = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        docker(['exec', container, 'sh', '-c',
          'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U postgres -d "$1"', 'sh', database],
          { stdio: 'ignore', timeout: 2_000 });
        ready = true;
        break;
      } catch {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
      }
    }
    if (!ready) throw new Error('The disposable PostgreSQL container did not become ready.');

    psql('create role anon; create role authenticated; create role service_role bypassrls;', 'local platform principals');
    psql(baseline, 'reviewed baseline');
    psql(verifyEmpty, 'empty application relations check');
    psql(catalogCheck, 'read-only baseline catalog preflight');
    for (const file of files) psql(sources.get(file), file);
    console.log('Rehearsal passed. The disposable database will be removed.');
  } finally {
    try { docker(['rm', '-f', container], { stdio: 'ignore', timeout: 15_000 }); } catch {}
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, path, expectedSha, ...extra] = process.argv.slice(2);
    if (!['--plan', '--apply'].includes(mode) || !path?.endsWith('.sql') || !expectedSha || extra.length) {
      throw new Error('Usage: node scripts/rehearse-staging-schema.mjs --plan|--apply BASELINE.sql REVIEWED_SHA256');
    }
    const details = await lstat(path);
    if (!details.isFile() || !details.size || details.size > 32 * 1024 * 1024) {
      throw new Error('Supply a regular SQL file, at most 32 MiB.');
    }
    const baseline = await readFile(path);
    const { plan, sources } = await readStagingPlan();
    const { sha, files, excluded } = prepareStagingRehearsal(baseline, expectedSha, plan, sources);
    console.log('Baseline SHA-256: ' + sha);
    console.log('Schema migrations: ' + files.length);
    console.log('Excluded activations: ' + excluded.join(', '));
    if (mode === '--plan') {
      for (const path of files) console.log(path);
    } else {
      const catalogCheck = await readFile(new URL('../supabase/staging-production-chain-preflight.sql', import.meta.url));
      rehearse(baseline, files, sources, catalogCheck);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
