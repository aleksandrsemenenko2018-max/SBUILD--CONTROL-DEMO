#!/usr/bin/env node
// Opt-in for an explicitly approved private HTTPS preview and disposable Auth test users.
// This smoke performs one sign-in per role. It does not submit forms, upload,
// send external messages, generate traffic load, or modify application records.
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';

const productionRef=JSON.parse(await readFile(new URL('../sbuild-config.json',import.meta.url),'utf8')).supabase_project;

const roleSelectors = Object.freeze({
  owner: '#ownerDashboardContents',
  worker: '#workspace',
  client: '#sbuildCustomerCabinet',
  foreman: '#workspace',
  accountant: '#workspace',
});
const defaultRoles = ['owner','worker','client'];
const fiveRoles = [...defaultRoles,'foreman','accountant'];
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function safeUrl(raw) {
  const value=new URL(raw);
  if(value.protocol!=='https:' || value.username || value.password || value.search || value.hash
     || value.port || value.hostname==='localhost') throw Error('Config must use a private HTTPS origin');
  return value;
}
export function validateSmokePins(input) {
  const preview=safeUrl(input.preview), auth=safeUrl(input.authOrigin);
  if(preview.pathname!=='/app.html' || auth.pathname!=='/' || preview.origin===auth.origin
      || !/^[0-9a-f]{64}$/.test(input.expectedAppSha256)
      || auth.hostname===productionRef+'.supabase.co' || preview.hostname===productionRef+'.supabase.co'
      || input.syntheticOnly!==true) throw Error('Pin the preview and stage Auth origins and supply the known app checksum');
  return { preview:preview.href, authOrigin:auth.origin, expectedAppSha256:input.expectedAppSha256, syntheticOnly:true };
}

export function validateSmokeConfig(input) {
  const pins=validateSmokePins(input);
  const fixtures=input.fixtures;
  if(input.roleSet !== undefined && input.roleSet !== 'five-role') throw Error('Unknown role set');
  const roles=input.roleSet==='five-role'?fiveRoles:defaultRoles;
  if(!Array.isArray(fixtures)||fixtures.length!==roles.length) throw Error('Supply the exact distinct synthetic role accounts');
  for(const item of fixtures) {
    if(!item || !roles.includes(item.role) || !uuid.test(item.userId)
       || typeof item.email!=='string' || !item.email.includes('@') || item.email.length>255
       || typeof item.password!=='string' || item.password.length<8 || item.password.length>512
       || typeof item.localizedRoleLabel!=='string' || !item.localizedRoleLabel.trim()
       || item.localizedRoleLabel.length>80) throw Error('Invalid synthetic fixture configuration');
  }
  if(new Set(fixtures.map(x=>x.role)).size!==roles.length || new Set(fixtures.map(x=>x.userId)).size!==roles.length
     || new Set(fixtures.map(x=>x.email.trim().toLowerCase())).size!==roles.length) throw Error('Synthetic roles must be distinct');
  return { ...pins, fixtures, ...(input.roleSet==='five-role'?{roleSet:'five-role'}:{}) };
}

function fixtureHeader(request,fixture){
  const header=request.headers().authorization;
  const match=typeof header==='string' && header.length<16000 && /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/u.exec(header);
  if(!match) return false;
  try { return JSON.parse(Buffer.from(match[2],'base64url').toString('utf8'))?.sub===fixture.userId; }
  catch { return false; }
}
export async function runRoleSmoke(browser, raw, storageState) {
  const config=validateSmokeConfig(raw);
  const report=[];
  // Run sequentially. Stop before using credentials if the preview is wrong.
  for(const fixture of config.fixtures) {
    const context=await browser.newContext({ ...(storageState ? {storageState} : {}), serviceWorkers:'block' });
    let activeRoleVerified=false, tokenAttempts=0, allowToken=false;
    try {
      await context.routeWebSocket('**/*',socket=>socket.close());
      await context.route('**/*', async route=>{
        const request=route.request(), url=new URL(request.url());
        const write=!['GET','HEAD','OPTIONS'].includes(request.method());
        if (write) {
          if(allowToken && request.method()==='POST' && url.origin===config.authOrigin &&
             url.pathname==='/auth/v1/token' && url.searchParams.get('grant_type')==='password' && tokenAttempts===0) {
            tokenAttempts++;
            try {
              const response=await route.fetch({maxRedirects:0,timeout:10000});
              if(response.status()>=300&&response.status()<400)
                return route.fulfill({status:502,contentType:'application/json',body:'{}'});
              return route.fulfill({response});
            }catch{return route.abort();}
          }
          return route.abort();
        }
        const readOrigin=[new URL(config.preview).origin,config.authOrigin,'https://esm.sh','https://images.unsplash.com'];
        if(!readOrigin.includes(url.origin)||/^\/functions\/v1(?:\/|$)/u.test(url.pathname))return route.abort();
        if(url.origin==='https://images.unsplash.com'&&request.resourceType()!=='image')return route.abort();
        const dataPath=/^\/(?:rest|auth|storage)\/v1(?:\/|$)/u.test(url.pathname);
        const protectedRead=dataPath && !['/auth/v1/health','/auth/v1/settings'].includes(url.pathname);
        if(dataPath && url.origin!==config.authOrigin) return route.abort();
        if(protectedRead && (tokenAttempts!==1 || !fixtureHeader(request,fixture))) return route.abort();
        try {
          const response=await route.fetch({maxRedirects:0,timeout:10000});
          if(response.status()>=300&&response.status()<400)return route.abort();
          return route.fulfill({response});
        }catch{return route.abort();}
      });
      await context.addInitScript(({ origin }) => {
        if(location.origin!==origin) return;
        for (const key of Object.keys(localStorage)) {
          if(key.startsWith('sb-') || key==='supabase.auth.token') localStorage.removeItem(key);
        }
      },{origin:new URL(config.preview).origin});
      const page=await context.newPage();
      page.setDefaultTimeout(12000);
      const navigation=await page.goto(config.preview,{waitUntil:'domcontentloaded',timeout:15000});
      if(!navigation?.ok() || page.url()!==config.preview
          || createHash('sha256').update(await navigation.body()).digest('hex')!==config.expectedAppSha256) {
        report.push({role:fixture.role,ok:false,reason:'preview access or pinned build differs'});
        break;
      }
      await page.locator('#login #email').waitFor({state:'visible'});
      await page.locator('#login #email').fill(fixture.email);
      await page.locator('#login #password').fill(fixture.password);
      allowToken=true;
      const [auth]=await Promise.all([page.waitForResponse(resp=>{
        const url=new URL(resp.url());
        return url.origin===config.authOrigin && url.pathname==='/auth/v1/token' &&
          url.searchParams.get('grant_type')==='password' && resp.request().method()==='POST';
      }),page.locator('#login button[type=submit], #login button:not([type])').first().click()]);
      allowToken=false;
      if(!auth.ok() || (await auth.json())?.user?.id!==fixture.userId || tokenAttempts!==1) {
        report.push({role:fixture.role,ok:false,reason:'synthetic identity not confirmed'});
        break;
      }
      await page.locator(roleSelectors[fixture.role]).waitFor({state:'visible'});
      if(fixture.role==='client') {
        // Customer view must not expose the staff workspace.
        activeRoleVerified=!(await page.locator('#workspace').isVisible()) &&
          !(await page.locator('#ownerDashboardContents').isVisible());
      } else {
        const role=await page.locator('#identity').getAttribute('data-profile-role');
        activeRoleVerified=role===fixture.role &&
          (fixture.role==='owner'||!(await page.locator('#ownerDashboardContents').isVisible())) &&
          (config.roleSet!=='five-role'||!(await page.locator('#sbuildCustomerCabinet').isVisible()));
      }
      report.push({role:fixture.role,ok:activeRoleVerified,...(!activeRoleVerified?{reason:'wrong role view'}:{})});
      if(!activeRoleVerified)break;
    } catch {
      report.push({role:fixture.role,ok:false,reason:'role did not finish within smoke limits'});
      break;
    } finally {
      allowToken=false;
      await context.close();
    }
  }
  return report;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  let browser;
  try {
    if(process.env.SBUILD_ENABLE_PRIVATE_SMOKE!=='yes') throw Error('Smoke is opt-in');
    const {chromium}=await import('playwright');
    const config=validateSmokeConfig(JSON.parse(process.env.SBUILD_SMOKE_CONFIG||''));
    browser=await chromium.launch({headless:true});
    const result=await runRoleSmoke(browser,config,process.env.SBUILD_PREVIEW_STORAGE_STATE||undefined);
    console.log(JSON.stringify(result));
    if(result.length!==config.fixtures.length||result.some(r=>!r.ok))process.exitCode=1;
  } catch {
    console.error('Private HTTPS role smoke not completed. Check authorized preview, pinned build and fixture configuration.');
    process.exitCode=1;
  } finally { await browser?.close(); }
}
