// Keep the official renderer and worker paired, and load them only on PDF use.
export async function loadPdfJs() {
  const pdfjs = await import('./vendor-pdfjs.js');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor-pdfjs-worker.js', import.meta.url).href;
  return pdfjs;
}
