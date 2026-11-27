alter table wishlist_private.gifts
  add column price_note text not null default '' check (char_length(price_note) <= 50);

create table wishlist_private.fund_banks (
  gift_id text not null references wishlist_private.gifts(id),
  bank text not null check (bank in ('sber', 'tbank', 'vtb', 'alfa')),
  url text check (url ~ '^https://[^[:space:]]+$'),
  received integer check (received between 0 and 100000000),
  updated_at timestamptz not null default clock_timestamp(),
  checked_at timestamptz,
  primary key (gift_id, bank)
);
alter table wishlist_private.fund_banks enable row level security;
revoke all on wishlist_private.fund_banks from public, anon, authenticated;

create view wishlist_private.collection_progress as
  select g.id,
    coalesce(banks.received, (
      select sum(t.confirmed_amount) from wishlist_private.transfers t
      where t.gift_id = g.id and t.status = 'confirmed'
    ), 0) as collected,
    banks.checked_at
  from wishlist_private.gifts g
  left join lateral (
    select sum(b.received) as received, max(b.checked_at) as checked_at
    from wishlist_private.fund_banks b where b.gift_id = g.id
  ) banks on true
  where g.kind = 'fund';
revoke all on wishlist_private.collection_progress from public, anon, authenticated;

create or replace function public.wishlist_catalog(p_tokens uuid[] default '{}')
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(result.row order by result.sort_order, result.id), '[]'::jsonb)
  from (
    select g.id, g.sort_order, jsonb_build_object(
      'id', g.id, 'title', g.title, 'description', g.description, 'image', g.image,
      'kind', g.kind, 'amount', g.amount, 'priceNote', g.price_note,
      'collected', coalesce(progress.collected, 0), 'checkedAt', progress.checked_at,
      'reserved', r.id is not null, 'mine', coalesce(ownership.mine, false),
      'links', g.links,
      'purchaseUrl', case when ownership.mine then g.purchase_url end,
      'bankUrl', case when g.amount is null or coalesce(progress.collected, 0) < g.amount then g.bank_url end,
      'banks', case when g.kind = 'fund' and (g.amount is null or progress.collected < g.amount)
        then (select coalesce(jsonb_agg(jsonb_build_object('bank', b.bank, 'url', b.url) order by b.bank), '[]'::jsonb)
          from wishlist_private.fund_banks b where b.gift_id = g.id and b.url is not null)
        else '[]'::jsonb end
    ) as row
    from wishlist_private.gifts g
    left join wishlist_private.reservations r on r.gift_id = g.id and r.released_at is null
    left join lateral (
      select true as mine
      from unnest(p_tokens[1:256]) as token(value)
      where r.token_hash = sha256(convert_to(token.value::text, 'UTF8'))
      limit 1
    ) ownership on r.id is not null
    left join wishlist_private.collection_progress progress on progress.id = g.id
    where g.active
  ) result;
$$;

create or replace function public.wishlist_admin_data()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform wishlist_private.require_admin();
  return jsonb_build_object(
    'funds', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'title', g.title, 'amount', g.amount, 'collected', p.collected,
      'checkedAt', p.checked_at, 'legacyBankUrl', g.bank_url,
      'banks', (select coalesce(jsonb_agg(jsonb_build_object(
        'bank', b.bank, 'url', b.url, 'received', b.received, 'updatedAt', b.updated_at
      ) order by b.bank), '[]'::jsonb) from wishlist_private.fund_banks b where b.gift_id = g.id)
    ) order by g.sort_order, g.id), '[]'::jsonb)
    from wishlist_private.gifts g join wishlist_private.collection_progress p on p.id = g.id
    where g.active),
    'transfers', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'title', g.title, 'amount', t.amount, 'hint', t.hint,
      'status', t.status, 'confirmedAmount', t.confirmed_amount, 'createdAt', t.created_at
    ) order by t.created_at desc), '[]'::jsonb)
    from wishlist_private.transfers t join wishlist_private.gifts g on g.id = t.gift_id),
    'reservations', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'title', g.title, 'createdAt', r.created_at
    ) order by r.created_at desc), '[]'::jsonb)
    from wishlist_private.reservations r join wishlist_private.gifts g on g.id = r.gift_id
    where r.released_at is null)
  );
end;
$$;

create function public.wishlist_admin_save_bank(
  p_gift text, p_bank text, p_url text, p_received integer, p_previous timestamptz
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  previous wishlist_private.fund_banks%rowtype;
  target_url text := nullif(btrim(p_url), '');
begin
  perform wishlist_private.require_admin();
  if p_bank is null or p_bank not in ('sber', 'tbank', 'vtb', 'alfa') or
     (target_url is not null and target_url !~ '^https://[^[:space:]]+$') or
     (p_received is not null and p_received not between 0 and 100000000) then
    raise exception 'invalid_bank';
  end if;
  perform 1 from wishlist_private.gifts
    where id = p_gift and kind = 'fund' and active for update;
  if not found then
    raise exception 'gift_unavailable';
  end if;
  select * into previous from wishlist_private.fund_banks where gift_id = p_gift and bank = p_bank;
  if previous.url is not distinct from target_url and previous.received is not distinct from p_received then
    return true;
  end if;
  if previous.updated_at is distinct from p_previous then
    return false;
  end if;
  insert into wishlist_private.fund_banks as current (gift_id, bank, url, received, checked_at)
    values (p_gift, p_bank, target_url, p_received, case when p_received is not null then now() end)
    on conflict (gift_id, bank) do update set
      url = excluded.url, received = excluded.received, updated_at = clock_timestamp(),
      checked_at = case when current.received is distinct from excluded.received then excluded.checked_at
        else current.checked_at end;
  if target_url is not null then
    update wishlist_private.gifts set bank_url = null where id = p_gift and bank_url is not null;
  end if;
  return true;
end;
$$;

revoke all on function public.wishlist_admin_save_bank(text, text, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.wishlist_admin_save_bank(text, text, text, integer, timestamptz) to authenticated;
revoke all on function public.wishlist_report(uuid, text, integer, text),
  public.wishlist_admin_decide(uuid, text, integer) from public, anon, authenticated;
