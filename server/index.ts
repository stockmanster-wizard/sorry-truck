import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { fork } from 'child_process';
import path from 'path';

const port = Number(process.env.PORT ?? 8080);
const app = createApp();

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`I'M SORRRY! Truck server listening on http://0.0.0.0:${info.port}`);
  
  // Start Wompybot Discord agent in background
  try {
    const wompyPath = path.join(process.cwd(), 'wompybot.js');
    fork(wompyPath);
    console.log('[Wompybot] Spawned Wompybot Discord agent process.');
  } catch (err) {
    console.error('[Wompybot] Failed to spawn Wompybot:', err);
  }
});
