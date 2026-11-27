import { readFile } from 'node:fs/promises';
import { readBankConfig } from './bank-config.js';

const gifts = JSON.parse(await readFile(new URL('../src/wishlist.json', import.meta.url), 'utf8'));
const payload = JSON.stringify(gifts).replaceAll("'", "''");
const retiredGift = 'magsafe-cardholder';
const bankSql = process.argv.includes('--with-banks')
  ? `
insert into wishlist_private.fund_banks (gift_id, bank, url)
select data->>'giftId', data->>'bank', data->>'url'
from jsonb_array_elements('${JSON.stringify(await readBankConfig(gifts)).replaceAll("'", "''")}') as bank(data)
on conflict (gift_id, bank) do nothing;
`
  : '';

process.stdout.write(`begin;

with source_gifts as (
  select * from jsonb_array_elements('${payload}'::jsonb) with ordinality as rows(gift, position)
)
insert into wishlist_private.gifts as existing
  (id, title, description, image, kind, amount, price_note, links, sort_order)
select gift->>'id', gift->>'title', gift->>'description', gift->>'image', gift->>'kind',
  (gift->>'amount')::integer, coalesce(gift->>'priceNote', ''), coalesce(gift->'links', '[]'::jsonb), position::integer
from source_gifts
on conflict (id) do update set
  title = excluded.title,
  description = excluded.description,
  image = excluded.image,
  kind = excluded.kind,
  amount = case when exists (select 1 from source_gifts where gift->>'id' = excluded.id and gift ? 'amount')
    then excluded.amount else existing.amount end,
  price_note = excluded.price_note,
  links = excluded.links,
  sort_order = excluded.sort_order;

update wishlist_private.gifts set active = false where id = '${retiredGift}';
${bankSql}
commit;
`);
