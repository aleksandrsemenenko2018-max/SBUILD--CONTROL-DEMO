import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const maxReferenceRows = 5000;
const rowKeys = ['approved', 'body', 'kind', 'slug', 'title'];
const kinds = new Set(['technology', 'checklist', 'catalogue']);

function normalize(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      Object.keys(row).sort().join(',') !== rowKeys.join(',') ||
      row.approved !== true || !kinds.has(row.kind) ||
      typeof row.slug !== 'string' || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(row.slug) ||
      typeof row.title !== 'string' || !row.title.trim() || row.title.length > 160 ||
      typeof row.body !== 'string' || !row.body.trim() || row.body.length > 16000) {
    throw new Error('Only explicitly approved reference records with the permitted fields can be reviewed');
  }
  if (row.title.includes('\u0000') || row.body.includes('\u0000')) {
    throw new Error('Reference title and body cannot contain NUL for PostgreSQL text fields');
  }
  if (/[\uD800-\uDFFF]/u.test(row.title) || /[\uD800-\uDFFF]/u.test(row.body)) {
    throw new Error('Reference title and body must contain well-formed Unicode text');
  }
  // Commit to the exact text the reviewed insert stores. Canonicalizing here would
  // hide later changes in a supposedly unchanged destination or rollback row.
  return { kind: row.kind, slug: row.slug, title: row.title, body: row.body, approved: true };
}

function index(rows) {
  if (!Array.isArray(rows) || rows.length > maxReferenceRows) throw new Error('Expected at most ' + maxReferenceRows + ' reference records');
  const map = new Map();
  for (const source of rows) {
    const row = normalize(source), key = row.kind + ':' + row.slug;
    if (map.has(key)) throw new Error('Duplicate reference key: ' + key);
    map.set(key, digest(row));
  }
  return map;
}

function fingerprint(map) {
  return digest([...map].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

export function reviewReferenceTransfer(source, target) {
  const before = index(target), selected = index(source);
  const expected = new Map(before), insert = [], unchanged = [], conflicts = [];
  for (const key of [...selected.keys()].sort()) {
    const hash = selected.get(key), previous = before.get(key);
    if (previous && previous !== hash) conflicts.push({ key, source: hash, target: previous });
    else if (previous) unchanged.push({ key, hash });
    else { insert.push({ key, hash }); expected.set(key, hash); }
  }
  if (!conflicts.length && expected.size > maxReferenceRows) {
    throw new Error('The planned destination exceeds the ' + maxReferenceRows + ' reference record verification limit');
  }
  return {
    allowed: conflicts.length === 0,
    sourceFingerprint: fingerprint(selected), targetFingerprint: fingerprint(before),
    expectedTargetFingerprint: conflicts.length ? null : fingerprint(expected),
    conflicts, unchanged, insert: conflicts.length ? [] : insert,
    rollback: conflicts.length ? [] : insert.map(({ key, hash }) => ({ key, removeOnlyIfHashMatches: hash })),
  };
}

export function checkReferenceTransfer(plan, expectedSource, targetBefore, targetAfter) {
  const current = reviewReferenceTransfer(expectedSource, targetBefore);
  if (JSON.stringify(plan) !== JSON.stringify(current) || !current.allowed) return false;
  return fingerprint(index(targetAfter)) === current.expectedTargetFingerprint;
}

export function checkReferenceRollback(plan, expectedSource, targetBefore, targetAfter, rollbackTarget) {
  if (!checkReferenceTransfer(plan, expectedSource, targetBefore, targetAfter)) return false;
  return fingerprint(index(rollbackTarget)) === plan.targetFingerprint;
}
