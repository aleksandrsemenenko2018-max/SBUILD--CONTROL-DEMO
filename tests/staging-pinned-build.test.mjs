import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const exec = promisify(execFile);
test('the staging CLI cannot label working bytes as an unknown Git commit',async t=>{
 const temp=await mkdtemp(join(tmpdir(),'sbuild-pin-test-'));
 t.after(()=>rm(temp,{recursive:true,force:true}));
 const output=join(temp,'preview');
 await assert.rejects(()=>exec(process.execPath,[
   'scripts/build-staging-preview.mjs', output, 'https://abcdefghijklmnopqrst.supabase.co',
   'sb_publishable_synthetic_pinned_build_key', '9'.repeat(40),
 ]), error=>/Git source commit could not be verified/.test(error.stderr));
 await assert.rejects(()=>stat(output),{code:'ENOENT'});
});

test('pinned reader accepts exact committed bytes and rejects a modified input',async t=>{
 const {readPinnedGitSources}=await import('../scripts/build-staging-preview.mjs');
 const checkout=await mkdtemp(join(tmpdir(),'sbuild-pin-source-'));
 t.after(()=>rm(checkout,{recursive:true,force:true}));
 const run=(...args)=>exec('git',args,{cwd:checkout});
 await run('init','--object-format=sha1','-q');
 await writeFile(join(checkout,'app.html'),'synthetic input\n');
 await run('add','app.html');
 await run('-c','user.name=QA','-c','user.email=qa@example.invalid','commit','--no-gpg-sign','-qm','synthetic fixture');
 const sha=(await run('rev-parse','HEAD')).stdout.trim();
 const tree=(await run('rev-parse','HEAD^{tree}')).stdout.trim();
 await assert.rejects(()=>readPinnedGitSources(checkout,tree),/Git source commit could not be verified/);
 const pinned=await readPinnedGitSources(checkout,sha);
 assert.deepEqual(pinned.files,['app.html']);
 assert.equal((await pinned.read('app.html')).toString(),'synthetic input\n');
 await writeFile(join(checkout,'app.html'),'synthetic drift\n');
 await assert.rejects(()=>pinned.read('app.html'),/does not match the pinned Git tree: app.html/);
});
