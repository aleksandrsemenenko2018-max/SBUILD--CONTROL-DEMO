const notice = document.querySelector('#rehearsal');
const stop = () => {
  document.body.replaceChildren(notice);
  notice.textContent = 'Запуск зупинено. Відкрийте нову локальну адресу в чистому профілі браузера без попереднього service worker.';
};
async function start() {
  const workers = navigator.serviceWorker;
  if (!workers || location.hostname !== '127.0.0.1') return stop();
  workers.addEventListener('controllerchange', () => location.reload(), {once:true});
  if (workers.controller || (await workers.getRegistrations()).length || workers.controller) return stop();
  // The application stays inert even after boot. No real credentials can be entered.
  await import('./application.js');
  notice.textContent = 'Локальна репетиція · Вхід і зовнішні служби вимкнено';
  document.querySelector('#screen').hidden = false;
}
start().catch(() => {
  stop();
  notice.textContent = 'Не вдалося відкрити застосунок. Перевірте цілісність пакета.';
});
