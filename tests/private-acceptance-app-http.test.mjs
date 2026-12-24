import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { preflightPrivateAcceptance } from '../scripts/private-acceptance-preflight.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

test('artifact-only preflight identifies an app redirect or missing app without mislabelling another path',async()=>{
  const preview='https://preview.example.invalid', authOrigin='https://abcdefghijklmnopqrst.supabase.co';
  const publishableKey='sb_publishable_synthetic_test_key_12345', gitSha='1'.repeat(40);
  const files={
    'app.html':Buffer.from('<form id="login"></form>\n'+authOrigin+'\n'+publishableKey),
    'sbuild-config.json':Buffer.from('{}'),
    'manifest.webmanifest':Buffer.from('{}'),
    'service-worker.js':Buffer.from('/* worker */'),
  };
  const manifestBytes=Buffer.from(JSON.stringify({version:1,sourceSha:gitSha,
    files:Object.entries(files).map(([path,bytes])=>({path,bytes:bytes.length,sha256:hash(bytes)}))}));
  const config={preview:preview+'/app.html',authOrigin,publishableKey,gitSha,syntheticOnly:true,
    expectedAppSha256:hash(files['app.html']),expectedManifestSha256:hash(manifestBytes)};
  for(const [badPath,status,code] of [
    ['app.html',307,'PINNED_APP_REDIRECT'],['app.html',404,'PINNED_APP_NOT_FOUND'],
    ['service-worker.js',404,'ARTIFACT_NOT_MATCHED'],
  ]){
    const seen=[];
    const got=await preflightPrivateAcceptance(config,{manifestBytes,artifactOnly:true,request:async(url,options)=>{
      assert.equal(url.origin,preview);
      assert.equal(options.redirect,'error');
      const path=url.pathname.slice(1);
      seen.push(path);
      if(path===badPath)return new Response(null,{status,headers:{location:'https://not-visited.example.invalid'}});
      const bytes=path==='sbuild-build-manifest.json'?manifestBytes:files[path];
      const type=path.endsWith('.html')?'text/html':path.endsWith('.js')?'text/javascript':'application/json';
      return new Response(bytes,{headers:{'content-type':type}});
    }});
    assert.equal(got.code,code);
    assert.equal(got.ready,false);
    assert.equal(got.acceptanceGranted,false);
    assert.equal(seen.at(-1),badPath);
    assert.doesNotMatch(JSON.stringify(got),/example[.]invalid/);
  }
});
