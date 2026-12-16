import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateBuckets, verifyRestoredEntries, verifyStorageRestore } from '../scripts/verify-storage-restore.mjs';

const bytesOf = bucket => Buffer.from('Disposable fixture for '+bucket);
const entries = privateBuckets.map(bucket => ({
 bucket,key:'test/object.bin',bytes:bytesOf(bucket).length,
 sha256:createHash('sha256').update(bytesOf(bucket)).digest('hex'),
}));
const manifest = {version:1,objects:entries};

test('storage acceptance requires all four private buckets and exact bytes', () => {
 assert.deepEqual(verifyRestoredEntries(manifest,[...entries].reverse()),{matched:4,buckets:4,exactBytes:true});
 assert.throws(()=>verifyRestoredEntries({version:1,objects:entries.slice(1)},entries),/per private bucket/);
 assert.throws(()=>verifyRestoredEntries({version:1,objects:[...entries,entries[0]]},entries),/Duplicate/);
 assert.throws(()=>verifyRestoredEntries(manifest,entries.slice(1)),/object count/);
 assert.throws(()=>verifyRestoredEntries(manifest,[...entries.slice(1),entries[1]]),/do not match/);
 const legacy=[{...entries[0],bucket:'sbuild-project-documents'},...entries.slice(1)];
 assert.throws(()=>verifyRestoredEntries({version:1,objects:legacy},legacy),/Invalid/);
 assert.deepEqual(verifyRestoredEntries({version:1,objects:legacy},legacy,'sbuild-project-documents'),
   {matched:4,buckets:4,exactBytes:true});
 assert.throws(()=>verifyRestoredEntries(manifest,entries,'arbitrary-drawing-bucket'),/Unsupported/);
 assert.throws(()=>verifyRestoredEntries({version:1,objects:[{...entries[0],key:'../outside'},...entries.slice(1)]},entries),/Invalid/);
 assert.throws(()=>verifyRestoredEntries(manifest,[{...entries[0],sha256:'a'.repeat(64)},...entries.slice(1)]),/bytes or key/);
});

test('walks only a disposable restore directory, detecting a byte edit and unsafe symlink', async () => {
 const root=await mkdtemp(join(tmpdir(),'sbuild-storage-restore-'));
 try {
   for(const {bucket,key} of entries){
     await mkdir(join(root,bucket,'test'),{recursive:true});
     await writeFile(join(root,bucket,key),bytesOf(bucket));
   }
   assert.equal((await verifyStorageRestore(manifest,root)).matched,4);
   const target=join(root,entries[0].bucket,entries[0].key);
   const corrupt=bytesOf(entries[0].bucket); corrupt[0]^=1;
   await writeFile(target,corrupt);
   await assert.rejects(verifyStorageRestore(manifest,root),/bytes or key/);
   await writeFile(target,bytesOf(entries[0].bucket));
   await symlink(target,join(root,entries[1].bucket,'outside-link'));
   await assert.rejects(verifyStorageRestore(manifest,root),/Unsafe/);
 } finally { await rm(root,{recursive:true,force:true}); }
});
