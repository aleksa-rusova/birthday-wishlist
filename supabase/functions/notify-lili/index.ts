import { createNotificationHandler } from './handler.js';

Deno.serve(createNotificationHandler({ env: (name: string) => Deno.env.get(name) }));
