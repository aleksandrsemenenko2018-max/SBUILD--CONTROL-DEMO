import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountForegroundAccess } from '../modules/foreground-access.js';

const owner = { id: 'same-account' };
const activeProfile = { full_name: 'Synthetic worker', role: 'worker', active: true };
const projectA = { id: 'a', name: 'Project A' };
const projectB = { id: 'b', name: 'Project B' };

function deferred() {
  let resolve;
  const response = new Promise(done => { resolve = done; });
  return { resolve, response };
}

function fixture({ auth, profile, projects, timeoutMs } = {}) {
  const page = new EventTarget();
  page.visibilityState = 'visible';
  const windowTarget = new EventTarget();
  let context = { actor: owner.id, epoch: 1, projectIds: ['a', 'b'] };
  const verified = [];
  const unavailable = [];
  const projectCursors = [];
  let userChecks = 0;
  const sb = {
    auth: {
      async getUser() {
        userChecks++;
        return auth ? auth() : { data: { user: owner } };
      },
    },
    from(table) {
      return {
        select() { return this; },
        eq(field, id) { assert.equal(field, 'user_id'); assert.equal(id, owner.id); return this; },
        order(field) { assert.equal(field, 'id'); return this; },
        limit() { return this; },
        gt(field, cursor) { assert.equal(field, 'id'); this.cursor = cursor; return this; },
        async maybeSingle() {
          assert.equal(table, 'sbuild_profiles');
          return profile ? profile() : { data: activeProfile };
        },
        then(ready, fail) {
          assert.equal(table, 'sbuild_projects');
          projectCursors.push(this.cursor);
          const response = projects ? projects(this.cursor) : { data: this.cursor ? [] : [projectB] };
          return Promise.resolve(response).then(ready, fail);
        },
      };
    },
  };
  const guard = mountForegroundAccess({
    sb, page, windowTarget, getContext: () => context, timeoutMs,
    onVerified: result => verified.push(result), onUnavailable: result => unavailable.push(result),
  });
  return {
    ...guard, page, windowTarget, verified, unavailable, projectCursors,
    setContext: next => { context = next; },
    userChecks: () => userChecks,
  };
}

test('foreground and online events share a check and only revoke the absent project', async () => {
  const user = deferred();
  const guard = fixture({ auth: () => user.response });
  guard.page.visibilityState = 'hidden';
  guard.page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(guard.userChecks(), 0);

  guard.page.visibilityState = 'visible';
  guard.page.dispatchEvent(new Event('visibilitychange'));
  guard.windowTarget.dispatchEvent(new Event('focus'));
  guard.windowTarget.dispatchEvent(new Event('online'));
  const check = guard.refresh();
  assert.equal(guard.userChecks(), 1);
  user.resolve({ data: { user: owner } });

  const result = await check;
  assert.equal(result.status, 'active');
  assert.deepEqual(result.revokedProjectIds, ['a']);
  assert.deepEqual(result.projects, [projectB]);
  assert.deepEqual(guard.verified, [result]);
  assert.deepEqual(guard.projectCursors, [undefined, 'b']);
  guard.unmount();
  guard.windowTarget.dispatchEvent(new Event('focus'));
  assert.equal(guard.userChecks(), 1);
});

test('a later page failure never revokes memberships from a partial list', async () => {
  const transport = Error('temporary network failure');
  const guard = fixture({ projects: cursor => cursor ? { error: transport } : { data: [projectA] } });
  const result = await guard.refresh();
  assert.equal(result.status, 'unavailable');
  assert.equal(result.error, transport);
  assert.equal(result.profile, activeProfile);
  assert.deepEqual(guard.verified, []);
  assert.deepEqual(guard.unavailable, [result]);
});

test('an offline Auth error differs from an explicit signed-out session', async () => {
  const offline = fixture({ auth: () => ({ error: { name: 'AuthRetryableFetchError', status: 503 } }) });
  assert.equal((await offline.refresh()).status, 'unavailable');
  assert.deepEqual(offline.verified, []);
  assert.deepEqual(offline.projectCursors, []);
  const ended = fixture({ auth: () => ({ error: { code: 'session_not_found' } }) });
  assert.deepEqual(await ended.refresh(), { status: 'signed-out' });
  assert.deepEqual(ended.verified, [{ status: 'signed-out' }]);
});

test('deactivation is applied without relying on a project request', async () => {
  const inactiveProfile = { ...activeProfile, active: false };
  const guard = fixture({ profile: () => ({ data: inactiveProfile }) });
  assert.deepEqual(await guard.refresh(), { status: 'inactive', user: owner, profile: inactiveProfile });
  assert.deepEqual(guard.projectCursors, []);
});

test('successful empty membership differs from a missing or failed profile', async () => {
  const empty = fixture({ projects: () => ({ data: [] }) });
  assert.deepEqual((await empty.refresh()).revokedProjectIds, ['a', 'b']);
  const missing = fixture({ profile: () => ({ data: null }) });
  assert.equal((await missing.refresh()).status, 'inactive');
  assert.deepEqual(missing.projectCursors, []);
  const failed = fixture({ profile: () => ({ error: { status: 403 } }) });
  assert.equal((await failed.refresh()).status, 'unavailable');
  assert.deepEqual(failed.verified, []);
});

test('switching account or signing in again rejects an older result', async () => {
  const user = deferred();
  const guard = fixture({ auth: () => user.response });
  const sameObject = { actor: owner.id, epoch: 1, projectIds: ['a', 'b'] };
  guard.setContext(sameObject);
  const check = guard.refresh();
  sameObject.epoch++;
  user.resolve({ data: { user: owner } });
  assert.equal(await check, null);
  assert.deepEqual(guard.verified, []);

  const changed = fixture({ auth: () => ({ data: { user: { id: 'different-account' } } }) });
  assert.deepEqual(await changed.refresh(), { status: 'session-changed', user: { id: 'different-account' } });
  assert.deepEqual(changed.projectCursors, []);
});

test('a stalled foreground check expires so reconnect can check again without applying stale access', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stalled = deferred();
  let requests = 0;
  const guard = fixture({ timeoutMs: 30, auth: () =>
    ++requests === 1 ? stalled.response : { data: { user: owner } } });
  try {
    const original = guard.refresh();
    assert.equal(guard.refresh(), original, 'focus bursts still share the in-flight check');
    t.mock.timers.tick(30);
    // Observe the timeout without hanging this test on the unpatched baseline.
    await new Promise(setImmediate);
    assert.equal(guard.unavailable.length, 1);
    assert.equal((await original).status, 'unavailable');
    assert.deepEqual(guard.verified, [], 'an expired check may not change access');

    guard.windowTarget.dispatchEvent(new Event('online'));
    const fresh = await guard.refresh();
    assert.equal(guard.userChecks(), 2);
    assert.deepEqual(fresh.projects, [projectB]);
    assert.deepEqual(fresh.revokedProjectIds, ['a']);
    assert.deepEqual(guard.verified, [fresh]);

    stalled.resolve({ data: { user: owner } });
    await new Promise(setImmediate);
    assert.deepEqual(guard.verified, [fresh], 'old response cannot overwrite the valid result');
    assert.deepEqual(guard.projectCursors, [undefined, 'b'], 'old result must not start more requests');
  } finally {
    guard.unmount();
  }
});
