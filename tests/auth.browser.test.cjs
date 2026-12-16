const assert = require('node:assert/strict');
const { after, before, describe, it } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const email = 'browser-test@example.invalid';
const password = 'mock-password';
const phone = '+380000000000';
const otp = '123456';
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  email,
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
};
const session = {
  access_token: 'mock-local-token',
  refresh_token: 'mock-local-refresh',
  expires_in: 3600,
  token_type: 'bearer',
  user,
};

function mockAuth(scenario) {
  return ({ method, pathname, searchParams, body }) => {
    const hasCredentials = body?.email === email && body?.password === password;
    if (method === 'POST' && pathname === '/auth/v1/token' && searchParams.get('grant_type') === 'password' && hasCredentials) {
      if (scenario === 'invalid password') {
        return { status: 400, json: { code: 'invalid_credentials', msg: 'Invalid login credentials' } };
      }
      if (scenario === 'password login') return { json: session };
    }
    if (method === 'POST' && pathname === '/auth/v1/signup' && hasCredentials) {
      assert.equal(searchParams.get('redirect_to'),siteOrigin + '/app.html');
      if (scenario === 'registration error') {
        return { status: 422, json: { code: 'user_already_exists', msg: 'User already registered' } };
      }
      if (scenario === 'email registration') return { json: user };
    }
    if (scenario === 'email registration' && method === 'POST' && pathname === '/auth/v1/resend' && body?.type === 'signup' && body.email === email) {
      assert.equal(searchParams.get('redirect_to'),siteOrigin + '/app.html');
      return { json: {} };
    }
    if (scenario === 'phone registration' && method === 'POST') {
      if (pathname === '/auth/v1/otp' && body?.phone === phone && body.create_user === true) {
        return { json: {} };
      }
      if (pathname === '/auth/v1/verify' && body?.phone === phone && body.token === otp && body.type === 'sms') {
        return { json: session };
      }
    }
    if (method === 'GET' && ['password login', 'phone registration'].includes(scenario)) {
      if (pathname === '/auth/v1/user') return { json: user };
      if (pathname === '/rest/v1/sbuild_profiles') {
        return { json: [{ full_name: 'Test Worker', role: 'worker', active: true }] };
      }
      if (pathname.startsWith('/rest/v1/')) return { json: [] };
    }
  };
}

const login = async page => {
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
};

const status = (page, text) => page.locator('#status').filter({ hasText: text }).waitFor();

async function checkWorkspace(page, submit) {
  const reportResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/rest/v1/sbuild_work_reports' && response.ok());
  await Promise.all([reportResponse, submit()]);
  await page.locator('#auth').waitFor({ state: 'hidden' });
  await page.locator('#workspace:not(.hidden)').waitFor({ state: 'attached' });
  await page.locator('#identity').filter({ hasText: 'Test Worker' }).waitFor({ state: 'attached' });
}

let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });

for (const file of ['index.html', 'app.html', 'premium-dashboard.html', 'director.html']) {
  describe(file, { concurrency: true }, () => {
    function scenario(name, check) {
      it(name, async t => {
        const fixture = await openPage(browser, mockAuth(name));
        t.after(() => fixture.context.close());
        await fixture.page.goto(siteOrigin + '/' + file, { waitUntil: 'domcontentloaded' });
        await fixture.page.waitForFunction(() => typeof document.getElementById('login').onsubmit === 'function');
        await check(fixture.page, fixture.seen);
        fixture.assertClean();
      });
    }

    scenario('password login', async page => {
      await login(page);
      await checkWorkspace(page, () => page.getByRole('button', { name: 'Увійти', exact: true }).click());
    });

    scenario('invalid password', async page => {
      await login(page);
      await page.getByRole('button', { name: 'Увійти', exact: true }).click();
      await status(page, /Невірний email або пароль|Invalid login credentials/);
      assert.equal(await page.locator('#workspace').isVisible(), false);
    });

    async function submitEmail(page) {
      if (file === 'director.html') {
        await login(page);
        await page.locator('#signup').click();
        return;
      }
      await page.locator('#showSignup').click();
      await page.locator('#signupEmail').fill(email);
      await page.locator('#signupPassword').fill(password);
      await page.locator('#signupSubmit').click();
    }

    scenario('email registration', async (page, seen) => {
      await submitEmail(page);
      if (file === 'director.html') {
        await status(page, 'Перевірте пошту');
      } else {
        await status(page, 'Реєстрацію подано');
        await page.locator('#resendEmail').click();
        await status(page, 'Запит на повторний лист надіслано');
        assert.ok(seen.some(request => request.pathname === '/auth/v1/resend'));
      }
      assert.ok(seen.some(request => request.pathname === '/auth/v1/signup'));
      assert.equal(await page.locator('#workspace').isVisible(), false);
    });

    scenario('registration error', async page => {
      await submitEmail(page);
      await status(page, 'User already registered');
      assert.equal(await page.locator('#workspace').isVisible(), false);
    });

    if (file !== 'director.html') {
      scenario('phone registration', async (page, seen) => {
        await page.locator('#showSignup').click();
        const method = page.locator('#signupMethod');
        const required = () => page.locator('#signupEmail, #signupPassword').evaluateAll(inputs =>
          inputs.map(input => input.required));
        assert.deepEqual(await required(), [true, true]);
        await method.selectOption('phone');
        assert.deepEqual(await required(), [false, false]);
        await method.selectOption('email');
        assert.deepEqual(await required(), [true, true]);
        await method.selectOption('phone');

        const number = page.locator('#signupPhone');
        const submit = page.locator('#signupSubmit');
        await number.fill('+380');
        await submit.click();
        await status(page, 'Введіть номер у форматі');
        assert.deepEqual(seen, []);

        const code = page.locator('#phoneOtp');
        const verify = page.locator('#verifyPhoneForm');
        const requestCode = async formattedNumber => {
          await number.fill(formattedNumber);
          await submit.click();
          await status(page, 'SMS-код відправлено');
          await verify.waitFor();
        };

        await requestCode('+38 (000) 000-00-00');
        await code.fill(otp);
        await number.fill(phone);
        assert.equal(await verify.isVisible(), true);
        await number.fill('+380100000000');
        await verify.waitFor({ state: 'hidden' });
        assert.equal(await code.inputValue(), '');

        await requestCode(phone);
        await code.fill(otp);
        await method.selectOption('email');
        await verify.waitFor({ state: 'hidden' });
        assert.equal(await code.inputValue(), '');
        await method.selectOption('phone');

        await requestCode('+380 00 000 00 00');
        await code.fill(otp);
        await checkWorkspace(page, () => verify.locator('button').click());
        const authPaths = seen.filter(request => request.method === 'POST').map(request => request.pathname);
        assert.deepEqual(authPaths, ['/auth/v1/otp', '/auth/v1/otp', '/auth/v1/otp', '/auth/v1/verify']);
      });
    }
  });
}

it('revalidates worker access when reopening the mobile workspace with an existing login', async t => {
  const project = { id: '00000000-0000-4000-8000-000000000010', name: 'Закритий для працівника об’єкт', status: 'active' };
  const passwordLogin = mockAuth('password login');
  let active = true;
  const fixture = await openPage(browser, request => {
    const { method, pathname } = request;
    if (method === 'GET' && pathname === '/rest/v1/sbuild_profiles') {
      return { json: [{ full_name: 'Test Worker', role: 'worker', active }] };
    }
    if (method === 'GET' && pathname === '/rest/v1/sbuild_projects') {
      return { json: active ? [project] : [] };
    }
    return passwordLogin(request);
  }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  t.after(() => fixture.context.close());
  const { page } = fixture;
  await page.goto(siteOrigin + '/app.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof document.getElementById('login').onsubmit === 'function');
  await login(page);
  await checkWorkspace(page, () => page.getByRole('button', { name: 'Увійти', exact: true }).click());
  const option = page.locator('#reportProject option[value="' + project.id + '"]');
  await option.waitFor({ state: 'attached' });
  assert.equal(await option.textContent(), project.name);

  active = false;
  const reloadedProjects = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/rest/v1/sbuild_projects' && response.ok());
  await Promise.all([reloadedProjects, page.reload({ waitUntil: 'domcontentloaded' })]);
  await page.locator('#identity').filter({ hasText: 'Обліковий запис очікує підтвердження адміністратором' })
    .waitFor({ state: 'attached' });
  await option.waitFor({ state: 'detached' });
  assert.equal(await page.locator('#projectList').getByText(project.name, { exact: true }).count(), 0);
  assert.equal(fixture.seen.filter(({ method, pathname }) => method === 'POST' && pathname === '/auth/v1/token').length, 1);
  fixture.assertClean();
});

it('keeps an invited user without project access until an owner approves the request', async t => {
  const project = { id: '00000000-0000-4000-8000-000000000019', name: 'Об’єкт після підтвердження', status: 'active' };
  const owner = { ...user, id: '00000000-0000-4000-8000-000000000020', email: 'synthetic-owner@example.invalid' };
  const token = 'synthetic-invitation-token';
  const approvedName = 'Synthetic Invitee';
  let accepted = false;
  let pending = false;
  const mock = actor => request => {
    const { method, pathname, body } = request;
    if (method === 'POST' && pathname === '/auth/v1/token') {
      assert.equal(body.email, actor.email);
      return { json: { ...session, user: actor } };
    }
    if (method === 'GET' && pathname === '/auth/v1/user') return { json: actor };
    if (method === 'POST' && pathname === '/functions/v1/sbuild-invitations') {
      assert.equal(actor.id, user.id);
      assert.deepEqual(body, { action: 'redeem', token, name: approvedName });
      pending = true;
      return { json: { status: 'pending' } };
    }
    if (method === 'POST' && pathname === '/functions/v1/sbuild-approvals') {
      if (actor.id !== owner.id) return { status: 403, json: { error: 'Forbidden' } };
      if (body.action === 'list') return { json: { requests: pending ? [{
        user_id: user.id, requested_name: approvedName, requested_role: 'worker',
      }] : [] } };
      assert.deepEqual(body, { action: 'approve', user_id: user.id });
      assert.equal(pending, true);
      pending = false;
      accepted = true;
      return { json: { status: 'approved' } };
    }
    if (method === 'GET' && pathname === '/rest/v1/sbuild_profiles') {
      return { json: [{ full_name: actor.id === owner.id ? 'Synthetic Owner' : approvedName,
        role: actor.id === owner.id ? 'owner' : 'worker', active: actor.id === owner.id || accepted }] };
    }
    if (method === 'GET' && pathname === '/rest/v1/sbuild_projects') {
      return { json: actor.id === owner.id || accepted ? [project] : [] };
    }
    if (method === 'GET' && pathname.startsWith('/rest/v1/')) return { json: [] };
  };
  const candidate = await openPage(browser, mock(user));
  const supervisor = await openPage(browser, mock(owner));
  t.after(() => Promise.all([candidate.context.close(), supervisor.context.close()]));
  async function signIn({ page }, actor, hash = '') {
    await page.goto(siteOrigin + '/app.html' + hash);
    await page.waitForFunction(() => typeof document.getElementById('login').onsubmit === 'function');
    await page.locator('#email').fill(actor.email);
    await page.locator('#password').fill(password);
    await page.locator('#login button').first().click();
  }
  await signIn(candidate, user, '#invite=' + token);
  await status(candidate.page, /Запрошення отримано/);
  assert.equal(await candidate.page.locator('#reportProject option[data-project]').count(), 0);
  await candidate.page.locator('#invite summary').filter({ hasText: /^Приєднатися за кодом$/ }).click();
  await candidate.page.locator('#redeemForm [name=name]').fill(approvedName);
  await candidate.page.locator('#redeemForm button').click();
  await status(candidate.page, 'Заявку подано: pending');
  assert.equal(await candidate.page.locator('#reportProject option[data-project]').count(), 0);
  assert.equal(accepted, false);

  await signIn(supervisor, owner);
  await supervisor.page.locator('#navMenu').click();
  await supervisor.page.locator('#navMore [data-tab=invite]').click();
  await supervisor.page.locator('#invite summary').filter({ hasText: /^Заявки на підключення$/ }).click();
  await supervisor.page.locator('#loadApprovals').click();
  const request = supervisor.page.locator('#approvalList .item').filter({ hasText: approvedName });
  await request.getByRole('button', { name: 'Підтвердити' }).click();
  await status(supervisor.page, 'Заявку опрацьовано');
  await request.waitFor({ state: 'detached' });

  await candidate.page.reload();
  await candidate.page.locator('#identity').filter({ hasText: approvedName }).waitFor({ state: 'attached' });
  const option = candidate.page.locator('#reportProject option[data-project]');
  await option.waitFor({ state: 'attached' });
  assert.equal(await option.getAttribute('value'), project.id);
  assert.equal(accepted, true);
  candidate.assertClean();
  supervisor.assertClean();
});
