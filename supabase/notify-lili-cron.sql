-- Enable pg_cron and pg_net, then create wishlist_project_url and wishlist_lili_cron_secret in Vault.
-- The value of wishlist_lili_cron_secret must match the Edge Function's LILI_CRON_SECRET.
select cron.schedule('wishlist-notify-lili', '* * * * *', $job$
  select net.http_post(
    url := rtrim((select decrypted_secret from vault.decrypted_secrets
      where name = 'wishlist_project_url' limit 1), '/') || '/functions/v1/notify-lili',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-wishlist-cron-secret', (select decrypted_secret from vault.decrypted_secrets
        where name = 'wishlist_lili_cron_secret' limit 1)
    ),
    body := '{}'::jsonb
  )
  where exists (
    select 1 from wishlist_private.reservation_notifications
    where sent_at is null and attempts < 6 and available_at <= now()
      and created_at >= now() - interval '24 hours'
  )
$job$);
