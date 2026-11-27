import { createServer } from 'vite';

const testEnvironment = {
  VITE_SUPABASE_URL: 'https://wishlist-test.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
};

export default async function startTestServers() {
  const servers = [];
  const previousEnvironment = Object.fromEntries(Object.keys(testEnvironment).map((name) => [name, process.env[name]]));
  const close = () => Promise.all(servers.map((server) => server.close()));
  Object.assign(process.env, testEnvironment);

  try {
    for (const [mode, port] of [['demo', 5191], ['live', 5192]]) {
      const server = await createServer({
        mode, cacheDir: `.playwright/vite-${mode}`,
        server: { host: '127.0.0.1', port, strictPort: true },
        logLevel: 'error',
      });
      servers.push(server);
      await server.listen();
    }
  } catch (error) {
    await close();
    throw error;
  } finally {
    for (const [name, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  return close;
}
