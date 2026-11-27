import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { readBankConfig } from './supabase/bank-config.js';

export default defineConfig(async ({ mode, command }) => {
  if (mode === 'live') {
    const env = loadEnv(mode, process.cwd(), 'VITE_');
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(env.VITE_SUPABASE_URL ?? '') ||
        !/^sb_publishable_[\w-]+$/.test(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '')) {
      throw new Error('Для рабочего режима задай VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY.');
    }
  }

  let previewBanks = [];
  if (mode === 'bank-preview') {
    if (command !== 'serve') throw new Error('Режим банковских ссылок доступен только в локальном предпросмотре.');
    const gifts = JSON.parse(await readFile(new URL('./src/wishlist.json', import.meta.url), 'utf8'));
    previewBanks = await readBankConfig(gifts);
  }

  return {
    base: './',
    define: { __PREVIEW_BANKS__: JSON.stringify(previewBanks) },
    cacheDir: `node_modules/.vite-${mode}`,
    build: {
      rollupOptions: {
        input: {
          catalog: fileURLToPath(new URL('./index.html', import.meta.url)),
          admin: fileURLToPath(new URL('./admin.html', import.meta.url)),
        },
      },
    },
  };
});
