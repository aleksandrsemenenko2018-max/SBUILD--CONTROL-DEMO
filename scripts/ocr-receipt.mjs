import { parseArgs } from 'node:util';
import { recognizeReceiptAmounts } from '../modules/receipt-amounts.js';
import { readImageText } from './local-image-ocr.mjs';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { language: { type: 'string', short: 'l', default: 'ukr+eng' }, help: { type: 'boolean', short: 'h' } }
  });
  if (values.help) {
    console.log('npm run ocr:receipt -- photo.jpg [--language ukr+eng]');
    return;
  }
  if (positionals.length !== 1 || !['eng', 'ukr', 'ukr+eng', 'eng+ukr'].includes(values.language)) {
    throw new Error('Вкажіть одне фото і мови eng, ukr або ukr+eng.');
  }
  const text = await readImageText(positionals[0], values.language);
  console.log(JSON.stringify(recognizeReceiptAmounts(text)));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
