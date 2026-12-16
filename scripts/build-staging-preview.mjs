import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function addStagingScriptPolicy(html, backend) {
  const hashes = new Set();
  for (const [, attributes, script] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!script.trim() || /(?:^|\s)src\s*=/i.test(attributes)) continue;
    const bytes = script.replace(/\r\n?/g, '\n');
    hashes.add("'sha256-" + createHash('sha256').update(bytes).digest('base64') + "'");
  }
  const charset = /<meta\s+charset=["'][^"']+["']\s*\/?>/i;
  if (!charset.test(html)) throw new Error('Staging HTML requires a declared character set');
  const directives = [
    "default-src 'none'",
    "script-src 'self' https://esm.sh " + [...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://images.unsplash.com " + backend.origin,
    "connect-src 'self' https://esm.sh " + backend.origin + ' wss://' + backend.hostname,
    "worker-src 'self' blob: https://esm.sh",
    "media-src 'self' blob: " + backend.origin,
    "frame-src blob:",
    "manifest-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'self'",
  ];
  const meta = '<meta http-equiv="Content-Security-Policy" content="' + directives.join('; ') + '">';
  return html.replace(charset, declaration => declaration + meta);
}


// Only the publishable project key may be embedded by this builder. Never quote matched bytes in errors.
export function hasPrivilegedClientCredential(source) {
  if (/(?:\bsb_secret_[A-Za-z0-9_-]{12,}\b|\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b|\b[0-9]{6,12}:[A-Za-z0-9_-]{30,}\b)/.test(source)) return true;
  for (const match of source.matchAll(/\beyJ[A-Za-z0-9_-]{8,}\.([A-Za-z0-9_-]{12,})\.[A-Za-z0-9_-]{16,}\b/g)) {
    try {
      const payload=JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8'));
      if (payload?.role==='service_role' || payload?.role==='supabase_admin') return true;
    } catch { /* Not a JSON credential payload. */ }
  }
  return false;
}

export async function buildStagingPreview(destination, stagingUrl, stagingKey, sourceSha) {
  if (sourceSha != null && (typeof sourceSha !== 'string' || !/^[a-f0-9]{40}$/.test(sourceSha))) {
    throw Error('Supply the exact commit SHA (40 lower-case hex characters).');
  }
  const config = JSON.parse(await readFile(resolve(root, 'sbuild-config.json'), 'utf8'));
  const productionRef = config.supabase_project;
  const productionKey = (await readFile(resolve(root, 'index.html'), 'utf8')).match(/sb_publishable_[a-zA-Z0-9_-]+/)?.[0];
  const url = new URL(stagingUrl);
  const match = /^([a-z0-9]{20})\.supabase\.co$/.exec(url.hostname);
  if (!destination || !productionKey || !match || url.href !== `https://${url.hostname}/` ||
      url.username || url.password || match[1] === productionRef ||
      !/^sb_publishable_[a-zA-Z0-9_-]{16,}$/.test(stagingKey ?? '') ||
      stagingKey === productionKey) {
    throw new Error('Specify a new output directory, a distinct Supabase HTTPS project URL and its publishable key.');
  }
  const safeConfig = JSON.stringify({ ...config, supabase_project: match[1] }, null, 2) + '\n';
  if (hasPrivilegedClientCredential(safeConfig)) throw Error('Unsafe Supabase configuration in sbuild-config.json');
  const output = resolve(destination);
  const pages = ['index.html', 'app.html', 'director.html', 'premium-dashboard.html', 'portfolio.html', 'password-reset.html'];
  const pwaFiles = ['manifest.webmanifest', 'service-worker.js'];
  const icons = ['icons/sbuild-192.png', 'icons/sbuild-512.png'];
  const modules = (await readdir(resolve(root, 'modules'))).filter(name => /^[\w.-]+\.js$/.test(name));
  const inputs = [...pages, ...pwaFiles, ...modules.map(name => `modules/${name}`)];
  const files = await Promise.all(inputs.map(async path => {
    const recovery = path === 'password-reset.html';
    const source = await readFile(resolve(root, recovery ? 'scripts/private-preview/password-reset.html' : path), 'utf8');
    const staged = (recovery ? source
      .replace('__SBUILD_STAGING_BACKEND__', url.origin)
      .replace('__SBUILD_STAGING_KEY__', stagingKey) : source)
      .replaceAll(productionRef, match[1])
      .replaceAll(productionKey, stagingKey)
      .replaceAll('https://t.me/SBuildControlBot', 'https://example.invalid/telegram-disabled');
    if (hasPrivilegedClientCredential(staged) || staged.includes(productionRef) || staged.includes(productionKey) ||
        [...staged.matchAll(/sb_publishable_[a-zA-Z0-9_-]+/g)].some(key => key[0] !== stagingKey)) {
      throw new Error('Unsafe Supabase configuration in ' + basename(path));
    }
    return [path, pages.includes(path) ? addStagingScriptPolicy(staged, url) : staged];
  }));
  await mkdir(output);
  await mkdir(resolve(output, 'modules'));
  await mkdir(resolve(output, 'icons'));
  const artifacts = [
    ...files,
    ...await Promise.all(icons.map(async path => [path, await readFile(resolve(root, path))])),
    ['sbuild-config.json', safeConfig],
  ].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  await Promise.all(artifacts.map(([path, data]) => writeFile(resolve(output, path), data)));
  const manifest = {
    version: 1, sourceSha: sourceSha ?? null,
    files: artifacts.map(([path,data]) => ({
      path, bytes: Buffer.byteLength(data), sha256: createHash('sha256').update(data).digest('hex'),
    })),
  };
  await writeFile(resolve(output, 'sbuild-build-manifest.json'), JSON.stringify(manifest,null,2) + '\n');
  return output;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const output = await buildStagingPreview(...process.argv.slice(2));
    console.log('Staging preview built in ' + output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
