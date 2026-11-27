create schema wishlist_private;
revoke all on schema wishlist_private from public, anon, authenticated;

create table wishlist_private.gifts (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  image text not null check (image ~ '^images/[a-zA-Z0-9_-]+\.(webp|jpg|jpeg|png|avif)$' or image ~ '^https://[^[:space:]]+$'),
  kind text not null check (kind in ('reserve', 'fund')),
  amount integer not null check (amount between 1 and 100000000),
  purchase_url text check (purchase_url ~ '^https://[^[:space:]]+$'),
  bank_url text check (bank_url ~ '^https://[^[:space:]]+$'),
  sort_order integer not null default 0,
  active boolean not null default true,
  check (kind = 'fund' or bank_url is null),
  check (kind = 'reserve' or purchase_url is null)
);

create table wishlist_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table wishlist_private.reservations (
  id uuid primary key default gen_random_uuid(),
  gift_id text not null references wishlist_private.gifts(id),
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  released_at timestamptz
);

create unique index reservations_one_active_gift
  on wishlist_private.reservations (gift_id) where released_at is null;

create table wishlist_private.transfers (
  id uuid primary key,
  gift_id text not null references wishlist_private.gifts(id),
  amount integer not null check (amount between 1 and 100000000),
  hint text not null default '' check (char_length(hint) <= 80),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  confirmed_amount integer check (confirmed_amount between 1 and 100000000),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check ((status = 'confirmed') = (confirmed_amount is not null)),
  check ((status = 'pending') = (decided_at is null))
);

create index transfers_confirmed_gift
  on wishlist_private.transfers (gift_id) where status = 'confirmed';

alter table wishlist_private.gifts enable row level security;
alter table wishlist_private.admins enable row level security;
alter table wishlist_private.reservations enable row level security;
alter table wishlist_private.transfers enable row level security;
revoke all on all tables in schema wishlist_private from public, anon, authenticated;

create function public.wishlist_catalog(p_tokens uuid[] default '{}')
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(result.row order by result.sort_order, result.id), '[]'::jsonb)
  from (
    select g.id, g.sort_order, jsonb_build_object(
      'id', g.id, 'title', g.title, 'description', g.description, 'image', g.image,
      'kind', g.kind, 'amount', g.amount, 'collected', coalesce(total.amount, 0),
      'reserved', r.id is not null, 'mine', coalesce(ownership.mine, false),
      'purchaseUrl', case when ownership.mine then g.purchase_url end,
      'bankUrl', case when coalesce(total.amount, 0) < g.amount then g.bank_url end
    ) as row
    from wishlist_private.gifts g
    left join wishlist_private.reservations r on r.gift_id = g.id and r.released_at is null
    left join lateral (
      select true as mine
      from unnest(p_tokens[1:256]) as token(value)
      where r.token_hash = sha256(convert_to(token.value::text, 'UTF8'))
      limit 1
    ) ownership on r.id is not null
    left join lateral (
      select sum(t.confirmed_amount) as amount
      from wishlist_private.transfers t where t.gift_id = g.id and t.status = 'confirmed'
    ) total on g.kind = 'fund'
    where g.active
  ) result;
$$;

create function public.wishlist_reserve(p_gift text, p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  booking_hash bytea := sha256(convert_to(p_token::text, 'UTF8'));
begin
  if booking_hash is null then
    raise exception 'invalid_reservation';
  end if;

  perform 1 from wishlist_private.gifts
    where id = p_gift and active and kind = 'reserve' for update;
  if not found then
    raise exception 'gift_unavailable';
  end if;

  insert into wishlist_private.reservations (gift_id, token_hash)
    values (p_gift, booking_hash) on conflict do nothing;
  return exists (
    select 1 from wishlist_private.reservations
    where gift_id = p_gift and token_hash = booking_hash and released_at is null
  );
end;
$$;

create function public.wishlist_release(p_gift text, p_token uuid)
returns void language sql security definer set search_path = '' as $$
  update wishlist_private.reservations set released_at = now()
  where gift_id = p_gift and token_hash = sha256(convert_to(p_token::text, 'UTF8')) and released_at is null;
$$;

create function public.wishlist_report(p_request uuid, p_gift text, p_amount integer, p_hint text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  previous wishlist_private.transfers%rowtype;
  hint text := btrim(coalesce(p_hint, ''));
begin
  if p_request is null or p_amount is null or p_amount not between 1 and 100000000 or char_length(hint) > 80 then
    raise exception 'invalid_transfer';
  end if;

  select * into previous from wishlist_private.transfers where id = p_request;
  if not found then
    perform 1 from wishlist_private.gifts
      where id = p_gift and active and kind = 'fund' and bank_url is not null for share;
    if not found then
      raise exception 'gift_unavailable';
    end if;
    insert into wishlist_private.transfers (id, gift_id, amount, hint)
      values (p_request, p_gift, p_amount, hint) on conflict (id) do nothing;
    if found then
      return true;
    end if;
    select * into previous from wishlist_private.transfers where id = p_request;
  end if;
  if previous.gift_id is distinct from p_gift or previous.amount is distinct from p_amount then
    raise exception 'request_already_used';
  end if;
  return false;
end;
$$;

create function wishlist_private.require_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from wishlist_private.admins where user_id = auth.uid()) then
    raise exception 'admin_required' using errcode = '42501';
  end if;
end;
$$;
revoke all on function wishlist_private.require_admin() from public, anon, authenticated;

create function public.wishlist_admin_data()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform wishlist_private.require_admin();
  return jsonb_build_object(
    'transfers', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'title', g.title, 'amount', t.amount, 'hint', t.hint,
      'status', t.status, 'confirmedAmount', t.confirmed_amount, 'createdAt', t.created_at
    ) order by t.created_at desc), '[]'::jsonb)
    from wishlist_private.transfers t join wishlist_private.gifts g on g.id = t.gift_id),
    'reservations', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'title', g.title, 'createdAt', r.created_at
    ) order by r.created_at desc), '[]'::jsonb)
    from wishlist_private.reservations r join wishlist_private.gifts g on g.id = r.gift_id where r.released_at is null)
  );
end;
$$;

create function public.wishlist_admin_decide(p_request uuid, p_decision text, p_amount integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform wishlist_private.require_admin();
  if p_decision is null or p_decision not in ('confirmed', 'rejected') or
     (p_decision = 'confirmed' and (p_amount is null or p_amount not between 1 and 100000000)) then
    raise exception 'invalid_decision';
  end if;
  update wishlist_private.transfers
  set status = p_decision, confirmed_amount = case when p_decision = 'confirmed' then p_amount end, decided_at = now()
  where id = p_request and status = 'pending';
  return found;
end;
$$;

create function public.wishlist_admin_release(p_reservation uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform wishlist_private.require_admin();
  update wishlist_private.reservations set released_at = now() where id = p_reservation and released_at is null;
  return found;
end;
$$;

revoke all on function public.wishlist_catalog(uuid[]),
  public.wishlist_reserve(text, uuid), public.wishlist_release(text, uuid),
  public.wishlist_report(uuid, text, integer, text), public.wishlist_admin_data(),
  public.wishlist_admin_decide(uuid, text, integer), public.wishlist_admin_release(uuid)
  from public, anon, authenticated;
grant execute on function public.wishlist_catalog(uuid[]),
  public.wishlist_reserve(text, uuid), public.wishlist_release(text, uuid),
  public.wishlist_report(uuid, text, integer, text) to anon, authenticated;
grant execute on function public.wishlist_admin_data(),
  public.wishlist_admin_decide(uuid, text, integer), public.wishlist_admin_release(uuid) to authenticated;
