import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

const root=new URL('../',import.meta.url);
const affectedPages=['app.html','director.html','index.html','premium-dashboard.html'];
const applicationTrees=['modules/','supabase/functions/'];
const competingMessenger=/(?:\b(?:https?:\/\/)?(?:[\w-]+\.)?(?:whatsapp\.com|wa\.me|viber\.com|messenger\.com|m\.me|signal\.me|discord(?:app)?\.com|slack\.com)(?:[\/:?]|\b)|\bviber:|\bwhatsapp:)/i;

async function ownedCode(relative) {
  const directory=await readdir(new URL(relative,root),{withFileTypes:true});
  const nested=await Promise.all(directory.map(entry=>{
    if(entry.isDirectory())return ownedCode(relative+entry.name+'/');
    return /\.(?:js|mjs|ts|html)$/.test(entry.name) ? [relative+entry.name] : [];
  }));
  return nested.flat();
}

test('project messaging remains Telegram-only in the reviewed application sources',async()=>{
  const files=affectedPages.concat((await Promise.all(applicationTrees.map(ownedCode))).flat());
  let portalLink=false,providerRoute=false;
  for(const path of files){
    const source=await readFile(new URL(path,root),'utf8');
    assert.equal(competingMessenger.test(source),false,'Unexpected competing messenger route: '+path);
    if(path.startsWith('supabase/functions/'))providerRoute ||= source.includes('api.telegram.org');
    else portalLink ||= source.includes('t.me/');
  }
  assert.ok(portalLink,'Expected the Telegram chat link in the app');
  assert.ok(providerRoute,'Expected the authenticated Telegram service path');
});
