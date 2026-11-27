import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { adminId, asRole, createTestDb, runRpc, visitorId } from './fixture.js';

test('the migrations enforce independent reservations, private reconciliation and notifications', async (t) => {
  const db = await createTestDb();
  t.after(() => db.close());
  const guest = (name, body) => runRpc(db, 'anon', name, body);
  const admin = (name, body) => runRpc(db, 'authenticated', name, body, adminId);
  const book = async (tokens = []) => (await guest('catalog', { p_tokens: tokens }))[0];
  const weekend = async () => (await guest('catalog', { p_tokens: [] })).find(({ id }) => id === 'weekend');

  await t.test('only one guest wins a booking and only its owner can cancel it', async () => {
    const first = randomUUID();
    const second = randomUUID();
    const [accepted, conflict] = await Promise.all([first, second].map((token) =>
      guest('reserve', { p_gift: 'book', p_token: token })));
    assert.equal(Number(accepted) + Number(conflict), 1);
    const owner = accepted ? first : second;
    const other = accepted ? second : first;
    assert.equal(await guest('reserve', { p_gift: 'book', p_token: owner }), true);
    assert.equal((await book()).purchaseUrl, null);
    assert.equal((await book([other])).mine, false);
    assert.equal((await book([owner])).purchaseUrl, 'https://shop.example/book');
    await guest('release', { p_gift: 'book', p_token: other });
    assert.equal((await book()).reserved, true);
    await guest('release', { p_gift: 'book', p_token: owner });
    assert.equal((await book()).reserved, false);
    assert.equal(await guest('reserve', { p_gift: 'book', p_token: other }), true);
    const { reservations } = await admin('admin_data');
    assert.equal(await admin('admin_release', { p_reservation: reservations[0].id }), true);
    assert.equal((await book()).reserved, false);
  });

  await t.test('only admin-reconciled balances count, without duplicating history', async () => {
    await db.exec(`insert into wishlist_private.transfers
      (id, gift_id, amount, hint, status, confirmed_amount, decided_at)
      values (gen_random_uuid(), 'weekend', 90000, 'private hint', 'confirmed', 90000, now())`);
    const save = (bank, url, received, previous = null) => admin('admin_save_bank', {
      p_gift: 'weekend', p_bank: bank, p_url: url, p_received: received, p_previous: previous,
    });
    await assert.rejects(guest('report', {
      p_request: randomUUID(), p_gift: 'weekend', p_amount: 100000, p_hint: 'private hint',
    }), /permission denied/);
    assert.equal((await weekend()).collected, 90000);
    assert.ok(!JSON.stringify(await weekend()).includes('private hint'));
    assert.equal((await admin('admin_data')).transfers.length, 1);
    assert.equal(await save('tbank', 'https://tbank.example/collection', null), true);
    assert.equal((await weekend()).collected, 90000);
    const bank = async (name) => (await admin('admin_data')).funds.find(({ id }) => id === 'weekend')
      .banks.find((item) => item.bank === name);
    assert.equal(await save('tbank', 'https://tbank.example/collection', 90000, (await bank('tbank')).updatedAt), true);
    assert.equal((await weekend()).collected, 90000);
    assert.equal(await save('sber', 'https://sber.example/collection', 50000), true);
    assert.equal((await weekend()).collected, 140000);
    assert.deepEqual((await weekend()).banks.map((item) => item.bank), ['sber', 'tbank']);
    assert.equal(await save('sber', 'https://sber.example/collection', 50000), true);
    assert.equal(await save('sber', 'https://sber.example/collection', 90000), false);
    assert.equal(await save('sber', null, 50000, (await bank('sber')).updatedAt), true);
    assert.equal((await weekend()).collected, 140000);
    assert.equal((await weekend()).banks.length, 1);
    assert.equal(await save('alfa', 'https://alfa.example/collection', 60000), true);
    assert.equal((await weekend()).collected, 200000);
    assert.equal((await weekend()).bankUrl, null);
    assert.deepEqual((await weekend()).banks, []);
  });

  await t.test('roles and gift types are enforced and hidden cards stay hidden', async () => {
    await assert.rejects(guest('admin_data'), /permission denied/);
    await assert.rejects(asRole(db, 'anon', 'select * from wishlist_private.transfers'), /permission denied/);
    await assert.rejects(runRpc(db, 'authenticated', 'admin_data', {}, visitorId), /admin_required/);
    await assert.rejects(guest('reserve', { p_gift: 'weekend', p_token: randomUUID() }), /gift_unavailable/);
    await assert.rejects(guest('admin_save_bank', {
      p_gift: 'weekend', p_bank: 'vtb', p_url: null, p_received: 0, p_previous: null,
    }), /permission denied/);
    await db.exec("update wishlist_private.gifts set active = false where id = 'weekend'");
    assert.equal(await weekend(), undefined);
  });

  await t.test('the catalog imports unnamed targets and public gift links while preserving a configured bank', async () => {
    const source = fileURLToPath(new URL('../supabase/catalog-sql.js', import.meta.url));
    const sql = execFileSync(process.execPath, [source], { encoding: 'utf8' });
    await db.exec(`insert into wishlist_private.gifts (id, title, image, kind)
      values ('magsafe-cardholder', 'Картхолдер', 'images/sketch-magsafe.webp', 'reserve')`);
    assert.equal(await guest('reserve', { p_gift: 'magsafe-cardholder', p_token: randomUUID() }), true);
    await db.exec(sql);
    const find = async (id) => (await guest('catalog', { p_tokens: [] })).find((gift) => gift.id === id);
    assert.equal(await find('magsafe-cardholder'), undefined);
    assert.equal((await find('magsafe-power-bank')).reserved, false);
    assert.equal((await find('mortgage-month')).amount, null);
    assert.equal((await find('mortgage-month')).bankUrl, null);
    assert.deepEqual((await find('mortgage-month')).banks, []);
    const curaprox = await find('curaprox');
    assert.equal(curaprox.amount, 400000);
    assert.equal(curaprox.links.length, 2);
    assert.equal(curaprox.purchaseUrl, null);
    assert.equal(await guest('reserve', { p_gift: 'curaprox', p_token: randomUUID() }), true);
    await admin('admin_save_bank', {
      p_gift: 'mortgage-month', p_bank: 'sber', p_url: 'https://bank.example/goal', p_received: 0, p_previous: null,
    });
    await db.exec("update wishlist_private.gifts set amount = 1800000 where id = 'mortgage-month'");
    await db.exec(sql);
    const configuredFund = await find('mortgage-month');
    assert.equal(configuredFund.amount, null);
    assert.deepEqual(configuredFund.banks, [{ bank: 'sber', url: 'https://bank.example/goal' }]);
    assert.equal((await find('curaprox')).reserved, true);
  });

  await t.test('each successful reservation and release is queued once and leased to the worker', async () => {
    await db.exec('delete from wishlist_private.reservation_notifications');
    const token = randomUUID();
    const reserve = (p_token) => guest('reserve', { p_gift: 'book', p_token });
    assert.equal(await reserve(token), true);
    assert.equal(await reserve(token), true);
    assert.equal(await reserve(randomUUID()), false);
    const release = () => guest('release', { p_gift: 'book', p_token: token });
    await release();
    await release();
    await assert.rejects(guest('notifications_claim'), /permission denied/);
    await assert.rejects(admin('notifications_claim'), /permission denied/);
    const worker = (name, body) => runRpc(db, 'service_role', name, body);
    const items = await worker('notifications_claim');
    assert.deepEqual(items.map(({ action, title }) => [action, title]), [
      ['reserved', 'Книга о фотографии'], ['released', 'Книга о фотографии'],
    ]);
    assert.deepEqual(await worker('notifications_claim'), []);
    assert.equal(await worker('notifications_finish', {
      p_id: items[0].id, p_lease: randomUUID(), p_result: 'sent', p_delay: 0,
    }), false);
    for (const { id, lease } of items) {
      assert.equal(await worker('notifications_finish', {
        p_id: id, p_lease: lease, p_result: 'sent', p_delay: 0,
      }), true);
    }
    assert.deepEqual(await worker('notifications_claim'), []);
  });

  await t.test('purchase gifts show reconciled contributions and close at their price estimate', async () => {
    const catalog = async () => (await guest('catalog', { p_tokens: [] }));
    const save = (p_gift, p_received) => admin('admin_save_bank', {
      p_gift, p_bank: 'sber', p_url: null, p_received, p_previous: null,
    });
    assert.equal(await save('curaprox', 100000), true);
    assert.equal((await catalog()).find(({ id }) => id === 'curaprox').collected, 100000);
    assert.equal((await catalog()).find(({ id }) => id === 'birthday-fund').collected, 0);
    assert.equal(await admin('admin_save_bank', {
      p_gift: 'book', p_bank: 'tbank', p_url: 'https://bank.example/book', p_received: 320000, p_previous: null,
    }), true);
    const book = (await catalog()).find(({ id }) => id === 'book');
    assert.equal(book.collected, 320000);
    assert.deepEqual(book.banks, []);
    assert.equal(await guest('reserve', { p_gift: 'book', p_token: randomUUID() }), false);
  });
});
