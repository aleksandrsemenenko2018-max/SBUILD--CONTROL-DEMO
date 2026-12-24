import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,cp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
test('actual private recovery entrypoint uses saved locale, with Ukrainian fallback if its local locale module is missing', async () => {
 const root=new URL('../',import.meta.url);
 const page=await readFile(new URL('scripts/private-preview/password-reset.html',root),'utf8');
 const builder=await readFile(new URL('scripts/build-staging-preview.mjs',root),'utf8');
 assert.match(builder,/await readdir\(resolve\(root, 'modules'\)\)/);
 assert.match(builder,/modules\.map\(name => `modules\/\$\{name\}`\)/);
 const script=page.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
 assert.match(script,/import\('\.\/modules\/app-language\.js'\)/);
 assert.match(page,/<meta name="referrer" content="no-referrer">/);
 for (const exists of [true,false]) {
  const folder=await mkdtemp(join(tmpdir(),'recovery-entry-'));
  try {
   await mkdir(join(folder,'modules'));
   for(const name of ['password-recovery.js',...(exists?['app-language.js']:[])])await cp(new URL('modules/'+name,root),join(folder,'modules',name));
   await writeFile(join(folder,'package.json'),'{"type":"module"}');
   await writeFile(join(folder,'modules/vendor-supabase.js'), 'export function createClient(_a,_b,config){globalThis.authConfig=config;return {auth:globalThis.recoveryFake};}');
   await writeFile(join(folder,'entry.mjs'),script.replaceAll('__SBUILD_STAGING_BACKEND__','https://fixture.invalid').replaceAll('__SBUILD_STAGING_KEY__','synthetic'));
   const nodes=new Set();
   function node(){const attrs=new Map();let n={childElementCount:0,textContent:'',setAttribute(k,v){attrs.set(k,v)},getAttribute(k){return attrs.get(k)},removeAttribute(k){attrs.delete(k)}};nodes.add(n);return n}
   const feedback=node(),request={elements:{email:{value:'fake@example.invalid'}},querySelector:()=>({disabled:false}),addEventListener(k,f){this[k]=f}},reset={};
   globalThis.document={documentElement:{},defaultView:{localStorage:{getItem:()=> 'en',setItem(){}}},getElementById:id=>({requestRecovery:request,resetPassword:reset,recoveryStatus:feedback}[id]),querySelectorAll(s){return s==='[data-i18n]'?[...nodes].filter(n=>n.getAttribute('data-i18n')):[]},addEventListener(){}};
   globalThis.window={location:{hash:'',search:'',href:'https://fixture.invalid/password-reset.html',pathname:'/password-reset.html'},history:{}};
   let calls=0;
   globalThis.recoveryFake={async resetPasswordForEmail(email,args){calls++;assert.equal(email,'fake@example.invalid');assert.equal(args.redirectTo,'https://fixture.invalid/password-reset.html');return {error:{status:400,message:'PRIVATE_PROVIDER_DETAIL'}}}};
   await import(pathToFileURL(join(folder,'entry.mjs')).href);
   // Entry module invokes async mount without awaiting it; give the local import a bounded opportunity.
   for(let i=0;i<100&&!request.submit;i++)await new Promise(resolve=>setTimeout(resolve,5));
   assert.equal(typeof request.submit,'function');
   await request.submit({preventDefault(){}});
   assert.equal(calls,1);assert.equal(globalThis.authConfig.auth.persistSession,false);
   assert.equal(feedback.textContent,exists?'If recovery is available for this address, you will receive an email. Wait a few minutes and check spam.':'Якщо для цієї адреси доступне відновлення, ви отримаєте лист. Зачекайте кілька хвилин і перевірте спам.');
   assert.doesNotMatch(feedback.textContent,/PRIVATE_PROVIDER_DETAIL/);
  } finally { await rm(folder,{recursive:true,force:true}); }
 }
});
