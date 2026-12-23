import os from 'node:os';
import { Hono } from 'hono';
import { z } from 'zod';
import QRCode from 'qrcode';
import type { LanInfoPayload, SyncStatusPayload } from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import { clearDemoLibrary, seedDemoLibrary } from '../services/demo-seed.js';
import type { TmdbService } from '../services/tmdb.js';
import type { AiService } from '../services/ai.js';
import type { JobWorker } from '../services/job-worker.js';

const configPatchSchema = z.object({
  tmdbApiKey: z.string().optional(),
  proxyUrl: z.string().optional(),
  watchRegions: z.array(z.string()).optional(),
  authPassword: z.string().optional(),
  defaultCopyFormat: z.enum(['original_year', 'zh', 'imdb_id']).optional(),
  customLinks: z
    .array(
      z.object({
        id: z.string(),
        label: z.string().min(1).max(32),
        urlTemplate: z.string().min(1).max(300),
      })
    )
    .optional(),
  ai: z
    .object({
      enabled: z.boolean().optional(),
      preset: z.enum(['deepseek', 'ollama', 'custom']).optional(),
      baseUrl: z.string().optional(),
      apiKey: z.string().optional(),
      model: z.string().optional(),
    })
    .optional(),
});

function getLanIpv4Addresses(): string[] {
  const ifaces = os.networkInterfaces();
  const preferred: string[] = [];
  const fallback: string[] = [];
  for (const list of Object.values(ifaces)) {
    for (const info of list ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      // Prefer real RFC1918 LAN addresses over VPN/TUN fake-ip ranges (e.g., 198.18.0.1)
      if (
        info.address.startsWith('192.168.') ||
        info.address.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(info.address)
      ) {
        preferred.push(info.address);
      } else if (!info.address.startsWith('169.254.')) {
        fallback.push(info.address);
      }
    }
  }
  return [...preferred, ...fallback];
}

export function createAdminRoutes(
  db: CineboxDb,
  configManager: ConfigManager,
  tmdb: TmdbService,
  ai: AiService,
  jobWorker: JobWorker
): Hono {
  const app = new Hono();

  app.get('/health', (c) => {
    return c.json({ ok: true, service: 'cinebox', time: new Date().toISOString() });
  });

  app.get('/config', (c) => {
    return c.json(configManager.getPublic());
  });

  app.patch('/config', async (c) => {
    const parsed = configPatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid config payload', details: parsed.error.flatten() }, 400);
    }
    const updated = configManager.update(parsed.data);
    return c.json(updated);
  });

  app.post('/admin/test-tmdb', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { apiKey?: string; proxyUrl?: string };
    const result = await tmdb.testConnection(
      body.apiKey && body.apiKey.trim() ? body.apiKey : undefined,
      body.proxyUrl !== undefined ? body.proxyUrl : undefined
    );
    return c.json(result, result.ok ? 200 : 400);
  });

  app.post('/admin/test-ai', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      baseUrl?: string;
      apiKey?: string;
      model?: string;
    };
    const result = await ai.testConnection({
      baseUrl: body.baseUrl?.trim() ? body.baseUrl : undefined,
      apiKey: body.apiKey?.trim() ? body.apiKey : undefined,
      model: body.model?.trim() ? body.model : undefined,
    });
    return c.json(result, result.ok ? 200 : 400);
  });

  app.post('/admin/refine-batch', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { limit?: number; includeRefined?: boolean };
    const cfg = configManager.get().ai;
    if (!cfg.baseUrl || !cfg.model) {
      return c.json({ error: '请先配置并保存 AI Base URL 与模型名称' }, 400);
    }
    const limit = Math.min(100, Math.max(1, Number(body.limit || 30) || 30));
    const added = jobWorker.enqueueRefineBatch(limit, Boolean(body.includeRefined));
    return c.json({ ok: true, enqueued: added, jobs: jobWorker.getStats() });
  });

  app.get('/admin/status', (c) => {
    const stats = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN media_type = 'movie' THEN 1 ELSE 0 END) AS movies,
           SUM(CASE WHEN media_type = 'tv' THEN 1 ELSE 0 END) AS tv,
           SUM(CASE WHEN tmdb_id BETWEEN 910001 AND 910099 THEN 1 ELSE 0 END) AS demo,
           SUM(CASE WHEN refined_at IS NOT NULL THEN 1 ELSE 0 END) AS refined
         FROM media_items`
      )
      .get() as { total: number; movies: number | null; tv: number | null; demo: number | null; refined: number | null };

    const people = (db.prepare(`SELECT COUNT(*) AS cnt FROM people`).get() as { cnt: number }).cnt;
    const lastLog = db
      .prepare(`SELECT created_at FROM sync_logs WHERE status = 'ok' ORDER BY id DESC LIMIT 1`)
      .get() as { created_at: string } | undefined;

    const recentLogs = db
      .prepare(`SELECT id, action, status, message, items_added, created_at FROM sync_logs ORDER BY id DESC LIMIT 12`)
      .all() as any[];

    const payload: SyncStatusPayload = {
      task: tmdb.getTaskState(),
      jobs: jobWorker.getStats(),
      stats: {
        totalMedia: Number(stats.total || 0),
        movies: Number(stats.movies || 0),
        tv: Number(stats.tv || 0),
        demoItems: Number(stats.demo || 0),
        people: Number(people || 0),
        refinedCount: Number(stats.refined || 0),
        lastSyncedAt: lastLog?.created_at ?? null,
      },
      recentLogs: recentLogs.map((l) => ({
        id: l.id,
        action: l.action,
        status: l.status,
        message: l.message,
        itemsAdded: l.items_added,
        createdAt: l.created_at,
      })),
    };
    return c.json(payload);
  });

  app.post('/admin/init', (c) => {
    if (!configManager.get().tmdbApiKey) {
      return c.json({ error: '请先填写并保存 TMDB API Key' }, 400);
    }
    const started = tmdb.startInitLibrary();
    return c.json({ ok: true, started, task: tmdb.getTaskState() });
  });

  app.post('/admin/sync', (c) => {
    if (!configManager.get().tmdbApiKey) {
      return c.json({ error: '请先填写并保存 TMDB API Key' }, 400);
    }
    const started = tmdb.startDailySync();
    return c.json({ ok: true, started, task: tmdb.getTaskState() });
  });

  app.post('/admin/seed-demo', async (c) => {
    const count = await seedDemoLibrary(db, configManager.mediaDir);
    return c.json({ ok: true, count });
  });

  app.post('/admin/clear-demo', (c) => {
    const removed = clearDemoLibrary(db, configManager.mediaDir);
    return c.json({ ok: true, removed });
  });

  app.post('/admin/backfill-studios', async (c) => {
    if (!configManager.get().tmdbApiKey) {
      return c.json({ error: '请先填写并保存 TMDB API Key' }, 400);
    }
    const result = await tmdb.backfillStudios();
    return c.json({ ok: true, ...result });
  });

  app.get('/admin/lan-info', async (c) => {
    const port = configManager.get().port;
    const ips = getLanIpv4Addresses();
    const urls = ips.map((ip) => `http://${ip}:${port}`);
    const primaryUrl = urls[0] ?? `http://localhost:${port}`;
    const qrSvg = await QRCode.toString(primaryUrl, {
      type: 'svg',
      margin: 1,
      width: 160,
      color: { dark: '#0B0C10', light: '#FFFFFF' },
    });

    const payload: LanInfoPayload = {
      port,
      primaryUrl,
      urls: urls.length > 0 ? urls : [primaryUrl],
      qrSvg,
    };
    return c.json(payload);
  });

  return app;
}
