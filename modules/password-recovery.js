export function readRecoveryToken(fragment) {
  const params = new URLSearchParams(fragment.replace(/^#/, ''));
  const tokenHash = params.get('token_hash');
  if (params.getAll('type').length !== 1 || params.get('type') !== 'recovery'
      || params.getAll('token_hash').length !== 1 || !/^[a-zA-Z0-9_-]{32,200}$/.test(tokenHash ?? '')
      || [...params.keys()].some(key => key !== 'type' && key !== 'token_hash')) return null;
  return tokenHash;
}

// The hosted default email template redirects with an in-memory Auth session.
export function readRecoverySession(fragment) {
  if (fragment.length > 10000) return null;
  const params = new URLSearchParams(fragment.replace(/^#/, ''));
  const fields = ['access_token', 'refresh_token', 'token_type', 'type', 'expires_in', 'expires_at', 'sb'];
  if ([...params.keys()].some(key => !fields.includes(key))
      || fields.some(key => params.getAll(key).length > 1)
      || params.get('type') !== 'recovery' || params.get('token_type') !== 'bearer'
      || (params.has('sb') && params.get('sb') !== '')) return null;
  const access_token = params.get('access_token') ?? '';
  const refresh_token = params.get('refresh_token') ?? '';
  if (!/^[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$/.test(access_token)
      || !/^[A-Za-z0-9_-]{8,512}$/.test(refresh_token)) return null;
  for (const key of ['expires_in', 'expires_at']) {
    if (params.has(key) && !/^[1-9][0-9]{0,11}$/.test(params.get(key))) return null;
  }
  return { access_token, refresh_token };
}

export async function verifyRecoverySession(auth, session, now = Date.now()) {
  if (!session) return false;
  let claims;
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    claims = JSON.parse(atob(payload));
  } catch { return false; }
  // GoTrue signs email-link sessions with the OTP authentication method.
  // This preflight is not signature verification. setSession validates the
  // access token with Auth; reject refresh substitution or a different user.
  if (!Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= now
      || !claims.sub || !Array.isArray(claims.amr)
      || !claims.amr.some(method => method?.method === 'otp')) return false;
  const { data, error } = await auth.setSession(session);
  return !error && data?.session?.access_token === session.access_token && data?.user?.id === claims.sub;
}

export function validateNewPassword(password, repeated) {
  if (password !== repeated) return 'Паролі не збігаються.';
  if (password.length < 12) return 'Новий пароль має містити щонайменше 12 символів.';
  if (new TextEncoder().encode(password).length > 72) return 'Пароль завеликий. Скоротіть його та спробуйте ще раз.';
  return '';
}

export async function sendRecoveryRequest(auth, email, href) {
  const redirectTo = new URL('./password-reset.html', href);
  const { error } = await auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo.href });
  if (error && (!error.status || error.status >= 500)) return { status: 'unavailable' };
  return { status: 'acknowledged' };
}

export async function verifyRecoveryToken(auth, tokenHash) {
  if (!tokenHash) return false;
  const { data, error } = await auth.verifyOtp({ type: 'recovery', token_hash: tokenHash });
  return !error && Boolean(data?.session?.access_token && data?.user?.id);
}

export async function updateRecoveredPassword(auth, password, repeated, verified) {
  if (verified !== true) return { status: 'not_verified' };
  const validation = validateNewPassword(password, repeated);
  if (validation) return { status: 'invalid', message: validation };
  const { error } = await auth.updateUser({ password });
  if (error) return { status: 'update_failed' };
  try {
    const logout = await auth.signOut({ scope: 'global' });
    return { status: 'updated', signoutConfirmed: !logout.error };
  } catch {
    return { status: 'updated', signoutConfirmed: false };
  }
}

export async function mountPasswordRecovery(doc, win, auth, initializeUi) {
  const request = doc.getElementById('requestRecovery');
  const reset = doc.getElementById('resetPassword');
  const feedback = doc.getElementById('recoveryStatus');
  const fallback = {
    "ack": "Якщо для цієї адреси доступне відновлення, ви отримаєте лист. Зачекайте кілька хвилин і перевірте спам.",
    "unavailable": "Не вдалося надіслати запит. Спробуйте пізніше.",
    "checking": "Перевіряємо посилання…",
    "invalidLink": "Це посилання недійсне або вже використане. Запросіть нове.",
    "enter": "Введіть і повторіть новий пароль.",
    "updated": "Пароль оновлено. Поверніться до входу й введіть новий пароль.",
    "signoutUnknown": "Пароль оновлено, але завершення інших сеансів не підтверджено. Увійдіть із новим паролем.",
    "updateFail": "Не вдалося оновити пароль. Спробуйте знову або запросіть нове посилання.",
    "mismatch": "Паролі не збігаються.",
    "short": "Новий пароль має містити щонайменше 12 символів.",
    "large": "Пароль завеликий. Скоротіть його та спробуйте ще раз."
  };
  let ui;
  const show = key => ui ? ui.text(feedback, key) : feedback.textContent = fallback[key];
  const tokenHash = readRecoveryToken(win.location.hash);
  const session = tokenHash ? null : readRecoverySession(win.location.hash);
  const isCallback = Boolean(win.location.hash || win.location.search);
  if (isCallback) win.history.replaceState(null, '', win.location.pathname);
  try { ui = await initializeUi?.(); } catch { /* Keep Ukrainian fallback. */ }

  request.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = request.querySelector('button');
    submit.disabled = true;
    try {
      const result = await sendRecoveryRequest(auth, request.elements.email.value, win.location.href);
      show(result.status === 'acknowledged' ? 'ack' : 'unavailable');
    } catch {
      show('unavailable');
    } finally {
      submit.disabled = false;
    }
  });

  if (!isCallback) return;
  request.hidden = true;
  show('checking');
  let verified = false;
  try {
    verified = tokenHash ? await verifyRecoveryToken(auth, tokenHash) : await verifyRecoverySession(auth, session);
  } catch {}
  if (!verified) {
    show('invalidLink');
    request.hidden = false;
    return;
  }
  reset.hidden = false;
  show('enter');
  reset.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = reset.querySelector('button');
    if (!verified || submit.disabled) return;
    submit.disabled = true;
    try {
      const result = await updateRecoveredPassword(auth, reset.elements.password.value, reset.elements.confirm.value, verified);
      if (result.status === 'updated') {
        verified = false;
        reset.reset();
        reset.hidden = true;
        show(result.signoutConfirmed ? 'updated' : 'signoutUnknown');
      } else {
        const validationKey = ['mismatch', 'short', 'large'].find(key =>
          result.status === 'invalid' && result.message === fallback[key]);
        show(validationKey ?? 'updateFail');
      }
    } catch {
      show('updateFail');
    } finally {
      submit.disabled = false;
    }
  });
}
