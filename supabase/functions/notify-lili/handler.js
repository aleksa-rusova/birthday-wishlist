function serviceKey(env) {
  const current = env('SUPABASE_SECRET_KEYS');
  if (current) {
    try {
      const keys = JSON.parse(current);
      const key = keys.default ?? Object.values(keys)[0];
      if (key) return key;
    } catch {
      // Local environments can still use the legacy service role key.
    }
  }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}

async function sendToLili(fetcher, token, chatId, notification) {
  const verb = notification.action === 'reserved' ? 'Заняли подарок' : 'Сняли бронь';
  try {
    const response = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: `${verb} «${notification.title}»` }),
      signal: AbortSignal.timeout(8_000),
    });
    const body = await response.json().catch(() => null);
    if (response.ok && body?.ok) return { result: 'sent', delay: 0 };
    const status = body?.error_code ?? response.status;
    if (status >= 400 && status < 500 && status !== 429) return { result: 'failed', delay: 0 };
    const delay = body?.parameters?.retry_after ?? 60;
    return { result: 'retry', delay };
  } catch {
    return { result: 'retry', delay: 60 };
  }
}

export function createNotificationHandler({ env, fetcher = fetch }) {
  return async function handle(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
    const secret = env('LILI_CRON_SECRET');
    if (!secret || request.headers.get('x-wishlist-cron-secret') !== secret) {
      return new Response(null, { status: 401 });
    }
    const url = env('SUPABASE_URL');
    const key = serviceKey(env);
    const token = env('LILI_BOT_TOKEN');
    const chatId = env('LILI_CHAT_ID');
    if (!url || !key || !token || !chatId) return Response.json({ error: 'not_configured' }, { status: 503 });

    async function rpc(name, body) {
      const headers = { 'content-type': 'application/json', apikey: key };
      if (!key.startsWith('sb_secret_')) headers.authorization = `Bearer ${key}`;
      const response = await fetcher(new URL(`/rest/v1/rpc/wishlist_notifications_${name}`, url), {
        method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error('Notification queue unavailable');
      return response.json();
    }

    try {
      const notifications = await rpc('claim', {});
      const counts = { sent: 0, retry: 0, failed: 0 };
      for (const notification of notifications) {
        const { result, delay } = await sendToLili(fetcher, token, chatId, notification);
        await rpc('finish', {
          p_id: notification.id, p_lease: notification.lease, p_result: result, p_delay: delay,
        });
        counts[result] += 1;
      }
      return Response.json(counts);
    } catch {
      return Response.json({ error: 'queue_unavailable' }, { status: 503 });
    }
  };
}
