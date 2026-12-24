import { portfolioDocument, portfolioImages } from './portfolio.js';
import { mountAppLanguage, translateAppText } from './app-language.js';

const i18n = mountAppLanguage();

const form = document.querySelector('form');
const gallery = document.querySelector('section');
const status = document.querySelector('[role=status]');
const download = form.querySelector('button');
let images = [];
let revision = 0;
let urls = [];

function clearPreview() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls = [];
  gallery.replaceChildren();
}

form.elements.photos.addEventListener('change', async () => {
  const selected = ++revision;
  download.disabled = true;
  images = [];
  clearPreview();
  i18n.setPlainText(status, '');
  const files = [...form.elements.photos.files];
  if (!files.length) return;
  try {
    const result = await portfolioImages(files);
    if (selected !== revision) return;
    images = result;
    for (const { name, blob } of images) {
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const figure = document.createElement('figure');
      const image = document.createElement('img');
      image.src = url;
      image.alt = name;
      const caption = document.createElement('figcaption');
      caption.textContent = name;
      figure.append(image, caption);
      gallery.append(figure);
    }
    download.disabled = false;
  } catch (error) {
    if (selected === revision) {
      const key = ['portfolioUi.limit', 'portfolioUi.unsupported'].find(key => translateAppText('uk', key) === error?.message);
      i18n.setText(status, key ?? 'portfolioUi.readFailed');
    }
  }
});

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (download.disabled || !images.length || !form.elements.title.value.trim()) return;
  const selected = revision;
  const title = form.elements.title.value.trim();
  download.disabled = true;
  try {
    const selectedImages = await Promise.all(images.map(async ({ name, blob }) => ({
      name, source: await dataUrl(blob),
    })));
    if (selected !== revision) return;
    const url = URL.createObjectURL(new Blob([portfolioDocument(title, selectedImages)], { type: 'text/html' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'sbuild-portfolio.html';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    i18n.setText(status, 'portfolioUi.ready');
  } catch {
    if (selected === revision) i18n.setText(status, 'portfolioUi.failed');
  } finally {
    if (selected === revision) download.disabled = false;
  }
});
