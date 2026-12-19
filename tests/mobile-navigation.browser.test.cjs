const assert = require('node:assert/strict');
const { test } = require('node:test');
const { devices } = require('playwright');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const email = 'mobile-navigation@example.invalid';
const password = 'mock-navigation-password';
const user = {
  id: '00000000-0000-4000-8000-000000000002',
  email,
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-11-26T00:00:00Z',
};
const projects = Array.from({ length: 15 }, (_, index) => ({
  id: String(index + 1),
  name: `Тестовий об’єкт ${index + 1}`,
  address: `Тестова адреса ${index + 1}`,
  status: 'active',
}));
const contacts = projects.map(project => ({
  id: `contact-${project.id}`,
  project_id: project.id,
  role: 'designer',
  name: `Дизайнер об’єкта ${project.id}`,
  telegram_connected: true,
}));
const questions = projects.map(project => ({
  id: `question-${project.id}`,
  project_id: project.id,
  recipient_contact_id: `contact-${project.id}`,
  recipient_role: 'designer',
  description: `Питання об’єкта ${project.id}`,
  status: 'sent',
}));

function mockSupabase({ method, pathname, searchParams, body }) {
  if (method === 'POST' && pathname === '/auth/v1/token' &&
      searchParams.get('grant_type') === 'password' &&
      body?.email === email && body?.password === password) {
    return {
      json: {
        access_token: 'mock-mobile-access',
        refresh_token: 'mock-mobile-refresh',
        expires_in: 3600,
        token_type: 'bearer',
        user,
      },
    };
  }
  if (method !== 'GET') return;
  switch (pathname) {
    case '/auth/v1/user':
      return { json: user };
    case '/rest/v1/sbuild_profiles':
      return { json: [{ user_id: user.id, full_name: 'Тестовий власник', role: 'owner', active: true }] };
    case '/rest/v1/sbuild_projects':
      return { json: projects };
    case '/rest/v1/rpc/sbuild_list_project_contacts':
      return { json: contacts };
    case '/rest/v1/sbuild_questions':
      return { json: questions };
    default:
      if (pathname.startsWith('/rest/v1/')) return { json: [] };
  }
}

async function openProjects(page) {
  await page.goto(`${siteOrigin}/app.html`);
  await page.waitForFunction(() => typeof document.getElementById('login').onsubmit === 'function');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.locator('#login button').first().click();
  await page.locator('[data-tab="projects"]:visible').first().click();
}

for (const device of ['Pixel 7', 'iPhone 13']) {
test(`${device} project navigation isolates contacts and questions across 15 projects`, async () => {
  const browser = await launchBrowser(device === 'iPhone 13' && process.env.BROWSER_TEST_WEBKIT === '1' ? 'webkit' : 'chromium');
  try {
    const { context, page, assertClean } = await openPage(browser, mockSupabase, devices[device]);
    try {
      await openProjects(page);

      const nav = page.locator('#sbuildObjectNav');
      const panel = page.locator('#sbuildObjectPanel');
      const tiles = nav.locator('.sbuild-object-tile');
      await tiles.last().waitFor({ state: 'visible' });
      assert.equal(await tiles.count(), projects.length);
      const [scrollWidth, viewportWidth] = await nav.evaluate(element => [
        element.getBoundingClientRect().right,
        window.innerWidth,
      ]);
      assert.ok(scrollWidth <= viewportWidth, 'project navigation fits the mobile viewport');

      const directDisclosure = title => panel.locator(':scope > details').filter({
        has: page.locator('summary').getByText(title, { exact: true }),
      });
      const questionSection = directDisclosure('Питання та погодження');
      const contactSection = directDisclosure('Контакти та спеціалісти');
      const selectProject = index => tiles.nth(index).tap();
      const activeQuestion = index => page.locator('#sbuildQuestionList').getByText(
        `Питання об’єкта ${index + 1}`, { exact: true },
      );

      await selectProject(0);
      await questionSection.locator(':scope > summary').tap();
      await activeQuestion(0).waitFor({ state: 'visible' });
      assert.equal(await activeQuestion(14).count(), 0);
      await questionSection.getByText('＋ Нове звернення', { exact: true }).tap();
      await page.locator('#sbuildQuestionForm').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#sbuildQuestionProject').inputValue(), projects[0].id);

      await contactSection.locator(':scope > summary').tap();
      await page.locator('#sbuildContactList').getByText(/Дизайнер об’єкта 1 ✓/).waitFor({ state: 'visible' });
      await page.locator('#sbuildQuestionForm').waitFor({ state: 'hidden' });
      assert.equal(await questionSection.getAttribute('open'), null);

      await selectProject(14);
      assert.equal(await contactSection.getAttribute('open'), null);
      await questionSection.locator(':scope > summary').tap();
      await activeQuestion(14).waitFor({ state: 'visible' });
      assert.equal(await activeQuestion(0).count(), 0);
      assert.equal(await page.locator('#sbuildQuestionProject').inputValue(), projects[14].id);

      const bottomNav = page.locator('#workspace > nav');
      const bounds = await bottomNav.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { position: getComputedStyle(element).position, left: rect.left, right: rect.right,
          bottomGap: innerHeight - rect.bottom, viewportWidth: innerWidth };
      });
      assert.equal(bounds.position, 'fixed');
      assert.ok(bounds.left >= 0 && bounds.right <= bounds.viewportWidth + 1, 'bottom navigation fits the viewport');
      assert.ok(bounds.bottomGap >= 0 && bounds.bottomGap <= 24, 'navigation is anchored to the bottom');
      const palette = await bottomNav.locator('#navAdd').evaluate(button => ({
        background: getComputedStyle(document.body).backgroundColor,
        accent: getComputedStyle(button).backgroundImage,
      }));
      const rgb = value => (value.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/g) ?? [])
        .map(color => color.match(/\d+/g).map(Number));
      assert.ok(rgb(palette.background).some(color => color.every(channel => channel < 64)),
        'the workspace background is dark');
      assert.ok(rgb(palette.accent).some(([red, green, blue]) => red > 180 && red > green && green > blue + 35),
        'the quick-action button uses a gold gradient');
      await bottomNav.locator('#navMenu').tap();
      await page.locator('#navMore').waitFor({ state: 'visible' });
      await page.locator('#closeNavMore').tap();
      await page.locator('#navMore').waitFor({ state: 'hidden' });
      await bottomNav.locator('[data-tab="reports"]').tap();
      await page.locator('#reports').waitFor({ state: 'visible' });
      const reports = page.locator('#reports');
      await reports.getByText('＋ Новий звіт', { exact: true }).tap();
      await reports.locator('#reportForm [name=description]').fill('Чернетка під час навігації');
      await bottomNav.locator('[data-tab="projects"]').tap();
      await page.getByRole('button', { name: 'Назад', exact: true }).tap();
      await reports.waitFor({ state: 'visible' });
      assert.equal(await reports.locator('#reportForm [name=description]').inputValue(), 'Чернетка під час навігації');
      await page.getByRole('button', { name: 'Назад', exact: true }).tap();
      await page.locator('#projects').waitFor({ state: 'visible' });
      await panel.waitFor({ state: 'hidden' });
      await reports.waitFor({ state: 'hidden' });
      await bottomNav.locator('[data-tab="projects"]').tap();
      await panel.waitFor({ state: 'hidden' });
      assert.equal(await nav.locator('.sbuild-object-tile.selected').count(), 0);
      assert.equal(await panel.locator('details[open]').count(), 0);
      assert.equal(await page.locator('#sbuildComms > details.sbuild-comms-fold').count(), 1);
      const projectForm = page.locator('#projectForm');
      await projectForm.waitFor({ state: 'hidden' });
      await bottomNav.locator('#navAdd').tap();
      await projectForm.waitFor({ state: 'visible' });
      assert.ok(await projectForm.locator('[name="name"]').isEnabled());
      const screens = ['projects', 'reports', 'invite', 'drawings', 'dashboard'];
      for (const tab of ['invite', 'drawings', 'dashboard']) {
        if (tab === 'dashboard') {
          await bottomNav.locator('[data-tab=dashboard]').tap();
        } else {
          await bottomNav.locator('#navMenu').tap();
          await page.locator('#navMore [data-tab=' + tab + ']').tap();
        }
        const screen = page.locator('#' + tab);
        await screen.waitFor({ state: 'visible' });
        for (const other of screens.filter(id => id !== tab)) {
          await page.locator('#' + other).waitFor({ state: 'hidden' });
        }
        const fits = await screen.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          return bounds.left >= -1 && bounds.right <= window.innerWidth + 1;
        });
        assert.equal(fits, true, tab + ' fits the mobile viewport');
      }
      assertClean();
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

}

test('320px long project title keeps More and Back actionable', async t => {
  const browser = await launchBrowser();
  let activeContext;
  t.after(async () => {
    try { await activeContext?.close(); }
    finally { await browser.close(); }
  });
  const title = 'Реконструкція багатофункціонального житлового комплексу з підземним паркінгом та технічними приміщеннями';
  const { context, page, assertClean } = await openPage(browser, request => {
    if (request.method === 'GET' && request.pathname === '/rest/v1/sbuild_projects') {
      return { json: [{ ...projects[0], name: title }] };
    }
    return mockSupabase(request);
  }, {
    ...devices['Pixel 7'],
    viewport: { width: 320, height: 640 },
    screen: { width: 320, height: 640 },
  });
  activeContext = context;
  await openProjects(page);
  const projectsScreen = page.locator('#projects');
  const cardName = projectsScreen.locator('#projectList article').getByText(title, { exact: true });
  await cardName.waitFor({ state: 'visible' });
  const tile = projectsScreen.locator('#sbuildObjectNav .sbuild-object-tile').filter({ hasText: title });
  await tile.tap();
  await projectsScreen.locator('#sbuildObjectPanel').waitFor({ state: 'visible' });

  const assertNoHorizontalScroll = async () => {
    const {viewport, width, offset} = await page.evaluate(() => ({
      viewport: innerWidth,
      width: document.scrollingElement.scrollWidth,
      offset: scrollX,
    }));
    assert.equal(viewport, 320);
    assert.ok(width <= viewport + 1, 'the document fits the narrow touch viewport');
    assert.equal(offset, 0);
  };
  await assertNoHorizontalScroll();
  await page.locator('#workspace > nav #navMenu').tap();
  const more = page.locator('#navMore');
  await more.waitFor({ state: 'visible' });
  await more.locator('[data-tab="drawings"]').tap();
  await page.locator('#drawings').waitFor({ state: 'visible' });
  await more.waitFor({ state: 'hidden' });
  await page.locator('#sectionBack').tap();
  await projectsScreen.waitFor({ state: 'visible' });
  await cardName.waitFor({ state: 'visible' });
  await assertNoHorizontalScroll();
  assertClean();
});

test('mock Telegram reply moves a sent question into the archive without a resend action', async () => {
  const question = { ...questions[0], id: '00000000-0000-4000-8000-000000009341', status: 'draft' };
  const reply = {
    id: '00000000-0000-4000-8000-000000009342',
    question_id: question.id,
    author_contact_id: question.recipient_contact_id,
    body: 'Тестова відповідь на звернення',
    created_at: '2026-11-26T00:01:00Z',
  };
  let sendCount = 0;
  let replyChecks = 0;
  let received = false;
  const browser = await launchBrowser();
  try {
    const { context, page, assertClean } = await openPage(browser, request => {
      const { method, pathname, searchParams, body } = request;
      if (method === 'POST' && pathname === '/functions/v1/sbuild-telegram' &&
          searchParams.get('action') === 'send' && body?.question_id === question.id) {
        sendCount += 1;
        question.status = 'sent';
        return { json: { ok: true } };
      }
      if (method === 'GET' && pathname === '/rest/v1/sbuild_questions') {
        return { json: [question] };
      }
      if (method === 'GET' && pathname === '/rest/v1/sbuild_question_messages') {
        if (searchParams.has('author_contact_id')) replyChecks += 1;
        return { json: received ? [reply] : [] };
      }
      return mockSupabase(request);
    });
    try {
      await page.clock.install();
      await openProjects(page);
      await page.locator('#sbuildObjectNav .sbuild-object-tile').first().click();
      const panel = page.locator('#sbuildObjectPanel');
      await panel.getByText('Питання та погодження', { exact: true }).click();
      const list = page.locator('#sbuildQuestionList');
      const send = list.getByRole('button', { name: 'Надіслати в Telegram' });
      await send.click();
      await list.getByText('Очікує відповіді').waitFor({ state: 'visible' });
      assert.equal(await send.count(), 0);

      const waitForReplyPoll = () => page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/rest/v1/sbuild_question_messages' &&
          url.searchParams.has('author_contact_id');
      });
      await Promise.all([waitForReplyPoll(), page.clock.runFor(30_000)]);
      assert.equal(replyChecks, 1);
      received = true;
      question.status = 'answered';
      await Promise.all([waitForReplyPoll(), page.clock.runFor(30_000)]);

      await page.locator('#status').getByText(/Отримано 1 відповідь/).waitFor({ state: 'visible' });
      await list.getByText('✓ Відповіді на питання · 1', { exact: true }).click();
      await list.locator('.sbuild-archive-project > summary').click();
      await list.locator('.sbuild-archive-question > summary').click();
      await list.getByText('Telegram · ' + reply.body, { exact: true }).waitFor({ state: 'visible' });
      assert.equal(await send.count(), 0);
      assert.equal(sendCount, 1);
      assertClean();
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Telegram retry distinguishes a refused request from ambiguous network delivery', async () => {
  const question = { ...questions[0], status: 'draft' };
  let sendCount = 0;
  let statusChecks = 0;
  let loadCount = 0;
  let loadedInitialQuestions = false;
  const browser = await launchBrowser();
  try {
    const { context, page, assertClean } = await openPage(browser, request => {
      const { method, pathname, searchParams, body } = request;
      if (method === 'POST' && pathname === '/functions/v1/sbuild-telegram' &&
          searchParams.get('action') === 'send' && body?.question_id === question.id) {
        sendCount += 1;
        if (sendCount === 1) return { status: 403, json: { error: 'Owner authorization required' } };
        return { abort: 'connectionreset' };
      }
      if (method === 'GET' && pathname === '/rest/v1/sbuild_questions') {
        if (searchParams.get('id') === `eq.${question.id}`) {
          statusChecks += 1;
          if (statusChecks === 1) return { status: 400, json: { message: 'Unavailable' } };
          return { json: [{ id: question.id, status: question.status }] };
        }
        loadCount += 1;
        if (!loadedInitialQuestions) return { status: 400, json: { message: 'Unavailable' } };
        return { json: [question] };
      }
      return mockSupabase(request);
    });
    try {
      await openProjects(page);
      const retryList = page.getByRole('button', { name: 'Оновити контакти та звернення' });
      await retryList.waitFor();
      assert.equal(loadCount, 1);
      loadedInitialQuestions = true;
      await retryList.click();
      await retryList.waitFor({ state: 'hidden' });
      assert.equal(loadCount, 2);

      await page.locator('#sbuildObjectNav .sbuild-object-tile').first().click();
      await page.locator('#sbuildObjectPanel').getByText('Питання та погодження', { exact: true }).click();
      const list = page.locator('#sbuildQuestionList');
      await list.getByRole('button', { name: 'Надіслати в Telegram' }).click();
      const sendAgain = list.getByRole('button', { name: 'Повторити відправлення' });
      await sendAgain.click();
      const check = list.getByRole('button', { name: 'Перевірити стан відправлення' });
      await check.click();
      await list.getByText('Не вдалося перевірити стан.', { exact: false }).waitFor();
      await check.click();
      await list.getByText('Доставку поки не підтверджено.', { exact: false }).waitFor();
      assert.equal(await sendAgain.count(), 0);

      question.status = 'sent';
      await check.click();
      await list.getByText('Очікує відповіді', { exact: true }).waitFor();
      assert.equal(await check.count(), 0);
      assert.equal(sendCount, 2);
      assert.equal(statusChecks, 3);
      assertClean();
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('mobile attachments resume failed uploads without duplicating a draft or photo', async () => {
  const browser = await launchBrowser();
  const savedDrafts = new Map();
  const savedMessages = new Map();
  const uploadedObjects = new Set();
  const uploads = [];
  let draftWrites = 0;
  let failedPdf = false;

  try {
    const { context, page, assertClean } = await openPage(browser, request => {
      const { method, pathname, searchParams, body, rawBody } = request;
      if (pathname === '/rest/v1/sbuild_questions') {
        if (method === 'GET') return { json: [...savedDrafts.values()] };
        if (method === 'POST' && searchParams.get('on_conflict') === 'id') {
          draftWrites += 1;
          savedDrafts.set(body.id, body);
          if (draftWrites === 1) return { abort: 'connectionreset' };
          return { status: 201, json: [] };
        }
      }
      if (pathname === '/rest/v1/sbuild_question_messages') {
        if (method === 'GET') return { json: [...savedMessages.values()] };
        if (method === 'POST' && searchParams.get('on_conflict') === 'id') {
          assert.ok(savedDrafts.has(body.question_id));
          assert.ok(uploadedObjects.has('/storage/v1/object/sbuild-question-media/' + body.media_path));
          savedMessages.set(body.id, body);
          return { status: 201, json: [] };
        }
      }
      if (method === 'GET' && pathname.startsWith('/storage/v1/object/info/sbuild-question-media/')) {
        const objectPath = pathname.replace('/object/info/', '/object/');
        return { status: uploadedObjects.has(objectPath) ? 200 : 404, json: {} };
      }
      if (pathname.startsWith('/storage/v1/object/sbuild-question-media/')) {
        if (method === 'POST' && rawBody?.length > 0) {
          uploads.push(pathname);
          if (pathname.endsWith('plan.pdf') && !failedPdf) {
            failedPdf = true;
            return { status: 400, json: { error: 'Unavailable' } };
          }
          uploadedObjects.add(pathname);
          return { json: { Key: pathname } };
        }
      }
      if (method === 'POST' && pathname.startsWith('/storage/v1/object/sign/sbuild-question-media/')) {
        return { json: { signedURL: '/object/sign/sbuild-question-media/mock/?token=mock' } };
      }
      return mockSupabase(request);
    }, devices['Pixel 7']);

    try {
      await openProjects(page);
      await page.locator('#sbuildObjectNav .sbuild-object-tile').first().tap();
      const panel = page.locator('#sbuildObjectPanel');
      await panel.getByText('Питання та погодження', { exact: true }).tap();
      await panel.getByText('＋ Нове звернення', { exact: true }).tap();
      const form = page.locator('#sbuildQuestionForm');
      const description = 'Відновлення завантаження креслення';
      await form.locator('#sbuildRecipientChoices').getByRole('button', { name: /Дизайнер об’єкта 1/ }).click();
      assert.equal(await form.locator('#sbuildQuestionContact').inputValue(), contacts[0].id);
      await form.locator('textarea').fill(description);
      const media = form.locator('input[type=file]');
      await media.setInputFiles({ name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid') });
      await form.getByRole('button', { name: 'Зберегти звернення' }).tap();
      await page.locator('#status').getByText(/Вкладення має бути фото/).waitFor();
      assert.equal(savedDrafts.size, 0);

      await media.setInputFiles([
        { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([255, 216, 255, 217]) },
        { name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') },
      ]);
      await form.getByRole('button', { name: 'Зберегти звернення' }).tap();
      await page.locator('#status').getByText(/Не вдалося підтвердити збереження/).waitFor();
      assert.equal(savedDrafts.size, 1);
      assert.equal(uploads.length, 0);

      const retry = form.getByRole('button', { name: 'Повторити збереження звернення' });
      await retry.tap();
      await page.locator('#status').getByText(/Не всі вкладення додано/).waitFor();
      assert.equal(savedMessages.size, 1);
      await retry.tap();
      await page.locator('#status').getByText(/Звернення створено/).waitFor();

      const list = page.locator('#sbuildQuestionList');
      await list.getByText(description, { exact: true }).waitFor();
      await list.getByText('Деталі та вкладення', { exact: true }).tap();
      await list.getByText(/photo\.jpg/).waitFor();
      await list.getByText(/plan\.pdf/).waitFor();
      assert.equal(draftWrites, 2);
      assert.equal(savedDrafts.size, 1);
      assert.equal(savedMessages.size, 2);
      assert.equal(uploads.filter(upload => upload.endsWith('photo.jpg')).length, 1);
      const pdfAttempts = uploads.filter(upload => upload.endsWith('plan.pdf'));
      assert.equal(pdfAttempts.length, 2);
      assert.equal(pdfAttempts[0], pdfAttempts[1]);
      assertClean();
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

for (const device of ['Pixel 7', 'iPhone 13']) {
  test(`${device} authentication controls fit all supported pages`, async t => {
    const browser = await launchBrowser(device === 'iPhone 13' && process.env.BROWSER_TEST_WEBKIT === '1' ? 'webkit' : 'chromium');
    t.after(() => browser.close());
    const { context, page, assertClean } = await openPage(browser, mockSupabase, devices[device]);
    t.after(() => context.close());
    const checkFit = async field => {
      const bounds = await field.boundingBox();
      assert.ok(bounds, 'the control is visible');
      assert.ok(bounds.width > 0 && bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width + 1,
        'the control fits the touch viewport');
    };

    for (const file of ['index.html', 'app.html', 'premium-dashboard.html', 'director.html']) {
      await page.goto(`${siteOrigin}/${file}`);
      await page.waitForFunction(() => typeof document.getElementById('login').onsubmit === 'function');
      await page.locator('#email').tap();
      await checkFit(page.locator('#login'));
      await checkFit(page.getByRole('button', { name: 'Увійти', exact: true }));
      if (file === 'director.html') {
        await checkFit(page.locator('#signup'));
        continue;
      }
      await page.locator('#showSignup').tap();
      await page.locator('#signupMethod').selectOption('phone');
      const number = page.locator('#signupPhone');
      await number.tap();
      await number.fill('+380000000000');
      await checkFit(number);
      await checkFit(page.locator('#signupSubmit'));
    }

    assertClean();
  });
}

test('project details are edited in place only after the server confirms the same ID', async () => {
  const browser = await launchBrowser();
  const entries = projects.slice(0, 2).map(project => ({ ...project }));
  const updates = [];
  let confirmUpdate = false;
  const flow = await openPage(browser, request => {
    if (request.pathname === '/rest/v1/sbuild_projects') {
      if (request.method === 'GET') return { json: entries };
      if (request.method === 'PATCH') {
        updates.push({ id: request.searchParams.get('id'), body: request.body });
        if (!confirmUpdate) return { json: [] };
        Object.assign(entries[0], request.body);
        return { json: { id: entries[0].id } };
      }
    }
    return mockSupabase(request);
  });
  try {
    const { page } = flow;
    await openProjects(page);
    const card = page.locator('#projectList article').first();
    await card.getByRole('button', { name: 'Редагувати об’єкт' }).click();
    await card.getByLabel('Назва об’єкта').fill('Оновлена назва');
    await card.getByLabel('Адреса об’єкта').fill('Оновлена адреса');
    await card.getByRole('button', { name: 'Зберегти зміни' }).click();
    await card.getByText('Не вдалося оновити об’єкт').waitFor();
    await card.getByText(projects[0].name, { exact: true }).waitFor();

    confirmUpdate = true;
    await card.getByRole('button', { name: 'Зберегти зміни' }).click();
    await card.getByText('Оновлена назва', { exact: true }).waitFor();
    await card.getByText('Оновлена адреса', { exact: true }).waitFor();
    assert.equal(await page.locator('#projectList article').count(), 2);
    assert.deepEqual(updates, Array(2).fill({
      id: 'eq.' + projects[0].id,
      body: { name: 'Оновлена назва', address: 'Оновлена адреса' },
    }));
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('drafts route by exact contact across design, management and building trades', async () => {
  const browser = await launchBrowser();
  const project = projects[0];
  const recipients = [
    { id: 'designer-a', role: 'designer', name: 'Дизайнер А' },
    { id: 'foreman-a', role: 'foreman', name: 'Виконроб А' },
    { id: 'director-a', role: 'director', name: 'Директор А' },
    { id: 'electrician-a', role: 'other', name: 'Електрик А' },
    { id: 'plumber-a', role: 'other', name: 'Сантехнік А' },
  ].map(contact => ({ ...contact, project_id: project.id, telegram_connected: true }));
  const foreign = [
    { ...recipients[0], id: 'designer-b', name: 'Дизайнер Б', project_id: projects[1].id },
    { ...recipients.at(-1), id: 'plumber-b', name: 'Сантехнік Б', project_id: projects[1].id },
  ];
  const drafts = [];
  const flow = await openPage(browser, request => {
    const { method, pathname, body } = request;
    if (method === 'GET' && pathname.endsWith('/rpc/sbuild_list_project_contacts')) {
      return { json: [...recipients, ...foreign] };
    }
    if (pathname.endsWith('/sbuild_questions')) {
      if (method === 'GET') return { json: drafts };
      if (method === 'POST') {
        drafts.push(body);
        return { status: 201, json: {} };
      }
    }
    return mockSupabase(request);
  });
  try {
    const { page } = flow;
    await openProjects(page);
    await page.locator('#sbuildObjectNav .sbuild-object-tile').first().click();
    const panel = page.locator('#sbuildObjectPanel');
    await panel.getByText('Питання та погодження', { exact: true }).click();
    await panel.getByText('＋ Нове звернення', { exact: true }).click();
    const form = page.locator('#sbuildQuestionForm');
    const picker = page.locator('#sbuildQuestionContact');
    await form.waitFor({ state: 'visible' });
    await picker.locator('option[value="designer-a"]').waitFor({ state: 'attached' });
    assert.equal(await picker.locator('option[value="designer-b"], option[value="plumber-b"]').count(), 0);
    for (const [index, contact] of recipients.entries()) {
      if (await form.isHidden()) await panel.getByText('＋ Нове звернення', { exact: true }).click();
      const choices = form.locator('#sbuildRecipientChoices button');
      assert.ok((await choices.allTextContents()).some(label => label.includes(contact.name)),
        'expected ' + contact.name + ' in ' + (await choices.allTextContents()).join(', '));
      await choices.filter({ hasText: contact.name }).click();
      assert.equal(await picker.inputValue(), contact.id);
      await form.locator('[name="description"]').fill('Синтетичне звернення ' + contact.name);
      await form.getByRole('button', { name: 'Зберегти звернення' }).click();
      await page.waitForFunction(() => document.querySelector('#sbuildQuestionForm button[type="submit"]').disabled === false);
      assert.equal(drafts.length, index + 1);
      assert.deepEqual(Object.fromEntries(['project_id', 'recipient_contact_id', 'recipient_role', 'status']
        .map(key => [key, drafts[index][key]])), {
        project_id: project.id, recipient_contact_id: contact.id, recipient_role: contact.role, status: 'draft'
      });
    }
    flow.assertClean();
  } finally {
    await browser.close();
  }
});

test('project editor changes language in place without losing the unsaved object details', async () => {
  const browser = await launchBrowser();
  const flow = await openPage(browser, mockSupabase);
  try {
    const {page} = flow;
    await openProjects(page);
    const card = page.locator('#projectList article').first();
    await card.getByRole('button', { name: 'Редагувати об’єкт' }).click();
    await card.getByLabel('Назва об’єкта').fill('Чернетка назви');
    await card.getByLabel('Адреса об’єкта').fill('Чернетка адреси');
    const language = page.locator('[data-app-language]');
    await language.selectOption('en');
    assert.equal(await card.getByLabel('Project name', { exact: true }).count(), 1);
    assert.equal(await card.getByLabel('Project name', { exact: true }).inputValue(), 'Чернетка назви');
    assert.equal(await card.getByLabel('Project address', { exact: true }).inputValue(), 'Чернетка адреси');
    assert.equal(await card.getByRole('button', {name:'Save changes'}).isVisible(), true);
    await language.selectOption('ru');
    await card.getByRole('button', {name:'Отменить'}).click();
    assert.equal(await card.getByRole('button', {name:'Редактировать объект'}).isVisible(), true);
    assert.equal(flow.seen.some(({method,pathname}) => method === 'PATCH' && pathname.endsWith('/sbuild_projects')), false);
    flow.assertClean();
  } finally {
    await flow.context.close();
    await browser.close();
  }
});

test('a pending project edit does not report success or reload after sign-out starts', async()=>{
  const browser=await launchBrowser();
  let finishSave,finishLogout,saveStarted,logoutStarted,closing=false;
  const saveRequest=new Promise(resolve=>{saveStarted=resolve;});
  const logoutRequest=new Promise(resolve=>{logoutStarted=resolve;});
  const saveResult=new Promise(resolve=>{finishSave=resolve;});
  const logoutResult=new Promise(resolve=>{finishLogout=resolve;});
  let authenticated=true, lateListReads=0;
  const flow=await openPage(browser,async request=>{
    const {method,pathname}=request;
    if(method==='PATCH'&&pathname==='/rest/v1/sbuild_projects'){
      saveStarted();
      await saveResult;
      return {json:{id:projects[0].id}};
    }
    if(method==='POST'&&pathname==='/auth/v1/logout'){
      closing=true;
      logoutStarted();
      await logoutResult;
      authenticated=false;
      return {status:204};
    }
    if(method==='GET'&&pathname==='/auth/v1/user'&&!authenticated)return {json:null};
    if(method==='GET'&&pathname==='/rest/v1/sbuild_projects'&&closing)lateListReads++;
    return mockSupabase(request);
  });
  try {
    const {page}=flow;
    await openProjects(page);
    const card=page.locator('#projectList article').first();
    await card.getByRole('button',{name:'Редагувати об’єкт'}).click();
    await card.getByLabel('Назва об’єкта').fill('Назва QA в очікуванні');
    const save=card.locator('form button').first();
    await save.click();
    await saveRequest;
    await page.locator('#navMenu').click();
    await page.locator('#navExit').click();
    await logoutRequest;
    const ack=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().includes('/sbuild_projects'));
    finishSave();
    await ack;
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Об’єкт оновлено')||
      (()=>{const button=document.querySelector('#projectList form button:not([type])');
        return button?.disabled===false&&button.getAttribute('aria-disabled')!=='true';})());
    assert.doesNotMatch(await page.locator('#status').textContent(),/Об’єкт оновлено/);
    assert.equal(lateListReads,0);
    finishLogout();
    await page.locator('#login').waitFor({state:'visible'});
    flow.assertClean();
  } finally {
    finishSave(); finishLogout();
    await flow.context.close();
    await browser.close();
  }
});
