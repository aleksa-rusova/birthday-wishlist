import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

export const adminId = 'e09657a7-df53-4294-bfba-04c0dc951526';
export const visitorId = '76e68dec-0c5c-4dbb-9187-e69ade0eba1e';
export const testOrigin = 'https://wishlist-test.supabase.co';

export async function createTestDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.user_id', true), '')::uuid
    $$;
    insert into auth.users (id) values ('${adminId}'), ('${visitorId}');
  `);
  const migrations = new URL('../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }
  await db.exec(`
    insert into wishlist_private.admins (user_id) values ('${adminId}');
    insert into wishlist_private.gifts
      (id, title, description, image, kind, amount, purchase_url, bank_url, sort_order) values
      ('book', 'Книга о фотографии', 'Альбом с фотографиями.', 'images/book.webp', 'reserve',
        320000, 'https://shop.example/book', null, 1),
      ('weekend', 'Выходные за городом', 'Домик среди деревьев.', 'images/weekend.webp', 'fund',
        200000, null, 'https://bank.example/collection', 2),
      ('birthday-fund', 'Просто скинуться', 'Любая сумма.', 'images/sketch-birthday-fund.webp', 'fund',
        null, null, null, 3);
  `);
  return db;
}

export async function asRole(db, role, sql, params = [], userId = '') {
  if (!['anon', 'authenticated', 'service_role'].includes(role)) throw new Error('Unknown role.');
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    await tx.query("select set_config('test.user_id', $1, true)", [userId]);
    const { rows } = await tx.query(sql, params);
    return rows[0]?.value;
  });
}

const rpcStatements = {
  catalog: ['select public.wishlist_catalog($1::uuid[]) as value', ['p_tokens']],
  reserve: ['select public.wishlist_reserve($1, $2) as value', ['p_gift', 'p_token']],
  release: ['select public.wishlist_release($1, $2) as value', ['p_gift', 'p_token']],
  report: ['select public.wishlist_report($1, $2, $3, $4) as value', ['p_request', 'p_gift', 'p_amount', 'p_hint']],
  admin_data: ['select public.wishlist_admin_data() as value', []],
  admin_save_bank: ['select public.wishlist_admin_save_bank($1, $2, $3, $4, $5) as value',
    ['p_gift', 'p_bank', 'p_url', 'p_received', 'p_previous']],
  admin_release: ['select public.wishlist_admin_release($1) as value', ['p_reservation']],
  notifications_claim: ['select public.wishlist_notifications_claim() as value', []],
  notifications_finish: ['select public.wishlist_notifications_finish($1, $2, $3, $4) as value',
    ['p_id', 'p_lease', 'p_result', 'p_delay']],
};

export function runRpc(db, role, name, body = {}, userId) {
  const [statement, keys] = rpcStatements[name];
  return asRole(db, role, statement, keys.map((key) => body[key]), userId);
}
