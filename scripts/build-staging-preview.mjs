import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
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

export function publicStagingConfig(config, stagingRef) {
  const metadata = ['app', 'version', 'modules', 'supabase_project'];
  const ref = value => typeof value === 'string' && /^[a-z0-9]{20}$/.test(value);
  if (!config || Array.isArray(config) || typeof config !== 'object' ||
      Object.keys(config).length !== metadata.length || !metadata.every(key => Object.hasOwn(config, key)) ||
      !ref(config.supabase_project) || !ref(stagingRef) ||
      typeof config.app !== 'string' || !/^S-BUILD Control$/i.test(config.app) ||
      typeof config.version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(config.version) ||
      !Array.isArray(config.modules) || config.modules.some(value =>
        typeof value !== 'string' || !/^[a-z][a-z0-9-]{1,30}$/.test(value))) {
    throw Error('Unsupported public staging configuration');
  }
  const { app, version, modules } = config;
  return JSON.stringify({ app, version, modules, supabase_project: stagingRef }, null, 2) + '\n';
}

const git = promisify(execFile);

// Release CLI manifests are evidence of exact input bytes, not just a user-supplied label.
export async function readPinnedGitSources(checkout, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha ?? '')) throw Error('Supply the exact commit SHA (40 lower-case hex characters).');
  let entries;
  try {
    const { stdout: type } = await git('git', ['cat-file', '-t', sha], { cwd: checkout });
    if (type.trim() !== 'commit') throw Error('Not a commit');
    const { stdout } = await git('git', ['ls-tree', '-rz', sha], { cwd: checkout, maxBuffer: 8 * 1024 * 1024 });
    entries = new Map(stdout.split('\0').filter(Boolean).map(line => {
      const [meta, path] = line.split('	');
      const [mode, kind, hash] = meta.split(' ');
      return [path, kind === 'blob' && ['100644','100755'].includes(mode) ? hash : null];
    }));
  } catch {
    throw Error('Git source commit could not be verified.');
  }
  return {
    files: [...entries.keys()],
    async read(path) {
      const expected = entries.get(path);
      const bytes = await readFile(resolve(checkout, path)).catch(() => null);
      if (!expected || !bytes || createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') !== expected) {
        throw Error('Staging source does not match the pinned Git tree: ' + path);
      }
      return bytes;
    },
  };
}

export async function buildStagingPreview(destination, stagingUrl, stagingKey, sourceSha, { verifyGit = false } = {}) {
  if (sourceSha != null && (typeof sourceSha !== 'string' || !/^[a-f0-9]{40}$/.test(sourceSha))) {
    throw Error('Supply the exact commit SHA (40 lower-case hex characters).');
  }
  const pinned = verifyGit ? await readPinnedGitSources(root, sourceSha) : null;
  const readSource = path => pinned ? pinned.read(path) : readFile(resolve(root, path));
  if (pinned) await readSource('scripts/build-staging-preview.mjs');
  const config = JSON.parse(await readSource('sbuild-config.json'));
  const productionRef = config?.supabase_project;
  const productionKey = (await readSource('index.html')).toString('utf8').match(/sb_publishable_[a-zA-Z0-9_-]+/)?.[0];
  const url = new URL(stagingUrl);
  const match = /^([a-z0-9]{20})\.supabase\.co$/.exec(url.hostname);
  if (!destination || !productionKey || !match || url.href !== `https://${url.hostname}/` ||
      url.username || url.password || match[1] === productionRef ||
      !/^sb_publishable_[a-zA-Z0-9_-]{16,}$/.test(stagingKey ?? '') ||
      stagingKey === productionKey) {
    throw new Error('Specify a new output directory, a distinct Supabase HTTPS project URL and its publishable key.');
  }
  const safeConfig = publicStagingConfig(config, match[1]);
  if (hasPrivilegedClientCredential(safeConfig)) throw Error('Unsafe Supabase configuration in sbuild-config.json');
  const output = resolve(destination);
  const pages = ['index.html', 'app.html', 'director.html', 'premium-dashboard.html', 'portfolio.html', 'password-reset.html'];
  const pwaFiles = ['manifest.webmanifest', 'service-worker.js'];
  const icons = ['icons/sbuild-192.png', 'icons/sbuild-512.png'];
  const modules = (pinned ? pinned.files.filter(path => path.startsWith('modules/')).map(path => path.slice(8))
    : await readdir(resolve(root, 'modules'))).filter(name => /^[\w.-]+\.js$/.test(name));
  const inputs = [...pages, ...pwaFiles, ...modules.map(name => `modules/${name}`)];
  const files = await Promise.all(inputs.map(async path => {
    const recovery = path === 'password-reset.html';
    const source = (await readSource(recovery ? 'scripts/private-preview/password-reset.html' : path)).toString('utf8');
    const entry = path === 'app.html'
      ? source.replace('<!-- sbuild:private-recovery-link -->', '<p><a href="./password-reset.html">Відновити пароль</a></p>')
      : source;
    const staged = (recovery ? entry
      .replace('__SBUILD_STAGING_BACKEND__', url.origin)
      .replace('__SBUILD_STAGING_KEY__', stagingKey) : entry)
      .replaceAll(productionRef, match[1])
      .replaceAll(productionKey, stagingKey)
      .replaceAll('https://t.me/SBuildControlBot', 'https://example.invalid/telegram-disabled');
    if (hasPrivilegedClientCredential(staged) || staged.includes(productionRef) || staged.includes(productionKey) ||
        [...staged.matchAll(/sb_publishable_[a-zA-Z0-9_-]+/g)].some(key => key[0] !== stagingKey)) {
      throw new Error('Unsafe Supabase configuration in ' + basename(path));
    }
    return [path, pages.includes(path) ? addStagingScriptPolicy(staged, url) : staged];
  }));
  const iconBytes = await Promise.all(icons.map(async path => [path, await readSource(path)]));
  await mkdir(output);
  await mkdir(resolve(output, 'modules'));
  await mkdir(resolve(output, 'icons'));
  const artifacts = [
    ...files,
    ...iconBytes,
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
    const [destination, stagingUrl, stagingKey, sourceSha] = process.argv.slice(2);
    const output = await buildStagingPreview(destination, stagingUrl, stagingKey, sourceSha, { verifyGit: sourceSha != null });
    console.log('Staging preview built in ' + output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
