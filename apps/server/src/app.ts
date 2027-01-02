import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { WORKSPACE_ROOT, ConfigManager } from './config.js';
import { openDatabase, type CineboxDb } from './db/index.js';
import { TmdbService } from './services/tmdb.js';
import { AiService } from './services/ai.js';
import { JobWorker } from './services/job-worker.js';
import { QuotaGuard } from './services/quota.js';
import { RatingsService } from './services/ratings.js';
import {
  cacheRemoteImage,
  cacheYoutubeThumbnail,
  enforceMediaCacheCap,
  getOrCreateResizedMedia,
  parseAllowedMediaWidth,
  resolveMediaFilePath,
  type MediaBucket,
} from './services/media-cache.js';
import {
  createAccessControlMiddleware,
  createAuthMiddleware,
  createAuthRoutes,
  createCsrfMiddleware,
  isAllowedOrigin,
} from './routes/auth.js';
import { createAdminRoutes } from './routes/admin.js';
import { createHomeRoutes } from './routes/home.js';
import { createCatalogRoutes } from './routes/catalog.js';
import { createMediaRoutes } from './routes/media.js';
import { createListsRoutes } from './routes/lists.js';
import { createProfileRoutes } from './routes/profile.js';
import { createPeopleRoutes } from './routes/people.js';
import { createDiscoverRoutes } from './routes/discover.js';
import { createSearchRoutes } from './routes/search.js';
import { createAwardsRoutes } from './routes/awards.js';
import { AwardsSyncService } from './services/awards-sync.js';

export interface CineboxAppContext {
  app: Hono;
  db: CineboxDb;
  configManager: ConfigManager;
  tmdb: TmdbService;
  ai: AiService;
  ratings: RatingsService;
  quota: QuotaGuard;
  jobWorker: JobWorker;
  awardsSync: AwardsSyncService;
}

const MIME_MAP: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function getMime(filePath: string): string {
  return MIME_MAP[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

export function createCineboxApp(opts: { dataDir?: string; readOnly?: boolean } = {}): CineboxAppContext {
  const configManager = new ConfigManager(opts.dataDir, { readOnly: opts.readOnly });
  const db = openDatabase(configManager.dbPath);
  const quota = new QuotaGuard(db, configManager);
  const tmdb = new TmdbService(db, configManager, quota);
  const ai = new AiService(db, configManager);
  const ratings = new RatingsService(db, configManager, quota);
  const jobWorker = new JobWorker(db, configManager, tmdb, ai, ratings, quota);
  const awardsSync = new AwardsSyncService(db, configManager, tmdb, jobWorker);

  tmdb.setOnMediaSynced((mediaId) => {
    if (configManager.get().ratings.enabled && ratings.hasAnyConfiguredKey()) {
      jobWorker.enqueue('ratings_fetch', { mediaId }, 30);
    }
  });

  const app = new Hono();

  app.use('*', compress({ threshold: 1024 }));

  app.use(
    '/api/*',
    cors({
      origin: (origin, c) => (origin && isAllowedOrigin(origin, c, configManager.readOnly) ? origin : null),
      credentials: true,
    })
  );

  app.use('/api/*', createCsrfMiddleware(configManager));
  app.use('/api/*', createAuthMiddleware(db));
  app.use('/api/*', createAccessControlMiddleware(configManager));

  // Mount API routes
  const api = new Hono();
  api.route('/', createAuthRoutes(db, configManager));
  api.route('/', createAdminRoutes(db, configManager, tmdb, ai, jobWorker, ratings, quota, awardsSync));
  api.route('/', createHomeRoutes(db, configManager));
  api.route('/', createCatalogRoutes(db));
  api.route('/', createMediaRoutes(db, tmdb, ai, jobWorker, configManager, ratings));
  api.route('/', createListsRoutes(db));
  api.route('/', createProfileRoutes(db));
  api.route('/', createDiscoverRoutes(db, configManager));
  api.route('/', createAwardsRoutes(db));
  api.route('/', createPeopleRoutes(db, tmdb, configManager));
  api.route('/', createSearchRoutes(db, tmdb));

  app.route('/api', api);

  let newlyCachedCount = 0;
  const maybeEnforceCacheCap = () => {
    newlyCachedCount++;
    if (newlyCachedCount >= 30) {
      newlyCachedCount = 0;
      enforceMediaCacheCap(configManager.mediaDir, configManager.get().limits.mediaCacheMaxMb);
    }
  };

  // Serve cached local media with pull-through caching for remote TMDB assets.
  // Numeric SPA detail routes like /media/1 fall through to index.html.
  app.get('/media/*', async (c, next) => {
    const rel = c.req.path.replace(/^\/media\//, '');
    if (/^\d+$/.test(rel)) {
      await next();
      return;
    }
    const full = resolveMediaFilePath(configManager.mediaDir, rel);
    if (!full) return c.text('Forbidden', 403);

    const reqWidth = parseAllowedMediaWidth(c.req.query('w'));
    const serveImageFile = async (filePath: string) => {
      if (reqWidth && filePath.toLowerCase().endsWith('.webp')) {
        const resized = await getOrCreateResizedMedia(
          configManager.mediaDir,
          rel,
          filePath,
          reqWidth
        );
        if (resized) {
          return c.body(new Uint8Array(resized), 200, {
            'Content-Type': 'image/webp',
            'Cache-Control': 'public, max-age=2592000, immutable',
          });
        }
      }
      const data = fs.readFileSync(filePath);
      return c.body(data, 200, {
        'Content-Type': getMime(filePath),
        'Cache-Control': 'public, max-age=2592000, immutable',
      });
    };

    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return serveImageFile(full);
    }

    // Attempt pull-through cache from DB remote path records
    const parts = rel.split('/');
    const bucket = parts[0] as MediaBucket;
    if (bucket === 'backdrop' || bucket === 'poster' || bucket === 'profile') {
      const column = bucket === 'backdrop' ? 'backdrop' : bucket === 'poster' ? 'poster' : 'profile';
      const table = bucket === 'profile' ? 'people' : 'media_items';
      const row = db
        .prepare(`SELECT ${column}_remote AS remote FROM ${table} WHERE ${column}_path = ? LIMIT 1`)
        .get(rel) as { remote: string | null } | undefined;

      if (row?.remote) {
        const cached = await cacheRemoteImage(
          configManager.mediaDir,
          row.remote,
          bucket,
          configManager.get().proxyUrl
        );
        if (cached) {
          const cachedFull = resolveMediaFilePath(configManager.mediaDir, cached.localPath);
          if (cachedFull && fs.existsSync(cachedFull)) {
            if (!configManager.readOnly && bucket !== 'profile' && (cached.blurhash || cached.dominantColor)) {
              db.prepare(
                `UPDATE media_items
                 SET blurhash = COALESCE(blurhash, ?), dominant_color = COALESCE(dominant_color, ?)
                 WHERE ${column}_path = ?`
              ).run(cached.blurhash, cached.dominantColor, rel);
            }
            maybeEnforceCacheCap();
            return serveImageFile(cachedFull);
          }
        }
      }
    } else if (bucket === 'still') {
      const seasonRow = db
        .prepare(`SELECT episodes_json FROM tv_seasons WHERE episodes_json LIKE ? LIMIT 1`)
        .get(`%${rel}%`) as { episodes_json: string | null } | undefined;
      if (seasonRow?.episodes_json) {
        try {
          const eps = JSON.parse(seasonRow.episodes_json) as { stillUrl?: string | null; stillRemote?: string | null }[];
          const hit = eps.find(
            (ep) => ep?.stillUrl === `/media/${rel}` && typeof ep?.stillRemote === 'string' && ep.stillRemote.startsWith('/')
          );
          if (hit?.stillRemote) {
            const cached = await cacheRemoteImage(
              configManager.mediaDir,
              hit.stillRemote,
              'still',
              configManager.get().proxyUrl
            );
            if (cached) {
              const cachedFull = resolveMediaFilePath(configManager.mediaDir, cached.localPath);
              if (cachedFull && fs.existsSync(cachedFull)) {
                maybeEnforceCacheCap();
                return serveImageFile(cachedFull);
              }
            }
          }
        } catch {
          // ignore invalid JSON
        }
      }
    } else if (bucket === 'yt' && parts.length === 2) {
      const youtubeKey = parts[1].replace(/\.webp$/i, '');
      if (/^[a-zA-Z0-9_-]{6,20}$/.test(youtubeKey)) {
        const known = db
          .prepare(
            `SELECT m.backdrop_path, m.backdrop_remote
             FROM media_videos mv
             JOIN media_items m ON m.id = mv.media_id
             WHERE mv.youtube_key = ?
             LIMIT 1`
          )
          .get(youtubeKey) as
          | { backdrop_path: string | null; backdrop_remote: string | null }
          | undefined;
        if (known) {
          const canFetchExternal = !(configManager.readOnly && !configManager.get().proxyUrl);
          if (canFetchExternal) {
            const relOut = await cacheYoutubeThumbnail(
              configManager.mediaDir,
              youtubeKey,
              configManager.get().proxyUrl
            );
            if (relOut) {
              const cachedFull = resolveMediaFilePath(configManager.mediaDir, relOut);
              if (cachedFull && fs.existsSync(cachedFull)) {
                return c.body(fs.readFileSync(cachedFull), 200, {
                  'Content-Type': 'image/webp',
                  'Cache-Control': 'public, max-age=2592000, immutable',
                });
              }
            }
          }

          // Fallback to parent media backdrop when YT thumbnail is dead/unavailable (e.g. 404)
          // or when running in cloud read-only mode without an outbound proxy.
          if (known.backdrop_path) {
            let bdFull = resolveMediaFilePath(configManager.mediaDir, known.backdrop_path);
            if ((!bdFull || !fs.existsSync(bdFull)) && canFetchExternal && known.backdrop_remote) {
              const cachedBd = await cacheRemoteImage(
                configManager.mediaDir,
                known.backdrop_remote,
                'backdrop',
                configManager.get().proxyUrl
              );
              if (cachedBd) {
                bdFull = resolveMediaFilePath(configManager.mediaDir, cachedBd.localPath);
              }
            }
            if (bdFull && fs.existsSync(bdFull)) {
              const resized = await getOrCreateResizedMedia(
                configManager.mediaDir,
                known.backdrop_path,
                bdFull,
                680
              );
              return c.body(new Uint8Array(resized ?? fs.readFileSync(bdFull)), 200, {
                'Content-Type': 'image/webp',
                'Cache-Control': 'public, max-age=86400',
              });
            }
          }
        }
      }
    }

    return c.text('Not found', 404);
  });

  // Production static hosting for built web app (single-port LAN / cloud mode)
  const webDist = path.join(WORKSPACE_ROOT, 'apps', 'web', 'dist');
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api/')) return c.json({ error: 'Not found' }, 404);
    if (!fs.existsSync(webDist)) {
      return c.text('Cinebox server is running. Start Vite dev server or run pnpm build.', 200);
    }

    const cleanPath = c.req.path === '/' ? '/index.html' : c.req.path;
    const candidate = path.resolve(webDist, `.${cleanPath}`);
    if (candidate.startsWith(path.resolve(webDist)) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const data = fs.readFileSync(candidate);
      return c.body(data, 200, {
        'Content-Type': getMime(candidate),
        'Cache-Control': cleanPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
    }

    const indexHtml = path.join(webDist, 'index.html');
    if (fs.existsSync(indexHtml)) {
      return c.html(fs.readFileSync(indexHtml, 'utf-8'), 200, {
        'Cache-Control': 'no-cache',
      });
    }
    return c.text('Not found', 404);
  });

  return { app, db, configManager, tmdb, ai, ratings, quota, jobWorker, awardsSync };
}
