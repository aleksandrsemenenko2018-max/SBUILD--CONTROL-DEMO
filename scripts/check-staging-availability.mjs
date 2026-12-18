import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const production = JSON.parse(await readFile(new URL('../sbuild-config.json', import.meta.url))).supabase_project;

const contentType = res => res.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();

async function readJsonResponse(res) {
  if (contentType(res) !== 'application/json') return null;
  try {
    return await res.json();
  } catch (error) {
    // Invalid content is distinct from a network or body timeout.
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export async function checkStagingAvailability({ preview, project, publishableKey, request = fetch }) {
  const site = new URL(preview);
  const backend = new URL(project);
  const ref = /^([a-z0-9]{20})\.supabase\.co$/.exec(backend.hostname)?.[1];
  if (site.protocol !== 'https:' || site.username || site.password || site.search || site.hash ||
      !ref || ref === production || backend.href !== 'https://' + backend.hostname + '/' ||
      !/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(publishableKey ?? '')) {
    throw new Error('Потрібні погоджена HTTPS-адреса прев’ю та окремий тестовий Supabase.');
  }
  // A private preview may be shared as a directory or as its exact app URL.
  const isAppPage = site.pathname.endsWith('/app.html');
  if (!isAppPage && !site.pathname.endsWith('/')) site.pathname += '/';
  const appPage = isAppPage ? site : new URL('app.html', site);

  async function check(module, url, headers, validate) {
    try {
      const res = await request(url, { headers, redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!res.ok) return { module, code: 'UNAVAILABLE' };
      if (res.status !== 200) return { module, code: 'UNEXPECTED_RESPONSE' };
      return { module, code: await validate(res) ? 'OK' : 'UNEXPECTED_RESPONSE' };
    } catch {
      return { module, code: 'UNAVAILABLE' };
    }
  }

  return Promise.all([
    check('preview', appPage, {}, async res =>
      contentType(res) === 'text/html' && /<form\b[^>]*\sid\s*=\s*(["'])login\1(?=[\s/>])[^>]*>/i
        .test((await res.text()).replace(/<!--[\s\S]*?(?:-->|$)/g, ''))),
    check('staging_config', new URL('sbuild-config.json', appPage), {}, async res =>
      (await readJsonResponse(res))?.supabase_project === ref),
    check('supabase_auth', new URL('auth/v1/health', backend), { apikey: publishableKey }, async res => {
      const version = (await readJsonResponse(res))?.version;
      return typeof version === 'string' && version.trim() !== '';
    })
  ]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const results = await checkStagingAvailability({
      preview: process.env.SBUILD_STAGING_PREVIEW,
      project: process.env.SBUILD_STAGING_SUPABASE,
      publishableKey: process.env.SBUILD_STAGING_PUBLISHABLE_KEY
    });
    for (const { module, code } of results) console.log(module + ' ' + code);
    if (results.some(result => result.code !== 'OK')) process.exitCode = 1;
  } catch {
    console.error('Задайте дійсні параметри ізольованого стенда.');
    process.exitCode = 2;
  }
}
