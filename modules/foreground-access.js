// Trust only successful profile/project queries and explicit Auth session errors.
const endedSessions = new Set(['session_not_found', 'session_expired', 'user_not_found']);
const projectPageSize = 100;
const foregroundTimeoutMs = 8000;

async function readForegroundAccess(sb, actor, signal) {
  let profile;
  try {
    const auth = await sb.auth.getUser();
    if (signal.aborted) return null;
    if (auth.error) {
      if (auth.error.name === 'AuthSessionMissingError' || endedSessions.has(auth.error.code)) {
        return { status: 'signed-out' };
      }
      throw auth.error;
    }
    const user = auth.data?.user;
    if (user === null) return { status: 'signed-out' };
    if (!user?.id) throw Error('Auth response did not identify the current session');
    if (user.id !== actor) return { status: 'session-changed', user };

    const profileQuery = sb.from('sbuild_profiles').select('full_name,role,active').eq('user_id', actor);
    const result = await (profileQuery.abortSignal?.(signal) ?? profileQuery).maybeSingle();
    if (signal.aborted) return null;
    if (result.error) throw result.error;
    if (result.data !== null && typeof result.data?.active !== 'boolean') {
      throw Error('Profile response did not confirm active status');
    }
    profile = result.data;
    if (!profile?.active) return { status: 'inactive', user, profile };

    // Use the same RLS-backed project list as the cabinet. Incomplete pages
    // are never treated as project revocation, even if PostgREST caps each page.
    const projects = [];
    let cursor;
    for (;;) {
      let query = sb.from('sbuild_projects').select('id,name,address,status,created_at').order('id').limit(projectPageSize);
      if (cursor) query = query.gt('id', cursor);
      const page = await (query.abortSignal?.(signal) ?? query);
      if (signal.aborted) return null;
      if (page.error) throw page.error;
      if (!Array.isArray(page.data)) throw Error('Project response was incomplete');
      if (page.data.length === 0) break;

      for (const project of page.data) {
        if (typeof project?.id !== 'string' || !project.id || (cursor && project.id <= cursor)) {
          throw Error('Project page did not advance');
        }
        cursor = project.id;
        projects.push(project);
      }
    }
    return { status: 'active', user, profile, projects };
  } catch (error) {
    // A confirmed active profile may inform privileged UI while project scope is unknown.
    return { status: 'unavailable', error, profile };
  }
}

function sameSession(left, right) {
  return left?.actor === right?.actor && left?.epoch === right?.epoch;
}

// The caller owns the session epoch and cabinet state. Advance the epoch on
// login/logout and account changes, even if the new account has the same ID.
export function mountForegroundAccess({
  sb, page, windowTarget, getContext, onVerified, onUnavailable = () => {}, timeoutMs = foregroundTimeoutMs,
}) {
  let pending;
  let mounted = true;

  function refresh() {
    const current = getContext();
    if (!mounted || page.visibilityState === 'hidden' || !current?.actor) return Promise.resolve(null);
    const context = { actor: current.actor, epoch: current.epoch };
    if (pending && sameSession(context, pending.context)) return pending.work;

    const controller = new AbortController();
    let timer;
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => {
        resolve({ status: 'unavailable', error: new Error('Foreground access check timed out') });
        controller.abort();
      }, timeoutMs);
    });
    const work = Promise.race([readForegroundAccess(sb, context.actor, controller.signal), timeout]).then(async result => {
      clearTimeout(timer);
      const latest = getContext();
      if (!mounted || !sameSession(context, latest)) return null;
      if (result.status === 'unavailable') {
        onUnavailable(result);
        return result;
      }
      if (result.status === 'active') {
        const granted = new Set(result.projects.map(project => project.id));
        result.revokedProjectIds = [...(latest.projectIds ?? [])].filter(id => !granted.has(id));
      }
      await onVerified(result);
      return result;
    }).finally(() => {
      if (pending?.work === work) pending = undefined;
    });

    pending = { context, work };
    return work;
  }

  function onReturn() {
    void refresh().catch(error => console.warn('Foreground access update failed', error.message));
  }
  page.addEventListener('visibilitychange', onReturn);
  windowTarget.addEventListener('focus', onReturn);
  windowTarget.addEventListener('online', onReturn);

  return {
    refresh,
    unmount() {
      mounted = false;
      page.removeEventListener('visibilitychange', onReturn);
      windowTarget.removeEventListener('focus', onReturn);
      windowTarget.removeEventListener('online', onReturn);
    },
  };
}
