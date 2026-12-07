const updateCheckInterval = 5 * 60_000;

export function checkPwaUpdatesOnForeground(registration, page, now = Date.now) {
  let lastCheck = now();
  let checking = false;
  page.addEventListener('visibilitychange', async () => {
    const requestedAt = now();
    if (page.visibilityState !== 'visible' || checking || requestedAt - lastCheck < updateCheckInterval) return;

    lastCheck = requestedAt;
    checking = true;
    try {
      await registration.update();
    } catch (error) {
      console.warn('S-BUILD update check failed:', error.message);
    } finally {
      checking = false;
    }
  });
}

if (globalThis.window?.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('../service-worker.js', import.meta.url), {
    updateViaCache: 'none'
  }).then(registration => checkPwaUpdatesOnForeground(registration, document))
    .catch(error => console.warn('S-BUILD offline page registration failed:', error.message));
}
