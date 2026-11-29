import { spawnSync } from 'node:child_process';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { identifyMaterialLabel } from '../modules/material-label.js';

const maxBytes = 12 * 1024 * 1024;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const env = { LC_ALL: 'C' };
for (const name of ['PATH', 'TMPDIR', 'TEMP', 'SystemRoot', 'TESSDATA_PREFIX']) {
  if (process.env[name] !== undefined) env[name] = process.env[name];
}

async function readImage(path) {
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK || 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size < 12 || info.size > maxBytes) throw new Error('Оберіть фото до 12 МБ.');
    const bytes = Buffer.alloc(info.size);
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== bytes.length) throw new Error('Фото змінилося під час читання.');
    if (!bytes.subarray(0, 8).equals(png) &&
        !(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) &&
        !(bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')) {
      throw new Error('Підтримуються фото PNG, JPG і WebP.');
    }
    return bytes;
  } finally {
    await file.close();
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { language: { type: 'string', short: 'l', default: 'ukr+eng' }, help: { type: 'boolean', short: 'h' } }
  });
  if (values.help) {
    console.log('npm run ocr:material -- photo.jpg [--language ukr+eng]');
    return;
  }
  if (positionals.length !== 1 || !['eng', 'ukr', 'ukr+eng', 'eng+ukr'].includes(values.language)) {
    throw new Error('Вкажіть одне фото і мови eng, ukr або ukr+eng.');
  }
  const result = spawnSync('tesseract', ['stdin', 'stdout', '-l', values.language, '--psm', '6'], {
    input: await readImage(positionals[0]), env,
    encoding: 'utf8', timeout: 45000, maxBuffer: 128 * 1024, windowsHide: true
  });
  if (result.error?.code === 'ENOENT') throw new Error('Встановіть Tesseract і мовні пакети.');
  if (result.error || result.status !== 0) throw new Error('Не вдалося прочитати фото. Перевірте якість фото та наявність мовних пакетів.');
  if (/failed loading language/i.test(result.stderr)) throw new Error('Встановіть усі вибрані мовні пакети Tesseract.');
  console.log(JSON.stringify(identifyMaterialLabel(result.stdout)));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
