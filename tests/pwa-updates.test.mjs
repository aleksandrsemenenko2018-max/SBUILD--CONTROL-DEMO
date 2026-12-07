import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPwaUpdatesOnForeground } from '../modules/pwa.js';

test('PWA checks for updates only after a foreground interval and never overlaps requests', async () => {
  let elapsed = 0;
  let requests = 0;
  let finishCheck;
  const page = new EventTarget();
  page.visibilityState = 'hidden';
  const registration = {
    update() {
      requests++;
      return new Promise(resolve => { finishCheck = resolve; });
    }
  };

  checkPwaUpdatesOnForeground(registration, page, () => elapsed);
  const visibilityChanged = () => page.dispatchEvent(new Event('visibilitychange'));
  elapsed = 300_000;
  visibilityChanged();
  assert.equal(requests, 0);

  page.visibilityState = 'visible';
  visibilityChanged();
  assert.equal(requests, 1);
  elapsed = 600_000;
  visibilityChanged();
  assert.equal(requests, 1);
  finishCheck();
  await Promise.resolve();

  visibilityChanged();
  assert.equal(requests, 2);
  finishCheck();
  await Promise.resolve();
  visibilityChanged();
  assert.equal(requests, 2);
});
