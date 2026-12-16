#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { lstat, opendir, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const privateBuckets = Object.freeze([
  'sbuild-project-pdfs','sbuild-question-media','sbuild-receipts','sbuild-work-photos',
]);
const drawingBuckets = new Set(['sbuild-project-pdfs','sbuild-project-documents']);
function bucketSet(drawingBucket) {
  if (!drawingBuckets.has(drawingBucket)) throw Error('Unsupported drawing bucket');
  return new Set([drawingBucket, ...privateBuckets.slice(1)]);
}
function validateObject({ bucket, key, bytes, sha256 } = {}, expectedBuckets) {
  if (!expectedBuckets.has(bucket) || typeof key !== 'string' || !key || key.length > 1024
      || key.split('/').some(part=>!part || part==='.' || part==='..')
      || /[\\\u0000-\u001f\u007f]/u.test(key)
      || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > 1000000000
      || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(sha256)) throw Error('Invalid storage manifest record');
  return bucket+'/'+key;
}

export function verifyRestoredEntries(manifest, observed, drawingBucket=privateBuckets[0]) {
  const expectedBuckets = bucketSet(drawingBucket);
  if (manifest?.version!==1 || !Array.isArray(manifest.objects) || manifest.objects.length>10000)
    throw Error('Invalid storage manifest');
  const evidence=manifest.objects;
  const wanted=new Map();
  const bucketCounts=new Map([...expectedBuckets].map(bucket=>[bucket,0]));
  for (const entry of evidence) {
    const path=validateObject(entry,expectedBuckets);
    if (wanted.has(path)) throw Error('Duplicate object key in manifest');
    wanted.set(path,entry);
    bucketCounts.set(entry.bucket,bucketCounts.get(entry.bucket)+1);
  }
  if ([...bucketCounts.values()].some(count=>count===0)) throw Error('Rehearsal must include one object per private bucket');
  if (!Array.isArray(observed) || observed.length!==wanted.size) throw Error('Restored object count does not match manifest');
  for (const entry of observed) {
    const path=validateObject(entry,expectedBuckets), expected=wanted.get(path);
    if (!expected || expected.bytes!==entry.bytes || expected.sha256!==entry.sha256)
      throw Error('Restored bytes or key do not match manifest');
    wanted.delete(path);
  }
  if (wanted.size) throw Error('Storage manifest entries are missing');
  return { matched:evidence.length,buckets:expectedBuckets.size,exactBytes:true };
}

async function digest(path) {
  const hash=createHash('sha256');
  let bytes=0;
  for await (const chunk of createReadStream(path,{ flags:constants.O_RDONLY|constants.O_NOFOLLOW })) {
    bytes+=chunk.length;
    if (bytes>1000000000) throw Error('Restored object exceeds rehearsal limit');
    hash.update(chunk);
  }
  return { bytes, sha256:hash.digest('hex') };
}

export async function verifyStorageRestore(manifest, root, drawingBucket=privateBuckets[0]) {
  const expectedBuckets = bucketSet(drawingBucket);
  if (!(await lstat(root)).isDirectory()) throw Error('Restore root must be a normal directory');
  const safeRoot=await realpath(root);
  const entries=[];
  async function walk(dir,bucket,segments) {
    if (segments.length>32) throw Error('Restore directory nesting exceeds limit');
    for await(const item of await opendir(dir)) {
      const at=join(dir,item.name);
      if (item.isDirectory()) { await walk(at,bucket,[...segments,item.name]);continue; }
      if (!item.isFile() || entries.length>=10000) throw Error('Unsafe or excessive restored entries');
      const resolved=await realpath(at);
      const rel=relative(safeRoot,resolved);
      if (isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep)) throw Error('Restore object leaves its root');
      entries.push({bucket,key:[...segments,item.name].join('/'),...(await digest(at))});
    }
  }
  for await (const bucket of await opendir(safeRoot)) {
    if (!bucket.isDirectory()||!expectedBuckets.has(bucket.name)) throw Error('Unexpected or unsafe bucket');
    await walk(join(safeRoot,bucket.name),bucket.name,[]);
  }
  return verifyRestoredEntries(manifest,entries,drawingBucket);
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [, , manifestPath, restoreRoot, drawingBucket]=process.argv;
  try {
    if (!manifestPath || !restoreRoot) throw Error('Usage: verify-storage-restore.mjs manifest.json restored-directory [drawing-bucket]');
    const file=await lstat(manifestPath);
    if (!file.isFile() || file.size>20*1024*1024) throw Error('Invalid manifest path or size');
    const result=await verifyStorageRestore(JSON.parse(await readFile(manifestPath,'utf8')),restoreRoot,drawingBucket);
    console.log(JSON.stringify(result));
  } catch (error) {
    // Do not expose private object keys or machine paths from filesystem/JSON errors.
    console.error(error?.code || error instanceof SyntaxError ? 'Restore verification failed' : error?.message ?? 'Restore verification failed');
    process.exitCode=1;
  }
}
