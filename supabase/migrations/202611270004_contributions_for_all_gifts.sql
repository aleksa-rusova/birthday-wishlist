create or replace view wishlist_private.collection_progress as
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
  ) banks on true;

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
      'bankUrl', case when g.amount is null or progress.collected < g.amount then g.bank_url end,
      'banks', case when r.id is null and (g.amount is null or progress.collected < g.amount)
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

create or replace function public.wishlist_reserve(p_gift text, p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  booking_hash bytea := sha256(convert_to(p_token::text, 'UTF8'));
  target integer;
begin
  if booking_hash is null then
    raise exception 'invalid_reservation';
  end if;

  select g.amount into target from wishlist_private.gifts g
    where g.id = p_gift and g.active and g.kind = 'reserve' for update;
  if not found then
    raise exception 'gift_unavailable';
  end if;

  if target is null or (select collected from wishlist_private.collection_progress where id = p_gift) < target then
    insert into wishlist_private.reservations (gift_id, token_hash)
      values (p_gift, booking_hash) on conflict do nothing;
  end if;
  return exists (
    select 1 from wishlist_private.reservations
    where gift_id = p_gift and token_hash = booking_hash and released_at is null
  );
end;
$$;

create or replace function public.wishlist_admin_save_bank(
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
  perform 1 from wishlist_private.gifts where id = p_gift and active for update;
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
