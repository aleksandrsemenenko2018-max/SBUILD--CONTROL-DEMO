import assert from 'node:assert/strict';
import {test} from 'node:test';
import { signupConfirmationUrl } from '../modules/auth-signup-redirect.js';

test('email confirmation always returns to the same installed app without copying query or hash',()=>{
  assert.equal(signupConfirmationUrl('https://example.invalid/releases/director.html?redirect_to=https://elsewhere.invalid#old-token'),
    'https://example.invalid/releases/app.html');
  assert.equal(signupConfirmationUrl('https://example.invalid/releases/'),'https://example.invalid/releases/app.html');
  assert.equal(signupConfirmationUrl('http://localhost:4173/index.html'),'http://localhost:4173/app.html');
  assert.equal(signupConfirmationUrl('http://[::1]:4173/index.html'),'http://[::1]:4173/app.html');
});

test('non-HTTPS external and credential-bearing URLs are not used for email confirmation',()=>{
  for(const url of ['https://user:token@example.invalid/app.html','http://example.invalid/app.html',
      'javascript:0','about:blank','file:///tmp/index.html','not a url']){
    assert.equal(signupConfirmationUrl(url),null);
  }
});
