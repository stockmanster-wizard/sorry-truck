import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { Hono } from 'hono';
import {
  createDefaultStore,
  type LeaderboardStore,
  type ScoreEntry,
} from './leaderboardStore.js';

export interface AppOptions {
  store?: LeaderboardStore;
  distDir?: string;
  serveStatic?: boolean;
  cacheTtlMs?: number;
  onDiscordAnnounce?: (text: string) => void;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

export function sanitizePlayerName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[^A-Za-z0-9 _!.\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12);
}

export function createApp(opts: AppOptions = {}): Hono {
  const app = new Hono();
  const store = opts.store ?? createDefaultStore();
  const distDir = resolve(opts.distDir ?? resolve(process.cwd(), 'dist'));
  const serveStatic = opts.serveStatic ?? true;
  const cacheTtlMs = opts.cacheTtlMs ?? 15_000;

  let cachedScores: ScoreEntry[] | null = null;
  let cachedAt = 0;

  // Simple in-memory per-IP rate limiter: 5 submissions per 60s
  const rateBuckets = new Map<string, number[]>();

  const leaderboardCacheHeader = `public, max-age=${Math.max(0, Math.round(cacheTtlMs / 1000))}, s-maxage=${Math.max(0, Math.round(cacheTtlMs / 1000))}`;

  app.get('/api/health', (c) => c.json({ ok: true, service: 'im-sorry-truck-game' }));
  app.on('HEAD', '/api/health', (c) =>
    c.body(null, 200, { 'Content-Type': 'application/json; charset=utf-8' }),
  );

  app.post('/api/github-webhook', async (c) => {
    const event = c.req.header('x-github-event');
    let body: any;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }

    if (event === 'pull_request') {
      const action = body.action;
      const pr = body.pull_request;
      if (pr && (action === 'opened' || action === 'closed' || action === 'review_requested')) {
        const stateDesc = action === 'closed' && pr.merged ? 'MERGED' : action.toUpperCase();
        const announceText = `🚨 **GEARSHIFT ALERT: PR Bridge Active!**\n> *PR #${pr.number} (“${pr.title}”) was **${stateDesc}** by **${pr.user?.login}**!*\n🔗 [View PR](${pr.html_url})\n🛠️ *Let's crank those wrenches and review this bad boy!*`;
        
        if (opts.onDiscordAnnounce) {
          opts.onDiscordAnnounce(announceText);
        }
      }
    }
    return c.json({ received: true }, 200);
  });

  app.on('HEAD', '/api/leaderboard', (c) =>
    c.body(null, 200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': leaderboardCacheHeader,
    }),
  );

  app.get('/api/leaderboard', async (c) => {
    const now = Date.now();
    if (cachedScores && now - cachedAt < cacheTtlMs) {
      return c.json({ scores: cachedScores, cached: true }, 200, {
        'Cache-Control': leaderboardCacheHeader,
      });
    }
    try {
      const scores = await store.listTop(25);
      cachedScores = scores;
      cachedAt = now;
      return c.json({ scores, cached: false }, 200, {
        'Cache-Control': leaderboardCacheHeader,
      });
    } catch (err) {
      console.error('Leaderboard read failed:', err);
      return c.json({ scores: cachedScores ?? [], error: 'store_unavailable' }, 503);
    }
  });

  app.post('/api/leaderboard', async (c) => {
    const ip =
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      c.req.header('x-real-ip') ||
      'unknown';

    const now = Date.now();
    const recent = (rateBuckets.get(ip) ?? []).filter((ts) => now - ts < 60_000);
    if (recent.length >= 5) {
      return c.json({ error: 'rate_limited', message: 'Slow down! Max 5 submissions per minute.' }, 429);
    }

    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }

    const name = sanitizePlayerName(body.name);
    const apologiesOwed = Number(body.apologiesOwed);
    const apologiesYelled = Number(body.apologiesYelled);
    const maxStars = Number(body.maxStars);
    const survivalSec = Number(body.survivalSec);

    if (!name || name.length < 1) {
      return c.json({ error: 'invalid_name' }, 400);
    }
    if (
      !Number.isFinite(apologiesOwed) ||
      !Number.isFinite(apologiesYelled) ||
      !Number.isFinite(maxStars) ||
      !Number.isFinite(survivalSec)
    ) {
      return c.json({ error: 'invalid_numbers' }, 400);
    }
    if (
      apologiesOwed < 0 ||
      apologiesYelled < 0 ||
      maxStars < 0 ||
      maxStars > 5 ||
      survivalSec < 1 ||
      survivalSec > 3600
    ) {
      return c.json({ error: 'out_of_range' }, 400);
    }
    // Anti-cheat sanity bound: reachable max score per second (x10 combo + 3x powerups + setpieces + cop wrecks)
    const maxPlausibleScore = Math.round(survivalSec * 4_000_000 + 12_000_000);
    if (apologiesOwed > maxPlausibleScore) {
      return c.json({ error: 'implausible_score' }, 400);
    }

    const entry: ScoreEntry = {
      id: randomUUID(),
      name,
      apologiesOwed: Math.round(apologiesOwed),
      apologiesYelled: Math.min(2000, Math.round(apologiesYelled)),
      maxStars: Math.round(maxStars),
      survivalSec: Math.round(survivalSec),
      createdAt: new Date().toISOString(),
    };

    try {
      await store.addScore(entry);
      recent.push(now);
      rateBuckets.set(ip, recent);
      cachedScores = null; // Invalidate read cache so new score appears immediately!
      return c.json({ entry }, 201);
    } catch (err) {
      console.error('Leaderboard write failed:', err);
      return c.json({ error: 'store_write_failed' }, 503);
    }
  });

  if (serveStatic) {
    app.get('*', async (c) => {
      const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
      const safeRel = reqPath.replace(/^\/+/, '');
      const fullPath = resolve(distDir, safeRel);
      const isInsideDist = fullPath === distDir || fullPath.startsWith(distDir + sep);

      let targetFile = isInsideDist && existsSync(fullPath) ? fullPath : resolve(distDir, 'index.html');
      if (!existsSync(targetFile)) {
        return c.text('Frontend build missing. Run pnpm build first.', 404);
      }

      try {
        const bytes = await readFile(targetFile);
        const ext = extname(targetFile).toLowerCase();
        const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
        const isImmutableAsset = reqPath.startsWith('/assets/');
        return c.body(bytes, 200, {
          'Content-Type': mime,
          'Cache-Control': isImmutableAsset
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=60',
        });
      } catch {
        return c.text('Not found', 404);
      }
    });
  }

  return app;
}
