import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import QRCode from 'qrcode';
import type { BackupPayload, LanInfoPayload, SyncStatusPayload } from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import { withTransaction, type CineboxDb } from '../db/index.js';
import { clearDemoLibrary, seedDemoLibrary } from '../services/demo-seed.js';
import {
  clearAllMediaCache,
  clearLowResMediaCache,
  getMediaCacheStats,
  pruneOrphanMediaCache,
} from '../services/media-cache.js';
import type { TmdbService } from '../services/tmdb.js';
import type { AiService } from '../services/ai.js';
import type { JobWorker } from '../services/job-worker.js';
import type { RatingsService } from '../services/ratings.js';
import type { QuotaGuard } from '../services/quota.js';
import { parseAwardBody } from '@cinebox/shared';
import type { AwardsSyncService } from '../services/awards-sync.js';
import { importAwardSeed } from '../services/awards-seed.js';
import { getCurrentUser } from './auth.js';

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
  ratings: z
    .object({
      enabled: z.boolean().optional(),
      provider: z.enum(['auto', 'mdblist', 'omdb']).optional(),
      omdbApiKey: z.string().optional(),
      mdblistApiKey: z.string().optional(),
    })
    .optional(),
  limits: z
    .object({
      tmdbDailyLimit: z.number().optional(),
      omdbDailyLimit: z.number().optional(),
      mdblistDailyLimit: z.number().optional(),
      snowballDailyMaxItems: z.number().optional(),
      syncMinIntervalMinutes: z.number().optional(),
      expandBatchSize: z.number().optional(),
      maxLibraryItems: z.number().optional(),
      expandStrategy: z.enum(['balanced', 'latest_first', 'classics_first']).optional(),
      autoExpandDaily: z.boolean().optional(),
      mediaCacheMaxMb: z.number().optional(),
    })
    .optional(),
});

const backupPayloadSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().optional(),
  userStates: z
    .array(
      z.object({
        tmdbId: z.number().int().positive(),
        mediaType: z.enum(['movie', 'tv']),
        titleOriginal: z.string().optional().default(''),
        status: z.enum(['watching', 'watchlist', 'watched', 'skipped']),
        progressText: z.string().max(80).nullable().optional(),
        personalRating: z.number().int().min(1).max(10).nullable().optional(),
        note: z.string().max(600).nullable().optional(),
        updatedAt: z.string().optional(),
      })
    )
    .default([]),
  collections: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        description: z.string().max(240).nullable().optional(),
        items: z
          .array(
            z.object({
              tmdbId: z.number().int().positive(),
              mediaType: z.enum(['movie', 'tv']),
            })
          )
          .default([]),
      })
    )
    .default([]),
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
  jobWorker: JobWorker,
  ratings: RatingsService,
  quota: QuotaGuard,
  awardsSync: AwardsSyncService
): Hono {
  const app = new Hono();

  app.get('/health', (c) => {
    return c.json({ ok: true, service: 'cinebox', readOnly: configManager.readOnly, time: new Date().toISOString() });
  });

  app.get('/config', (c) => {
    const user = getCurrentUser(c);
    return c.json(configManager.getPublic({ includeAdminSecrets: user?.role === 'admin' }));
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

  app.post('/admin/test-ratings', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      provider?: 'omdb' | 'mdblist';
      apiKey?: string;
      proxyUrl?: string;
    };
    const provider = body.provider === 'mdblist' ? 'mdblist' : 'omdb';
    const result = await ratings.testConnection(
      provider,
      body.apiKey && body.apiKey.trim() ? body.apiKey : undefined,
      body.proxyUrl !== undefined ? body.proxyUrl : undefined
    );
    return c.json(result, result.ok ? 200 : 400);
  });

  app.post('/admin/ratings-batch', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { limit?: number; includeUpdated?: boolean };
    if (!ratings.hasAnyConfiguredKey()) {
      return c.json({ error: '请先配置并保存 OMDb 或 MDBList API Key' }, 400);
    }
    const limit = Math.min(200, Math.max(1, Number(body.limit || 100) || 100));
    const added = jobWorker.enqueueRatingsBatch(limit, Boolean(body.includeUpdated));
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
           SUM(CASE WHEN refined_at IS NOT NULL THEN 1 ELSE 0 END) AS refined,
           SUM(CASE WHEN rating_imdb IS NOT NULL AND rating_imdb > 0 THEN 1 ELSE 0 END) AS rated_imdb
         FROM media_items`
      )
      .get() as {
        total: number;
        movies: number | null;
        tv: number | null;
        demo: number | null;
        refined: number | null;
        rated_imdb: number | null;
      };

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
      quotas: quota.getAllSnapshots(),
      cache: getMediaCacheStats(db, configManager.mediaDir),
      expand: tmdb.getExpandSummary(),
      stats: {
        totalMedia: Number(stats.total || 0),
        movies: Number(stats.movies || 0),
        tv: Number(stats.tv || 0),
        demoItems: Number(stats.demo || 0),
        people: Number(people || 0),
        refinedCount: Number(stats.refined || 0),
        ratedImdbCount: Number(stats.rated_imdb || 0),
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

  app.post('/admin/sync', async (c) => {
    if (!configManager.get().tmdbApiKey) {
      return c.json({ error: '请先填写并保存 TMDB API Key' }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { force?: boolean };
    const result = tmdb.startDailySync(Boolean(body.force));
    if (!result.started) {
      return c.json(
        { ok: false, started: false, error: result.reason ?? '同步未启动', task: tmdb.getTaskState() },
        400
      );
    }
    return c.json({ ok: true, started: true, task: tmdb.getTaskState() });
  });

  app.post('/admin/expand', async (c) => {
    if (!configManager.get().tmdbApiKey) {
      return c.json({ error: '请先填写并保存 TMDB API Key' }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { limit?: number; trackKey?: string };
    const result = tmdb.startExpandLibrary({
      limit: body.limit !== undefined ? Number(body.limit) : undefined,
      trackKey: body.trackKey,
    });
    if (!result.started) {
      return c.json(
        { ok: false, started: false, error: result.reason ?? '扩库未启动', task: tmdb.getTaskState() },
        400
      );
    }
    return c.json({ ok: true, started: true, trackLabel: result.trackLabel, task: tmdb.getTaskState() });
  });

  app.get('/admin/export', (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const stateRows = db
      .prepare(
        `SELECT u.tmdb_id, u.media_type, COALESCE(m.title_original, '') AS title_original,
                u.status, u.personal_rating, u.note, u.watched_at, u.updated_at
         FROM userdata.user_states u
         LEFT JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
         WHERE u.user_id = ?
         ORDER BY u.updated_at DESC`
      )
      .all(user.id) as any[];

    const colRows = db
      .prepare(
        `SELECT id, name, description, is_pinned FROM userdata.collections
         WHERE user_id = ? ORDER BY is_pinned DESC, sort_order ASC, updated_at DESC`
      )
      .all(user.id) as { id: number; name: string; description: string | null; is_pinned: number }[];

    const getColItems = db.prepare(
      `SELECT ci.tmdb_id, ci.media_type, ci.sort_order
       FROM userdata.collection_items ci
       WHERE ci.collection_id = ?
       ORDER BY ci.sort_order ASC, ci.added_at DESC`
    );

    const payload: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      userStates: stateRows.map((r) => ({
        tmdbId: Number(r.tmdb_id),
        mediaType: r.media_type,
        titleOriginal: r.title_original,
        status: r.status,
        personalRating: r.personal_rating ?? null,
        note: r.note ?? null,
        watchedAt: r.watched_at ?? null,
        updatedAt: r.updated_at,
      })),
      collections: colRows.map((col) => {
        const items = getColItems.all(col.id) as {
          tmdb_id: number;
          media_type: 'movie' | 'tv';
          sort_order: number;
        }[];
        return {
          name: col.name,
          description: col.description ?? null,
          isPinned: Boolean(col.is_pinned),
          items: items.map((i) => ({
            tmdbId: Number(i.tmdb_id),
            mediaType: i.media_type,
            sortOrder: Number(i.sort_order || 0),
          })),
        };
      }),
    };

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return c.body(JSON.stringify(payload, null, 2), 200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="cinebox-lists-${stamp}.json"`,
    });
  });

  app.post('/admin/import-backup', async (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const parsed = backupPayloadSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: '备份文件格式不正确', details: parsed.error.flatten() }, 400);
    }

    const data = parsed.data;
    const summary = withTransaction(db, () => {
      const upsertState = db.prepare(
        `INSERT INTO userdata.user_states (user_id, tmdb_id, media_type, status, personal_rating, note, watched_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
         ON CONFLICT(user_id, tmdb_id, media_type) DO UPDATE SET
           status = excluded.status,
           personal_rating = excluded.personal_rating,
           note = excluded.note,
           watched_at = excluded.watched_at,
           updated_at = excluded.updated_at`
      );

      let restoredStates = 0;
      let skippedStates = 0;
      for (const s of data.userStates) {
        const watchedAt =
          s.status === 'watched'
            ? (s.updatedAt && /^\d{4}-\d{2}-\d{2}/.test(s.updatedAt) ? s.updatedAt.slice(0, 10) : null)
            : null;
        upsertState.run(
          user.id,
          s.tmdbId,
          s.mediaType,
          s.status,
          s.personalRating ?? null,
          s.note ?? null,
          watchedAt,
          s.updatedAt ?? null
        );
        restoredStates++;
      }

      const findCol = db.prepare(`SELECT id FROM userdata.collections WHERE user_id = ? AND name = ? LIMIT 1`);
      const insertCol = db.prepare(
        `INSERT INTO userdata.collections (user_id, name, description) VALUES (?, ?, ?)`
      );
      const insertColItem = db.prepare(
        `INSERT OR IGNORE INTO userdata.collection_items (collection_id, tmdb_id, media_type, sort_order) VALUES (?, ?, ?, 0)`
      );

      let restoredCollections = 0;
      let restoredCollectionItems = 0;
      for (const col of data.collections) {
        const existing = findCol.get(user.id, col.name) as { id: number } | undefined;
        let colId: number;
        if (existing) {
          colId = existing.id;
        } else {
          const ins = insertCol.run(user.id, col.name, col.description ?? null);
          colId = Number(ins.lastInsertRowid);
          restoredCollections++;
        }
        for (const item of col.items) {
          const res = insertColItem.run(colId, item.tmdbId, item.mediaType);
          if (Number(res.changes ?? 0) > 0) restoredCollectionItems++;
        }
      }

      return { restoredStates, skippedStates, restoredCollections, restoredCollectionItems };
    });

    return c.json({ ok: true, ...summary });
  });

  app.get('/admin/backup-db', (c) => {
    const tmpFile = path.join(
      os.tmpdir(),
      `cinebox-snap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.db`
    );
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    try {
      db.exec(`VACUUM INTO '${tmpFile.replace(/'/g, "''")}'`);
      const buf = fs.readFileSync(tmpFile);
      return c.body(buf, 200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="cinebox-db-${stamp}.db"`,
      });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    } finally {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {
        // ignore cleanup failure
      }
    }
  });

  app.post('/admin/cache-prune', (c) => {
    const removed = pruneOrphanMediaCache(db, configManager.mediaDir);
    const cache = getMediaCacheStats(db, configManager.mediaDir);
    return c.json({ ok: true, ...removed, cache });
  });

  app.post('/admin/cache-upgrade-hd', async (c) => {
    const removed = await clearLowResMediaCache(configManager.mediaDir);
    const cache = getMediaCacheStats(db, configManager.mediaDir);
    return c.json({ ok: true, ...removed, cache });
  });

  app.post('/admin/cache-clear', (c) => {
    const removed = clearAllMediaCache(configManager.mediaDir);
    const cache = getMediaCacheStats(db, configManager.mediaDir);
    return c.json({ ok: true, ...removed, cache });
  });

  app.post('/admin/seed-demo', async (c) => {
    const user = getCurrentUser(c);
    const count = await seedDemoLibrary(db, configManager.mediaDir, user?.id ?? null);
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

  app.post('/admin/awards/seed', async (c) => {
    const reqBody = (await c.req.json().catch(() => ({}))) as { body?: string };
    const awardBody = parseAwardBody(reqBody.body);
    try {
      const summary = importAwardSeed(db, awardBody);
      return c.json({ ok: true, awardBody, ...summary });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.post('/admin/awards/sync', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      year?: number;
      force?: boolean;
      body?: string;
    };
    const awardBody = parseAwardBody(body.body);
    const year = body.year && Number.isFinite(Number(body.year))
      ? Number(body.year)
      : new Date().getFullYear();
    try {
      const result = await awardsSync.syncCeremony(year, {
        force: Boolean(body.force),
        body: awardBody,
      });
      return c.json({ ok: true, awardBody, ...result });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.post('/admin/awards/curate', async (c) => {
    if (!ai.isConfigured()) {
      return c.json({ ok: false, skipped: true, error: '尚未配置 AI（缺少 Base URL / 模型或 API Key）' }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      limit?: number;
      force?: boolean;
      body?: string;
    };
    const awardBody = parseAwardBody(body.body);
    const enqueued = jobWorker.enqueueAwardsCurateBatch(
      body.limit ?? 20,
      Boolean(body.force),
      awardBody
    );
    return c.json({ ok: true, awardBody, enqueued, jobs: jobWorker.getStats() });
  });

  return app;
}
