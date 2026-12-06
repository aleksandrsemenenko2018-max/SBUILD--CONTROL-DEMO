if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(new URL('../service-worker.js', import.meta.url), {
    updateViaCache: 'none'
  }).catch(error => console.warn('S-BUILD offline page registration failed:', error.message));
}
