import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNotificationHandler } from '../supabase/functions/notify-lili/handler.js';

const values = {
  LILI_CRON_SECRET: 'test-cron-secret',
  LILI_BOT_TOKEN: 'test-bot-token',
  LILI_CHAT_ID: '123',
  SUPABASE_URL: 'https://database.example',
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_fixture' }),
};

function cronRequest(key) {
  return new Request('https://database.example/function', {
    method: 'POST', headers: { 'x-wishlist-cron-secret': key },
  });
}

test('a public caller cannot claim events or send Telegram messages', async () => {
  const handle = createNotificationHandler({
    env: (name) => values[name],
    fetcher: () => assert.fail('An unauthorized request made a network call.'),
  });
  assert.equal((await handle(cronRequest('wrong-key'))).status, 401);
});

test('only event title and action go to the private chat and a Telegram rate limit retries', async () => {
  const finish = [];
  const sent = [];
  const handle = createNotificationHandler({
    env: (name) => values[name],
    async fetcher(url, options) {
      const path = new URL(url).pathname;
      const payload = JSON.parse(options.body);
      if (path.endsWith('_claim')) {
        return Response.json([
          { id: 'first', lease: 'lease-1', title: 'Платок', action: 'reserved' },
          { id: 'second', lease: 'lease-2', title: 'Платок', action: 'released' },
        ]);
      }
      if (path.endsWith('_finish')) {
        finish.push(payload);
        return Response.json(true);
      }
      assert.equal(path, '/bottest-bot-token/sendMessage');
      sent.push(payload);
      return sent.length === 1 ? Response.json({ ok: true })
        : Response.json({ ok: false, error_code: 429, parameters: { retry_after: 120 } }, { status: 429 });
    },
  });
  const response = await handle(cronRequest(values.LILI_CRON_SECRET));
  assert.deepEqual(await response.json(), { sent: 1, retry: 1, failed: 0 });
  assert.deepEqual(sent, [
    { chat_id: '123', text: 'Заняли подарок «Платок»' },
    { chat_id: '123', text: 'Сняли бронь «Платок»' },
  ]);
  assert.deepEqual(finish, [
    { p_id: 'first', p_lease: 'lease-1', p_result: 'sent', p_delay: 0 },
    { p_id: 'second', p_lease: 'lease-2', p_result: 'retry', p_delay: 120 },
  ]);
});
