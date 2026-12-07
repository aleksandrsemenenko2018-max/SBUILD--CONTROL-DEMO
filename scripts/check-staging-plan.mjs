import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../supabase/', import.meta.url));
const directories = ['migrations', 'staged'];
const filePattern = /^(?:migrations|staged)\/[A-Za-z0-9_-]+\.sql$/;
export const activationPattern = /\b(?:cron\s*\.\s*(?:schedule|schedule_in_database)|net\s*\.\s*http_(?:get|post|delete))\s*\(/i;

export function validateStagingPlan(plan, sources) {
  if (plan?.version !== 1 || plan.baseline?.available !== false ||
      !Array.isArray(plan.baseline.requiredFamilies) || !plan.baseline.requiredFamilies.length ||
      plan.baseline.requiredFamilies.some(family => typeof family !== 'string' || !family.trim())) {
    throw new Error('An authoritative baseline has not been verified. Keep the source baseline gate closed.');
  }

  const schema = new Set();
  const listed = new Set();
  for (const phase of ['schema', 'activation']) {
    if (!Array.isArray(plan[phase]) || !plan[phase].length) throw new Error('Missing plan phase: ' + phase);
    for (const entry of plan[phase]) {
      const { file, after } = entry ?? {};
      if (typeof file !== 'string' || !filePattern.test(file) || !sources.has(file)) {
        throw new Error('Unknown or unsafe SQL path: ' + file);
      }
      if (listed.has(file)) throw new Error('Duplicate SQL path: ' + file);
      if (!Array.isArray(after) || after.some(dependency => !schema.has(dependency)) ||
          new Set(after).size !== after.length) {
        throw new Error('Unresolved, repeated or out-of-order dependency: ' + file);
      }

      const invokesActivation = activationPattern.test(sources.get(file));
      if (phase === 'schema') {
        if (invokesActivation) throw new Error('Activation in schema phase: ' + file);
        schema.add(file);
      } else if (!invokesActivation || !file.startsWith('staged/') || !after.length) {
        throw new Error('Expected a staged activation with a schema prerequisite: ' + file);
      }
      listed.add(file);
    }
  }

  const missing = [...sources.keys()].filter(file => !listed.has(file)).sort();
  if (missing.length) throw new Error('SQL absent from staging plan: ' + missing.join(', '));
  return { schemaFiles: schema.size, manualActivations: plan.activation.length, baselineAvailable: false };
}

export async function readStagingPlan() {
  const plan = JSON.parse(await readFile(resolve(root, 'staging-plan.json'), 'utf8'));
  const sources = new Map();
  for (const directory of directories) {
    for (const entry of await readdir(resolve(root, directory), { withFileTypes: true })) {
      if (!entry.name.endsWith('.sql')) continue;
      const file = directory + '/' + entry.name;
      if (!entry.isFile()) throw new Error('Expected a regular SQL file: ' + file);
      sources.set(file, await readFile(resolve(root, file), 'utf8'));
    }
  }
  return { plan, sources };
}

export async function checkStagingPlan() {
  const { plan, sources } = await readStagingPlan();
  return validateStagingPlan(plan, sources);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw new Error('This source check accepts no arguments and never connects to a database.');
    const result = await checkStagingPlan();
    console.log(`Validated ${result.schemaFiles} schema files and ${result.manualActivations} separate manual activations.`);
    console.log('Deployment gate closed: an authoritative staging source baseline is unavailable.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
