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

export function bindPwaInstallation(page, host) {
  const panel = page.querySelector('[data-pwa-install]');
  if (!panel || !host.isSecureContext) return;
  const button = panel.querySelector('[data-pwa-install-button]');
  const manual = panel.querySelector('[data-pwa-install-help]');
  const standalone = host.matchMedia('(display-mode: standalone)');
  let promptEvent = null;
  let installed = host.navigator.standalone === true || standalone.matches;
  let prompting = false;
  const render = () => {
    panel.hidden = installed || standalone.matches;
    button.hidden = !promptEvent && !prompting;
    button.disabled = prompting;
    manual.hidden = !!promptEvent || prompting;
  };
  host.addEventListener('beforeinstallprompt', event => {
    if (installed || standalone.matches) return;
    event.preventDefault();
    promptEvent = event;
    render();
  });
  host.addEventListener('appinstalled', () => {
    installed = true;
    promptEvent = null;
    render();
  });
  standalone.addEventListener?.('change', render);
  button.addEventListener('click', async () => {
    if (!promptEvent || prompting || installed || standalone.matches) return;
    const event = promptEvent;
    prompting = true;
    promptEvent = null;
    render();
    try {
      await event.prompt();
    } catch {
      // If the browser cannot display its native prompt, keep the manual steps available.
    } finally {
      prompting = false;
      render();
    }
  });
  render();
}

if (globalThis.window) bindPwaInstallation(document, window);

if (globalThis.window?.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('../service-worker.js', import.meta.url), {
    updateViaCache: 'none'
  }).then(registration => checkPwaUpdatesOnForeground(registration, document))
    .catch(error => console.warn('S-BUILD offline page registration failed:', error.message));
}
