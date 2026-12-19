import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const gateRoots = Object.freeze({
  "signIn": [
    "staged/staff_access_status.sql",
    "staged/project_membership_revocation.sql",
    "staged/customer_snapshot_access.sql"
  ],
  "workReport": [
    "staged/work_report_submit_once.sql",
    "staged/work_report_final_delegation.sql",
    "staged/work_report_quantity_corrections.sql",
    "staged/private_work_photo_context.sql",
    "staged/private_project_photo_archive.sql",
    "staged/submitted_report_issue.sql"
  ],
  "customerReport": [
    "staged/customer_snapshot_access.sql",
    "staged/client_report_receipts.sql",
    "staged/client_receipt_png_privacy.sql"
  ],
  "procurement": [
    "staged/material_request_manual_assignment.sql",
    "staged/material_purchase_overrun_hold.sql"
  ],
  "estimateReview": [
    "staged/estimate_import_room_provenance.sql",
    "staged/approved_import_work_promotions.sql"
  ]
});
const validState = new Set(['verified', 'missing', 'present-unverified']);
const pathPattern = /^(?:migrations|staged)\/[a-z0-9_]+\.sql$/;

export function planStagingGates(plan, selected, observations) {
  if (!plan || !Array.isArray(plan.schema) || !Array.isArray(plan.activation) ||
      !Array.isArray(selected) || !selected.length || new Set(selected).size !== selected.length ||
      selected.some(key => !Object.hasOwn(gateRoots,key)) ||
      !observations || typeof observations !== 'object' || Array.isArray(observations)) {
    throw new Error('Expected a staging plan, explicit standard gates and observed file statuses.');
  }
  const activation = new Set(plan.activation.map(entry => entry.file)), byFile = new Map();
  for (const entry of plan.schema) {
    if (!pathPattern.test(entry.file) || !Array.isArray(entry.after) || byFile.has(entry.file) || activation.has(entry.file)) {
      throw new Error('Malformed or overlapping schema entry: ' + entry.file);
    }
    byFile.set(entry.file,entry);
  }
  for (const [file,state] of Object.entries(observations)) {
    if (!byFile.has(file) || !validState.has(state)) throw new Error('Invalid or unreviewed status input: ' + file);
  }
  const ordered = [], seen = new Set(), pending = new Set();
  const visit = file => {
    if (activation.has(file)) throw new Error('Activations are excluded: ' + file);
    if (seen.has(file)) return;
    if (pending.has(file)) throw new Error('Cycle in staging dependencies: ' + file);
    if (!byFile.has(file)) throw new Error('Unknown staging dependency: ' + file);
    pending.add(file);
    for (const prerequisite of byFile.get(file).after) visit(prerequisite);
    pending.delete(file); seen.add(file); ordered.push(file);
  };
  for (const gate of selected) for (const root of gateRoots[gate]) visit(root);
  const checklist = ordered.map(file => ({ file, state: Object.hasOwn(observations,file) ? observations[file] : 'unreviewed' }));
  const unresolved = checklist.filter(row => !['verified','missing'].includes(row.state));
  const conflicts = checklist.filter(({file,state}) => state === 'verified' &&
    byFile.get(file).after.some(dep => observations[dep] === 'missing')).map(({file}) => file);
  return {
    gates: selected, checklist, unresolved, conflicts,
    // A missing top-level file is not itself permission to apply a migration.
    candidateFiles: unresolved.length || conflicts.length ? [] : checklist.filter(row => row.state === 'missing').map(row => row.file),
    writeEnabled: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [observationFile, ...selected] = process.argv.slice(2);
    if (!observationFile) throw new Error('Usage: node scripts/staging-gate-plan.mjs <local JSON> <gate(s)>');
    const plan = JSON.parse(await readFile(new URL('../supabase/staging-plan.json', import.meta.url), 'utf8'));
    const observations = JSON.parse(await readFile(observationFile, 'utf8'));
    console.log(JSON.stringify(planStagingGates(plan,selected,observations),null,2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
