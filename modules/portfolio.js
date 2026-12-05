const maximumFiles = 12;
const maximumBytes = 20 * 1024 * 1024;

export async function portfolioImages(files) {
  if (!files.length || files.length > maximumFiles ||
      files.reduce((size, file) => size + file.size, 0) > maximumBytes) {
    throw new Error('Оберіть до 12 фотографій загальним розміром до 20 МБ.');
  }
  return Promise.all(files.map(async file => {
    const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => b[i] === byte);
    const jpeg = b[0] === 255 && b[1] === 216 && b[2] === 255;
    const webp = String.fromCharCode(...b.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
    const mime = png ? 'image/png' : jpeg ? 'image/jpeg' : webp ? 'image/webp' : null;
    if (!mime) throw new Error('Підтримуються лише фактичні файли PNG, JPEG та WebP.');
    return { name: file.name, blob: file.slice(0, file.size, mime) };
  }));
}

export function portfolioDocument(title, images) {
  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.lang = 'uk';
  const policy = doc.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";
  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  doc.head.prepend(charset, policy);
  const style = doc.createElement('style');
  style.textContent = 'body{margin:2rem auto;max-width:74rem;padding:0 1rem;font:1rem system-ui;color:#182a31}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:1rem}figure{margin:0}img{width:100%;height:auto;display:block}figcaption{padding:.4rem 0;overflow-wrap:anywhere}@media print{figure{break-inside:avoid}}';
  doc.head.append(style);
  const heading = doc.createElement('h1');
  heading.textContent = title;
  const gallery = doc.createElement('section');
  for (const { name, source } of images) {
    if (!/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(source)) {
      throw new Error('Не вдалося підготувати фотографію.');
    }
    const figure = doc.createElement('figure');
    const image = doc.createElement('img');
    image.src = source;
    image.alt = name;
    const caption = doc.createElement('figcaption');
    caption.textContent = name;
    figure.append(image, caption);
    gallery.append(figure);
  }
  doc.body.append(heading, gallery);
  return '<!doctype html>\n' + doc.documentElement.outerHTML;
}
