create table wishlist_private.reservation_notifications (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references wishlist_private.reservations(id),
  action text not null check (action in ('reserved', 'released')),
  gift_title text not null,
  created_at timestamptz not null default clock_timestamp(),
  available_at timestamptz not null default now(),
  attempts integer not null default 0,
  lease uuid,
  sent_at timestamptz,
  unique (reservation_id, action)
);
alter table wishlist_private.reservation_notifications enable row level security;
revoke all on wishlist_private.reservation_notifications from public, anon, authenticated;

create function wishlist_private.enqueue_reservation_notification()
returns trigger language plpgsql set search_path = '' as $$
declare
  new_action text;
begin
  if tg_op = 'INSERT' then
    new_action := 'reserved';
  elsif old.released_at is null and new.released_at is not null then
    new_action := 'released';
  else
    return new;
  end if;

  insert into wishlist_private.reservation_notifications (reservation_id, action, gift_title)
    select new.id, new_action, title from wishlist_private.gifts where id = new.gift_id
    on conflict (reservation_id, action) do nothing;
  return new;
end;
$$;
revoke all on function wishlist_private.enqueue_reservation_notification() from public, anon, authenticated;

create trigger reservation_notification
after insert or update of released_at on wishlist_private.reservations
for each row execute function wishlist_private.enqueue_reservation_notification();

create function public.wishlist_notifications_claim()
returns jsonb language sql security definer set search_path = '' as $$
  with pending as (
    select id from wishlist_private.reservation_notifications
    where sent_at is null and attempts < 6 and available_at <= now()
      and created_at >= now() - interval '24 hours'
    order by created_at, id
    limit 5
    for update skip locked
  ), leased as (
    update wishlist_private.reservation_notifications n
    set lease = gen_random_uuid(), attempts = n.attempts + 1, available_at = now() + interval '3 minutes'
    from pending p where p.id = n.id
    returning n.id, n.lease, n.action, n.gift_title, n.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'lease', lease, 'action', action, 'title', gift_title
  ) order by created_at, id), '[]'::jsonb)
  from leased;
$$;

create function public.wishlist_notifications_finish(p_id uuid, p_lease uuid, p_result text, p_delay int)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_result is null or p_result not in ('sent', 'retry', 'failed') then
    raise exception 'invalid_notification_result';
  end if;
  update wishlist_private.reservation_notifications
  set lease = null,
    sent_at = case when p_result = 'sent' then now() end,
    attempts = case when p_result = 'failed' then 6 else attempts end,
    available_at = now() + make_interval(secs => greatest(60, least(coalesce(p_delay, 60), 900)))
  where id = p_id and lease = p_lease and sent_at is null;
  return found;
end;
$$;

revoke all on function public.wishlist_notifications_claim(),
  public.wishlist_notifications_finish(uuid, uuid, text, int) from public, anon, authenticated;
grant execute on function public.wishlist_notifications_claim(),
  public.wishlist_notifications_finish(uuid, uuid, text, int) to service_role;
