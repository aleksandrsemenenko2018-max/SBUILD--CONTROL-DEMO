import { execFile } from 'node:child_process';
import { chmod, link, lstat, mkdtemp, open, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';

const run = promisify(execFile);
const maxBytes = 20 * 1024 * 1024;
const maxPages = 60;
const env = { LC_ALL: 'C' };
for (const name of ['PATH', 'TMPDIR', 'TEMP', 'SystemRoot', 'TESSDATA_PREFIX']) {
  if (process.env[name] !== undefined) env[name] = process.env[name];
}

async function localTool(command, args, timeout = 30000) {
  try {
    return await run(command, args, { env, timeout, maxBuffer: 1_000_000, windowsHide: true });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Встановіть локальну програму ' + command + '.');
    if (error.killed) throw new Error(command + ' перевищив час обробки.');
    const output = error.stderr?.trim().slice(-3000);
    throw new Error(command + ' не зміг обробити PDF.' + (output ? '\n' + output : ''));
  }
}

async function inspectPdf(path) {
  const info = await stat(path);
  if (!info.isFile()) throw new Error('Оберіть файл PDF.');
  if (info.size > maxBytes) throw new Error('Розділіть PDF на частини до 20 МБ.');
  const file = await open(path, 'r');
  try {
    const { buffer } = await file.read(Buffer.alloc(5), 0, 5, 0);
    if (buffer.toString() !== '%PDF-') throw new Error('Невірний формат PDF.');
  } finally {
    await file.close();
  }
  const { stdout } = await localTool('pdfinfo', [path]);
  const pages = Number(/^Pages:\s+(\d+)$/m.exec(stdout)?.[1]);
  if (/^Encrypted:\s+yes\b/m.test(stdout)) throw new Error('Використайте незашифровану копію PDF.');
  if (!Number.isInteger(pages) || pages < 1 || pages > maxPages) {
    throw new Error('Розділіть PDF на частини до 60 сторінок.');
  }
  return pages;
}

async function requireLanguages(language) {
  const { stdout } = await localTool('tesseract', ['--list-langs']);
  const available = new Set(stdout.split(/\r?\n/u).slice(1).map(line => line.trim()));
  const missing = language.split('+').filter(item => !available.has(item));
  if (missing.length) {
    throw new Error('Бракує локальних мовних пакетів Tesseract: ' + missing.join(', ') + '.');
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      language: { type: 'string', short: 'l', default: 'ukr+eng' },
      help: { type: 'boolean', short: 'h' }
    }
  });
  if (values.help) {
    console.log('npm run ocr:pdf -- input.pdf output.pdf [--language ukr+eng]');
    return;
  }
  if (positionals.length !== 2) {
    throw new Error('Вкажіть вхідний PDF і новий шлях результату. Довідка: npm run ocr:pdf -- --help');
  }
  const [source, destination] = positionals.map(path => resolve(path));
  if (!/^[a-z][a-z0-9_]*(?:\+[a-z][a-z0-9_]*)*$/i.test(values.language)) {
    throw new Error('Некоректний список мов OCR.');
  }
  if (source === destination) throw new Error('Вкажіть інший, новий шлях результату.');
  try {
    await lstat(destination);
    throw new Error('Файл результату вже існує. Вкажіть новий шлях.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const pages = await inspectPdf(source);
  await requireLanguages(values.language);
  const directory = await mkdtemp(join(dirname(destination), '.sbuild-ocr-'));
  try {
    const temporary = join(directory, 'recognized.pdf');
    const { stderr } = await localTool('ocrmypdf', [
      '--skip-text', '--output-type', 'pdf', '--optimize', '0',
      '--jobs', '2', '--max-image-mpixels', '80', '--tesseract-timeout', '45',
      '--language', values.language, source, temporary
    ], 15 * 60_000);
    if (await inspectPdf(temporary) !== pages) throw new Error('Кількість сторінок після OCR змінилася.');
    await chmod(temporary, 0o600);
    try {
      await link(temporary, destination);
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('Файл результату вже існує. Вкажіть новий шлях.');
      throw error;
    }
    console.log('Підготовлено PDF: ' + destination + ' · сторінок: ' + pages + '.');
    // Report OCRmyPDF's native text skip without rasterizing or replacing it.
    const skippedPages = [...new Set([...stderr.matchAll(
      /^\s*(\d+)\s+skipping all processing on this page\.?\s*$/gmu
    )].map(match => Number(match[1])).filter(page => page >= 1 && page <= pages))]
      .sort((a, b) => a - b);
    if (skippedPages.length) {
      console.warn('OCR пропущено на сторінках: ' + skippedPages.join(', ') +
        '. Цифровий текст збережено, але растрові дані можуть бути відсутні в текстовому шарі. Звірте ці сторінки з оригіналом.');
    }
    if (/timed out|timeout exceeded/i.test(stderr)) {
      console.warn('Деякі сторінки перевищили час OCR. Перевірте їх вручну.');
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
