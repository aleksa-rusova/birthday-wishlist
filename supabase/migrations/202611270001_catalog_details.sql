alter table wishlist_private.gifts
  alter column amount drop not null,
  add column links jsonb not null default '[]'
    check (jsonb_typeof(links) = 'array');

create or replace function public.wishlist_catalog(p_tokens uuid[] default '{}')
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(result.row order by result.sort_order, result.id), '[]'::jsonb)
  from (
    select g.id, g.sort_order, jsonb_build_object(
      'id', g.id, 'title', g.title, 'description', g.description, 'image', g.image,
      'kind', g.kind, 'amount', g.amount, 'collected', coalesce(total.amount, 0),
      'reserved', r.id is not null, 'mine', coalesce(ownership.mine, false),
      'links', g.links,
      'purchaseUrl', case when ownership.mine then g.purchase_url end,
      'bankUrl', case when g.amount is null or coalesce(total.amount, 0) < g.amount then g.bank_url end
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
