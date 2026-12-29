import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { fork, ChildProcess } from 'child_process';
import path from 'path';

const port = Number(process.env.PORT ?? 8080);
let wompyWorker: ChildProcess | null = null;

const app = createApp({
  onDiscordAnnounce: (text: string) => {
    if (wompyWorker && wompyWorker.connected) {
      wompyWorker.send({ type: 'DISCORD_ANNOUNCE', text });
    }
  }
});

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`I'M SORRRY! Truck server listening on http://0.0.0.0:${info.port}`);
  
  // Start Wompybot Discord agent in background
  try {
    const wompyPath = path.join(process.cwd(), 'wompybot.js');
    wompyWorker = fork(wompyPath);
    console.log('[Wompybot] Spawned Wompybot Discord agent process.');
  } catch (err) {
    console.error('[Wompybot] Failed to spawn Wompybot:', err);
  }
});
