// This harness is not an import tool. It only writes its own new temporary SQLite file;
// it accepts no connection string, live input, deployment credentials or production writer.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  reviewReferenceTransfer, checkReferenceTransfer, checkReferenceRollback,
} from '../scripts/reference-transfer-plan.mjs';

const reference=(kind,slug,body)=>({kind,slug,title:'Synthetic reference',body,approved:true});
const byKey=row=>row.kind+':'+row.slug;

test('synthetic reference batch persists across reopen and rolls back atomically without overwriting or deleting drifted rows',async()=>{
 const root=await mkdtemp(join(tmpdir(),'sbuild-reference-rehearsal-'));
 const file=join(root,'isolated-reference.sqlite');
 let database;
 const connect=()=>{
  database=new DatabaseSync(file,{enableForeignKeyConstraints:true});
  return database;
 };
 const close=()=>{ database?.close(); database=undefined; };
 const rows=()=>database.prepare('SELECT kind,slug,title,body FROM reference ORDER BY kind,slug')
  .all().map(({kind,slug,title,body})=>({kind,slug,title,body,approved:true}));
 const insert=record=>database.prepare('INSERT INTO reference (kind,slug,title,body) VALUES (?,?,?,?)')
  .run(record.kind,record.slug,record.title,record.body);
 const transaction=work=>{
  database.exec('BEGIN IMMEDIATE');
  try{
   const value=work();
   database.exec('COMMIT');
   return value;
  }catch(error){
   database.exec('ROLLBACK');
   throw error;
  }
 };
 const technology=reference('technology','shared','One approved fixture'),
  stock=reference('catalogue','existing','Destination-only reference'),
  planned=reference('checklist','new-checklist','Synthetic new checklist'),
  newStock=reference('catalogue','new-item','Synthetic new catalogue item');
 const selected=[technology,planned,newStock];
 try{
  connect().exec(`
   CREATE TABLE reference (
    kind TEXT NOT NULL CHECK(kind IN ('technology','checklist','catalogue')),
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY(kind,slug)
   ) STRICT, WITHOUT ROWID;
   CREATE TABLE synthetic_dependency (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    slug TEXT NOT NULL,
    FOREIGN KEY(kind,slug) REFERENCES reference(kind,slug) ON DELETE RESTRICT
   ) STRICT;
  `);
  for(const record of [technology,stock])insert(record);
  const before=rows(),plan=reviewReferenceTransfer(selected,before);
  assert.equal(plan.allowed,true);
  assert.equal(plan.unchanged.length,1);
  assert.equal(plan.insert.length,2);
  const imported=new Map(selected.map(row=>[byKey(row),row]));
  const apply=()=>transaction(()=>{
   assert.deepEqual(reviewReferenceTransfer(selected,rows()),plan,'Destination changed after approval');
   for(const item of plan.insert)insert(imported.get(item.key));
   assert.equal(checkReferenceTransfer(plan,selected,before,rows()),true);
  });
  const rollback=()=>transaction(()=>{
   const current=rows();
   assert.equal(checkReferenceTransfer(plan,selected,before,current),true,'Destination drift: refuse rollback');
   for(const item of plan.rollback){
    const row=current.find(row=>byKey(row)===item.key);
    const hash=reviewReferenceTransfer([row],[]).insert[0].hash;
    assert.equal(hash,item.removeOnlyIfHashMatches);
    assert.equal(database.prepare('DELETE FROM reference WHERE kind=? AND slug=?').run(row.kind,row.slug).changes,1);
   }
   assert.equal(checkReferenceRollback(plan,selected,before,current,rows()),true);
  });

  const edit=body=>database.prepare('UPDATE reference SET body=? WHERE kind=? AND slug=?').run(body,technology.kind,technology.slug);
  edit('An edit after planning');
  assert.throws(apply,/Destination changed after approval/);
  assert.equal(rows().length,before.length);
  edit(technology.body);
  apply();
  close();connect();
  const persisted=rows();
  assert.equal(checkReferenceTransfer(plan,selected,before,persisted),true);
  assert.throws(apply,/Destination changed after approval/);
  assert.deepEqual(rows(),persisted);

  const alterInserted=body=>database.prepare('UPDATE reference SET body=? WHERE kind=? AND slug=?').run(body,planned.kind,planned.slug);
  alterInserted('An edit after import');
  const drifted=rows();
  assert.throws(rollback,/Destination drift/);
  assert.deepEqual(rows(),drifted);
  alterInserted(planned.body);
  // The checklist sorts after the new catalogue item: a failed deletion of
  // the dependent checklist must also undo the preceding catalogue delete.
  database.prepare('INSERT INTO synthetic_dependency VALUES (?,?,?)').run(1,planned.kind,planned.slug);
  assert.throws(rollback,/constraint/i);
  assert.deepEqual(rows(),persisted);
  database.exec('DELETE FROM synthetic_dependency WHERE id=1');
  rollback();
  close();connect();
  assert.deepEqual(rows(),before);
  assert.throws(rollback,/Destination drift/);
  assert.deepEqual(rows(),before);
 }finally{
  close();
  await rm(root,{recursive:true,force:true});
 }
});
