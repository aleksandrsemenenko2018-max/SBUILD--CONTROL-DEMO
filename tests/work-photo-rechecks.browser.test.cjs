const assert = require('node:assert/strict');
const { test } = require('node:test');
const { launchBrowser, openPage, siteOrigin } = require('./browser-fixture.cjs');

const id = value => '00000000-0000-4000-8000-' + String(value).padStart(12, '0');
const projectId = id(41);
const reportId = id(42);
const zoneId = id(43);
const taskId = id(44);
const owner = { id: id(45), email: 'owner@example.invalid', aud: 'authenticated', role: 'authenticated' };
const worker = { id: id(46), email: 'reviewer@example.invalid', aud: 'authenticated', role: 'authenticated' };
const originalWorker = id(47);
const task = { id: taskId, title: 'Оздоблення кімнати', due_on: '2026-12-02' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');

function fixture() {
  let handoff;
  const uploads = new Set();
  const accepted = [];
  const submissions = [];
  const photos = [];
  let registrationFailure = true;
  const rpc = '/rest/v1/rpc/sbuild_';
  return {
    uploads, submissions, accepted,
    mock: user => ({ method, pathname, searchParams, body, rawBody }) => {
      const director = user === owner;
      if (method === 'POST' && pathname === '/auth/v1/token') {
        return { json: { access_token: 'mock-access', refresh_token: 'mock-refresh', expires_in: 3600, user } };
      }
      if (method === 'POST' && director && pathname === rpc + 'assign_work_photo_recheck' &&
          body?.p_report_id === reportId && body.p_next_assignment_id === taskId) {
        handoff = { report_id: reportId, project_id: projectId, next_assignment_id: taskId, status: 'pending' };
        return { json: null };
      }
      if (method === 'POST' && !director && pathname.startsWith('/storage/v1/object/sbuild-work-photos/' + projectId + '/' + reportId + '/') &&
          rawBody?.length) {
        const path = pathname.split('/sbuild-work-photos/')[1];
        uploads.add(path);
        return { json: { Key: path } };
      }
      if (method === 'POST' && !director && pathname === rpc + 'submit_work_photo_recheck' && body?.p_report_id === reportId &&
          uploads.has(body.p_storage_path)) {
        submissions.push(body.p_storage_path);
        if (registrationFailure) {
          registrationFailure = false;
          return { status: 400, json: { message: 'Blocked by mock network' } };
        }
        const proof = id(80 + photos.length);
        photos.push({ id: proof, note: body.p_note, stage: 'hidden_recheck', storage_path: body.p_storage_path });
        handoff = { ...handoff, status: 'submitted', photo_id: proof, review_note: '' };
        return { json: proof };
      }
      if (method === 'POST' && director && pathname === rpc + 'review_work_photo_recheck' && body?.p_report_id === reportId &&
          body.p_photo_id === handoff?.photo_id && handoff.status === 'submitted') {
        if (body.p_accept) accepted.push(body.p_photo_id);
        handoff = { ...handoff, status: body.p_accept ? 'accepted' : 'changes_requested', review_note: body.p_note };
        return { json: null };
      }
      if (method !== 'GET') return;
      if (pathname === '/auth/v1/user') return { json: user };
      if (pathname === '/rest/v1/sbuild_profiles') return { json: [{ full_name: 'Test User', active: true, role: director ? 'owner' : 'worker' }] };
      if (pathname === '/rest/v1/sbuild_projects') return { json: [{ id: projectId, name: 'Тестовий об’єкт' }] };
      if (pathname === '/rest/v1/sbuild_work_reports') {
        return { json: director && searchParams.get('project_id') === 'eq.' + projectId ? [{
          id: reportId, project_id: projectId, zone_id: zoneId, worker_id: originalWorker,
          description: 'Роботи перед закриттям', work_date: '2026-11-20', status: 'foreman_approved',
        }] : [] };
      }
      if (pathname === '/rest/v1/sbuild_work_photo_requirements' && director) {
        return { json: [{ required_before: false, required_after: false, hidden_work: true, requires_recheck: true }] };
      }
      if (pathname === '/rest/v1/sbuild_work_photos' && director) return { json: photos };
      if (pathname === '/rest/v1/sbuild_work_assignments' && director && searchParams.get('zone_id') === 'eq.' + zoneId &&
          searchParams.get('assigned_to') === 'neq.' + originalWorker) return { json: [task] };
      if (pathname === '/rest/v1/sbuild_work_photo_rechecks') {
        const scoped = director ? searchParams.get('report_id') === 'eq.' + reportId : searchParams.get('reviewer_id') === 'eq.' + worker.id;
        return { json: scoped && handoff ? [{ ...handoff, sbuild_work_assignments: { title: task.title } }] : [] };
      }
      if (pathname.startsWith('/rest/v1/')) return { json: [] };
    },
  };
}

async function openPhotoPanel(page, user, afterOpen = () => {}) {
  await page.goto(siteOrigin + '/app.html');
  await page.waitForFunction(() => typeof document.querySelector('#login').onsubmit === 'function');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill('mock-password');
  await page.locator('#login button').first().click();
  await page.locator('[data-tab="reports"]:visible').first().click();
  await page.locator('#sbuildPhotos > summary').click();
  await afterOpen();
  await page.locator('#photoProject option[value="' + projectId + '"]').waitFor({ state: 'attached' });
}

test('the multilingual hidden-work recheck preserves selection and notes from assignment through the accepted retake', async () => {
  const browser = await launchBrowser();
  try {
    const fake = fixture();
    const director = await openPage(browser, fake.mock(owner));
    const { promise: projectsReady, resolve: releaseProjects } = Promise.withResolvers();
    const mockWorker = fake.mock(worker);
    const successor = await openPage(browser, async request => {
      if (request.pathname === '/rest/v1/sbuild_projects') await projectsReady;
      return mockWorker(request);
    });
    await openPhotoPanel(director.page, owner);
    const report = director.page.locator('#photoReport');
    const selectReport = async () => {
      await report.selectOption('');
      await report.selectOption(reportId);
    };
    await report.locator('option[value="' + reportId + '"]').waitFor({ state: 'attached' });
    await selectReport();
    const manager = director.page.locator('#workPhotoRecheckManager');
    await manager.getByLabel('Наступне завдання в цій зоні').waitFor();
    const directorLanguage=director.page.locator('[data-app-language]');
    await directorLanguage.selectOption('en');
    const englishAssignment=manager.getByLabel('Next assignment in this zone');
    assert.equal(await englishAssignment.count(),1);
    await englishAssignment.selectOption(taskId);
    await directorLanguage.selectOption('ru');
    assert.equal(await manager.getByLabel('Следующее задание в этой зоне').inputValue(),taskId);
    await manager.getByRole('button', { name: 'Назначить повторную проверку' }).click();
    await manager.getByText('Ожидаем фото следующего специалиста.').waitFor();
    await directorLanguage.selectOption('uk');

    await openPhotoPanel(successor.page, worker, async () => {
      try {
        assert.equal(await successor.page.locator('#photoProject option').count(), 0);
      } finally {
        releaseProjects();
      }
    });
    const queue = successor.page.locator('#workPhotoRecheckQueue');
    await queue.locator('summary').getByText(/Мої повторні перевірки · 1/).click();
    const choosePhoto = note => Promise.all([
      queue.locator('input[type=file]').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: png }),
      queue.getByLabel('Коментар до повторного фото').fill(note),
    ]);
    const send = queue.getByRole('button', { name: 'Надіслати повторне фото' });
    await choosePhoto('Початкове фото');
    const successorLanguage=successor.page.locator('[data-app-language]');
    await successorLanguage.selectOption('en');
    assert.equal(await queue.getByLabel('Retake note').inputValue(),'Початкове фото');
    assert.equal(await queue.locator('input[type=file]').evaluate(input=>input.files[0]?.name),'proof.png');
    assert.equal(fake.uploads.size,0);
    await queue.getByRole('button',{name:'Submit retake'}).click();
    await queue.getByText('The photo was uploaded. Retry saving it.',{exact:true}).waitFor();
    await successorLanguage.selectOption('ru');
    await queue.getByText('Фото загружено. Повторите сохранение.',{exact:true}).waitFor();
    await queue.getByRole('button',{name:'Отправить повторное фото'}).click();
    await queue.getByText('Фото на проверке руководителя.',{exact:true}).waitFor();
    await successorLanguage.selectOption('uk');
    assert.equal(fake.uploads.size, 1);
    assert.equal(fake.submissions[0], fake.submissions[1]);
    assert.equal(await successor.page.locator('#workPhotoRecheckManager').isVisible(), false);

    await selectReport();
    await directorLanguage.selectOption('en');
    await manager.getByRole('button', { name: 'Request another photo' }).click();
    await manager.getByText('Describe what needs to change.',{exact:true}).waitFor();
    await manager.getByLabel('Review note').fill('Покажіть край кімнати');
    await directorLanguage.selectOption('ru');
    assert.equal(await manager.getByLabel('Комментарий проверки').inputValue(),'Покажіть край кімнати');
    await manager.getByRole('button', { name: 'Вернуть на повторное фото' }).click();
    await manager.getByText('Нужно сделать новое фото.',{exact:true}).waitFor();
    await directorLanguage.selectOption('uk');

    await queue.getByRole('button', { name: 'Оновити повторні перевірки' }).click();
    await queue.getByText('Покажіть край кімнати').waitFor();
    await choosePhoto('Повторний кадр');
    await send.click();
    await queue.getByText('Фото на перевірці керівника.').waitFor();
    await selectReport();
    await manager.getByRole('button', { name: 'Прийняти повторне фото' }).click();
    await manager.getByText('Повторне фото прийнято. Цю вимогу виконано.').waitFor();
    assert.equal(fake.uploads.size, 2);
    assert.deepEqual(fake.accepted, [id(81)]);
    assert.equal(await director.page.locator('#photoUploadForm select option[value=hidden_recheck]').count(), 0);
    director.assertClean();
    successor.assertClean();
  } finally {
    await browser.close();
  }
});
