import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export async function buildStagingPreview(destination, stagingUrl, stagingKey) {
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
  const output = resolve(destination);
  const pages = ['index.html', 'app.html', 'director.html', 'premium-dashboard.html', 'portfolio.html'];
  const pwaFiles = ['manifest.webmanifest', 'service-worker.js'];
  const icons = ['icons/sbuild-192.png', 'icons/sbuild-512.png'];
  const modules = (await readdir(resolve(root, 'modules'))).filter(name => /^[\w.-]+\.js$/.test(name));
  const inputs = [...pages, ...pwaFiles, ...modules.map(name => `modules/${name}`)];
  const files = await Promise.all(inputs.map(async path => {
    const source = await readFile(resolve(root, path), 'utf8');
    const staged = source
      .replaceAll(productionRef, match[1])
      .replaceAll(productionKey, stagingKey)
      .replaceAll('https://t.me/SBuildControlBot', 'https://example.invalid/telegram-disabled');
    if (staged.includes(productionRef) || staged.includes(productionKey) ||
        [...staged.matchAll(/sb_publishable_[a-zA-Z0-9_-]+/g)].some(key => key[0] !== stagingKey)) {
      throw new Error('Unsafe Supabase configuration in ' + basename(path));
    }
    return [path, staged];
  }));
  await mkdir(output);
  await mkdir(resolve(output, 'modules'));
  await mkdir(resolve(output, 'icons'));
  await Promise.all([
    ...files.map(([path, data]) => writeFile(resolve(output, path), data)),
    ...icons.map(async path => writeFile(resolve(output, path), await readFile(resolve(root, path))))
  ]);
  await writeFile(resolve(output, 'sbuild-config.json'), JSON.stringify({ ...config, supabase_project: match[1] }, null, 2) + '\n');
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
