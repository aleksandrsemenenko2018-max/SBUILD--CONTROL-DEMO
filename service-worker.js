const navigationDeadlineMs = 15_000;
const scope = new URL(self.registration.scope);
const legacyCachePrefix = `sbuild-offline:${scope.pathname}:`;
const appPages = new Set(['', 'index.html', 'app.html', 'app', 'director.html', 'premium-dashboard.html', 'portfolio.html']
  .map(page => new URL(page, scope).pathname));

// Keep this document in the worker. Hosting may require authentication or redirect a response.
const recoveryDocument = (title, explanation) => `<!doctype html>
<html lang="uk">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>S-BUILD Control · ${title}</title>
<style>
:root { color-scheme: dark; background: #152331; color: #f4e8d4; font: 1rem system-ui; }
main { max-width: 28rem; margin: 15vh auto; padding: 1.5rem; }
a { display: inline-block; color: #efce94; padding: .75rem 0; }
</style>
<main>
  <h1>${title}</h1>
  <p>${explanation}</p>
  <a href="./app.html">Відкрити кабінет</a>
</main>
</html>`;

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys().catch(() => []);
    await Promise.allSettled(keys.filter(key => key.startsWith(legacyCachePrefix)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.mode !== 'navigate' || request.method !== 'GET' ||
      url.origin !== scope.origin || !appPages.has(url.pathname)) return;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), navigationDeadlineMs);
  event.respondWith(fetch(request, { cache: 'no-store', signal: controller.signal }).then(response => {
    if (response.redirected || ![502, 503, 504].includes(response.status)) return response;
    return recoveryResponse('Кабінет тимчасово недоступний', 'Спробуйте відкрити кабінет ще раз за кілька хвилин.', response.status);
  }).catch(() => controller.signal.aborted
    ? recoveryResponse('З’єднання надто повільне', 'Кабінет не відповів вчасно. Спробуйте відкрити його ще раз.')
    : recoveryResponse('Немає з’єднання', 'Перевірте доступ до інтернету й повторно відкрийте кабінет.'))
    .finally(() => clearTimeout(deadline)));
});

function recoveryResponse(title, explanation, status = 503) {
  return new Response(recoveryDocument(title, explanation), {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
