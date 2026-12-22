import { getAppLanguage, localizedUi, translateAppText } from './app-language.js';
import { pdfPreviewBlob } from './upload-safety.js';

import { loadPdfJs } from './local-pdfjs.js';

async function loadLocalPdf(file) {
  const blob = await pdfPreviewBlob(file);
  const pdfjs = await loadPdfJs();
  // Hash the same bytes sent to PDF.js, before the worker takes ownership.
  const data = new Uint8Array(await blob.arrayBuffer());
  const digest = await globalThis.crypto?.subtle?.digest('SHA-256',data);
  const pdfSha256 = digest && Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  return {pdfSha256, ops:pdfjs.OPS, loading: pdfjs.getDocument({
    data,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    maxImageSize: 16_000_000
  }) };
}

// A raster image may be the plan itself, even when a border or a few paths
// are vector. Require the scan workflow in that case, also on unreadable ops.
async function needsScanCheck(page, ops) {
  if (!ops || !page.getOperatorList) return true;
  try {
    const images = new Set(Object.entries(ops)
      .filter(([name])=>/^paint(?:Inline)?Image/.test(name)).map(([,id])=>id));
    const {fnArray} = await page.getOperatorList();
    return !images.size || fnArray.some(op=>images.has(op));
  } catch {
    return true;
  }
}

export function bindPdfPagePreview({
  input, number, button, output, status, getFile = () => input.files[0],
  onPageRendered = () => {}, onClear = () => {}
}) {
  const ui = localizedUi(status.ownerDocument, 'pdfPreview');
  let selection = 0;
  let activeRender;
  let busy = false;
  const setBusy = (value) => {
    busy = value;
    if (value && button.ownerDocument.activeElement === button) {
      button.setAttribute('aria-disabled', 'true');
    } else {
      button.removeAttribute('aria-disabled');
      button.disabled = value;
    }
  };
  const clear = () => {
    selection++;
    activeRender?.cancel();
    output.replaceChildren();
    onClear();
    ui.clear(status);
    setBusy(false);
  };
  input.addEventListener('change', clear);
  number.addEventListener('input', clear);

  button.addEventListener('click', async () => {
    if (busy) return;
    clear();
    const current = selection;
    const pageNumber = number.valueAsNumber;
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) {
      ui.text(status, 'invalid');
      return;
    }
    setBusy(true);
    ui.text(status, 'loading');
    const file = getFile();
    let loading, pdfSha256, ops;
    let render;
    try {
      if (!file || file.size > 20 * 1024 * 1024) {
        ui.text(status, 'fileSize');
        return;
      }
      if (file.type?.startsWith('image/')) {
        ui.plain(status,'Для виміру потрібен PDF із відомим відрізком. Фото без перевіреного масштабу не підходить.');
        return;
      }
      ({ loading, pdfSha256, ops } = await loadLocalPdf(file));
      const pdf = await loading.promise;
      if (current !== selection) return;
      if (pageNumber > pdf.numPages) { ui.text(status, 'range', {pages:pdf.numPages}); return; }
      const page = await pdf.getPage(pageNumber);
      if (current !== selection) return;
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, 1800 / Math.max(size.width, size.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.maxWidth = '100%';
      canvas.style.height = 'auto';
      canvas.style.display = 'block';
      const pageLabel = {page:pageNumber,pages:pdf.numPages};
      canvas.setAttribute('role', 'img');
      const language = getAppLanguage(status.ownerDocument);
      if (!language?.setLabel(canvas, 'pdfPreview.page', pageLabel))
        canvas.setAttribute('aria-label', translateAppText('uk', 'pdfPreview.page', pageLabel));
      render = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      activeRender = render;
      await render.promise;
      if (current !== selection) return;
      const isScan = await needsScanCheck(page,ops);
      if (current !== selection) return;
      const frame = document.createElement('div');
      frame.style.position = 'relative';
      frame.style.display = 'inline-block';
      frame.style.maxWidth = '100%';
      frame.append(canvas);
      output.replaceChildren(frame);
      ui.text(status, 'page', pageLabel);
      onPageRendered({ file, frame, viewport, pdfSha256, isScan, page: pageNumber, pageCount: pdf.numPages });
    } catch (error) {
      if (current === selection) ui.plain(status, error.message);
    } finally {
      if (render === activeRender) activeRender = undefined;
      if (current === selection) setBusy(false);
      await loading?.destroy().catch(() => {});
    }
  });
}
