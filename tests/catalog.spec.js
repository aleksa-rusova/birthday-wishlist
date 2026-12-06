import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { adminId, createTestDb, runRpc, testOrigin } from './fixture.js';

const demoUrl = 'http://127.0.0.1:5191/';
const liveUrl = 'http://127.0.0.1:5192/';
const sberUrl = 'https://sber.example/collection';
const tbankUrl = 'https://tbank.example/collection';

const card = (page, title) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const modal = (page) => page.getByRole('dialog');

async function openCard(page, title) {
  await card(page, title).getByRole('button').first().click();
  await expect(modal(page)).toBeVisible();
}

for (const width of [1440, 620, 390, 360]) {
  test(`catalog layout and filtering at ${width}px`, async ({ page }, testInfo) => {
    const failures = [];
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('response', (response) => { if (response.status() >= 400) failures.push(response.url()); });
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page.goto(demoUrl);
    await expect(page.getByRole('article')).toHaveCount(15);
    await expect(page.locator('.gift-card .price')).toHaveCount(11);
    await expect(card(page, 'Спектакль «Маршрут перестроен»')).toContainText(/≈\s7\s500\s₽ за билет/);
    await expect(card(page, 'Спектакль «Маршрут перестроен»').getByRole('link', { name: '«Маршрут перестроен»' }))
      .toHaveAttribute('href', 'https://t.me/perestroen_rusova');
    await expect(card(page, 'Выходные за городом')).toContainText(/30\s000\s₽/);
    await expect(card(page, 'Минус месяц ипотеки')).toContainText('Любая сумма');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, (img) => {
        img.loading = 'eager';
        return img.decode();
      }));
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(await page.locator('#greeting').evaluate((heading) => heading.scrollWidth - heading.clientWidth)).toBeLessThanOrEqual(1);
    const shortControls = await page.locator('button:visible, a:visible:not(.description a)').evaluateAll((nodes) =>
      nodes.filter((node) => node.getBoundingClientRect().height < 44).map((node) => node.textContent));
    expect(shortControls).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('catalog.png'), fullPage: true });
    await page.screenshot({ path: testInfo.outputPath('cover.png') });
    await page.getByRole('button', { name: 'Подарить целиком', exact: true }).click();
    await expect(page.getByRole('article')).toHaveCount(12);
    await openCard(page, 'Подарочный набор Curaprox');
    await expect(modal(page).getByRole('link', { name: 'Набор на Ozon' })).toHaveAttribute('href', /ozon\.ru.*1442845661/);
    await expect(modal(page).getByRole('link', { name: 'Набор на Wildberries' })).toHaveAttribute('href', /wildberries\.ru.*128710220/);
    await page.screenshot({ path: testInfo.outputPath('gift.png') });
    await page.keyboard.press('Escape');
    await expect(card(page, 'Подарочный набор Curaprox').getByRole('button')).toBeFocused();
    await page.getByRole('button', { name: 'Сборы', exact: true }).click();
    await expect(page.getByRole('article')).toHaveCount(4);
    await expect(card(page, 'Диктофон PLAUD NotePin S').getByRole('progressbar'))
      .toHaveAccessibleName(/Собрано 0\s₽ из 23\s990\s₽/);
    await expect(card(page, 'Просто скинуться')).toContainText('Любая сумма');
    await openCard(page, 'Выходные за городом');
    await expect(modal(page).getByText('Банковские ссылки появятся здесь.')).toBeVisible();
    await expect(modal(page).getByRole('link', { name: 'Вили Улей' })).toHaveAttribute('href', 'https://villy-uley.ru/');
    await expect(modal(page).getByRole('link', { name: 'Астроглэмпинг · Astroglamp' })).toHaveAttribute('href', 'https://astroglamp.ru/');
    await expect(modal(page).getByRole('link', { name: 'Открыть сбор в банке' })).toHaveCount(0);
    expect(failures).toEqual([]);
  });
}

test('preview uses the real gift links and admin release updates another tab', async ({ context, page }) => {
  await page.goto(demoUrl);
  const headings = page.locator('#gift-grid h3');
  await expect(headings).toHaveCount(15);
  const order = await headings.allTextContents();
  expect(order[order.indexOf('Выходные за городом') + 1]).toBe('Книга «Пензенский ажурный платок»');
  await openCard(page, 'Книга «Пензенский ажурный платок»');
  await expect(modal(page)).toContainText(/≈\s1\s700\s₽/);
  await expect(modal(page).getByRole('link', { name: 'Книга на Ozon' })).toHaveAttribute('href', /2616277301\/$/);
  await page.keyboard.press('Escape');
  await openCard(page, 'Новый год в Хогвартсе');
  const orchestra = modal(page).getByRole('link', { name: 'Билеты Imperial Orchestra · Москва' });
  const link = new URL(await orchestra.getAttribute('href'));
  expect(link.searchParams.get('tfc_charact:7276582[1654963531]')).toBe('Москва');
  expect(link.hash).toBe('#tickets');
  await page.keyboard.press('Escape');
  await openCard(page, 'Ремешок DAPROSTO для телефона');
  await expect(modal(page).getByRole('link', { name: 'Светло-розовый ремешок DAPROSTO' })).toHaveAttribute('href', /5930513227\?do-waremd5=/);
  await page.keyboard.press('Escape');
  await openCard(page, 'Пауэрбанк MagSafe');
  await expect(modal(page).getByText(/10 000 мА·ч/)).toBeVisible();
  await page.keyboard.press('Escape');
  await openCard(page, 'Not a Perfume Superdose');
  await expect(modal(page).getByRole('link', { name: 'Not a Perfume Superdose в «Золотом Яблоке»' }))
    .toHaveAttribute('href', 'https://goldapple.ru/26661500002-not-a-perfume-superdose');
  await expect(modal(page)).toContainText(/10\s956\s₽ за 100 мл/);
  await page.keyboard.press('Escape');
  await openCard(page, 'Диктофон PLAUD NotePin S');
  await expect(modal(page).getByRole('progressbar')).toHaveAttribute('max', '2399000');
  await expect(modal(page).getByRole('link', { name: 'PLAUD NotePin S в магазине «Вспомни всё»' }))
    .toHaveAttribute('href', 'https://vspomni-vse.ru/products/plaud-notepin-s/');
  await expect(modal(page).getByRole('button', { name: 'Подтвердить бронь' })).toBeVisible();
  await page.keyboard.press('Escape');
  await openCard(page, 'Платок с принтом');
  await expect(modal(page).getByRole('link')).toHaveCount(4);
  const favorites = ['103763352017', '5408294226', '5701260248', '103558879269'];
  const shownHrefs = await modal(page).getByRole('link').evaluateAll((links) => links.map((a) => a.href));
  expect(shownHrefs.map((href) => new URL(href).pathname.split('/').at(-1))).toEqual(favorites);
  await expect(modal(page).getByText('Ещё варианты', { exact: true })).toHaveCount(0);
  await modal(page).getByRole('button', { name: 'Подтвердить бронь' }).click();
  await expect(modal(page).getByRole('button', { name: 'Отменить бронь' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card(page, 'Платок с принтом').getByRole('button', { name: /Моя бронь/ })).toBeVisible();
  const admin = await context.newPage();
  await admin.goto(`${demoUrl}admin.html`);
  admin.on('dialog', (confirm) => confirm.accept());
  await admin.getByRole('button', { name: 'Снять бронь' }).click();
  await expect(card(page, 'Платок с принтом').getByText('Можно подарить', { exact: true })).toBeVisible();
});

function testToken() {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: adminId, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.ZHVtbXk`;
}

async function attachTestApi(context, db) {
  const token = testToken();
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'POST, GET, OPTIONS',
  };
  await context.route(tbankUrl, (route) => route.fulfill({ body: 'Test bank collection' }));
  await context.route(`${testOrigin}/**`, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (pathname === '/auth/v1/token') {
      return route.fulfill({
        headers, json: {
          access_token: token, refresh_token: 'test-only', token_type: 'bearer', expires_in: 3600,
          user: { id: adminId, aud: 'authenticated', role: 'authenticated', email: 'owner@example.test' },
        },
      });
    }
    const match = pathname.match(/^\/rest\/v1\/rpc\/wishlist_(\w+)$/);
    if (!match) return route.fulfill({ status: 404, headers, json: { message: 'Unexpected route' } });
    const isAdmin = request.headers().authorization === `Bearer ${token}`;
    try {
      const result = await runRpc(db, isAdmin ? 'authenticated' : 'anon', match[1],
        request.postDataJSON() ?? {}, isAdmin ? adminId : '');
      return route.fulfill({ headers, json: result ?? null });
    } catch (error) {
      return route.fulfill({ status: 400, headers, json: { message: error.message, code: error.code } });
    }
  });
}

test('the recorder shows a collection goal and can still be reserved', async ({ context, page }) => {
  const db = await createTestDb();
  try {
    const recorderSql = new URL('../supabase/updates/2026-12-05-plaud-notepin-s.sql', import.meta.url);
    await db.exec(await readFile(recorderSql, 'utf8'));
    await db.query(`insert into wishlist_private.fund_banks (gift_id, bank, url, received) values
      ('birthday-fund', 'tbank', $1, 0), ('plaud-notepin-s', 'tbank', null, 500000)`, [tbankUrl]);
    await attachTestApi(context, db);
    await page.goto(liveUrl);
    const recorder = card(page, 'Диктофон PLAUD NotePin S');
    await expect(recorder.getByRole('progressbar')).toHaveAttribute('value', '500000');
    await expect(recorder.getByRole('button').first()).toHaveAccessibleName(/Скинуться/);
    await expect(recorder.getByRole('button').first()).toHaveClass(/primary/);
    await recorder.getByRole('button', { name: /Скинуться/ }).click();
    await expect(modal(page).getByRole('link', { name: 'Т-Банк' })).toHaveAttribute('href', tbankUrl);
    await modal(page).getByRole('button', { name: 'Купить самому' }).click();
    await expect(modal(page).getByRole('button', { name: 'Подтвердить бронь' })).toBeVisible();
  } finally {
    await db.close();
  }
});

test('guests reserve independently and choose between reconciled bank collections', async ({ browser }) => {
  const db = await createTestDb();
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext()));
  try {
    await Promise.all(contexts.map((context) => attachTestApi(context, db)));
    const [alice, bob, owner] = await Promise.all(contexts.map((context) => context.newPage()));
    const guests = [alice, bob];
    await Promise.all(guests.map((page) => page.goto(liveUrl)));
    await Promise.all(guests.map((page) => openCard(page, 'Книга о фотографии')));
    await Promise.all(guests.map((page) => modal(page).getByRole('button', { name: 'Подтвердить бронь' }).click()));
    await expect.poll(async () => (await Promise.all(guests.map((page) =>
      modal(page).getByRole('button', { name: 'Отменить бронь' }).count()))).reduce((a, b) => a + b)).toBe(1);
    const winner = await modal(alice).getByRole('button', { name: 'Отменить бронь' }).count() ? alice : bob;
    const loser = winner === alice ? bob : alice;
    await expect(modal(loser).getByText('Уже заняли', { exact: true })).toBeVisible();
    await expect(modal(winner).getByRole('link', { name: 'Открыть магазин' })).toHaveAttribute('href', 'https://shop.example/book');
    await modal(winner).getByRole('button', { name: 'Отменить бронь' }).click();
    await expect(modal(winner).getByText('Можно подарить')).toBeVisible();
    await Promise.all(guests.map((page) => page.reload()));
    await expect(card(loser, 'Книга о фотографии').getByText('Можно подарить')).toBeVisible();

    await owner.setViewportSize({ width: 390, height: 844 });
    await owner.goto(`${liveUrl}admin.html`);
    await owner.getByLabel('Почта').fill('owner@example.test');
    await owner.getByLabel('Пароль').fill('test-only-password');
    await owner.getByRole('button', { name: 'Войти' }).click();
    const configure = async (name, url, amount, giftId = 'weekend') => {
      const form = owner.locator(`details[data-bank-key="${giftId}-${name}"]`);
      const giftSettings = form.locator('..');
      if (await giftSettings.getAttribute('open') === null) await giftSettings.locator(':scope > summary').click();
      await expect(form).toBeVisible();
      if (await form.getAttribute('open') === null) await form.locator('summary').click();
      await form.getByLabel('Ссылка на сбор').fill(url);
      await form.getByLabel('Получено, ₽').fill(amount);
      await form.getByRole('button', { name: 'Сохранить' }).click();
      await expect(owner.getByRole('status')).toHaveText('Сбор обновлён.');
    };
    await configure('sber', sberUrl, '600');
    await configure('tbank', tbankUrl, '800');
    await configure('tbank', tbankUrl, '100', 'birthday-fund');
    await configure('tbank', '', '500', 'book');
    expect(await owner.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await bob.reload();
    await openCard(bob, 'Выходные за городом');
    await expect(modal(bob)).toContainText(/1\s400\s₽/);
    await expect(modal(bob).getByRole('textbox')).toHaveCount(0);
    await expect(modal(bob).getByRole('link', { name: 'Сбер', exact: true })).toHaveAttribute('href', sberUrl);
    await expect(modal(bob).getByRole('link', { name: 'ВТБ', exact: true })).toHaveCount(0);
    const [bank] = await Promise.all([
      contexts[1].waitForEvent('page'),
      modal(bob).getByRole('link', { name: 'Т-Банк', exact: true }).click(),
    ]);
    await expect(bank.getByText('Test bank collection')).toBeVisible();
    await bank.close();
    await expect(modal(bob)).toContainText(/1\s400\s₽/);
    await configure('sber', sberUrl, '1200');
    await bob.reload();
    await expect(card(bob, 'Выходные за городом').getByText('Собрано', { exact: true })).toBeVisible();
    await openCard(bob, 'Выходные за городом');
    await expect(modal(bob).getByRole('link', { name: 'Сбер', exact: true })).toHaveCount(0);
    await bob.keyboard.press('Escape');

    const book = card(bob, 'Книга о фотографии');
    await expect(book).toContainText(/Получено 500\s₽/);
    await book.getByRole('button', { name: /Скинуться/ }).click();
    await expect(modal(bob).getByRole('link', { name: 'Т-Банк' })).toHaveAttribute('href', tbankUrl);
    await expect(modal(bob).getByText('«Книга о фотографии»', { exact: true })).toBeVisible();
    await modal(bob).getByRole('button', { name: 'Купить самому' }).click();
    await modal(bob).getByRole('button', { name: 'Подтвердить бронь' }).click();
    await expect(modal(bob).getByText('Подарок за тобой', { exact: true })).toBeVisible();
    await expect(book.getByRole('button', { name: /Скинуться/ })).toHaveCount(0);
    await owner.getByRole('button', { name: 'Обновить' }).click();
    owner.on('dialog', (confirm) => confirm.accept());
    await owner.getByRole('button', { name: 'Снять бронь' }).click();
    await expect(owner.getByRole('status')).toHaveText('Бронь снята.');
    await bob.reload();
    await openCard(bob, 'Книга о фотографии');
    await modal(bob).getByRole('button', { name: 'Подтвердить бронь' }).click();
    await expect(modal(bob).getByText('Подарок за тобой', { exact: true })).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await db.close();
  }
});
